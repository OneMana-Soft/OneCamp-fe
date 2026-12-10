import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { SWRConfig } from "swr"
import type { QuerySearchAnswer } from "@/lib/search/queryApi"

// fluid-13 (MAIN, CR 4493): Who knows asks once per settled text. It waited
// 400 ms (WHO_KNOWS_SETTLE_MS) on the text the search sent, and while typing
// the search sends a text at once, one as it grows and one when the keys rest,
// more than 400 ms apart: "launch email" typed at the harness's phone pace
// (120 ms a key) asked Who knows for "la", "launch" and "launch email". Timed
// from the typed text's pause, it asks once, for the text typed.

const store = vi.hoisted(() => ({ users: { userSidebar: {} } }))
vi.mock("react-redux", async (orig) => ({ ...(await orig<typeof import("react-redux")>()), useSelector: (pick: (s: unknown) => unknown) => pick(store), useDispatch: () => vi.fn() }))
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), back: vi.fn(), push: vi.fn() }),
  usePathname: () => "/app/search",
}))
const self = { data: { data: { user_uuid: "me" } } }
vi.mock("@/hooks/useFetch", () => ({ useFetchOnlyOnce: () => self, useFetch: () => ({ data: undefined }) }))
vi.mock("@/hooks/useClientConfig", async (orig) => ({ ...(await orig<typeof import("@/hooks/useClientConfig")>()), useAIAvailable: () => true }))
vi.mock("@/hooks/useBotKinds", () => ({ useBotKindMap: () => undefined }))
vi.mock("@/components/ai/SearchAnswer", () => ({ default: () => null }))
const strip = vi.hoisted(() => ({ words: [] as string[] }))
// Each text the strip is drawn for is a Who knows request (its own SWR key).
vi.mock("@/components/whoKnows/WhoKnowsStrip", () => ({ WhoKnowsStrip: ({ words }: { words: string }) => (strip.words.at(-1) === words ? null : void strip.words.push(words), null) }))
vi.mock("@/components/ai/ConnectorSearchResults", () => ({ default: () => null }))
const asked = vi.fn()
vi.mock("@/lib/search/queryApi", async (orig) => ({
  ...(await orig<typeof import("@/lib/search/queryApi")>()),
  querySearch: (req: unknown) => asked(req),
}))

const { default: SearchPage } = await import("@/app/app/search/page")

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  asked.mockReset()
  strip.words.length = 0
})

// A millisecond an act, so each timer's render (and each answer's) happens at its own time.
const tick = async (ms: number) => {
  for (let t = 0; t < ms; t++) await act(async () => void (await vi.advanceTimersByTimeAsync(1)))
}

describe("Who knows on the search page while typing (fluid-13)", () => {
  it('asks once for "launch email" typed at 120 ms a key, the searches answering in 100 ms', async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] })
    const answerFor = (q: string): QuerySearchAnswer => ({ page: [], totals: {}, total: 0, has_more: false, notes: [], query: { runs: true, text: q, issues: [] } }) as unknown as QuerySearchAnswer
    asked.mockImplementation((req: { q: string }) => new Promise((done) => setTimeout(() => done(answerFor(req.q)), 100)))
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <SearchPage />
      </SWRConfig>,
    )
    await tick(200)
    const input = () => document.querySelector("input[name=query]") as HTMLInputElement
    const text = "launch email"
    for (let i = 1; i <= text.length; i++) {
      await act(async () => void fireEvent.change(input(), { target: { value: text.slice(0, i) } }))
      await tick(120)
    }
    await tick(1500)
    const sent = asked.mock.calls.map(([req]) => (req as { q: string }).q)
    // More than one search left while typing, so a strip timed by them would ask more than once.
    expect(sent.length, `searches ${JSON.stringify(sent)}`).toBeGreaterThan(1)
    expect(strip.words, `searches ${JSON.stringify(sent)}`).toEqual(["launch email"])
  })
})
