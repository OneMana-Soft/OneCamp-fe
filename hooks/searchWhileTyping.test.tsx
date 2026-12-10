import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render } from "@testing-library/react"
import { SEND_PAUSE_MS } from "@/hooks/useTypedQuery"

// fluid-13 "Searching": the palette's search waited 150 ms after the last key
// before it left, then a round trip. Now it searches while typing, and the
// answer that has landed for the text before shows, narrowed to the words
// typed since, until the answer for the text itself replaces it.

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("react-redux", () => ({ useDispatch: () => vi.fn() }))

// What the server answered each text with: a page, or { error: true }.
const answers = new Map<string, { data?: unknown; error?: boolean; failure?: unknown }>()
const asked: string[] = []
const task = (n: number, name: string) => ({ type: "task", task: { task_id: `t${n}`, task_uuid: `t${n}`, task_name: name } })
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string, _shape?: unknown, _config?: unknown, rc?: { data?: { global_search_text?: string } }) => {
    const text = url ? rc?.data?.global_search_text ?? "" : ""
    if (text && asked.at(-1) !== text) asked.push(text)
    const a = answers.get(text)
    return { data: a && !a.error && !a.failure ? a : undefined, isError: a?.failure ?? !!a?.error, isLoading: !!text && !a, mutate: vi.fn() }
  },
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "me" } } }),
}))

const { useSearch } = await import("@/hooks/useSearch")

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  answers.clear()
  asked.length = 0
})

function palette() {
  const out: { current?: ReturnType<typeof useSearch>; rerender?: () => void } = {}
  function Probe() {
    out.current = useSearch({})
    return null
  }
  const view = render(<Probe />)
  out.rerender = () => view.rerender(<Probe />)
  return out
}
// The keys rest (SEND_PAUSE_MS, past the floor between two searches leaving): the text typed so far goes.
const later = () => act(() => void vi.advanceTimersByTime(SEND_PAUSE_MS))
const page = (...hits: unknown[]) => ({ data: { page: hits, has_more: false } })
const names = (rs: unknown[]) => rs.map((r) => (r as { task: { task_name: string } }).task.task_name)

describe("search while typing", () => {
  it("sends the text at once, and on the last key lists what the answer before it found that still matches", () => {
    const p = palette()
    act(() => p.current!.setInputValue("launch ema"))
    expect(asked).toEqual(["launch ema"])
    answers.set("launch ema", page(task(1, "Draft launch email (1)"), task(2, "Launch emacs config (2)")))
    act(() => p.rerender!())
    act(() => p.current!.setInputValue("launch email"))
    expect(names(p.current!.results)).toEqual(["Draft launch email (1)"])
    expect(p.current!.isLoading).toBe(false)
  })

  it("the answer for the text itself replaces the narrowed list, with hits the narrowing would have dropped", () => {
    const p = palette()
    act(() => p.current!.setInputValue("launch ema"))
    answers.set("launch ema", page(task(1, "Draft launch email (1)"), task(2, "Launch emacs config (2)")))
    act(() => p.rerender!())
    act(() => p.current!.setInputValue("launch email"))
    later()
    // The server matches by stem or another field: a hit no title word shows.
    answers.set("launch email", page(task(3, "Newsletter for the release (3)"), task(1, "Draft launch email (1)")))
    act(() => p.rerender!())
    expect(asked.at(-1)).toBe("launch email")
    expect(names(p.current!.results)).toEqual(["Newsletter for the release (3)", "Draft launch email (1)"])
    expect(p.current!.resultsFor).toBe("launch email")
  })

  it("a failed search still lets the newest text go, and says nothing while typing goes on", () => {
    const p = palette()
    act(() => p.current!.setInputValue("launch"))
    act(() => p.current!.setInputValue("launch em"))
    later()
    answers.set("launch", { error: true })
    act(() => p.rerender!())
    expect(asked.at(-1)).toBe("launch em")
    expect(p.current!.isError).toBe(false)
  })

  it("a 429 keeps the narrowed list and says nothing, and the newest text goes only once Retry-After has passed", () => {
    const p = palette()
    act(() => p.current!.setInputValue("la"))
    answers.set("la", page(task(1, "Launch email"), task(2, "Laundry list")))
    act(() => p.rerender!())
    act(() => p.current!.setInputValue("lau"))
    later()
    expect(asked.at(-1)).toBe("lau")
    answers.set("lau", { failure: { response: { status: 429, headers: { "retry-after": "1" }, data: {} } } })
    act(() => p.rerender!())
    act(() => p.current!.setInputValue("launch"))
    expect(p.current!.isError).toBe(false)
    expect(names(p.current!.results)).toEqual(["Launch email"])
    act(() => void vi.advanceTimersByTime(900))
    expect(asked.at(-1)).toBe("lau")
    expect(p.current!.isError).toBe(false)
    act(() => void vi.advanceTimersByTime(200))
    expect(asked.at(-1)).toBe("launch")
  })

  it("empty text sends nothing and clears the list", () => {
    const p = palette()
    act(() => p.current!.setInputValue("launch"))
    answers.set("launch", page(task(1, "Draft launch email (1)")))
    act(() => p.rerender!())
    act(() => p.current!.setInputValue(""))
    expect(p.current!.results).toEqual([])
    expect(asked).toEqual(["launch"])
  })
})
