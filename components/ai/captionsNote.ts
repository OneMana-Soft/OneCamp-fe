import type { AxiosError } from "axios"
import { unanswered } from "@/lib/http/answered"

/**
 * What a refused caption translation says (meet-06): never reached the server
 * (offline); refused for good, where a retry can't help (off: 400 "AI is not
 * enabled" or a body refused, 401, 403); or anything else, a 429 past the rate
 * limit or a 503 "try again" (busy), which the next tick retries.
 */
export function captionsNoteOf(error: unknown): "busy" | "offline" | "off" {
    if (unanswered(error)) return "offline"
    const status = (error as AxiosError)?.response?.status
    return status === 400 || status === 401 || status === 403 ? "off" : "busy"
}

/** Each note in words: quiet, and the captions stay as said. */
export const CAPTIONS_NOTE_WORDS = {
    busy: "Translation is busy. Captions show as said for now.",
    offline: "You're offline. Captions show as said.",
    off: "Translation isn't available here. Captions show as said.",
} as const
