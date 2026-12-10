import { renders } from "@/lib/testing/reactRenders"
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { Profiler } from "react"
import { SWRConfig } from "swr"
import { CanceledError } from "axios"
import type { QuerySearchAnswer } from "@/lib/search/queryApi"
import type { SearchResult } from "@/services/searchService"

// fluid-13, MAIN's ruling (5 Dec, option 1): the search page draws no answer
// for a text the keys have gone past. It keeps the rows on show, narrowed to
// what is typed where they still match, until the settled text's answer
// lands; the searches and their aborts are as they were.
//
// The phone arm types "launch email" into /app/search at 120 ms a key and
// sends 3 texts ("la" at once, "launch" when the keys rest on its space,
// "launch email"): at 4x it took 72 commits against a budget of 51, LIVE 48
// with one text sent (FLUIDITY-66-B96). Each of the two answers drawn while
// the keys came cost ~12 commits there: a new result set and what it sets
// off. 51 leaves LIVE's 48 three commits for those two texts, 1.5 each, an
// eighth of a drawn answer. Here, at 4da6329cb, the run took 38 commits: 2 a
// key, 1 for the rest's send, 3 for the settled answer and 3 for Who knows'
// settle (31), and 7 for the two answers drawn while the keys came: "la" 4
// (drawn at key 4, its rows redrawn by the rest's send, narrowed at key 8 in
// two) and "launch" 3 (drawn at key 9 in two, narrowed at key 12). Their
// share, an eighth of each, is under a whole commit (0.5 and 0.4), so the
// bound is 38 - 7.
const COMMIT_BOUND = 31
// LIVE's search page waited this long after the last key to send the text and mount Who knows (debounceMs 150).
const LIVE_REST_MS = 150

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

type Asked = { q: string; at: number; answeredAt?: number; abortedAt?: number }
const asked: Asked[] = []
const RTT = 150
// The round trip a run's server takes (typeLaunchEmail sets it).
let answerMs = RTT
// In the order the server ranks them, so a narrowing shows: "la" shows the first three.
const NAMES = ["Launch party", "Launch review", "Launch plan", "Launch email", "Launch email copy", "Launch email list", "Launch email recap"]
const task = (i: number) => ({ type: "task", task: { task_id: `t${i}`, task_name: NAMES[i], task_status: "todo", task_project_id: "p1", task_project_name: "Q4 launch" } }) as unknown as SearchResult
// The server: the tasks whose names hold the text, a round trip after the
// search left, or the CanceledError axios rejects with if the box aborts it
// first. Only "launch" finds the recap (one "la"'s page didn't reach): a
// hit that holds the words typed after it, which no narrowing of an earlier
// answer can have.
function ask(req: { q: string }, signal?: AbortSignal): Promise<QuerySearchAnswer> {
  const a: Asked = { q: req.q, at: performance.now() }
  asked.push(a)
  const page = NAMES.flatMap((n, i) => (i < 6 && n.toLowerCase().includes(req.q.toLowerCase()) ? [task(i)] : []))
  if (req.q === "launch") page.unshift(task(6))
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      a.answeredAt = performance.now()
      resolve({ page, totals: { task: page.length }, total: page.length, has_more: false, notes: [], query: { runs: true, text: req.q, issues: [] } })
    }, answerMs)
    signal?.addEventListener("abort", () => {
      if (a.answeredAt !== undefined) return
      clearTimeout(t)
      a.abortedAt = performance.now()
      reject(new CanceledError())
    })
  })
}
vi.mock("@/lib/search/queryApi", async (orig) => ({
  ...(await orig<typeof import("@/lib/search/queryApi")>()),
  querySearch: (req: { q: string }, signal?: AbortSignal) => ask(req, signal),
}))

const { default: SearchPage } = await import("@/app/app/search/page")

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  asked.length = 0
})

