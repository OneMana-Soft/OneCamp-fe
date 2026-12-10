import { renders } from "@/lib/testing/reactRenders"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { SWRConfig } from "swr"

// fluid-13, CR 4493: the harness counts every commit, one that draws nothing
// included. Typing "launch email" in the palette at the harness's pace (90 ms
// a key, the searches answering in 100) made four such commits: cmdk woke its
// field again after each key that changed the rows (the 2nd, as the palette
// went into search, and each that narrowed the hits), and the Memory and
// connected-app search, answering with nothing 350 ms after the last key, set
// the palette's empty list again. Through the real hooks, the real useFetch
// and SWR, with only axios answered.

const NAMES = ["launch email (1)", "launch email (2)", "launch party", "lauren's notes"]
const task = (name: string) => ({ type: "task", task: { task_id: name, task_uuid: name, task_name: name } })
function ask(body: { global_search_text?: string; q?: string } | undefined) {
  const text = String(body?.global_search_text ?? body?.q ?? "")
  const page = NAMES.filter((n) => n.includes(text.toLowerCase())).map(task)
  const data = { page, has_more: false, totals: { task: page.length }, total: page.length, notes: [], query: { runs: true, text, issues: [] } }
  return new Promise((resolve) => setTimeout(() => resolve({ data: { msg: "ok", data } }), 100))
}
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: {
    get: () => ask(undefined),
    post: (_url: string, body: { global_search_text?: string }) => ask(body),
    request: (config: { data?: { global_search_text?: string } }) => ask(config.data),
  },
}))

// The Memory and connected-app search: off, or on with nothing found.
let aiAnswer = { enabled: false, query: "", groups: [] as unknown[] }
let aiAsked = 0
vi.mock("@/services/aiSearchService", async (actual) => ({
  ...(await actual<typeof import("@/services/aiSearchService")>()),
  unifiedSearch: vi.fn(async () => (aiAsked++, aiAnswer)),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }), usePathname: () => "/app/home" }))
const state = {
  recentItems: { items: [] as unknown[] },
  users: { userSidebar: { channels: [{ channel_id: "c1", channel_name: "launch-team" }] } },
  split: { panes: [] },
}
vi.mock("react-redux", () => ({
  useSelector: (select: (s: typeof state) => unknown) => select(state),
  useDispatch: () => vi.fn(),
}))
vi.mock("@/hooks/useCapabilities", () => ({ useCapabilities: () => ({ can: () => false }) }))
vi.mock("@/hooks/usePauseNotifications", () => ({ usePauseNotifications: () => ({ pause: vi.fn(), resume: vi.fn() }) }))
vi.mock("@/hooks/useSplitView", () => ({ useSplitActions: () => () => {} }))
vi.mock("@/components/shortcuts/ShortcutsDialog", () => ({ openShortcuts: () => {} }))
vi.mock("@/hooks/useBotKinds", () => {
  const none = {}
  return { useBotKindMap: () => none }
})
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))

const { CommandPalette } = await import("@/components/ui/CommandPalette")

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] })
  aiAsked = 0
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

// A millisecond an act, so each timer's render (and each answer's) happens at its own time.
const tick = async (ms: number) => {
  for (let t = 0; t < ms; t++) await act(async () => void (await vi.advanceTimersByTimeAsync(1)))
}

describe("the palette's commits while typing (fluid-13)", () => {
  it.each([
    ["off", { enabled: false, query: "launch email", groups: [] }],
    ["on, finding nothing", { enabled: true, query: "launch email", groups: [] }],
  ])("no commit draws nothing, and the keys' rest draws the palette once (Memory search %s)", async (_name, answer) => {
    aiAnswer = answer
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <CommandPalette />
      </SWRConfig>,
    )
    await act(async () => void fireEvent.keyDown(document, { key: "k", ctrlKey: true }))
    await tick(1500)
    const input = document.querySelector("[cmdk-input]") as HTMLInputElement
    const word = "launch email"
    renders.reset()
    for (let i = 1; i <= word.length; i++) {
      await act(async () => void fireEvent.change(input, { target: { value: word.slice(0, i) } }))
      await tick(90)
    }
    const typing = { commits: renders.commits, idle: renders.idle }
    renders.reset()
    await tick(1500)
    const line = `typing: ${typing.commits} commits, ${typing.idle} empty; the rest: ${renders.commits} commits, ${renders.idle} empty, the palette drawn ${renders.of("CommandPalette")}x`
    expect(aiAsked, line).toBe(1)
    expect(typing.idle + renders.idle, line).toBe(0)
    expect(renders.of("CommandPalette"), line).toBe(1)
  })
})
