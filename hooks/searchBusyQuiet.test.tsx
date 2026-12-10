import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { SWRConfig } from "swr"

// fluid-13: a search box that sends while it's typed in can meet the search
// page's per-member limit (POST /query/search, 300 a minute: backend
// controllers/SearchQuery/searchController.go:24, 429 + Retry-After at :114).
// That answer is the box's to wait out (hooks/useTypedQuery), so it says
// nothing: no toast, no error state. Any other failure says what it says today.
// Through the real useFetch (the palette) and the real queryApi (the page),
// with only axios answered.

const toasts: unknown[] = []
vi.mock("@/hooks/use-toast", () => ({
  toast: (t: unknown) => {
    toasts.push(t)
    return { id: String(toasts.length), dismiss: () => undefined, update: () => undefined }
  },
  useToast: () => ({ toast: () => undefined, dismiss: () => undefined, toasts: [] }),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock("react-redux", () => ({ useDispatch: () => vi.fn(), useSelector: () => undefined }))
vi.mock("@/hooks/useSearchResultActions", () => ({ useSearchResultActions: () => ({ handleResultClick: vi.fn(), handlePreview: vi.fn() }) }))

// How the server answers a search: the status it fails with.
let status = 429
const failWith = (config: unknown) =>
  Promise.reject(Object.assign(new Error(`Request failed with status code ${status}`), { config, response: { status, headers: { "retry-after": "1" }, data: { msg: "Too many searches in a minute." } } }))
const searches: string[] = []
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: {
    get: (url: string, config: unknown) => {
      if (!url.includes("unifiedSearch")) return Promise.resolve({ data: { data: { user_uuid: "me" } } })
      searches.push(url)
      return failWith(config)
    },
    post: (url: string, _body: unknown, config: unknown) => {
      searches.push(url)
      return failWith(config)
    },
  },
}))

const { useSearch } = await import("@/hooks/useSearch")
const { useQuerySearch } = await import("@/hooks/useQuerySearch")
const { READ_FAILURE_BEAT_MS } = await import("@/lib/http/loadFailure")

const wrapper = ({ children }: { children: ReactNode }) => <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
// Past the beat a read's toast waits for.
const pastTheBeat = () => act(() => new Promise<void>((done) => setTimeout(done, READ_FAILURE_BEAT_MS + 200)))

afterEach(() => {
  cleanup()
  toasts.length = 0
  searches.length = 0
  status = 429
})

describe("a busy server (429) while searching says nothing", () => {
  it("the palette: no toast and no error state, and a failure that isn't a 429 still says so", async () => {
    const { result } = renderHook(() => useSearch({}), { wrapper })
    act(() => result.current.setInputValue("launch"))
    await waitFor(() => expect(searches).toHaveLength(1))
    await pastTheBeat()
    expect(toasts).toEqual([])
    expect(result.current.isError).toBe(false)
    cleanup()
    status = 500
    const other = renderHook(() => useSearch({}), { wrapper })
    act(() => other.result.current.setInputValue("press kit"))
    await waitFor(() => expect(other.result.current.isError).toBeTruthy())
    await pastTheBeat()
    expect(toasts).toHaveLength(1)
  })

  it("the search page: no toast and no error state, and a failure that isn't a 429 still shows its error state", async () => {
    const { result } = renderHook(() => useQuerySearch({ initialQuery: "" }), { wrapper })
    act(() => result.current.setInputValue("launch"))
    await waitFor(() => expect(searches).toHaveLength(1))
    await pastTheBeat()
    expect(toasts).toEqual([])
    expect(result.current.isError).toBe(false)
    cleanup()
    status = 500
    const other = renderHook(() => useQuerySearch({ initialQuery: "" }), { wrapper })
    act(() => other.result.current.setInputValue("press kit"))
    await waitFor(() => expect(other.result.current.isError).toBe(true))
  })
})
