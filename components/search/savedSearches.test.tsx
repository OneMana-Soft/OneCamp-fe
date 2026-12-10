import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

// Saved searches (asana-13): Save names what is typed and may share it with
// the workspace only when the list says so; the list's rows offer only what
// the server said the reader may do; a saved search opens at
// /app/search?view=<id>, never with its text in the address.

const save = vi.fn()
const update = vi.fn()
const remove = vi.fn()
let answer: { views: unknown[]; canSave: Record<string, boolean> } = { views: [], canSave: { personal: true } }
vi.mock("@/hooks/useTaskViews", () => ({
  useTaskViews: (scope: string) => {
    expect(scope).toBe("search")
    return { ...answer, save, update, remove, busy: false }
  },
}))
const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))
vi.mock("react-redux", () => ({ useDispatch: () => vi.fn(), useSelector: () => undefined }))
const toast = vi.fn()
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => toast(...a) }))
// SWR's cache, as the chunk reads it (useSWRConfig).
const swrMutate = vi.fn()
vi.mock("swr", () => ({ useSWRConfig: () => ({ mutate: swrMutate }) }))
vi.mock("@/lib/utils/timeZone", () => ({ browserTZ: () => "Asia/Kolkata" }))

const { openSavedSearch, SavedSearchList, SavedSearchTools } = await import("@/components/search/savedSearches")
const { querySearchKey, querySearchRequest } = await import("@/lib/search/queryApi")
const querySearch = vi.fn()
const api = { querySearch, querySearchKey, querySearchRequest }
const tools = { viewId: "", within: null, onOpened: vi.fn(), api }

const rights = (change: boolean, del: boolean) => ({ read: true, change, delete: del, make_default: false })
const MINE = { id: "v1", scope: "search", name: "Open bugs", state: {}, owner_id: "me-uuid", visibility: "personal", rights: rights(true, true) }
const SHARED = { id: "v2", scope: "search", name: "Launch", state: {}, owner_id: "other", visibility: "workspace", rights: rights(false, false) }

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  answer = { views: [], canSave: { personal: true } }
})

describe("saving a search", () => {
  it("saves what is typed, personal unless shared, and offers sharing only when the list allows it", async () => {
    save.mockResolvedValue({ id: "v3" })
    const { rerender } = render(<SavedSearchTools runs textNow={() => "status:done priority:>=high"} {...tools} />)
    // Nothing saved yet: no Saved menu.
    expect(document.querySelector("[data-saved-search-menu]")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(screen.queryByRole("button", { name: "Everyone in the workspace can use it" })).toBeNull()
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Hot work" } })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save search" }))
    })
    expect(save).toHaveBeenCalledWith("Hot work", { q: "status:done priority:>=high" }, "personal")

    answer = { views: [], canSave: { personal: true, workspace: true } }
    rerender(<SavedSearchTools runs textNow={() => "from:me"} {...tools} />)
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    // The name starts as the text.
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("from:me")
    fireEvent.click(screen.getByRole("button", { name: "Everyone in the workspace can use it" }))
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save search" }))
    })
    expect(save).toHaveBeenLastCalledWith("from:me", { q: "from:me" }, "workspace")
  })

  it("offers no Save for a text too short to search", () => {
    render(<SavedSearchTools runs={false} textNow={() => "a"} {...tools} />)
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull()
  })
})

describe("the saved searches list", () => {
  it("opens each at its view address, and offers only what the reader may do", () => {
    answer = { views: [MINE, SHARED], canSave: { personal: true, workspace: true } }
    render(<SavedSearchList selfUUID="me-uuid" />)
    const links = screen.getAllByRole("link")
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/app/search?view=v1", "/app/search?view=v2"])
    // Someone else's shared search: read, starred, nothing more.
    expect(screen.queryByRole("button", { name: "Launch: more" })).toBeNull()
    expect(screen.getByRole("button", { name: "Star “Launch” in the sidebar" })).toBeTruthy()
    expect(document.querySelector('[data-saved-search="v2"]')!.textContent).toContain("Everyone")
    expect(document.querySelector('[data-saved-search="v1"]')!.textContent).toContain("Only you")
  })

  it("draws nothing when there are none", () => {
    render(<SavedSearchList selfUUID="me-uuid" />)
    expect(document.querySelector("[data-saved-search-list]")).toBeNull()
  })
})

// The page opens /app/search?view=<id> through this chunk: run as the reader, its first page the answer to its text.
describe("opening a saved search", () => {
  const answer = { page: [], totals: { task: 1 }, total: 1, has_more: false, notes: [], query: { runs: true, issues: [], text: "status:done in:(hidden) " } }

  it("asks the server to run it, and keeps its first page as the search of its text", async () => {
    querySearch.mockResolvedValue(answer)
    expect(await openSavedSearch(api, swrMutate, "v1", null)).toBe("status:done in:(hidden)")
    expect(querySearch.mock.calls[0][0]).toEqual({ q: "", view: "v1", zone: "Asia/Kolkata" })
    const key = querySearchKey(querySearchRequest("status:done in:(hidden)", "all", "best", null, undefined, "v1"))
    expect(swrMutate).toHaveBeenCalledWith(key, answer, { revalidate: false })
  })

  it("is null when the server says it isn't there (gone, or not the reader's to read)", async () => {
    querySearch.mockRejectedValue(Object.assign(new Error("404"), { response: { status: 404 } }))
    expect(await openSavedSearch(api, swrMutate, "v9", null)).toBeNull()
    expect(swrMutate).not.toHaveBeenCalled()
  })

  it("hands the page the text of the one in the address, or says it is gone", async () => {
    querySearch.mockResolvedValue(answer)
    const onOpened = vi.fn()
    const { rerender } = render(<SavedSearchTools runs={false} textNow={() => ""} {...tools} viewId="v1" onOpened={onOpened} />)
    await waitFor(() => expect(onOpened).toHaveBeenCalledWith("v1", "status:done in:(hidden)"))
    expect(toast).not.toHaveBeenCalled()
    querySearch.mockRejectedValue(new Error("404"))
    rerender(<SavedSearchTools runs={false} textNow={() => ""} {...tools} viewId="v2" onOpened={onOpened} />)
    await waitFor(() => expect(onOpened).toHaveBeenCalledWith("v2", ""))
    expect(toast).toHaveBeenCalledWith({ title: "That saved search was deleted, or isn’t shared with you." })
  })
})
