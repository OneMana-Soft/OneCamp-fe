import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render } from "@testing-library/react"
import { useState } from "react"
import { SWRConfig } from "swr"
import { CanceledError } from "axios"

// fluid-13, MAIN's ruling (5 Dec): searching while typing sent a search for
// each answer that landed, 8 for "launch email" in the palette and 9 on the
// phone's search page, where LIVE sent one. Typed key by key at the harness's
// pace (the palette 90 ms a key, the page 120), with answers slower than the
// keys: at most 3 searches per settled text reach the fetch layer unaborted,
// at the harness's round trip (150 ms) at most 3 reach it at all, and every
// search still out when a newer one leaves is aborted, by its signal, so the
// browser drops it and the server sees the abort. Through the real hooks, the
// real useFetch and SWR, with only axios answered: each search is counted as
// it leaves, whichever axios call carries it.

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
  palette: { gap: 90, use: (input: string) => useSearchAnswer(input) },
  page: { gap: 120, use: (input: string) => useQuerySearchAnswer(input) },
} as const

async function typeLaunchEmail(surface: keyof typeof SURFACES, roundTrip: number) {
  rtt = roundTrip
  const { gap, use } = SURFACES[surface]
  const out: { type?: (v: string) => void; names: string[] } = { names: [] }
  function Box() {
    const [input, setInput] = useState("")
    out.type = setInput
    const answer = use(input)
    out.names = answer.results.map((r) => (r as { task: { task_name: string } }).task.task_name)
    return null
  }
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <Box />
    </SWRConfig>,
  )
  const word = "launch email"
  for (let i = 1; i <= word.length; i++) {
    await act(async () => out.type!(word.slice(0, i)))
    await tick(gap)
  }
  await tick(roundTrip + 1500)
  const searches = [...asked]
  // Out when a newer one left: its answer hadn't come by then.
  const superseded = searches.filter((a, i) => searches.slice(i + 1).some((b) => a.answeredAt === undefined || a.answeredAt > b.at))
  const result = {
    texts: searches.map((a) => a.text),
    unaborted: searches.filter((a) => a.abortedAt === undefined).length,
    superseded: superseded.length,
    supersededNotAborted: superseded.filter((a) => a.abortedAt === undefined || !a.signal?.aborted).map((a) => a.text),
    last: searches.at(-1),
    names: out.names,
  }
  cleanup()
  asked.length = 0
  return result
}

describe("searching while typing aborts what it supersedes (fluid-13)", () => {
  for (const surface of ["palette", "page"] as const) {
    it(`the ${surface}: "launch email" key by key sends at most 3 searches unaborted, and aborts every one a newer one supersedes`, async () => {
      let superseded = 0
      for (const roundTrip of [150, 600, 1000]) {
        const r = await typeLaunchEmail(surface, roundTrip)
        const line = `${surface} at RTT ${roundTrip}: ${JSON.stringify(r.texts)}`
        expect(r.unaborted, line).toBeLessThanOrEqual(3)
        // The harness's round trip: no more than 3 reach the server at all.
        if (roundTrip === 150) expect(r.texts.length, line).toBeLessThanOrEqual(3)
        expect(r.supersededNotAborted, line).toEqual([])
        // The text typed is searched, its search answered, and its hits shown.
        expect(r.last?.text, line).toBe("launch email")
        expect(r.last?.abortedAt, line).toBeUndefined()
        expect(r.names, line).toEqual(["launch email (1)", "launch email (2)"])
        superseded += r.superseded
      }
      // A newer search did leave while an older one was out, so the abort was met.
      expect(superseded, `${surface}: no search was superseded at any round trip`).toBeGreaterThan(0)
    })
  }
})
