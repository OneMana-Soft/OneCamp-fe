import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { SWRConfig } from "swr"

// fluid-13: the palette's search sends what is searched in the body of a POST
// to the one address the server reads it at (backend router.go
// `r.Post("/unifiedSearch", ...)`, controllers/GlobalSearch: GlobalSearchInfo
// {global_search_text, after, channel, dm, group}). A GET with the words in
// the address made every text a new URL, and every new URL cost the browser a
// CORS preflight before the search could leave; the one address's preflight is
// asked once and kept (MaxAge 300). Through the real useFetch, with only axios
// answered, each request is counted as it leaves.

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock("react-redux", () => ({ useDispatch: () => vi.fn(), useSelector: () => undefined }))
vi.mock("@/hooks/useSearchResultActions", () => ({ useSearchResultActions: () => ({ handleResultClick: vi.fn(), handlePreview: vi.fn() }) }))

type Sent = { method: "get" | "post"; url: string; body?: Record<string, unknown> }
const sent: Sent[] = []
// The page each search answers with, by its body's cursor.
const hit = (n: number) => ({ type: "task", task: { task_id: `t${n}`, task_name: `Launch task ${n}` } })
const answer = (body: Record<string, unknown>) =>
  body.after ? { page: [hit(20)], has_more: false } : { page: [hit(1), hit(2)], has_more: true, next: "cursor-1" }
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: {
    get: (url: string) => {
      sent.push({ method: "get", url })
      return Promise.resolve({ data: { data: { page: [] } } })
    },
    post: (url: string, body: Record<string, unknown>) => {
      sent.push({ method: "post", url, body })
      return Promise.resolve({ data: { msg: "ok", data: answer(body) } })
    },
  },
}))

const { useSearch } = await import("@/hooks/useSearch")

const wrapper = ({ children }: { children: ReactNode }) => <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>
const searches = () => sent.filter((s) => s.url.includes("unifiedSearch"))
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 150)))

afterEach(() => {
  cleanup()
  sent.length = 0
})

describe("the palette's search goes to one address", () => {
  it("sends a settled text once, as a POST of the body the server reads, and never a GET", async () => {
    const { result, rerender } = renderHook(() => useSearch(), { wrapper })
    act(() => result.current.setInputValue("launch plan"))
    await waitFor(() => expect(result.current.results).toHaveLength(2))
    // Its answer landing, and the palette drawing again, ask nothing more.
    rerender()
    await settle()
    expect(searches()).toEqual([{ method: "post", url: "/search/unifiedSearch", body: { global_search_text: "launch plan" } }])
  })

  it("sends each new text to the same address: only the body changes", async () => {
    const { result } = renderHook(() => useSearch(), { wrapper })
    act(() => result.current.setInputValue("launch"))
    await waitFor(() => expect(result.current.resultsFor).toBe("launch"))
    await settle()
    act(() => result.current.setInputValue("budget"))
    await waitFor(() => expect(result.current.resultsFor).toBe("budget"))
    await settle()
    expect(searches().map((s) => [s.method, s.url, s.body?.global_search_text])).toEqual([
      ["post", "/search/unifiedSearch", "launch"],
      ["post", "/search/unifiedSearch", "budget"],
    ])
  })

  it("keeps a scope's kinds in the words and one conversation by its kind, as the address carried them", async () => {
    const { result } = renderHook(() => useSearch({ scope: "tasks", within: { kind: "dm", id: "u2" } }), { wrapper })
    act(() => result.current.setInputValue("launch"))
    await waitFor(() => expect(result.current.results).toHaveLength(2))
    expect(searches().map((s) => s.body)).toEqual([{ global_search_text: "type:task launch", dm: "u2" }])
  })

  it("asks Show more's page with the cursor as after, the same words and the same conversation", async () => {
    const { result } = renderHook(() => useSearch({ within: { kind: "channel", id: "c1" } }), { wrapper })
    act(() => result.current.setInputValue("launch"))
    await waitFor(() => expect(result.current.hasMore).toBe(true))
    await act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.results).toHaveLength(3))
    expect(searches()).toEqual([
      { method: "post", url: "/search/unifiedSearch", body: { global_search_text: "launch", channel: "c1" } },
      { method: "post", url: "/search/unifiedSearch", body: { global_search_text: "launch", after: "cursor-1", channel: "c1" } },
    ])
  })
})
