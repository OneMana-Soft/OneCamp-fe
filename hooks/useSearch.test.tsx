import { afterEach, describe, expect, it, vi } from "vitest"
import type { ReactNode } from "react"
import { Provider } from "react-redux"
import { SWRConfig } from "swr"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import store from "@/store/store"

// Refining a search keeps the last answer up until the next one arrives. Each
// new query was a new cache key with nothing in it, so the results blinked to
// a skeleton and back on every pause in typing, and the command palette
// swapped its commands in and out under the cursor.

const pending = new Map<string, (data: unknown) => void>()
const failing = new Map<string, (status: number) => void>()
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: {
    get: (url: string) =>
      new Promise((resolve, reject) => {
        pending.set(url, (data) => resolve({ data }))
        failing.set(url, (status) => reject(Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data: {} } })))
      }),
    // The search, by its body's words (and Show more's cursor): one address for every text (fluid-13).
    post: (_url: string, body: { global_search_text: string; after?: string }) =>
      new Promise((resolve, reject) => {
        const key = body.after ? `${body.global_search_text}?after=${body.after}` : body.global_search_text
        pending.set(key, (data) => resolve({ data }))
        failing.set(key, (status) => reject(Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data: {} } })))
      }),
  },
}))
const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))

import { useSearch } from "./useSearch"
import type { SearchScope } from "@/lib/search/scopes"

afterEach(() => {
  cleanup()
  pending.clear()
  failing.clear()
  push.mockClear()
})

const wrapper = ({ children }: { children: ReactNode }) => (
  <Provider store={store}>
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>{children}</SWRConfig>
  </Provider>
)

const answer = (match: string, title: string) => {
  const url = [...pending.keys()].find((u) => u.includes(match))
  expect(url, `a request for ${match}`).toBeTruthy()
  act(() => pending.get(url!)!({ data: { page: [{ type: "doc", doc: { doc_uuid: title, doc_title: title } }] } }))
}

describe("search while typing", () => {
  it("keeps the last results, not a skeleton, while a refined query loads", async () => {
    const { result } = renderHook(() => useSearch({}), { wrapper })
    act(() => result.current.setInputValue("laun"))
    await waitFor(() => expect([...pending.keys()].some((u) => u.includes("laun"))).toBe(true))
    expect(result.current.isLoading).toBe(true)
    answer("laun", "Q4 launch plan")
    await waitFor(() => expect(result.current.results).toHaveLength(1))

    act(() => result.current.setInputValue("launch p"))
    await waitFor(() => expect([...pending.keys()].some((u) => u.includes("launch%20p") || u.includes("launch p"))).toBe(true))
    // The second answer hasn't come: the first one is still what's shown.
    expect(result.current.isLoading).toBe(false)
    expect(result.current.results).toHaveLength(1)
  })

  // fluid-13: a text that goes on from an empty answer has nothing coming (the
  // newer answer can't have more), so it isn't waited on. At a person's pace
  // the palette's "Searching…" came back between keys only for the text's own
  // empty answer to take it away.
  it("waits on nothing for a text that goes on from an empty answer, and on an edit's own answer", async () => {
    const { result } = renderHook(() => useSearch({}), { wrapper })
    act(() => result.current.setInputValue("laun"))
    await waitFor(() => expect(pending.has("laun")).toBe(true))
    expect(result.current.isLoading).toBe(true)
    act(() => pending.get("laun")!({ data: { page: [] } }))
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    act(() => result.current.setInputValue("launc"))
    expect(result.current.isLoading).toBe(false)
    expect(result.current.results).toEqual([])
    // An edit, not a refinement: its answer may hold anything.
    act(() => result.current.setInputValue("lamp"))
    expect(result.current.isLoading).toBe(true)
  })

  // CODE-REVIEWER-651 F1: the server can find more for a longer text (a
  // message body matches whole words, fuzzily; OR; filters typed in the text),
  // so nothing is "not found" until the text's own answer is in. Nothing is
  // waited on (isLoading stays false: no "Searching…" between keys), but an
  // answer is due.
  it("has an answer due for a text that goes on from an empty answer, until its own answer is in", async () => {
    const { result } = renderHook(() => useSearch({}), { wrapper })
    act(() => result.current.setInputValue("laun"))
    await waitFor(() => expect(pending.has("laun")).toBe(true))
    expect(result.current.answerDue).toBe(true)
    act(() => pending.get("laun")!({ data: { page: [] } }))
    await waitFor(() => expect(result.current.answerDue).toBe(false))
    act(() => result.current.setInputValue("launc"))
    expect(result.current.isLoading).toBe(false)
    expect(result.current.answerDue).toBe(true)
    await waitFor(() => expect(pending.has("launc")).toBe(true))
    expect(result.current.isLoading).toBe(false)
    expect(result.current.answerDue).toBe(true)
    // Its own answer is empty too: now, and only now, nothing is called that.
    act(() => pending.get("launc")!({ data: { page: [] } }))
    await waitFor(() => expect(result.current.answerDue).toBe(false))
    expect(result.current.isLoading).toBe(false)
  })

  it("waits on a text that goes on from an empty answer in a narrower scope", async () => {
    const { result, rerender } = renderHook(({ scope }: { scope: SearchScope | null }) => useSearch({ scope }), {
      wrapper,
      initialProps: { scope: "tasks" as SearchScope | null },
    })
    const tasks = "type:task laun"
    act(() => result.current.setInputValue("laun"))
    await waitFor(() => expect(pending.has(tasks)).toBe(true))
    act(() => pending.get(tasks)!({ data: { page: [] } }))
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    rerender({ scope: null })
    act(() => result.current.setInputValue("launc"))
    // No task is called that, but a doc may be: everything's answer is to come.
    expect(result.current.isLoading).toBe(true)
  })

  it("shows nothing for a query too short to send", async () => {
    const { result } = renderHook(() => useSearch({}), { wrapper })
    act(() => result.current.setInputValue("l"))
    await new Promise((r) => setTimeout(r, 10))
    expect(result.current.results).toEqual([])
    expect(result.current.isLoading).toBe(false)
  })
})

