import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { SWRConfig } from "swr"
import type { ReactNode } from "react"

// The search page's search on the one grammar (docs C2-1): what it asks the
// server for, the counts it shows (D-23: the server's while there's more, the
// rows once every page is in), Show more, and a failed search.

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock("@/hooks/useDebounce", () => ({ useDebounce: <T,>(v: T) => v }))
vi.mock("@/hooks/useSearchResultActions", () => ({ useSearchResultActions: () => ({ handleResultClick: vi.fn(), handlePreview: vi.fn() }) }))
vi.mock("@/lib/utils/timeZone", () => ({ browserTZ: () => "Europe/London" }))
const asked = vi.fn()
vi.mock("@/lib/search/queryApi", async (orig) => ({
  ...(await orig<typeof import("@/lib/search/queryApi")>()),
  querySearch: (req: unknown) => asked(req),
}))

const { useQuerySearch, useQuerySearchAnswer } = await import("@/hooks/useQuerySearch")
const { SEND_FLOOR_MS } = await import("@/hooks/useTypedQuery")

const task = (n: number) => ({ type: "task", task: { task_id: `t${n}` } })
const answer = (page: unknown[], more: { totals: Record<string, number>; total: number; next?: string }, notes: unknown[] = []) => ({
  page,
  totals: more.totals,
  total: more.total,
  has_more: !!more.next,
  next: more.next,
  notes,
  query: { runs: true, text: "", issues: [] },
})

const wrapper = ({ children }: { children: ReactNode }) => <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>

afterEach(() => {
  cleanup()
  asked.mockReset()
})

describe("the search page's search", () => {
  it("searches a saved search as itself while the field holds its text, and the words once they change (asana-13)", async () => {
    asked.mockResolvedValue(answer([task(1)], { totals: { task: 1 }, total: 1 }))
    const view = { id: "v1", text: "status:done in:(hidden)" }
    const { result, rerender } = renderHook(({ text }) => useQuerySearchAnswer(text, { view }), { wrapper, initialProps: { text: view.text } })
    await waitFor(() => expect(result.current.results).toHaveLength(1))
    expect(asked).toHaveBeenLastCalledWith({ q: "status:done in:(hidden)", view: "v1", zone: "Europe/London" })
    rerender({ text: "status:done budget" })
    await waitFor(() => expect(asked).toHaveBeenLastCalledWith({ q: "status:done budget", zone: "Europe/London" }), { timeout: SEND_FLOOR_MS + 3000 })
  })

  it("asks for the text as the server reads it, and shows the server's counts while there's more", async () => {
    asked.mockResolvedValue(answer([task(1), task(2)], { totals: { task: 40, doc: 3 }, total: 43, next: "n1" }))
    const { result } = renderHook(() => useQuerySearch({ initialQuery: "launch from:@sam" }), { wrapper })
    await waitFor(() => expect(result.current.results).toHaveLength(2))
    expect(asked).toHaveBeenLastCalledWith({ q: "launch from:@sam", zone: "Europe/London" })
    expect(result.current.counts).toMatchObject({ all: 43, tasks: 40, docs: 3 })
    expect(result.current.total).toBe(43)
    expect(result.current.hasMore).toBe(true)
  })

  it("asks the server for a chip's kinds and an order, and pages on with the cursor", async () => {
    asked.mockResolvedValueOnce(answer([task(1)], { totals: { task: 2 }, total: 2, next: "n1" }))
    const { result } = renderHook(() => useQuerySearch({ initialQuery: "launch" }), { wrapper })
    await waitFor(() => expect(result.current.results).toHaveLength(1))
    asked.mockResolvedValueOnce(answer([task(1)], { totals: { task: 2 }, total: 2, next: "n2" }))
    act(() => {
      result.current.setScope("tasks")
      result.current.setSort("oldest")
    })
    await waitFor(() => expect(asked).toHaveBeenLastCalledWith({ q: "launch", zone: "Europe/London", kinds: ["task"], sort: "oldest" }))
    await waitFor(() => expect(result.current.hasMore).toBe(true))
    // The last page: the count is the rows the pages showed, here one fewer
    // than the first page's count (a hit the graph dropped).
    asked.mockResolvedValueOnce(answer([], { totals: { task: 1 }, total: 1 }))
    await act(async () => {
      await result.current.loadMore()
    })
    expect(asked).toHaveBeenLastCalledWith(expect.objectContaining({ after: "n2", kinds: ["task"] }))
    expect(result.current.hasMore).toBe(false)
    expect(result.current.counts.tasks).toBe(1)
    expect(result.current.total).toBe(1)
  })

  it("says what the server read differently, once", async () => {
    asked.mockResolvedValue(
      answer([], { totals: {}, total: 0 }, [{ code: "unfiltered", span: [0, 0], level: "note", message: "Search can't filter by due: yet, so that part was left out." }]),
    )
    const { result } = renderHook(() => useQuerySearch({ initialQuery: "due:today launch" }), { wrapper })
    await waitFor(() => expect(result.current.notes).toEqual(["Search can't filter by due: yet, so that part was left out."]))
  })

  it("says a failed search failed, with no other search's rows", async () => {
    asked.mockRejectedValue(new Error("index down"))
    const { result } = renderHook(() => useQuerySearch({ initialQuery: "launch" }), { wrapper })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.results).toHaveLength(0)
  })

  it("asks nothing for under two characters", () => {
    const { result } = renderHook(() => useQuerySearch({ initialQuery: "l" }), { wrapper })
    expect(asked).not.toHaveBeenCalled()
    expect(result.current.isLoading).toBe(false)
  })
})

