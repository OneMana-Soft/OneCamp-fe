/**
 * Words as the search index reads them (OpenSearch's standard analyzer), for
 * narrowing an answer while the next is on its way (fluid-13). The server's
 * query (business/GlobalSearch/compile.go) matches the last word as a prefix.
 */
export function searchWords(text: string): string[] {
    return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
}

// The last narrowing of an answer's hits, by that answer's list.
const lastKept = new WeakMap<object, unknown[]>()

/**
 * The hits for `answered` that hold every word of `typed`, when `typed` goes
 * on from it: the newer answer can't have more. Null after a deletion or an
 * edit. Only ever a subset of the hits the server returned.
 */
export function narrowHits<T>(hits: T[], answered: string, typed: string, textOf: (hit: T) => string): T[] | null {
    const before = searchWords(answered)
    const words = searchWords(typed)
    if (before.length === 0 || words.length < before.length) return null
    const goesOn = before.every((w, i) => (i === before.length - 1 ? words[i].startsWith(w) : words[i] === w))
    if (!goesOn) return null
    if (words.join(" ") === before.join(" ")) return hits
    const kept = hits.filter((hit) => {
        const have = searchWords(textOf(hit))
        return words.every((w) => have.some((h) => h.startsWith(w)))
    })
    // The same list when every hit still matches, so the rows drawn from it
    // have nothing to draw again.
    if (kept.length === hits.length) return hits
    // And the same list as the last narrowing of these hits when it kept the
    // same ones: each key narrowed to a new array, and the rows drew again
    // in a commit of their own for nothing (fluid-13: ~5 a phrase).
    const last = lastKept.get(hits) as T[] | undefined
    if (last && last.length === kept.length && last.every((hit, i) => hit === kept[i])) return last
    lastKept.set(hits, kept)
    return kept
}

/** Said while the text's own answer is due: a longer text can find more (hooks/useSearch.ts). */
export const answerDueLine = (text: string) => `Looking for “${text}”…`
