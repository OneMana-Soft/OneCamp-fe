import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render } from "@testing-library/react"
import { useEffect, useState } from "react"
import { BUSY_WAIT_DEFAULT_MS, BUSY_WAIT_MAX_MS, SEND_BURST, SEND_FLOOR_MS, SEND_PAUSE_MS, SEND_REFILL_PER_SECOND, busyWaitMs, useTypedQuery } from "@/hooks/useTypedQuery"
import { useDebounce } from "@/hooks/useDebounce"
import { TEST_TODAY } from "@/lib/testing/testClock"

// fluid-13: a search box sends while it's typed in, one search at a time,
// with no pause waited for (the palette waited 150 ms after the last key
// before its search left, and the answer a round trip after that).

type Sent = { text: string; at: number }

function box(rtt: number) {
  const sent: Sent[] = []
  let inFlight = 0
  let maxInFlight = 0
  const out: { type?: (v: string) => void } = {}
  function Box() {
    const [input, setInput] = useState("")
    const [landed, setLanded] = useState<string | null>(null)
    out.type = setInput
    const text = useTypedQuery(input, landed)
    useEffect(() => {
      if (!text) return
      sent.push({ text, at: performance.now() })
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      // The answer lands a round trip later; a failure lands the same way
      // (the hooks mark a text landed on an answer or an error).
      const t = setTimeout(() => {
        inFlight--
        setLanded(text)
      }, rtt)
      return () => clearTimeout(t)
    }, [text])
    return null
  }
  const view = render(<Box />)
  const typeOut = (s: string, gap: number) => {
    for (let i = 1; i <= s.length; i++) {
      act(() => out.type!(s.slice(0, i)))
      act(() => void vi.advanceTimersByTime(gap))
    }
  }
  return { sent, typeOut, view, type: (v: string) => act(() => out.type!(v)), max: () => maxInFlight }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"], now: TEST_TODAY })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("useTypedQuery", () => {
  it("a query typed at 90 ms a key sends at once, one at a time, the newest when the last lands", () => {
    const b = box(150)
    b.typeOut("launch email", 90)
    act(() => void vi.advanceTimersByTime(1000))
    // The first send leaves on the key that makes two letters, not a pause later.
    expect(b.sent[0]).toEqual({ text: "la", at: 90 })
    expect(b.max()).toBe(1)
    expect(b.sent.at(-1)?.text).toBe("launch email")
    // One per round trip while typing: 7 for these 12 keys at a 150 ms round trip.
    expect(b.sent.length).toBeLessThanOrEqual(8)
  })

  it("sends no sooner than the floor after the last one left, and never delays the first", () => {
    const b = box(20)
    b.typeOut("launch email", 90)
    act(() => void vi.advanceTimersByTime(1000))
    expect(b.sent[0].at).toBe(90)
    for (let i = 1; i < b.sent.length; i++) expect(b.sent[i].at - b.sent[i - 1].at).toBeGreaterThanOrEqual(SEND_FLOOR_MS)
    expect(b.sent.at(-1)?.text).toBe("launch email")
  })

  it("empty text sends nothing and clears at once, with a search in flight", () => {
    const b = box(150)
    b.typeOut("lau", 10)
    const before = b.sent.length
    b.type("")
    act(() => void vi.advanceTimersByTime(1000))
    expect(b.sent.length).toBe(before)
  })

  it("leaves no timer behind when the box goes", () => {
    const b = box(20)
    b.typeOut("launch", 30)
    b.view.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  // REQ-F13 (c): the searches "launch email" typed at 90 ms a key asks for.
  // Before, the box waited for a 150 ms pause (useDebounce) and asked once.
  // Now it asks once per landed answer, one at a time, at least
  // SEND_FLOOR_MS apart, so the count grows as the round trip shrinks.
  it("counts the searches for \"launch email\" typed at 90 ms a key, before and now, at RTT 150 and RTT 20", () => {
    const before: string[] = []
    const Paused = () => {
      const [input, setInput] = useState("")
      // The palette's search waited on the text as typed, trailing space included.
      const text = useDebounce(input, 150).trim()
      useEffect(() => {
        if (text.length >= 2) before.push(text)
      }, [text])
      useEffect(() => {
        pausedType.current = setInput
      }, [])
      return null
    }
    const pausedType: { current?: (v: string) => void } = {}
    render(<Paused />)
    const word = "launch email"
    // A millisecond an act, so each timer's render happens at its own time (one
    // act over 90 ms renders what fired in it only at its end).
    const tick = (ms: number) => {
      for (let t = 0; t < ms; t++) act(() => void vi.advanceTimersByTime(1))
    }
    for (let i = 1; i <= word.length; i++) {
      act(() => pausedType.current!(word.slice(0, i)))
      tick(90)
    }
    tick(1000)
    cleanup()
    const now = (rtt: number) => {
      const b = box(rtt)
      for (let i = 1; i <= word.length; i++) {
        b.type(word.slice(0, i))
        tick(90)
      }
      tick(1000)
      expect(b.max()).toBe(1)
      expect(b.sent.at(-1)?.text).toBe(word)
      const n = b.sent.length
      cleanup()
      return n
    }
    // MAIN 5 Dec: 8 and 10 were a search per landed answer; now the first text, one grown past it, and the rest.
    expect({ before: before.length, rtt150: now(150), rtt20: now(20) }).toEqual({ before: 1, rtt150: 3, rtt20: 3 })
  })
})

// A millisecond an act, so each timer's render happens at its own time.
const tick = (ms: number) => {
  for (let t = 0; t < ms; t++) act(() => void vi.advanceTimersByTime(1))
}

// The server's "too many searches" (429), shaped as axios rejects with it.
const busy = (retryAfter?: string) => ({ response: { status: 429, headers: retryAfter === undefined ? {} : { "retry-after": retryAfter }, data: {} } })

// A box whose server answers each search a round trip after it left: with
// what reply gives for its text (a failure), or with an answer when that's
// undefined. The hooks mark a text landed with how it failed, and send the
// same text again with SWR's mutate (resend).
function serverBox(rtt: number, reply: (text: string) => unknown) {
  const sent: Sent[] = []
  const out: { type?: (v: string) => void } = {}
  function Box() {
    const [input, setInput] = useState("")
    const [landed, setLanded] = useState<{ text: string; failure?: unknown } | null>(null)
    const [tries, setTries] = useState(0)
    out.type = setInput
    const text = useTypedQuery(input, landed?.text ?? null, { failure: landed?.failure, resend: () => setTries((n) => n + 1) })
    useEffect(() => {
      if (!text) return
      sent.push({ text, at: performance.now() })
      const t = setTimeout(() => setLanded({ text, failure: reply(text) }), rtt)
      return () => clearTimeout(t)
    }, [text, tries])
    return null
  }
  render(<Box />)
  return { sent, texts: () => sent.map((s) => s.text), type: (v: string) => act(() => out.type!(v)) }
}

describe("useTypedQuery's request budget", () => {
  it("60 s of typing at 250 ms a key at RTT 20 sends no more than the burst and the refill allow, and one phrase still goes at full speed", () => {
    expect({ SEND_BURST, SEND_REFILL_PER_SECOND }).toEqual({ SEND_BURST: 10, SEND_REFILL_PER_SECOND: 3 })
    const b = box(20)
    // Unbroken typing, each key a new text the keys rest on (SEND_PAUSE_MS), for a minute.
    const words = "launch email for the spring campaign and the press kit ".repeat(20)
    let keys = 0
    for (let at = 0; at < 60_000; at += 250) {
      b.type(words.slice(0, ++keys + 1))
      tick(250)
    }
    expect(b.max()).toBe(1)
    // 10 at once, then 3 a second: 10 + 3 x 60 = 190 at most, against the
    // search page's 300 a minute (controllers/SearchQuery/searchController.go:24).
    expect(b.sent.length).toBeLessThanOrEqual(190)
    expect(b.sent.length).toBeGreaterThanOrEqual(180)
    cleanup()
    // "launch email" at 90 ms a key: the burst covers it, as before the budget: the first text, one grown past it, the rest.
    const phrase = box(20)
    for (let i = 1; i <= "launch email".length; i++) {
      phrase.type("launch email".slice(0, i))
      tick(90)
    }
    tick(1000)
    expect(phrase.sent.length).toBe(3)
    expect(phrase.sent.at(-1)?.text).toBe("launch email")
  })
})

describe("useTypedQuery when the server is busy (429)", () => {
  it("sends nothing until Retry-After has passed, then only the newest text, once", () => {
    const b = serverBox(20, (t) => (t === "la" ? busy("2") : undefined))
    b.type("la")
    tick(20) // the 429 lands at 20 ms
    for (const t of ["lau", "laun", "launc", "launch"]) {
      b.type(t)
      tick(90)
    }
    tick(2019 - 20 - 360)
    expect(b.texts()).toEqual(["la"])
    tick(20)
    expect(b.texts()).toEqual(["la", "launch"])
    expect(b.sent[1].at).toBeGreaterThanOrEqual(2020)
    tick(3000)
    expect(b.texts()).toEqual(["la", "launch"])
  })

  it("asks again for the text it was refused, once Retry-After has passed, when typing has stopped", () => {
    let calls = 0
    const b = serverBox(20, () => (calls++ === 0 ? busy("1") : undefined))
    b.type("launch")
    tick(1019)
    expect(b.texts()).toEqual(["launch"])
    tick(20)
    expect(b.texts()).toEqual(["launch", "launch"])
    tick(5000)
    expect(b.texts()).toEqual(["launch", "launch"])
  })

  it("waits BUSY_WAIT_DEFAULT_MS when the server gives no Retry-After", () => {
    const b = serverBox(20, (t) => (t === "la" ? busy() : undefined))
    b.type("la")
    tick(20)
    b.type("lau")
    tick(BUSY_WAIT_DEFAULT_MS - 1)
    expect(b.texts()).toEqual(["la"])
    tick(20)
    expect(b.texts()).toEqual(["la", "lau"])
  })

  it("a failure that isn't a 429 lets the newest go once the keys rest, as an answer does", () => {
    const b = serverBox(20, (t) => (t === "la" ? { response: { status: 500, headers: {}, data: {} } } : undefined))
    b.type("la")
    tick(20)
    b.type("lau")
    tick(SEND_PAUSE_MS)
    expect(b.texts()).toEqual(["la", "lau"])
  })

  it("reads Retry-After in seconds or as a date, waits a named default without one, and never longer than the cap", () => {
    const now = TEST_TODAY.getTime()
    expect(busyWaitMs(busy("2"), now)).toBe(2000)
    expect(busyWaitMs(busy(new Date(now + 3000).toUTCString()), now)).toBe(3000)
    expect(busyWaitMs(busy(), now)).toBe(BUSY_WAIT_DEFAULT_MS)
    expect(BUSY_WAIT_DEFAULT_MS).toBeLessThanOrEqual(5000)
    expect(busyWaitMs(busy("3600"), now)).toBe(BUSY_WAIT_MAX_MS)
    // Only a 429 holds the box: any other failure, or none, doesn't.
    expect(busyWaitMs({ response: { status: 500, headers: { "retry-after": "2" } } }, now)).toBeUndefined()
    expect(busyWaitMs(new Error("offline"), now)).toBeUndefined()
    expect(busyWaitMs(undefined, now)).toBeUndefined()
  })
})
