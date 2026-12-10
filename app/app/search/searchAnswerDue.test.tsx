import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SWRConfig } from "swr"

// The search page on its real search (hooks/useQuerySearch), with the
// server's answers held until the test lands them. CODE-REVIEWER-651 F1: after
// an empty answer, a longer text can still find something (a message's words
// match whole and fuzzily; OR; filters typed in the text), so the page never
// says "Nothing matches" while that text's own answer is on its way.

const store = vi.hoisted(() => ({ users: { userSidebar: {} } }))
vi.mock("react-redux", async (orig) => ({ ...(await orig<typeof import("react-redux")>()), useSelector: (pick: (s: unknown) => unknown) => pick(store), useDispatch: () => vi.fn() }))
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), back: vi.fn(), push: vi.fn() }),
}))
vi.mock("@/hooks/useFetch", () => ({ useFetchOnlyOnce: () => ({ data: undefined }), useFetch: () => ({ data: undefined }) }))
vi.mock("@/hooks/useClientConfig", async (orig) => ({ ...(await orig<typeof import("@/hooks/useClientConfig")>()), useAIAvailable: () => true }))
vi.mock("@/hooks/useBotKinds", () => ({ useBotKindMap: () => undefined }))
vi.mock("@/components/ai/SearchAnswer", () => ({ default: () => null }))
vi.mock("@/components/whoKnows/WhoKnowsStrip", () => ({ WhoKnowsStrip: () => null }))
vi.mock("@/components/ai/ConnectorSearchResults", () => ({ default: () => null }))
const asked = vi.fn()
vi.mock("@/lib/search/queryApi", async (orig) => ({
  ...(await orig<typeof import("@/lib/search/queryApi")>()),
  querySearch: (req: unknown) => asked(req),
}))

const { default: SearchPage } = await import("@/app/app/search/page")
const { answerDueLine } = await import("@/lib/search/narrow")

afterEach(() => {
  cleanup()
  asked.mockReset()
})

/** Each text's answer waits until the test lands it. */
const holdAnswers = () => {
  const waiting = new Map<string, (a: unknown) => void>()
  asked.mockImplementation((req: { q: string }) => new Promise((done) => waiting.set(req.q, done)))
  return (q: string) =>
    act(async () => {
      waiting.get(q)!({ page: [], totals: {}, total: 0, has_more: false, notes: [], query: { runs: true, text: q, issues: [] } })
      waiting.delete(q)
    })
}
const askedFor = (q: string) => asked.mock.calls.filter(([req]) => (req as { q: string }).q === q).length
const heading = () => document.querySelector("[data-search-empty=none] h2")?.textContent

describe("the search page after an empty answer", () => {
  it("looks for a text that goes on from it, and says nothing matches only once that text's own answer is in", async () => {
    const land = holdAnswers()
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <SearchPage />
      </SWRConfig>,
    )
    const box = document.querySelector("input[name=query]") as HTMLInputElement
    act(() => {
      fireEvent.change(box, { target: { value: "lau" } })
    })
    await waitFor(() => expect(askedFor("lau")).toBe(1))
    await land("lau")
    await waitFor(() => expect(heading()).toBe("Nothing matches “lau”"))
    // On the key, and once its search has left: nothing is waited on (no
    // skeleton), and nothing is said not to match.
    act(() => {
      fireEvent.change(box, { target: { value: "launch" } })
    })
    expect(screen.queryByText(/Nothing matches/)).toBeNull()
    expect(heading()).toBe(answerDueLine("launch"))
    await waitFor(() => expect(askedFor("launch")).toBe(1))
    expect(screen.queryByText(/Nothing matches/)).toBeNull()
    expect(heading()).toBe(answerDueLine("launch"))
    expect(screen.queryByText("Check the spelling, or try fewer words.")).toBeNull()
    expect(screen.queryByRole("status", { name: "Searching across all records" })).toBeNull()
    await land("launch")
    await waitFor(() => expect(heading()).toBe("Nothing matches “launch”"))
    expect(screen.getByText("Check the spelling, or try fewer words.")).toBeTruthy()
  })
})
