import { renders } from "@/lib/testing/reactRenders"
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { SWRConfig } from "swr"
import type { QuerySearchAnswer } from "@/lib/search/queryApi"
import type { SearchResult } from "@/services/searchService"

// fluid-13's render budget for the search page, counted as the harness counts
// them (scripts/fluidity/lib.mjs: a component that did work in a commit), as
// components/ui/commandPaletteRenders.test.tsx holds the palette to. Typing
// "launch email" at 4x drew 3,671 components in 99 commits (base 1,632): every
// key redrew the page's chrome (the back button, the filter chips' triggers,
// the lazy parts) and every answer that landed redrew the whole page again. A
// key draws the field and what its text changed; an answer draws what it
// answered: the hit rows, their count and chips.
const KEY_BUDGET = 60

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
vi.mock("@/components/whoKnows/WhoKnowsStrip", () => ({ WhoKnowsStrip: () => null }))
vi.mock("@/components/ai/ConnectorSearchResults", () => ({ default: () => null }))
const asked = vi.fn()
vi.mock("@/lib/search/queryApi", async (orig) => ({
  ...(await orig<typeof import("@/lib/search/queryApi")>()),
  querySearch: (req: unknown) => asked(req),
}))

import { SEND_PAUSE_MS } from "@/hooks/useTypedQuery"
const { default: SearchPage } = await import("@/app/app/search/page")

afterEach(() => {
  cleanup()
  asked.mockReset()
})

const NAMES = ["Launch email", "Launch email copy", "Launch email list", "Launch party", "Launch review", "Launch plan"]
const task = (i: number) => ({ type: "task", task: { task_id: `t${i}`, task_name: NAMES[i], task_status: "todo", task_project_id: "p1", task_project_name: "Q4 launch" } }) as unknown as SearchResult
// The server's answer to a text: the tasks whose names hold it, a page of its own.
const answerFor = (q: string): QuerySearchAnswer => {
  const page = NAMES.flatMap((n, i) => (n.toLowerCase().includes(q.toLowerCase()) ? [task(i)] : []))
  return { page, totals: { task: page.length }, total: page.length, has_more: false, notes: [], query: { runs: true, text: q, issues: [] } }
}

// Types "launch email" a key every 150 ms, the keys resting on each one
// (SEND_PAUSE_MS, so every key sends), each answer landing before the next key.
async function typeAndLand() {
  const waiting = new Map<string, (a: QuerySearchAnswer) => void>()
  asked.mockImplementation((req: { q: string }) => new Promise((done) => waiting.set(req.q, done)))
  let now = 1_000
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now)
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <SearchPage />
    </SWRConfig>,
  )
  // The page as a visit finds it: its filter chips' code in.
  await waitFor(() => expect(document.querySelector("[data-query-filter=from]")).toBeTruthy())
  const input = document.querySelector("input[name=query]") as HTMLInputElement
  const text = "launch email"
  const keys: number[] = []
  const landings: { all: number; host: number; top: string }[] = []
  const top = process.env.PAGE_RENDERS_TOP ? 40 : 0
  for (let i = 1; i <= text.length; i++) {
    now += 150
    renders.reset()
    act(() => {
      fireEvent.change(input, { target: { value: text.slice(0, i) } })
    })
    keys.push(renders.count)
    if (top) console.log(`key ${i} ${renders.count}: ${renders.top(top)}`)
    if (i < 2) continue
    // The keys rest: the text typed so far leaves (hooks/useTypedQuery).
    now += SEND_PAUSE_MS
    await act(() => new Promise<void>((done) => setTimeout(done, SEND_PAUSE_MS + 20)))
    // A text is sent as its words: "launch " is "launch", sent already.
    const words = text.slice(0, i).trim()
    if (words !== text.slice(0, i - 1).trim()) expect(waiting.has(words), `"${words}" was not sent on its key`).toBe(true)
    renders.reset()
    await act(async () => {
      for (const [q, done] of waiting) done(answerFor(q))
      waiting.clear()
    })
    landings.push({ all: renders.count, host: renders.of("SearchPage"), top: renders.top(8) })
    if (top) console.log(`landing ${i} ${renders.count}: ${renders.top(top)}`)
  }
  clock.mockRestore()
  // The last answer is on the page.
  expect(document.querySelectorAll("[data-search-results] [data-search-result]").length).toBe(3)
  return { keys, landings }
}

describe("the search page's renders while typing (fluid-13)", () => {
  // The first key trades the page's blank state for the typed one.
  it("a key draws the field and what its text changed, not the page around them", async () => {
    const { keys } = await typeAndLand()
    const line = `renders per key: ${keys.join(" ")}`
    expect(Math.max(...keys.slice(1)), line).toBeLessThanOrEqual(KEY_BUDGET)
    expect(keys.reduce((a, b) => a + b, 0) / keys.length, line).toBeLessThanOrEqual(KEY_BUDGET)
  })

  it("an answer that lands draws what it answered, not the page", async () => {
    const { landings } = await typeAndLand()
    for (const l of landings) expect(l.host, `a landing redrew the page: ${l.all} (${l.top})`).toBe(0)
  })
})
