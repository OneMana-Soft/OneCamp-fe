import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render } from "@testing-library/react"
import { Profiler, useState } from "react"
import { SWRConfig } from "swr"
import { CanceledError } from "axios"

// fluid-13, MAIN's option-1 ruling (CR 4493, part c): an answer that lands
// while the keys are still coming draws with the next key, not in a commit of
// its own. "launch email" typed key by key at the harness's pace (the palette
// 90 ms a key, the page 120), with answers slower than the keys, drew the box
// 17 times: the mount, one a key, the rest's send, and each of the 3 answers.
// At the harness's round trip (150 ms) the two that landed mid-typing
// answered a text already typed past, and the next key drew them anyway. Now
// 15: the box draws an answer at once only when it answers the text in the
// field, so nothing waits on a key that may not come; the next key (or the
// rest's wake, armed while the typed text is ahead of the sent one) draws the
// others, with their hits. Through the real hooks and SWR, with only axios answered (the
// harness of hooks/searchWhileTypingAborts.test).
// The search page has since stopped drawing such an answer at all (MAIN, 5
// Dec): the next key keeps the rows on show (SURFACES).

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/app/search",
  useSearchParams: () => new URLSearchParams(""),
}))
vi.mock("react-redux", () => ({ useDispatch: () => vi.fn(), useSelector: () => undefined }))
vi.mock("@/hooks/useSearchResultActions", () => ({ useSearchResultActions: () => ({ handleResultClick: vi.fn(), handlePreview: vi.fn() }) }))

type Body = { global_search_text?: string; q?: string }
type Config = { url?: string; data?: Body; signal?: AbortSignal }
type Asked = { text: string; at: number; signal?: AbortSignal; answeredAt?: number; abortedAt?: number }
const asked: Asked[] = []
let rtt = 150
const NAMES = ["launch email (1)", "launch email (2)", "launch party", "lauren's notes"]
const task = (name: string) => ({ type: "task", task: { task_id: name, task_uuid: name, task_name: name } })

// The server: an answer a round trip after the search left, or, if its signal
// is aborted first, the CanceledError axios rejects with.
function ask(body: Body | undefined, config?: Config) {
  const text = String(body?.global_search_text ?? body?.q ?? "")
  const a: Asked = { text, at: performance.now(), signal: config?.signal }
  asked.push(a)
  const page = NAMES.filter((n) => n.includes(text.toLowerCase())).map(task)
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      a.answeredAt = performance.now()
      resolve({ data: { msg: "ok", data: { page, has_more: false, totals: { task: page.length }, total: page.length, notes: [], query: { runs: true, text, issues: [] } } } })
    }, rtt)
    config?.signal?.addEventListener("abort", () => {
      if (a.answeredAt !== undefined) return
      clearTimeout(t)
      a.abortedAt = performance.now()
      reject(new CanceledError())
    })
  })
}
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: {
    get: (_url: string, config?: Config) => ask(undefined, config),
    post: (_url: string, body: Body, config?: Config) => ask(body, config),
    request: (config: Config) => ask(config.data, config),
  },
}))

const { useSearchAnswer } = await import("@/hooks/useSearch")
const { useQuerySearchAnswer } = await import("@/hooks/useQuerySearch")

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  asked.length = 0
})

// A millisecond an act, so each timer's render (and each answer's) happens at its own time.
const tick = async (ms: number) => {
  for (let t = 0; t < ms; t++) await act(async () => void (await vi.advanceTimersByTimeAsync(1)))
}

const SURFACES = {
  palette: { gap: 90, use: (input: string) => useSearchAnswer(input), drawsTypedPast: true },
  // The page draws no answer for a text typed past (MAIN, 5 Dec): it keeps
  // the rows on show until the settled text's (app/app/search/searchTypingCommits.test).
  page: { gap: 120, use: (input: string) => useQuerySearchAnswer(input), drawsTypedPast: false },
} as const

