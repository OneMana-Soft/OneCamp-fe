// zoom-05 C2b: a recording's transcript read in another language (?lang=, C1).
// Each read translates at most 50 lines and leaves the rest pending, so the
// panel reads again while lines wait: ONE read at a time, at most one every
// 3 s, stopping at 0, on an error, or when the panel closes.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AI_LANGUAGES } from "@/lib/ai/languages"
import {
    EXPORT_CAP_MS,
    REREAD_EVERY_MS,
    TRANSCRIPT_LANGUAGES,
    createPoller,
    exportIn,
    exportInFailure,
    exportWait,
    exportWaitWords,
    translationWords,
} from "./transcriptTranslator"

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

/** A read the test answers by hand: each call waits until the test says what it answered. */
function reads() {
    const answers: ((pending: number | undefined) => void)[] = []
    const fails: ((error: unknown) => void)[] = []
    const reread = vi.fn(
        () =>
            new Promise<number | undefined>((resolve, reject) => {
                answers.push(resolve)
                fails.push(reject)
            }),
    )
    return { reread, answer: (pending: number | undefined) => answers.at(-1)?.(pending), fail: () => fails.at(-1)?.(new Error("Network Error")) }
}

describe("the transcript's re-reads while lines wait", () => {
    it("read again 3 s after an answer with lines waiting, one at a time, and stop at 0", async () => {
        const r = reads()
        const onFailed = vi.fn()
        const re = createPoller(r.reread, onFailed)
        re.heard(2)
        await vi.advanceTimersByTimeAsync(REREAD_EVERY_MS - 1)
        expect(r.reread).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
        expect(r.reread).toHaveBeenCalledTimes(1)
        // The panel hears the same count again while a read is out: no second read.
        re.heard(2)
        await vi.advanceTimersByTimeAsync(10_000)
        expect(r.reread).toHaveBeenCalledTimes(1)
        // It answers 1 waiting: the next read is 3 s after that answer, not sooner.
        r.answer(1)
        await vi.advanceTimersByTimeAsync(REREAD_EVERY_MS - 1)
        expect(r.reread).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(1)
        expect(r.reread).toHaveBeenCalledTimes(2)
        r.answer(0)
        await vi.advanceTimersByTimeAsync(30_000)
        expect(r.reread).toHaveBeenCalledTimes(2)
        expect(onFailed).not.toHaveBeenCalled()
    })

    it("an answer heard twice keeps one clock: the read is 3 s after the first, never pushed back or doubled", async () => {
        const r = reads()
        const re = createPoller(r.reread, vi.fn())
        re.heard(3)
        await vi.advanceTimersByTimeAsync(2000)
        re.heard(3)
        await vi.advanceTimersByTimeAsync(1000)
        expect(r.reread).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(10_000)
        expect(r.reread).toHaveBeenCalledTimes(1)
    })

    it("nothing waiting reads nothing", async () => {
        const r = reads()
        createPoller(r.reread, vi.fn()).heard(0)
        await vi.advanceTimersByTimeAsync(30_000)
        expect(r.reread).not.toHaveBeenCalled()
    })

    it("a failed read stops the reads and says so once; again() reads at once and carries on", async () => {
        const r = reads()
        const onFailed = vi.fn()
        const re = createPoller(r.reread, onFailed)
        re.heard(2)
        await vi.advanceTimersByTimeAsync(REREAD_EVERY_MS)
        r.fail()
        await vi.advanceTimersByTimeAsync(30_000)
        expect(r.reread).toHaveBeenCalledTimes(1)
        expect(onFailed).toHaveBeenCalledTimes(1)
        re.again()
        await vi.advanceTimersByTimeAsync(0)
        expect(r.reread).toHaveBeenCalledTimes(2)
        r.answer(1)
        await vi.advanceTimersByTimeAsync(REREAD_EVERY_MS)
        expect(r.reread).toHaveBeenCalledTimes(3)
    })

    it("a read that answers no count (it failed) stops too", async () => {
        const r = reads()
        const onFailed = vi.fn()
        createPoller(r.reread, onFailed).heard(2)
        await vi.advanceTimersByTimeAsync(REREAD_EVERY_MS)
        r.answer(undefined)
        await vi.advanceTimersByTimeAsync(30_000)
        expect(r.reread).toHaveBeenCalledTimes(1)
        expect(onFailed).toHaveBeenCalledTimes(1)
    })

    it("stop() (the panel closed, another language) reads no more, even after a read out at the time answers", async () => {
        const r = reads()
        const onFailed = vi.fn()
        const re = createPoller(r.reread, onFailed)
        re.heard(2)
        re.stop()
        await vi.advanceTimersByTimeAsync(30_000)
        expect(r.reread).not.toHaveBeenCalled()

        const r2 = reads()
        const re2 = createPoller(r2.reread, onFailed)
        re2.heard(2)
        await vi.advanceTimersByTimeAsync(REREAD_EVERY_MS)
        re2.stop()
        r2.answer(2)
        re2.heard(2)
        re2.again()
        await vi.advanceTimersByTimeAsync(30_000)
        expect(r2.reread).toHaveBeenCalledTimes(1)
        expect(onFailed).not.toHaveBeenCalled()
    })
})