// Searching while typing (fluid-13): each answer is held until the test lets
// it land, by the text it answers.
describe("the search page's search while typing", () => {
  const holdAnswers = () => {
    const waiting = new Map<string, (a: unknown) => void>()
    asked.mockImplementation((req: { q: string }) => new Promise((done) => waiting.set(req.q, done)))
    return (q: string, a: unknown) =>
      act(async () => {
        waiting.get(q)!(a)
        waiting.delete(q)
      })
  }
  const named = (n: number, name: string) => ({ type: "task", task: { task_id: `t${n}`, task_name: name } })
  const found = (...hits: unknown[]) => answer(hits, { totals: { task: hits.length }, total: hits.length })
  const names = (rs: unknown[]) => rs.map((r) => (r as { task: { task_name: string } }).task.task_name)
  const askedFor = (q: string) => asked.mock.calls.filter(([req]) => (req as { q: string }).q === q).length
  // The newest text leaves no sooner than SEND_FLOOR_MS after the one before.
  const floor = () => act(() => new Promise<void>((done) => setTimeout(done, SEND_FLOOR_MS)))

  it("narrows the landed answer as typing goes on, and the text's own answer replaces it, with hits the narrowing dropped", async () => {
    const land = holdAnswers()
    const { result } = renderHook(() => useQuerySearch({ initialQuery: "" }), { wrapper })
    act(() => result.current.setInputValue("lau"))
    await waitFor(() => expect(askedFor("lau")).toBe(1))
    await land("lau", found(named(1, "Launch email"), named(2, "Laundry list"), named(3, "Q3 kickoff")))
    await waitFor(() => expect(result.current.results).toHaveLength(3))
    // Typed on: at once, what that answer found that still holds the words.
    act(() => result.current.setInputValue("launch"))
    expect(names(result.current.results)).toEqual(["Launch email"])
    // The answer for "launch" itself holds a hit matched in its body, which the
    // narrowing had dropped: it shows.
    await floor()
    await waitFor(() => expect(askedFor("launch")).toBe(1))
    await land("launch", found(named(1, "Launch email"), named(3, "Q3 kickoff")))
    await waitFor(() => expect(names(result.current.results)).toEqual(["Launch email", "Q3 kickoff"]))
  })

  // An empty answer bounds every text typed on from it (the newer answer can't
  // have more), so the page waits on nothing: no skeleton between two keys.
  it("waits on nothing for a text that goes on from an empty answer, and on an edit's own answer", async () => {
    const land = holdAnswers()
    const { result } = renderHook(() => useQuerySearch({ initialQuery: "" }), { wrapper })
    act(() => result.current.setInputValue("lau"))
    await waitFor(() => expect(askedFor("lau")).toBe(1))
    expect(result.current.isLoading).toBe(true)
    await land("lau", found())
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    act(() => result.current.setInputValue("launch"))
    expect(result.current.isLoading).toBe(false)
    expect(result.current.results).toEqual([])
    // An edit, not a refinement: its answer may hold anything.
    act(() => result.current.setInputValue("lamp"))
    expect(result.current.isLoading).toBe(true)
  })

  // CODE-REVIEWER-651 F1 (as hooks/useSearch.test.tsx): the server can find
  // more for a longer text, so the page says nothing matches only once the
  // text's own answer is in; nothing is waited on meanwhile.
  it("has an answer due for a text that goes on from an empty answer, until its own answer is in", async () => {
    const land = holdAnswers()
    const { result } = renderHook(() => useQuerySearch({ initialQuery: "" }), { wrapper })
    act(() => result.current.setInputValue("lau"))
    await waitFor(() => expect(askedFor("lau")).toBe(1))
    expect(result.current.answerDue).toBe(true)
    await land("lau", found())
    await waitFor(() => expect(result.current.answerDue).toBe(false))
    act(() => result.current.setInputValue("launch"))
    expect(result.current.isLoading).toBe(false)
    expect(result.current.answerDue).toBe(true)
    await waitFor(() => expect(askedFor("launch")).toBe(1))
    expect(result.current.isLoading).toBe(false)
    expect(result.current.answerDue).toBe(true)
    await land("launch", found())
    await waitFor(() => expect(result.current.answerDue).toBe(false))
    expect(result.current.isLoading).toBe(false)
  })

  it("never lets an older text's answer replace a newer one's, even with both in flight", async () => {
    const land = holdAnswers()
    const { result } = renderHook(() => useQuerySearch({ initialQuery: "" }), { wrapper })
    act(() => result.current.setInputValue("lau"))
    await waitFor(() => expect(askedFor("lau")).toBe(1))
    await land("lau", found(named(1, "Launch email"), named(2, "Laundry list")))
    await floor()
    act(() => result.current.setInputValue("launch"))
    await waitFor(() => expect(askedFor("launch")).toBe(1))
    await land("launch", found(named(1, "Launch email"), named(4, "Launch party")))
    // Back to "lau" and on to "launch" again: each shows its kept answer and
    // asks again, so "lau"'s second ask is still out when "launch"'s leaves.
    await floor()
    act(() => result.current.setInputValue("lau"))
    await waitFor(() => expect(askedFor("lau")).toBe(2))
    await floor()
    act(() => result.current.setInputValue("launch"))
    await waitFor(() => expect(askedFor("launch")).toBe(2))
    await land("launch", found(named(1, "Launch email"), named(4, "Launch party"), named(5, "Launch review")))
    await waitFor(() => expect(names(result.current.results)).toEqual(["Launch email", "Launch party", "Launch review"]))
    // The older text's answer lands last: the newer one's rows stay.
    await land("lau", found(named(2, "Laundry list")))
    expect(names(result.current.results)).toEqual(["Launch email", "Launch party", "Launch review"])
  })
})