async function typeLaunchEmail(surface: keyof typeof SURFACES, roundTrip: number) {
  rtt = roundTrip
  const { gap, use } = SURFACES[surface]
  const out: { type?: (v: string) => void; hits: number; for: string } = { hits: 0, for: "" }
  const commits: { at: number; hits: number; for: string }[] = []
  function Box() {
    const [input, setInput] = useState("")
    out.type = setInput
    const answer = use(input)
    out.hits = answer.results.length
    out.for = answer.resultsFor
    return null
  }
  const t0 = performance.now()
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <Profiler id="box" onRender={() => commits.push({ at: Math.round(performance.now() - t0), hits: out.hits, for: out.for })}>
        <Box />
      </Profiler>
    </SWRConfig>,
  )
  const word = "launch email"
  const keys: number[] = []
  for (let i = 1; i <= word.length; i++) {
    keys.push(Math.round(performance.now() - t0))
    await act(async () => out.type!(word.slice(0, i)))
    await tick(gap)
  }
  await tick(roundTrip + 1500)
  const answers = asked.filter((a) => a.answeredAt !== undefined).map((a) => ({ text: a.text, at: Math.round(a.answeredAt! - t0) }))
  cleanup()
  asked.length = 0
  return { commits, keys, answers, hits: out.hits }
}

describe("an answer that lands while keys are still coming draws with the next key (fluid-13, CR 4493)", () => {
  for (const surface of ["palette", "page"] as const) {
    it(`the ${surface}: "launch email" key by key draws an answer for a text typed past ${SURFACES[surface].drawsTypedPast ? "with the next key" : "never (MAIN, 5 Dec)"}, and one for the text typed at once`, async () => {
      const word = "launch email"
      for (const roundTrip of [100, 150]) {
        const r = await typeLaunchEmail(surface, roundTrip)
        const line = `${surface} at RTT ${roundTrip}: commits ${r.commits.map((c) => `${c.at}:${c.hits}`).join(" ")}; answers ${r.answers.map((a) => `${a.text}@${a.at}`).join(" ")}`
        // The text in the field when the answer landed.
        const typedAt = (at: number) => word.slice(0, r.keys.filter((k) => k <= at).length).trim()
        const landed = r.answers.filter((a) => !r.keys.includes(a.at))
        const typedPast = landed.filter((a) => typedAt(a.at) !== a.text)
        expect(typedPast.length, `${line}: no answer landed after its text was typed past`).toBeGreaterThan(0)
        for (const a of typedPast) {
          // No commit of its own…
          expect(r.commits.filter((c) => c.at === a.at), `${line}: "${a.text}" drew at ${a.at}, under "${typedAt(a.at)}"`).toEqual([])
          const next = r.commits.find((c) => c.at > a.at)
          if (SURFACES[surface].drawsTypedPast) {
            // …and the next key's commit shows its hits.
            expect(next?.hits, `${line}: the commit after "${a.text}" drew no hits`).toBeGreaterThan(0)
          } else {
            // …and the next key's commit keeps the hits on show: they answer an earlier text, or none.
            expect(next?.for, `${line}: the commit after "${a.text}" drew its hits`).not.toBe(a.text)
          }
        }
        // An answer for the text in the field draws as it lands: no wait.
        for (const a of landed.filter((x) => typedAt(x.at) === x.text)) {
          expect(r.commits.some((c) => c.at === a.at && c.hits > 0), `${line}: "${a.text}" waited`).toBe(true)
        }
        // At the harness's round trip: the mount, one a key, the rest's send and the last answer (17 before).
        if (roundTrip === 150) expect(r.commits.length, line).toBeLessThanOrEqual(15)
        // The text typed is answered, and its own answer drawn.
        expect(r.answers.at(-1)?.text, line).toBe("launch email")
        expect(r.hits, line).toBe(2)
      }
    })
  }
})
