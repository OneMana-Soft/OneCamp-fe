import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"

import { BUILTIN_TABLE_TEMPLATES, MAKES } from "../../../e2e/tables/tableTemplates"

// OneCamp's table templates on the Templates page (gsheets-structure-05): the
// five the API lists, each with what it is for and the tables it makes, and
// Use template makes them and opens the first. Nobody removes one. New table's
// "From a template…" opens it here, on its tables (?kind=table).

const h = vi.hoisted(() => ({ pushed: [] as string[], installed: [] as string[], refuse: false, base: undefined as string | undefined }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: (to: string) => h.pushed.push(to) }),
  useSearchParams: () => new URLSearchParams("kind=table"),
}))
vi.mock("react-redux", () => ({ useDispatch: () => vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => vi.fn() }))
vi.mock("@/hooks/useProjectTemplates", () => ({
  useProjectTemplates: () => ({ templates: [], isLoading: false, isError: false, retry: vi.fn() }),
  deleteTemplate: vi.fn(),
}))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: () => ({ data: { data: BUILTIN_TABLE_TEMPLATES }, isLoading: false, isError: false, mutate: vi.fn() }),
}))
const DEALS = "0d7a1c2e-0000-4000-8000-0000000000d1"
vi.mock("@/services/marketplaceService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/marketplaceService")>()),
  installTemplate: async (id: string) => {
    h.installed.push(id)
    // A refusal's words are the API client's toast (lib/axiosInstance), as for every template.
    if (h.refuse) throw Object.assign(new Error("refused"), { isAxiosError: true, response: { status: 403, data: { msg: "Not now" } } })
    return { kind: "table", entity_id: DEALS, name: "CRM", base_id: h.base }
  },
}))

const { default: TemplatesPage } = await import("./page")

afterEach(() => {
  cleanup()
  h.pushed.length = 0
  h.installed.length = 0
  h.refuse = false
  h.base = undefined
})

describe("table templates in the gallery", () => {
  it("opens on its tables when New table sends a member here (?kind=table)", () => {
    render(<TemplatesPage />)
    expect(screen.getByRole("button", { name: "Tables" }).getAttribute("aria-pressed")).toBe("true")
    expect(screen.getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("false")
  })

  it("an install the server refuses opens nothing, and Use template can be pressed again", async () => {
    h.refuse = true
    render(<TemplatesPage />)
    fireEvent.click(screen.getByText("Budget"))
    const use = within(screen.getByRole("dialog")).getByRole("button", { name: /Use template/ })
    fireEvent.click(use)
    await vi.waitFor(() => expect(h.installed).toEqual(["b5d0c000-0000-4000-8000-000000000105"]))
    await vi.waitFor(() => expect(use.getAttribute("aria-busy")).not.toBe("true"))
    expect(h.pushed).toEqual([])
    expect(screen.getByRole("dialog")).toBeTruthy()
  })

  it("lists the five, each with what it's for and the tables it makes", () => {
    render(<TemplatesPage />)
    const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-template-card="table"]'))
    expect(cards.map((c) => within(c).getByText(/^(CRM|Hiring|Content calendar|Stock|Budget)$/).textContent)).toEqual(["CRM", "Hiring", "Content calendar", "Stock", "Budget"])
    cards.forEach((c, i) => {
      expect(within(c).getByText(BUILTIN_TABLE_TEMPLATES[i].description)).toBeTruthy()
      expect(within(c).getByText(MAKES[i])).toBeTruthy()
      // Its own tile, in its hue, as a doc template's is.
      const hue = (JSON.parse(BUILTIN_TABLE_TEMPLATES[i].payload) as { hue: string }).hue
      expect(c.querySelector(`.hue-${hue}`)).not.toBeNull()
    })
  })

  it("opens one with its tables named, and Use template makes them and opens the first", async () => {
    render(<TemplatesPage />)
    fireEvent.click(screen.getByText("CRM"))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText(MAKES[0])).toBeTruthy()
    // OneCamp's own: nobody removes it.
    expect(within(dialog).queryByRole("button", { name: /Remove/ })).toBeNull()
    fireEvent.click(within(dialog).getByRole("button", { name: /Use template/ }))
    await vi.waitFor(() => expect(h.pushed).toEqual([`/app/tables/${DEALS}`]))
    expect(h.installed).toEqual(["b5d0c000-0000-4000-8000-000000000101"])
  })

  it("opens the base an install made for its tables (airtable-17), rather than its first table", async () => {
    h.base = "0d7a1c2e-0000-4000-8000-0000000000b1"
    render(<TemplatesPage />)
    fireEvent.click(screen.getByText("CRM"))
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Use template/ }))
    await vi.waitFor(() => expect(h.pushed).toEqual([`/app/tables?base=${h.base}`]))
  })
})