describe("what the panel says of a translated read", () => {
    it("says how many lines are still to go, then names the server's model and nothing more", () => {
        expect(translationWords({ language: "Spanish", model: "qwen3:4b-instruct", pending: 2 })).toBe("Translating… 2 to go")
        expect(translationWords({ language: "Spanish", model: "qwen3:4b-instruct", pending: 1 })).toBe("Translating… 1 to go")
        expect(translationWords({ language: "Spanish", model: "qwen3:4b-instruct", pending: 0 })).toBe("Translated by qwen3:4b-instruct")
        // Two models on one transcript: the server's words as it wrote them.
        expect(translationWords({ language: "Spanish", model: "qwen3:4b-instruct, gpt-4o-mini", pending: 0 })).toBe("Translated by qwen3:4b-instruct, gpt-4o-mini")
    })

    it("offers the one list of languages captions and a doc's Translate offer", () => {
        expect(TRANSCRIPT_LANGUAGES).toBe(AI_LANGUAGES)
    })
})

describe("Export's asks in a language (MAIN 05:49): the same poller", () => {
    it("asks again 3 s after each answer with lines waiting, and stops at 0", async () => {
        const answers = [120, 60, 0]
        const ask = vi.fn(async () => answers.shift())
        const p = createPoller(ask, vi.fn(), { within: EXPORT_CAP_MS })
        p.again()
        await vi.advanceTimersByTimeAsync(0)
        expect(ask).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(REREAD_EVERY_MS - 1)
        expect(ask).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(1)
        expect(ask).toHaveBeenCalledTimes(2)
        await vi.advanceTimersByTimeAsync(REREAD_EVERY_MS)
        expect(ask).toHaveBeenCalledTimes(3)
        await vi.advanceTimersByTimeAsync(60_000)
        expect(ask).toHaveBeenCalledTimes(3)
    })

    it("a 429 waits its Retry-After before the next ask, never sooner than 3 s", async () => {
        const answers: Array<number | { retryAfter: number }> = [{ retryAfter: 20 }, { retryAfter: 1 }, 0]
        const ask = vi.fn(async () => answers.shift())
        createPoller(ask, vi.fn()).again()
        await vi.advanceTimersByTimeAsync(19_999)
        expect(ask).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(1)
        expect(ask).toHaveBeenCalledTimes(2)
        await vi.advanceTimersByTimeAsync(REREAD_EVERY_MS - 1)
        expect(ask).toHaveBeenCalledTimes(2)
        await vi.advanceTimersByTimeAsync(1)
        expect(ask).toHaveBeenCalledTimes(3)
    })

    it("gives up at its cap: no ask starts past it, and it says so once", async () => {
        const ask = vi.fn(async () => 5)
        const onGaveUp = vi.fn()
        createPoller(ask, vi.fn(), { within: EXPORT_CAP_MS, onGaveUp }).again()
        await vi.advanceTimersByTimeAsync(EXPORT_CAP_MS + 60_000)
        expect(onGaveUp).toHaveBeenCalledTimes(1)
        expect(ask.mock.calls.length).toBeLessThanOrEqual(EXPORT_CAP_MS / REREAD_EVERY_MS + 1)
        expect(ask.mock.calls.length).toBeGreaterThan(EXPORT_CAP_MS / REREAD_EVERY_MS - 2)
    })

    it("stop() between asks, or while one is out, means no ask after", async () => {
        let answer: (n: number) => void = () => undefined
        const ask = vi.fn(() => new Promise<number>((res) => (answer = res)))
        const p = createPoller(ask, vi.fn())
        p.again()
        p.stop()
        answer(3)
        await vi.advanceTimersByTimeAsync(60_000)
        expect(ask).toHaveBeenCalledTimes(1)
    })

    it("the cap is five minutes", () => {
        expect(EXPORT_CAP_MS).toBe(5 * 60_000)
    })
})

