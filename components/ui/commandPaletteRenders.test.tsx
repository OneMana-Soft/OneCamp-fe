import { renders } from "@/lib/testing/reactRenders"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useEffect, useReducer } from "react"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import type { SearchResult } from "@/services/searchService"

// fluid-13's render budget for the palette, counted as the harness counts
// them (scripts/fluidity/lib.mjs: a component that did work in a commit).
// Typing "launch email" at 1x drew 134.6 components a key on the base (42
// commits); answering while typing took it to 226: every key redrew the whole
// palette (dialog, cmdk, every row) and every answer that landed redrew it
// again. A key draws the box and what its text changed; an answer draws the
// hit rows only.
const KEY_BUDGET = 60

const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), back: vi.fn() }), usePathname: () => "/app/home" }))
const state = {
  recentItems: { items: [] as unknown[] },
  users: { userSidebar: { channels: [{ channel_id: "c1", channel_name: "launch-team" }] } },
  split: { panes: [] },
}
vi.mock("react-redux", () => ({
  useSelector: (select: (s: typeof state) => unknown) => select(state),
  useDispatch: () => vi.fn(),
}))
let answer: SearchResult[] = []
let searchOut = false
const redraws = new Set<() => void>()
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => {
    const [, redraw] = useReducer((n: number) => n + 1, 0)
    useEffect(() => {
      redraws.add(redraw)
      return () => void redraws.delete(redraw)
    }, [])
    if (url === "/search/unifiedSearch") return searchOut ? { data: undefined, isLoading: true } : { data: { data: { page: answer } }, isLoading: false }
    return { data: { data: { user_uuid: "me", user_is_admin: false } }, isLoading: false }
  },
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "me" } } }),
}))
vi.mock("@/services/aiSearchService", () => ({ aiSearch: vi.fn(async () => ({ groups: [] })) }))
vi.mock("@/hooks/useCapabilities", () => ({ useCapabilities: () => ({ can: () => false }) }))
vi.mock("@/hooks/usePauseNotifications", () => ({ usePauseNotifications: () => ({ pause: vi.fn(), resume: vi.fn() }) }))
vi.mock("@/hooks/useSplitView", () => ({ useSplitActions: () => () => {} }))
vi.mock("@/components/shortcuts/ShortcutsDialog", () => ({ openShortcuts: () => {} }))
vi.mock("@/hooks/useBotKinds", () => {
  const none = {}
  return { useBotKindMap: () => none }
})
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))

import { CommandPalette } from "@/components/ui/CommandPalette"

const task = (id: string, name: string) => ({ type: "task", task: { task_id: id, task_name: name } }) as unknown as SearchResult

beforeEach(() => {
  answer = ["Launch email", "Launch email copy", "Launch email list", "Launch party", "Launch review", "Launch plan"].map((n, i) => task(`t${i}`, n))
  searchOut = false
})
afterEach(cleanup)

// Types "launch email" a key every 150 ms (every key sends), each answer
// landing before the next key, as the harness's palette step does at 1x.
function typeAndLand() {
  let now = 1_000
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now)
  render(<CommandPalette />)
  act(() => {
    fireEvent.keyDown(document, { key: "k", ctrlKey: true })
  })
  const input = document.querySelector("[cmdk-input]") as HTMLInputElement
  const text = "launch email"
  const keys: number[] = []
  const keyCommits: number[] = []
  let idle = 0
  const landings: { all: number; host: number; top: string; commits: number }[] = []
  const top = process.env.PALETTE_RENDERS_TOP ? 40 : 0
  for (let i = 1; i <= text.length; i++) {
    now += 150
    searchOut = true
    renders.reset()
    act(() => {
      fireEvent.change(input, { target: { value: text.slice(0, i) } })
    })
    keys.push(renders.count)
    keyCommits.push(renders.commits)
    idle += renders.idle
    if (top) console.log(`key ${i} ${renders.count}: ${renders.top(top)}`)
    if (i < 2) continue
    renders.reset()
    act(() => {
      searchOut = false
      redraws.forEach((redraw) => redraw())
    })
    landings.push({ all: renders.count, host: renders.of("CommandPalette"), top: renders.top(8), commits: renders.commits })
    idle += renders.idle
    if (top) console.log(`landing ${i} ${renders.count}: ${renders.top(top)}`)
  }
  clock.mockRestore()
  return { keys, keyCommits, idle, landings }
}

describe("the palette's renders while typing (fluid-13)", () => {
  // The first key trades the palette's home rows for the typed ones.
  it("a key draws the box and what its text changed, not the dialog around them", () => {
    const { keys } = typeAndLand()
    const line = `renders per key: ${keys.join(" ")}`
    expect(Math.max(...keys.slice(1)), line).toBeLessThanOrEqual(KEY_BUDGET)
    expect(keys.reduce((a, b) => a + b, 0) / keys.length, line).toBeLessThanOrEqual(KEY_BUDGET)
  })

  it("an answer that lands draws the hit rows alone", () => {
    const { landings } = typeAndLand()
    for (const l of landings) expect(l.host, `a landing redrew the palette: ${l.all} (${l.top})`).toBe(0)
  })
  // CR 4493: the hit rows were drawn a render late (useDeferredValue), and
  // that render was a commit of its own for every answer: typing "launch
  // email" at 1x took 49 commits against the base's 42 (3 for an answer that
  // changed the rows). An answer is drawn in the commit it lands in; when it
  // changes the rows, cmdk choosing its first row (the keyboard's place) is
  // the one commit more.
  it("an answer that lands is drawn in the commit it lands in", () => {
    const { landings } = typeAndLand()
    const line = `commits a landing: ${landings.map((l) => l.commits).join(" ")}`
    for (const l of landings) expect(l.commits, line).toBeLessThanOrEqual(2)
  })
  // CR 4493: a commit where nothing is drawn is still a commit (the harness
  // counts it). The field was cmdk's controlled input: cmdk took each key from
  // it in an effect, a commit after the key, and drew the field again in a
  // commit of its own; when the key changed the rows, cmdk's bookkeeping for
  // them woke the field once more, with nothing new to draw. A key is one
  // commit, two when its rows change (cmdk choosing its first row), and none
  // is empty.
  it("a key reaches cmdk in its own commit, and no commit draws nothing", () => {
    const { keyCommits, idle } = typeAndLand()
    const line = `commits a key: ${keyCommits.join(" ")}; empty commits: ${idle}`
    expect(idle, line).toBe(0)
    for (const c of keyCommits) expect(c, line).toBeLessThanOrEqual(2)
  })
})