// The page's search has a per-member limit (300 a minute, backend
// controllers/SearchQuery/searchController.go:24), answered with 429 and
// Retry-After: the box waits it out quietly (hooks/useTypedQuery).
describe("the search page's search when the server is busy (429)", () => {
  it("keeps the last rows, narrowed, says nothing, and asks for the newest text only once Retry-After has passed", async () => {
    const busy = () => Object.assign(new Error("Request failed with status code 429"), { response: { status: 429, headers: { "retry-after": "1" }, data: {} } })
    const named = (n: number, name: string) => ({ type: "task", task: { task_id: `t${n}`, task_name: name } })
    const found = (...hits: unknown[]) => answer(hits, { totals: { task: hits.length }, total: hits.length })
    const names = (rs: unknown[]) => rs.map((r) => (r as { task: { task_name: string } }).task.task_name)
    const askedFor = (q: string) => asked.mock.calls.filter(([req]) => (req as { q: string }).q === q).length
    const pass = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)))
    asked.mockImplementation(async (req: { q: string }) => {
      if (req.q === "lau") return found(named(1, "Launch email"), named(2, "Laundry list"))
      if (req.q === "launch") throw busy()
      return found(named(1, "Launch email"))
    })
    const { result } = renderHook(() => useQuerySearch({ initialQuery: "" }), { wrapper })
    act(() => result.current.setInputValue("lau"))
    await waitFor(() => expect(result.current.results).toHaveLength(2))
    act(() => result.current.setInputValue("launch"))
    await waitFor(() => expect(askedFor("launch")).toBe(1))
    await pass(50)
    expect(result.current.isError).toBe(false)
    expect(names(result.current.results)).toEqual(["Launch email"])
    act(() => result.current.setInputValue("launch e"))
    await pass(500)
    expect(askedFor("launch e")).toBe(0)
    expect(result.current.isError).toBe(false)
    expect(names(result.current.results)).toEqual(["Launch email"])
    await waitFor(() => expect(askedFor("launch e")).toBe(1), { timeout: 2000 })
    expect(askedFor("launch")).toBe(1)
  })
})
