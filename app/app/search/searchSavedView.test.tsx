import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, waitFor } from "@testing-library/react"

// A saved search opened (asana-13): /app/search?view=<id> asks the server to
// run it as the reader, puts its text as the reader reads it in the field,
// and searches with the saved search while the field says its text. One gone
// or not theirs is said so, the same for both.

let address = "view=v1"
vi.mock("react-redux", async (orig) => ({ ...(await orig<typeof import("react-redux")>()), useSelector: (pick: (s: unknown) => unknown) => pick({ users: { userSidebar: {} } }) }))
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(address),
  useRouter: () => ({ replace: vi.fn(), back: vi.fn(), push: vi.fn() }),
}))
const fetched = vi.fn()
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => {
    fetched(url)
    return { data: undefined }
  },
  useFetchOnlyOnce: () => ({ data: undefined }),
}))
vi.mock("@/hooks/useClientConfig", async (orig) => ({ ...(await orig<typeof import("@/hooks/useClientConfig")>()), useAIAvailable: () => false }))
vi.mock("@/hooks/useBotKinds", () => ({ useBotKindMap: () => undefined }))
vi.mock("@/components/ai/SearchAnswer", () => ({ default: () => null }))
vi.mock("@/components/whoKnows/WhoKnowsStrip", () => ({ WhoKnowsStrip: () => null }))
vi.mock("@/components/ai/ConnectorSearchResults", () => ({ default: () => null }))
// The chunk opens the saved search (components/search/savedSearches.test.tsx): here it hands the page a text, or "" for one gone.
let opens = "status:done in:(hidden)"
const opened = vi.fn()
vi.mock("@/components/search/savedSearches", async () => {
  const { useEffect } = await import("react")
  return {
    SavedSearchList: () => null,
    SavedSearchTools: ({ viewId, onOpened }: { viewId: string; onOpened: (id: string, text: string) => void }) => {
      useEffect(() => {
        if (!viewId) return
        opened(viewId)
        onOpened(viewId, opens)
      }, [viewId, onOpened])
      return null
    },
  }
})

let typed = ""
const setInputValue = vi.fn((v: string) => {
  typed = v
})
const searched = vi.fn()
vi.mock("@/hooks/useQuerySearch", () => ({
  useQuerySearchField: () => ({ inputValue: typed, setInputValue, handleResultClick: vi.fn(), handlePreview: vi.fn(), handleSearchSubmit: vi.fn() }),
  useQuerySearchAnswer: (_text: string, props: unknown) => {
    searched(props)
    return {
      sentValue: "",
      results: [],
      resultsFor: "",
      scope: "all",
      setScope: vi.fn(),
      sort: "best",
      setSort: vi.fn(),
      counts: { all: 0 },
      total: 0,
      notes: [],
      isLoading: false,
      isRefreshing: false,
      isError: false,
      isRetrying: false,
      retry: vi.fn(),
      hasMore: false,
      loadMore: vi.fn(),
      isLoadingMore: false,
    }
  },
}))

const { default: SearchPage } = await import("@/app/app/search/page")

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  typed = ""
  address = "view=v1"
  opens = "status:done in:(hidden)"
})

describe("a saved search opened", () => {
  it("puts its text in the field and runs it as the saved search, and asks for the list as the page opens", async () => {
    render(<SearchPage />)
    expect(fetched).toHaveBeenCalledWith("/task/views?scope=search")
    // While its text comes, the blank page doesn't show.
    expect(document.querySelector('[data-search-empty="blank"]')).toBeNull()
    await waitFor(() => expect(opened).toHaveBeenCalledWith("v1"))
    await waitFor(() => expect(setInputValue).toHaveBeenCalledWith("status:done in:(hidden)"))
    await waitFor(() => expect(searched).toHaveBeenLastCalledWith(expect.objectContaining({ view: { id: "v1", text: "status:done in:(hidden)" } })))
  })

  it("searches nothing for one gone or not the reader's, and stops waiting for it", async () => {
    opens = ""
    render(<SearchPage />)
    await waitFor(() => expect(document.querySelector('[data-search-empty="blank"]')).toBeTruthy())
    expect(setInputValue).not.toHaveBeenCalled()
  })

  it("asks for nothing without a view", () => {
    address = "query=launch"
    render(<SearchPage />)
    expect(opened).not.toHaveBeenCalled()
  })
})
