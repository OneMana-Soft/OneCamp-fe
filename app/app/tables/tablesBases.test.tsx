import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"

// The tables list grouped by base (airtable-17): a switcher, each base's
// audience, its tables, and the base's home from the address.
const TABLES_BASE = "7ab1e5ba-5e00-4000-8000-000000000001"
const LAUNCH = "5b0c1d2e-0000-4000-8000-0000000000aa"
const base = (id: string, name: string, more: Record<string, unknown> = {}) => ({ id, name, visibility: "workspace", general_level: "edit", created_at: "", updated_at: "", tables: 1, mine: false, can_add: true, can_change: false, ...more })
const table = (id: string, name: string, base_id?: string) => ({ id, name, visibility: "workspace", created_by: "", created_at: "", updated_at: "", base_id })
const h = vi.hoisted(() => ({
  tables: [] as unknown[],
  bases: [] as unknown[],
  params: new URLSearchParams(),
}))
vi.mock("@/hooks/useFetch", () => ({ useFetch: (url: string) => ({ data: { data: url === "/bases" ? h.bases : h.tables }, isLoading: false, isError: undefined, mutate: vi.fn() }) }))
const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => h.params }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => vi.fn() }))
const { createTable } = vi.hoisted(() => ({ createTable: vi.fn(async () => ({ id: "new-table" })) }))
vi.mock("@/services/tableService", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/services/tableService")>()), createTable }))
const { get } = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ ...(await vi.importActual<typeof import("@/lib/axiosInstance")>("@/lib/axiosInstance")), default: { get, post: vi.fn() } }))

import TablesPage from "./page"

afterEach(() => {
  cleanup()
  h.params = new URLSearchParams()
  push.mockClear()
  createTable.mockClear()
})

function twoBases() {
  h.bases = [base(TABLES_BASE, "Tables", { is_default: true }), base(LAUNCH, "Launch", { visibility: "private", mine: true, can_change: true, icon: "🚀" })]
  h.tables = [table("t-1", "Budget"), table("t-2", "Vendors", LAUNCH)]
}