describe("a search that fails", () => {
  // QA DSA-04 (14 Oct 2026): a new query whose search failed kept the last
  // query's results, under "1 result for" the new words, and said nothing.
  it("says so, and never shows the last query's results under the new one", async () => {
    const { result } = renderHook(() => useSearch({}), { wrapper })
    act(() => result.current.setInputValue("laun"))
    await waitFor(() => expect([...pending.keys()].some((u) => u.includes("laun"))).toBe(true))
    answer("laun", "Q4 launch plan")
    await waitFor(() => expect(result.current.results).toHaveLength(1))
    expect(result.current.resultsFor).toBe("laun")

    act(() => result.current.setInputValue("roadmap"))
    await waitFor(() => expect([...failing.keys()].some((u) => u.includes("roadmap"))).toBe(true))
    // While the new answer is on its way, the last one stands, said as the last one's.
    expect(result.current.results).toHaveLength(1)
    expect(result.current.resultsFor).toBe("laun")
    const url = [...failing.keys()].find((u) => u.includes("roadmap"))!
    act(() => failing.get(url)!(500))
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.results).toEqual([])
    expect(result.current.resultsFor).toBe("")
    expect(result.current.isLoading).toBe(false)
    expect(result.current.hasMore).toBe(false)
  })
})

describe("Enter in the search field", () => {
  // QA F-15: a search from a conversation's header searches that conversation,
  // and the page says so with a chip. Enter in its field opened the whole
  // workspace's search for the same words, with the conversation dropped.
  it("keeps a search narrowed to one conversation narrowed", () => {
    const { result } = renderHook(() => useSearch({ initialQuery: "launch", within: { kind: "channel", id: "c1" } }), { wrapper })
    act(() => result.current.handleSearchSubmit())
    expect(push).toHaveBeenLastCalledWith("/app/search?query=launch&channel=c1")
  })

  it("searches everywhere when the search is everywhere", () => {
    const { result } = renderHook(() => useSearch({ initialQuery: " launch " }), { wrapper })
    act(() => result.current.handleSearchSubmit())
    expect(push).toHaveBeenLastCalledWith("/app/search?query=launch")
  })
})

describe("a search in one scope", () => {
  // linear-28: the palette's prefix scope (lib/search/scopePrefix) is the
  // search's own. Its request, the pages Show more fetches and the full
  // search all carry the scope's kinds; the results still say the words typed.
  const scoped = "type:task launch"

  it("asks for the scope's kinds with the words, and Show more stays in the scope", async () => {
    const { result } = renderHook(() => useSearch({ scope: "tasks" }), { wrapper })
    act(() => result.current.setInputValue("launch"))
    await waitFor(() => expect(pending.has(scoped)).toBe(true))
    act(() => pending.get(scoped)!({ data: { page: [{ type: "task", task: { task_id: "t1", task_name: "Launch" } }], has_more: true, next: "c2" } }))
    await waitFor(() => expect(result.current.hasMore).toBe(true))
    expect(result.current.resultsFor).toBe("launch")
    act(() => void result.current.loadMore())
    await waitFor(() => expect(pending.has(`${scoped}?after=c2`)).toBe(true))
  })

  it("is a new search when only the scope changes", async () => {
    const { rerender } = renderHook(({ scope }) => useSearch({ initialQuery: "launch", scope }), {
      wrapper,
      initialProps: { scope: null as SearchScope | null },
    })
    await waitFor(() => expect(pending.has("launch")).toBe(true))
    rerender({ scope: "tasks" })
    await waitFor(() => expect(pending.has(scoped)).toBe(true))
  })

  it("opens the full search on the scope's chip", () => {
    const { result } = renderHook(() => useSearch({ initialQuery: "launch", scope: "docs" }), { wrapper })
    act(() => result.current.handleSearchSubmit())
    expect(push).toHaveBeenLastCalledWith("/app/search?query=launch&in=docs")
  })
})
