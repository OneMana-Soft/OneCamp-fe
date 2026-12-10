import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { captionsNoteOf } from "./captionsNote"
import { CAPTIONS_MAX_BYTES, CAPTIONS_MAX_TEXTS, createCaptionsTranslator, nextBatch, type CaptionsNote } from "./captionsTranslator"

// Translated live captions (meet-06, zoom-05 C2): per viewer at most ONE POST /ai/translate every 3 s,
// final lines only (the stage offers no other), <= 50 texts and <= 8,000 bytes a request, a burst split
// across ticks and never dropped; 429/503/offline keep the originals with one quiet note; 400 stops.

const line = (i: number, text = `line ${i}`) => ({ id: `l${i}`, text })
const lines = (n: number, from = 0) => Array.from({ length: n }, (_, i) => line(from + i))
const bytes = (texts: string[]) => texts.reduce((n, t) => n + new TextEncoder().encode(t).length, 0)
const ok = (texts: string[]) => Promise.resolve({ translations: texts.map((t) => `T(${t})`), model: "qwen3:4b-instruct" })
const refused = (status?: number) => Promise.reject(status ? { isAxiosError: true, response: { status, data: { msg: "no" } } } : { isAxiosError: true, message: "Network Error" })

function harness(send: (texts: string[], target: string) => Promise<{ translations: string[]; model: string }>) {
  const done: Record<string, string> = {}
  const notes: CaptionsNote[] = []
  let model = ""
  const spy = vi.fn(send)
  const t = createCaptionsTranslator("Spanish", spy, {
    onTranslated: (got, m) => {
      Object.assign(done, got)
      model = m
    },
    onNote: (n) => notes.push(n),
    noteOf: captionsNoteOf,
  })
  return { t, spy, done, notes, model: () => model }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe("nextBatch: what one request carries", () => {
  it("takes the waiting lines in order, at most 50 texts", () => {
    const got = nextBatch(lines(120))
    expect(got).toHaveLength(CAPTIONS_MAX_TEXTS)
    expect(got.map((l) => l.id)).toEqual(lines(50).map((l) => l.id))
  })

  it("stops before 8,000 bytes, counting UTF-8 bytes, not characters", () => {
    const wide = Array.from({ length: 5 }, (_, i) => line(i, "é".repeat(1000))) // 2,000 bytes each
    const got = nextBatch(wide)
    expect(got.map((l) => l.id)).toEqual(["l0", "l1", "l2", "l3"])
    expect(bytes(got.map((l) => l.text))).toBeLessThanOrEqual(CAPTIONS_MAX_BYTES)
  })

  it("passes over a line too long for any request (it stays as said) and keeps the next in order", () => {
    const got = nextBatch([line(0, "x".repeat(CAPTIONS_MAX_BYTES + 1)), line(1), line(2)])
    expect(got.map((l) => l.id)).toEqual(["l1", "l2"])
  })
})

describe("the cadence: one request every 3 s however many lines", () => {
  it("sends the first final line at once, then at most one request per 3 s while lines keep coming", async () => {
    const h = harness(ok)
    let shown = lines(1)
    h.t.offer(shown)
    await vi.advanceTimersByTimeAsync(0)
    expect(h.spy).toHaveBeenCalledTimes(1)
    for (let i = 1; i <= 45; i++) {
      shown = [...shown, line(i)]
      h.t.offer(shown)
      await vi.advanceTimersByTimeAsync(200) // a line every 200 ms for 9 s
    }
    expect(h.spy.mock.calls.length).toBeLessThanOrEqual(4)
    await vi.advanceTimersByTimeAsync(3000)
    expect(Object.keys(h.done).sort()).toEqual(shown.map((l) => l.id).sort())
    expect(h.spy.mock.calls.every(([texts, target]) => texts.length <= 50 && bytes(texts) <= CAPTIONS_MAX_BYTES && target === "Spanish")).toBe(true)
  })

  it("splits a burst of 120 lines across three ticks and drops none", async () => {
    const h = harness(ok)
    h.t.offer(lines(120))
    await vi.advanceTimersByTimeAsync(0)
    expect(h.spy).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2999)
    expect(h.spy).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(3001)
    expect(h.spy.mock.calls.map(([texts]) => texts.length)).toEqual([50, 50, 20])
    expect(Object.keys(h.done)).toHaveLength(120)
    expect(h.done.l119).toBe("T(line 119)")
    expect(h.model()).toBe("qwen3:4b-instruct")
  })

  it("never sends a line twice, nor while a request is still out", async () => {
    let answer: () => void = () => {}
    const h = harness((texts) => new Promise((res) => (answer = () => res({ translations: texts.map((t) => `T(${t})`), model: "m" }))))
    h.t.offer(lines(2))
    await vi.advanceTimersByTimeAsync(9000)
    expect(h.spy).toHaveBeenCalledTimes(1) // still out: no second request
    answer()
    h.t.offer(lines(3))
    await vi.advanceTimersByTimeAsync(3000)
    expect(h.spy).toHaveBeenCalledTimes(2)
    expect(h.spy.mock.calls[1][0]).toEqual(["line 2"])
  })

  it("asks nothing when no line waits, and nothing after stop", async () => {
    const h = harness(ok)
    h.t.offer([])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(h.spy).not.toHaveBeenCalled()
    h.t.offer(lines(1))
    h.t.stop()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(h.spy).not.toHaveBeenCalled()
  })
})

describe("when the model can't answer, the originals stay", () => {
  it.each([
    ["busy", 429],
    ["busy", 503],
    ["offline", undefined],
  ] as const)("%s (%s): one quiet note, no translation, the next tick retries; a success clears the note", async (note, status) => {
    let fail = true
    const h = harness((texts) => (fail ? refused(status) : ok(texts)))
    h.t.offer(lines(2))
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(6000)
    expect(h.spy).toHaveBeenCalledTimes(3) // one a tick, never a loop
    expect(h.done).toEqual({})
    expect(h.notes).toEqual([note]) // said once, however many ticks fail
    fail = false
    await vi.advanceTimersByTimeAsync(3000)
    expect(h.done.l1).toBe("T(line 1)")
    expect(h.notes).toEqual([note, null])
  })

  it("400 (AI is off for this member, or a body refused): says so once and asks no more", async () => {
    const h = harness(() => refused(400))
    h.t.offer(lines(2))
    await vi.advanceTimersByTimeAsync(0)
    h.t.offer(lines(4))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(h.spy).toHaveBeenCalledTimes(1)
    expect(h.notes).toEqual(["off"])
  })

  it("a reply that miscounts its lines translates none of them (the order is never guessed)", async () => {
    const h = harness(() => Promise.resolve({ translations: ["only one"], model: "m" }))
    h.t.offer(lines(2))
    await vi.advanceTimersByTimeAsync(0)
    expect(h.done).toEqual({})
    expect(h.notes).toEqual(["busy"])
  })
})