describe("Export in a language (exportIn, on the poller): a 429 read from the answer the ask already holds (MAIN 18 Nov (2))", () => {
    const busy = (after?: string) => ({
        isAxiosError: true,
        response: { status: 429, headers: after === undefined ? {} : { "retry-after": after }, data: { msg: "Too many requests." } },
    })
    /** One export: the first ask answered `first`, every later one saved; the asks so far and what it said. */
    function exporting(first: unknown) {
        const save = vi.fn().mockRejectedValueOnce(first).mockResolvedValue(undefined)
        const on = { waiting: vi.fn(), done: vi.fn(), failed: vi.fn() }
        exportIn(save, on)
        return { save, on }
    }

    it("Retry-After 7: the next ask 7 s after, and it says so", async () => {
        expect(exportIn).toBeTypeOf("function")
        const { save, on } = exporting(busy("7"))
        await vi.advanceTimersByTimeAsync(0)
        expect(save).toHaveBeenCalledTimes(1)
        expect(on.waiting).toHaveBeenLastCalledWith("The AI is busy; trying again in 7 s")
        await vi.advanceTimersByTimeAsync(6_999)
        expect(save).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(1)
        expect(save).toHaveBeenCalledTimes(2)
        expect(on.done).toHaveBeenCalledTimes(1)
        expect(on.failed).not.toHaveBeenCalled()
    })

    it("no Retry-After, or one not in seconds: the poller's own 3 s step", async () => {
        expect(exportIn).toBeTypeOf("function")
        for (const answer of [busy(), busy("Wed, 18 Nov 2026 09:00:07 GMT")]) {
            const { save, on } = exporting(answer)
            await vi.advanceTimersByTimeAsync(0)
            expect(on.waiting).toHaveBeenLastCalledWith("The AI is busy; trying again in 3 s")
            await vi.advanceTimersByTimeAsync(REREAD_EVERY_MS - 1)
            expect(save).toHaveBeenCalledTimes(1)
            await vi.advanceTimersByTimeAsync(1)
            expect(save).toHaveBeenCalledTimes(2)
            expect(on.done).toHaveBeenCalledTimes(1)
        }
    })
})

describe("Export in a language while lines wait (MAIN 05:49): what each answer means", () => {
    const answer = (status: number, data: object = {}, headers: object = {}) => ({ isAxiosError: true, response: { status, data, headers } })
    it("a 409 is lines to go by the server's count, and says so; with no count, no number", () => {
        expect(exportWait(answer(409, { msg: "Some lines are still being translated.", pending: 70 }))).toEqual({ pending: 70 })
        expect(exportWaitWords({ pending: 70 })).toBe("Translating… 70 lines to go")
        expect(exportWaitWords({ pending: 1 })).toBe("Translating… 1 line to go")
        expect(exportWait(answer(409, { msg: "Some lines are still being translated." }))).toEqual({ pending: null })
        expect(exportWaitWords({ pending: null })).toBe("Translating…")
    })
    it("a 429 waits its Retry-After in seconds; none, or an HTTP date, the poller's 3 s step; and says so", () => {
        expect(exportWait(answer(429, {}, { "retry-after": "20" }))).toEqual({ retryAfter: 20 })
        expect(exportWait(answer(429))).toEqual({ retryAfter: 3 })
        expect(exportWait(answer(429, {}, { "retry-after": "Wed, 18 Nov 2026 09:00:07 GMT" }))).toEqual({ retryAfter: 3 })
        expect(exportWaitWords({ retryAfter: 20 })).toBe("The AI is busy; trying again in 20 s")
    })
    it("any other failure is not a wait", () => {
        expect(exportWait(answer(400, { msg: "Translation is not in this edition." }))).toBeNull()
        expect(exportWait(answer(500))).toBeNull()
        expect(exportWait(new Error("Network Error"))).toBeNull()
    })
    it("lines still being translated (409) say the server's sentence with Try again; a language this edition or member can't have (400) says its words, no Try again; else as any export", () => {
        const wait = "Some lines are still being translated. Try again in a moment."
        expect(exportInFailure(answer(409, { msg: wait, pending: 3 }))).toEqual({ words: wait, retry: true })
        expect(exportInFailure(answer(400, { msg: "Translation is not in this edition." }))).toEqual({ words: "Translation is not in this edition.", retry: false })
        expect(exportInFailure(answer(500))).toEqual({ words: "Couldn't export the transcript.", retry: true })
    })
})
