import type { CaptionLine } from "@/lib/addOns/core"

/**
 * Translated live captions (meet-06, zoom-05 C2), the batcher: loaded only once
 * a viewer picks a language, and importing nothing at run time, so its chunk
 * reaches no shared core. Per viewer, at most ONE request every 3 s carries the
 * FINAL lines on screen that wait, in order, at most 50 texts and 8,000 bytes
 * (POST /ai/translate texts[], UserRateLimit 300 a member per 15 min); a burst
 * rides the next ticks and none is dropped. A refusal keeps the lines as said
 * with one note, and the next tick retries; one a retry can't fix stops it.
 */
export const CAPTIONS_TICK_MS = 3000
export const CAPTIONS_MAX_TEXTS = 50
export const CAPTIONS_MAX_BYTES = 8000

export type CaptionsNote = "busy" | "offline" | "off" | null
export type TranslateBatch = (texts: string[], target: string) => Promise<{ translations: string[]; model: string }>
export interface CaptionsTranslatorEvents {
    onTranslated: (done: Record<string, string>, model: string) => void
    /** Said when it changes: null once a request is answered again. */
    onNote: (note: CaptionsNote) => void
    /** What a refused request says (captionsNote): the caller's reading of its client's errors. */
    noteOf: (error: unknown) => Exclude<CaptionsNote, null>
}
export interface CaptionsTranslator {
    /** The final lines on screen now, in order; those not yet translated wait for the next tick. */
    offer: (lines: CaptionLine[]) => void
    stop: () => void
}

const utf8 = new TextEncoder()

/** The next request's lines: the first that wait, in order, while they fit; one too long for any request stays as said. Pure. */
export function nextBatch(waiting: CaptionLine[]): CaptionLine[] {
    const batch: CaptionLine[] = []
    let bytes = 0
    for (const line of waiting) {
        const size = utf8.encode(line.text).length
        if (size > CAPTIONS_MAX_BYTES) continue
        if (batch.length === CAPTIONS_MAX_TEXTS || bytes + size > CAPTIONS_MAX_BYTES) break
        batch.push(line)
        bytes += size
    }
    return batch
}

/** A reply with a translation short or over: none of the batch is placed (the order is never guessed). */
const MISCOUNTED = Symbol("miscounted")

export function createCaptionsTranslator(target: string, send: TranslateBatch, events: CaptionsTranslatorEvents): CaptionsTranslator {
    let shown: CaptionLine[] = []
    const done = new Set<string>()
    const seen = new Set<string>()
    let out = false
    let last = -Infinity
    let timer: ReturnType<typeof setTimeout> | null = null
    let stopped = false
    let note: CaptionsNote = null
    const say = (next: CaptionsNote) => {
        if (next === note) return
        note = next
        events.onNote(next)
    }
    const waiting = () => nextBatch(shown.filter((line) => !done.has(line.id)))
    const schedule = () => {
        if (stopped || out || timer || waiting().length === 0) return
        timer = setTimeout(tick, Math.max(0, last + CAPTIONS_TICK_MS - Date.now()))
    }
    const tick = async () => {
        timer = null
        const batch = waiting()
        if (stopped || out || batch.length === 0) return
        out = true
        last = Date.now()
        try {
            const { translations, model } = await send(
                batch.map((line) => line.text),
                target,
            )
            if (stopped) return
            if (translations.length !== batch.length) throw MISCOUNTED
            const got: Record<string, string> = {}
            batch.forEach((line, i) => {
                got[line.id] = translations[i]
                done.add(line.id)
            })
            say(null)
            events.onTranslated(got, model)
        } catch (error) {
            if (stopped) return
            const kind = error === MISCOUNTED ? "busy" : events.noteOf(error)
            say(kind)
            if (kind === "off") stopped = true
        } finally {
            out = false
            schedule()
        }
    }
    return {
        offer(lines) {
            // Each final line's arrival, once, for the walk's caption lag (the stage marks its translation's first paint).
            for (const line of lines) {
                if (seen.has(line.id)) continue
                seen.add(line.id)
                performance.mark(`captions:final:${line.id}`)
            }
            shown = lines
            schedule()
        },
        stop() {
            stopped = true
            if (timer) clearTimeout(timer)
            timer = null
        },
    }
}
