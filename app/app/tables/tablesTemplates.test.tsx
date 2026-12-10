import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

// Starting a table from a template (gsheets-structure-05): New table's
// chevron, and the empty list, open the Templates gallery on its tables
// (/app/templates?kind=table, as the docs home opens it on its docs), where
// OneCamp's five show with the tables they make and Use opens the first
// (app/app/templates/templatesTables.test.tsx). Plain links: every member may,
// as every member may make a table, and this page loads nothing more for them.

const BUDGET = { id: "8d78abe2-ad66-493c-9fe0-85a27b66a8bc", name: "Launch budget", visibility: "workspace", created_by: "", created_at: "", updated_at: "" }
const h = vi.hoisted(() => ({ tables: [] as unknown[] }))
vi.mock("@/hooks/useClientConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useClientConfig")>()),
  useAIAvailable: () => false,
}))
vi.mock("@/hooks/useFetch", () => ({
  // The bases read (airtable-17) answers none here: the list is one.
  useFetch: (url: string) => ({ data: { data: url === "/bases" ? [] : h.tables }, isLoading: false, isError: undefined, mutate: vi.fn() }),
}))
const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => vi.fn() }))

import TablesPage from "./page"

const GALLERY = "/app/templates?kind=table"

afterEach(() => {
  cleanup()
  push.mockReset()
  h.tables = [BUDGET]
})
h.tables = [BUDGET]

describe("a table from a template", () => {
  it("New table's chevron offers the templates, as a link to the gallery on its tables (its main half makes a blank one)", () => {
    render(<TablesPage />)
    const more = screen.getByRole("button", { name: "More ways to start a table" })
    expect(more.closest("[data-new-table-button]")?.querySelector("button")?.textContent).toContain("New table")
    fireEvent.pointerDown(more, { button: 0, ctrlKey: false, pointerType: "mouse" })
    fireEvent.keyDown(more, { key: "Enter" })
    // Then a new base (airtable-17); with AI on, a base from a sentence too.
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent?.trim())).toEqual(["From a template…", "New base…"])
    const item = screen.getByRole("menuitem", { name: /From a template/ })
    expect(item.tagName).toBe("A")
    expect(item.getAttribute("href")).toBe(GALLERY)
  })

  it("with no tables yet, the empty list offers the templates beside a blank table", () => {
    h.tables = []
    render(<TablesPage />)
    expect(screen.getByRole("heading", { name: "Make your first table" })).toBeTruthy()
    expect(screen.getAllByRole("button", { name: /New table/ }).length).toBeGreaterThan(0)
    expect(screen.getByRole("link", { name: /Start from a template/ }).getAttribute("href")).toBe(GALLERY)
  })
})