// A millisecond an act, so each timer's render (and each answer's) happens at its own time.
const tick = async (ms: number) => {
  for (let t = 0; t < ms; t++) await act(async () => void (await vi.advanceTimersByTimeAsync(1)))
}
const rowsOnScreen = () => [...document.querySelectorAll("[data-search-results] [data-search-result]")].map((r) => r.textContent ?? "")
const skeletonOn = () => !!document.querySelector('[role=status][aria-label="Searching across all records"]')
const frameTitle = () => document.querySelector("[data-who-knows-strip] h2")?.textContent ?? ""

// "launch email" typed into the search page as the harness types it
// (scripts/fluidity/surfaces/shell.mjs: 120 ms a key), resting `rest` ms
// after "la" when asked to, its server answering in `rtt`, then the harness's settle. Each commit is kept
// with its time from the first key and the rows on screen, and whether the
// results' skeleton and Who knows' frame (its heading) were on screen.
async function typeLaunchEmail(rest = 0, rtt = RTT) {
  answerMs = rtt
  const commits: { at: number; rows: string[]; skeleton: boolean; frame: string }[] = []
  let t0 = 0
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <Profiler id="page" onRender={() => commits.push({ at: Math.round(performance.now() - t0), rows: rowsOnScreen(), skeleton: skeletonOn(), frame: frameTitle() })}>
        <SearchPage />
      </Profiler>
    </SWRConfig>,
  )
  // The page as a visit finds it: its filter chips' code in.
  await waitFor(() => expect(document.querySelector("[data-query-filter=from]")).toBeTruthy())
  await import("@/components/whoKnows/WhoKnowsStrip")
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] })
  const input = document.querySelector("input[name=query]") as HTMLInputElement
  const word = "launch email"
  const keys: number[] = []
  commits.length = 0
  renders.reset()
  t0 = performance.now()
  for (let i = 1; i <= word.length; i++) {
    keys.push(Math.round(performance.now() - t0))
    await act(async () => void fireEvent.change(input, { target: { value: word.slice(0, i) } }))
    await tick(120 + (i === 2 ? rest : 0))
  }
  await tick(RTT + 800)
  const answers = asked.filter((a) => a.answeredAt !== undefined).map((a) => ({ q: a.q, at: Math.round(a.answeredAt! - t0) }))
  // The text in the field at a time.
  const typedAt = (at: number) => word.slice(0, keys.filter((k) => k <= at).length).trim()
  const line =
    `commits ${renders.commits}: ${commits.map((c) => `${c.at}:${c.rows.length}`).join(" ")}; keys ${keys.join(" ")}; ` +
    `answers ${answers.map((a) => `${a.q}@${a.at}`).join(" ")}; aborted ${asked.filter((a) => a.abortedAt !== undefined).length}`
  return { total: renders.commits, commits, keys, answers, settled: answers.at(-1)!, typedAt, line, rows: rowsOnScreen() }
}

