import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { SearchResult } from "@/services/searchService"

// The palette said "Nothing called “Wh”" while the name was still being
// typed: the search waits 150 ms for a pause, and that wait didn't count as
// searching (hooks/useSearch). Here the debounce is the real one.

const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), back: vi.fn() }), usePathname: () => "/app/home" }))

const state = {
  users: {
    userSidebar: {
      userChannels: [{ ch_uuid: "c1", ch_name: "engineering", ch_private: false }],
      userChats: [],
      userProjects: [],
      userTeams: [],
      userDocs: [],
      userBoards: [],
    },
  },
  recentItems: { items: [] as { id: string; type: string; title: string; path: string; timestamp: number }[] },
}
vi.mock("react-redux", () => ({
  useSelector: (select: (s: typeof state) => unknown) => select(state),
  useDispatch: () => vi.fn(),
}))

/** The server's answer: null while the search is on its way. */
let answer: SearchResult[] | null = null
/** One text's own answer, by its words (the search's body); any other text gets `answer`. */
const answers = new Map<string, SearchResult[]>()
const asked: string[] = []
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string, _shape?: unknown, _config?: unknown, rc?: { data?: { global_search_text?: string } }) => {
    if (url === "/search/unifiedSearch") {
      const text = rc?.data?.global_search_text ?? ""
      asked.push(text)
      const page = answers.get(text) ?? answer
      return page ? { data: { data: { page } }, isLoading: false } : { data: undefined, isLoading: true }
    }
    return { data: { data: { user_uuid: "me", user_is_admin: false } }, isLoading: false }
  },
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "me" } } }),
}))
vi.mock("@/services/aiSearchService", () => ({
  unifiedSearch: vi.fn(async () => ({ enabled: false, groups: [] })),
  isAbortedRequest: () => false,
}))
vi.mock("@/hooks/useCapabilities", () => ({ useCapabilities: () => ({ can: () => false }) }))
vi.mock("@/hooks/useClientConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useClientConfig")>()),
  useClientConfig: () => ({ features: {} }),
}))
vi.mock("@/components/ai/PaletteAsk", () => ({ default: () => null }))
vi.mock("@/hooks/usePauseNotifications", () => ({ usePauseNotifications: () => ({ pause: vi.fn(), resume: vi.fn() }) }))
vi.mock("@/hooks/useSplitView", () => ({ useSplitActions: () => () => {} }))
vi.mock("@/components/shortcuts/ShortcutsDialog", () => ({ openShortcuts: () => {} }))
vi.mock("@/hooks/useBotKinds", () => ({ useBotKindMap: () => ({}) }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))

import { CommandPalette } from "@/components/ui/CommandPalette"
import { answerDueLine } from "@/lib/search/narrow"
import { SEND_PAUSE_MS } from "@/hooks/useTypedQuery"

beforeEach(() => {
  vi.useFakeTimers()
  answer = null
  answers.clear()
  asked.length = 0
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const nothingFound = () => screen.queryByText(/^Nothing called/)

describe("the palette while a name is typed", () => {
  it("searches, never says nothing was found, until the search has answered", () => {
    const view = render(<CommandPalette />)
    act(() => {
      fireEvent.keyDown(document, { key: "k", ctrlKey: true })
    })
    const input = document.querySelector("[cmdk-input]") as HTMLInputElement
    // Two letters, each before the search's pause.
    for (const text of ["q", "qz"]) {
      act(() => {
        fireEvent.change(input, { target: { value: text } })
      })
      act(() => {
        vi.advanceTimersByTime(60)
      })
      expect(nothingFound()).toBeNull()
    }
    // The pause comes; the search leaves and is on its way.
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(asked.some((u) => u.includes("qz"))).toBe(true)
    expect(nothingFound()).toBeNull()
    // It answers with nothing: now, and only now, the palette says so.
    answer = []
    view.rerender(<CommandPalette />)
    expect(nothingFound()?.textContent).toBe("Nothing called “qz”")
  })

  // CODE-REVIEWER-651 F1: after an empty answer, a longer text can still find
  // something (the server matches a message's words whole and fuzzily; OR;
  // filters typed in the text), so it isn't "not found" while its own answer
  // is on its way: the empty state stays, looking for it, with no "Did you mean".
  it("looks for a text that goes on from an empty answer until its own answer is in", async () => {
    // The box's send floor runs on performance.now(), which fake timers leave
    // alone: this case waits the floor out on the real clock.
    vi.useRealTimers()
    const view = render(<CommandPalette />)
    act(() => {
      fireEvent.keyDown(document, { key: "k", ctrlKey: true })
    })
    const input = document.querySelector("[cmdk-input]") as HTMLInputElement
    answers.set("qzra", [])
    act(() => {
      fireEvent.change(input, { target: { value: "qzra" } })
    })
    expect(nothingFound()?.textContent).toBe("Nothing called “qzra”")
    // One more letter: on the key, and once its search has left.
    act(() => {
      fireEvent.change(input, { target: { value: "qzrab" } })
    })
    expect(nothingFound()).toBeNull()
    expect(screen.getByText(answerDueLine("qzrab"))).toBeTruthy()
    await act(() => new Promise<void>((done) => setTimeout(done, SEND_PAUSE_MS + 20)))
    expect(asked).toContain("qzrab")
    expect(nothingFound()).toBeNull()
    expect(screen.getByText(answerDueLine("qzrab"))).toBeTruthy()
    expect(screen.queryByText(/Did you mean/)).toBeNull()
    expect(screen.queryByText("Searching…")).toBeNull()
    // Its own answer is empty too: now the palette says so.
    answers.set("qzrab", [])
    view.rerender(<CommandPalette />)
    expect(nothingFound()?.textContent).toBe("Nothing called “qzrab”")
    expect(screen.queryByText(answerDueLine("qzrab"))).toBeNull()
  })
})