describe("the tables list, by base", () => {
  it("groups each table under its base, a table with none under Tables, with each base's audience", async () => {
    twoBases()
    render(<TablesPage />)
    await screen.findByRole("group", { name: "Bases" })
    const tables = document.querySelector(`[data-base-group="${TABLES_BASE}"]`) as HTMLElement
    const launch = document.querySelector(`[data-base-group="${LAUNCH}"]`) as HTMLElement
    expect(within(tables).getByRole("link", { name: /Budget/ })).toBeTruthy()
    expect(within(tables).queryByRole("link", { name: /Vendors/ })).toBeNull()
    expect(within(launch).getByRole("link", { name: /Vendors/ })).toBeTruthy()
    // Who sees it, as the picker that sets it says it; and the count says what it counts (DESIGN-REVIEWER-3 item 11).
    expect(within(tables).getByText("Everyone can add")).toBeTruthy()
    expect(within(launch).getByText("Only you")).toBeTruthy()
    expect(within(tables).getByText("1 table")).toBeTruthy()
    expect(within(launch).getByText("1 table")).toBeTruthy()
  })

  it("draws a base's name as a door to its home, with a finger's reach and a chevron (DESIGN-REVIEWER-3 item 4)", async () => {
    twoBases()
    render(<TablesPage />)
    await screen.findByRole("group", { name: "Bases" })
    const name = screen.getByRole("button", { name: "Open Launch" })
    expect(name.hasAttribute("data-touch-target")).toBe(true)
    expect(name.querySelector("svg.lucide-chevron-right")).not.toBeNull()
    // Its header row is 44px tall on a touch screen, so the reach stays inside its own row.
    expect(name.parentElement?.getAttribute("class")?.split(/\s+/)).toContain("pointer-coarse:min-h-11")
  })

  it("shows one base from the switcher, and makes a new table in it", async () => {
    twoBases()
    render(<TablesPage />)
    const switcher = await screen.findByRole("group", { name: "Bases" })
    fireEvent.click(within(switcher).getByRole("button", { name: /Launch/ }))
    expect(document.querySelector(`[data-base-group="${TABLES_BASE}"]`)).toBeNull()
    expect(within(switcher).getByRole("button", { name: /Launch/ }).getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(screen.getByRole("button", { name: /^New table/ }))
    expect(createTable).toHaveBeenCalledWith(expect.objectContaining({ base_id: LAUNCH }))
  })

  it("never makes a table in a base the person can't add to", async () => {
    twoBases()
    h.bases = [base(TABLES_BASE, "Tables", { is_default: true }), base(LAUNCH, "Launch", { can_add: false })]
    render(<TablesPage />)
    fireEvent.click(within(await screen.findByRole("group", { name: "Bases" })).getByRole("button", { name: /Launch/ }))
    fireEvent.click(screen.getByRole("button", { name: /^New table/ }))
    expect(createTable).toHaveBeenCalledWith(expect.objectContaining({ base_id: undefined }))
  })

  it("opens a base's home at its own address", async () => {
    twoBases()
    render(<TablesPage />)
    fireEvent.click(await screen.findByRole("button", { name: "Open Launch" }))
    expect(push).toHaveBeenCalledWith(`/app/tables?base=${LAUNCH}`)
  })

  it("draws the home the address names, read from the server", async () => {
    twoBases()
    get.mockResolvedValue({ data: { data: { ...base(LAUNCH, "Launch", { mine: true, can_change: true }), table_list: [table("t-2", "Vendors", LAUNCH)] } } })
    h.params = new URLSearchParams(`base=${LAUNCH}`)
    render(<TablesPage />)
    expect(await screen.findByRole("group", { name: "Base actions" })).toBeTruthy()
    expect(get).toHaveBeenCalledWith(`/bases/${LAUNCH}`, expect.anything())
  })

  it("offers Move to base only on the tables the person manages (AT17-7)", async () => {
    twoBases()
    h.tables = [{ ...table("t-1", "Budget"), can_manage: true }, table("t-3", "Theirs")]
    render(<TablesPage />)
    await screen.findByRole("group", { name: "Bases" })
    const menuOf = (name: string) => {
      const more = screen.getByRole("button", { name: `More for ${name}` })
      fireEvent.pointerDown(more, { button: 0, ctrlKey: false, pointerType: "mouse" })
      fireEvent.keyDown(more, { key: "Enter" })
      const offered = !!screen.queryByRole("menuitem", { name: /Move to base/ })
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })
      return offered
    }
    expect(menuOf("Budget")).toBe(true)
    expect(menuOf("Theirs")).toBe(false)
  })

  it("draws Move to base… with the bases' own icon, not Open's arrow to another page (DESIGN-REVIEWER-3 item 7)", async () => {
    twoBases()
    h.tables = [{ ...table("t-1", "Budget"), can_manage: true }]
    render(<TablesPage />)
    await screen.findByRole("group", { name: "Bases" })
    const more = screen.getByRole("button", { name: "More for Budget" })
    fireEvent.pointerDown(more, { button: 0, ctrlKey: false, pointerType: "mouse" })
    fireEvent.keyDown(more, { key: "Enter" })
    const move = screen.getByRole("menuitem", { name: /Move to base/ })
    expect(move.querySelector("svg.lucide-layers")).not.toBeNull()
    expect(move.querySelector("svg.lucide-arrow-up-right")).toBeNull()
  })

  it("still draws a table whose base isn't listed, under the Tables base (AT17-7, WX2)", async () => {
    twoBases()
    h.tables = [table("t-1", "Budget"), table("t-9", "Orphan", "9e9e9e9e-0000-4000-8000-000000000009")]
    render(<TablesPage />)
    await screen.findByRole("group", { name: "Bases" })
    const tables = document.querySelector(`[data-base-group="${TABLES_BASE}"]`) as HTMLElement
    expect(within(tables).getByRole("link", { name: /Orphan/ })).toBeTruthy()
  })

  it("is one list, with no switcher, while the Tables base is the only one", () => {
    h.bases = [base(TABLES_BASE, "Tables", { is_default: true })]
    h.tables = [table("t-1", "Budget")]
    render(<TablesPage />)
    expect(document.querySelector("[data-base-switcher]")).toBeNull()
    expect(document.querySelector("[data-base-group]")).toBeNull()
    expect(screen.getByRole("link", { name: /Budget/ })).toBeTruthy()
  })
})