describe("the search page draws no answer for a text typed past (fluid-13, MAIN 5 Dec)", () => {
  it(`"launch email" typed into an empty page: no rows until the settled text's answer, in at most ${COMMIT_BOUND} commits`, async () => {
    const r = await typeLaunchEmail()
    console.info(r.line)
    // The searches are as they were: the first text at once, the one the keys rested on, the settled one.
    expect(r.answers.map((a) => a.q), r.line).toEqual(["la", "launch", "launch email"])
    expect(r.settled.q, r.line).toBe("launch email")
    // "la" and "launch" landed under later keys, and drew nothing: the page waited for the settled text's answer.
    const early = r.commits.filter((c) => c.at < r.settled.at && c.rows.length > 0)
    expect(early.map((c) => `${c.at}:${c.rows.length}`), r.line).toEqual([])
    expect(r.rows.length, r.line).toBe(3)
    expect(r.total, r.line).toBeLessThanOrEqual(COMMIT_BOUND)
  })

  it("keeps the rows on show, narrowed to what is typed, while an answer for a text typed past lands", async () => {
    // The keys rest on "la" until its answer is drawn, then go on.
    const r = await typeLaunchEmail(400)
    const la = r.answers.find((a) => a.q === "la")!
    expect(r.typedAt(la.at), r.line).toBe("la")
    expect(r.settled.q, r.line).toBe("launch email")
    // "launch"'s answer landed while "launch e…" was typed.
    const past = r.answers.find((a) => a.q === "launch")
    expect(past && r.typedAt(past.at) !== "launch" && past.at < r.settled.at, r.line).toBe(true)
    const shown = r.commits.filter((c) => c.at >= la.at && c.at < r.settled.at)
    // Its rows never showed (the recap is only in its answer)…
    expect(shown.filter((c) => c.rows.some((t) => t.includes("Launch email recap"))).map((c) => c.at), r.line).toEqual([])
    // …and the rows on show stayed: "la"'s, never blanked, narrowed to the words as they were typed.
    expect(shown.filter((c) => c.rows.length === 0).map((c) => c.at), r.line).toEqual([])
    expect(shown[0].rows.map((t) => t.match(/Launch (party|review|plan)/)?.[0]), r.line).toEqual(["Launch party", "Launch review", "Launch plan"])
    expect(shown.at(-1)!.rows.map((t) => t.match(/Launch email( copy| list| recap)?/)?.[0]), r.line).toEqual(["Launch email", "Launch email copy", "Launch email list"])
    expect(r.rows.length, r.line).toBe(3)
  })

  // MAIN's final ruling (5 Dec, B99): the results' skeleton and Who knows'
  // frame come in at LIVE's moments, read on a git archive of LIVE 92286da69
  // with this harness (logs/fluidity-16/b99/probe-live.log): the skeleton
  // from the second key, when two letters are typed ahead of the search
  // (here too, unchanged), and the frame when the keys rest, 150 ms after the
  // last (LIVE mounted it with the text its search sent, debounced 150 ms),
  // headed with the settled words alone. Here it came in at the second key
  // and its heading changed with every key after.
  it("draws the skeleton and Who knows' frame at LIVE's moments: the skeleton from the second key, the frame when the keys rest", async () => {
    const r = await typeLaunchEmail()
    const restAt = r.keys.at(-1)! + LIVE_REST_MS
    expect(r.commits.filter((c) => c.skeleton && c.at < r.keys[1]).map((c) => c.at), r.line).toEqual([])
    expect(r.commits.filter((c) => c.frame && c.at < restAt).map((c) => `${c.at}:${c.frame}`), r.line).toEqual([])
    expect([...new Set(r.commits.flatMap((c) => (c.frame ? [c.frame] : [])))], r.line).toEqual(["Who knows about “launch email”"])
    // Never after the rows it sits over: they don't move for it.
    expect(r.commits.find((c) => c.rows.length > 0)?.frame, r.line).toBe("Who knows about “launch email”")
  })

  it("brings Who knows' frame in with the first rows when they land before the keys' rest, and holds its heading until the rest", async () => {
    // A quick server: "la", sent at once, is answered 60 ms on, while it is still the text in the field.
    const r = await typeLaunchEmail(0, 60)
    const restAt = r.keys.at(-1)! + LIVE_REST_MS
    const first = r.commits.find((c) => c.rows.length > 0)!
    expect(first.at, r.line).toBeLessThan(restAt)
    expect(first.frame, r.line).toBe(`Who knows about “${r.typedAt(first.at)}”`)
    // The words it came in with stay its heading while the keys go on (it followed each key: "la", "lau", "laun" …,
    // CODE-REVIEWER-832's probe), and the words the keys rest on head it from the rest.
    const headings = (from: number, to: number) => [...new Set(r.commits.filter((c) => c.frame && c.at >= from && c.at < to).map((c) => c.frame))]
    expect(headings(first.at, restAt), r.line).toEqual([first.frame])
    expect(headings(restAt, Infinity), r.line).toEqual(["Who knows about “launch email”"])
  })
})
