import { AI_LANGUAGES } from "@/lib/ai/languages"
import type { ExportIn, Poll, PollAnswer } from "@/lib/addOns/core"
import { exportFailure } from "@/lib/calls/transcriptCorrect"
import { apiErrorStatus, refusalReason } from "@/lib/utils/apiError"
import type { TranscriptTranslation } from "@/types/transcriptLine"

/*
 * A recording's transcript in another language (zoom-05 C2b), the part a
 * member loads by opening Translate: the languages, what the panel says of a
 * translated read, and the one poller for its re-reads and Export's asks
 * while lines wait (exportIn). Loaded lazily
 * (transcriptTranslateAddOn); it reaches no shared core.
 */

/** The languages offered, as captions and a doc's Translate offer them (one list). */
export const TRANSCRIPT_LANGUAGES: readonly string[] = AI_LANGUAGES

/** The least time between a translated read's answer and the next read. */
export const REREAD_EVERY_MS = 3000

/**
 * The one poller for a read in a language while its lines wait: the panel's
 * re-reads and Export's asks (MAIN 05:49). ONE ask at a time, the next 3 s
 * after an answer with lines waiting, or after a 429's Retry-After (never
 * sooner than 3 s), until none wait, an ask fails (onFailed, once; again()
 * asks at once), no ask can start inside `within` (onGaveUp, once), or
 * stop() (the panel closed, another language, Export's Cancel). heard() is
 * an answer the panel got by itself (a pick, a page): with lines waiting it
 * starts the clock, unless one already runs.
 */
export const createPoller: Poll = (ask, onFailed, { every = REREAD_EVERY_MS, within = Infinity, onGaveUp } = {}) => {
    const until = Date.now() + within
    let timer: ReturnType<typeof setTimeout> | undefined
    let asking = false
    let stopped = false
    const after = (ms: number) => {
        if (stopped || asking || timer !== undefined) return
        if (Date.now() + ms > until) {
            stopped = true
            onGaveUp?.()
        } else timer = setTimeout(() => void read(), ms)
    }
    const heard = (pending: number) => {
        if (pending > 0) after(every)
    }
    const read = async () => {
        timer = undefined
        if (stopped || asking) return
        asking = true
        let answer: PollAnswer
        try {
            answer = await ask()
        } catch {
            answer = undefined
        }
        asking = false
        if (stopped) return
        if (answer === undefined) onFailed()
        else if (typeof answer === "number") heard(answer)
        else after(Math.max(answer.retryAfter * 1000, every))
    }
    return {
        heard,
        again() {
            clearTimeout(timer)
            timer = undefined
            void read()
        },
        stop() {
            stopped = true
            clearTimeout(timer)
            timer = undefined
        },
    }
}

/** The longest Export in a language keeps asking while lines wait (MAIN 05:49), and what it says then. */
export const EXPORT_CAP_MS = 5 * 60_000
export const EXPORT_GAVE_UP = "Still translating; try Export again in a moment"

/** Why Export in a language asks again: lines to go (a 409, by the server's count, null where it gives none), or a 429's wait in seconds. */
export type ExportWait = { pending: number | null } | { retryAfter: number }

/**
 * What a failed ask in a language means for the next one, or null: a failure
 * exportInFailure words. A 429's wait is read from the answer the ask already
 * holds (the AxiosError's response): Retry-After in seconds, as our server
 * sends it; none, or an HTTP date, takes the poller's own 3 s step.
 */
export function exportWait(error: unknown): ExportWait | null {
    const status = apiErrorStatus(error)
    const answer = (error as { response?: { data?: { pending?: unknown }; headers?: Record<string, unknown> } } | null)?.response
    if (status === 409) {
        const n = answer?.data?.pending
        return { pending: typeof n === "number" && n >= 0 ? n : null }
    }
    if (status === 429) {
        const after = String(answer?.headers?.["retry-after"] ?? "").trim()
        return { retryAfter: /^\d+$/.test(after) ? Number(after) : REREAD_EVERY_MS / 1000 }
    }
    return null
}

export function exportWaitWords(wait: ExportWait): string {
    if ("retryAfter" in wait) return `The AI is busy; trying again in ${wait.retryAfter} s`
    return wait.pending === null ? "Translating…" : `Translating… ${wait.pending} ${wait.pending === 1 ? "line" : "lines"} to go`
}

/**
 * A failed export in a language: lines still being translated (409) and a
 * language this edition or member can't have (400) are the server's own
 * sentence, only the first worth another try; anything else as any export's.
 */
export function exportInFailure(error: unknown): { words: string; retry: boolean } {
    const status = apiErrorStatus(error)
    const said = status === 409 || status === 400 ? refusalReason(error) : undefined
    return said ? { words: said, retry: status === 409 } : exportFailure(error)
}

/**
 * Export in a language (zoom-05 C2b), on the one poller: save() at once, then
 * again while lines wait (a 409, by the server's count) or after a 429's wait,
 * saying so, until it lands (done), fails (failed, in words), or nothing could
 * start inside EXPORT_CAP_MS (failed, retry). stop() is Cancel, or the menu
 * closed: an ask still out then says nothing when it answers (CR-443).
 */
export const exportIn: ExportIn = (save, { waiting, done, failed }) => {
    let off = false
    const ask = async (): Promise<PollAnswer> => {
        try {
            await save()
            if (!off) done()
            return 0
        } catch (e) {
            if (off) return 0
            const wait = exportWait(e)
            if (!wait) {
                failed(exportInFailure(e))
                return undefined
            }
            waiting(exportWaitWords(wait))
            return "retryAfter" in wait ? wait : Math.max(1, wait.pending ?? 1)
        }
    }
    const poller = createPoller(ask, () => undefined, { within: EXPORT_CAP_MS, onGaveUp: () => failed({ words: EXPORT_GAVE_UP, retry: true }) })
    poller.again()
    return {
        ...poller,
        stop() {
            off = true
            poller.stop()
        },
    }
}

/** What the panel says of a read in a language: the lines still to go, then the server's model, as it wrote it, and nothing more. */
export function translationWords({ model, pending }: TranscriptTranslation): string {
    return pending > 0 ? `Translating… ${pending} to go` : `Translated by ${model}`
}
