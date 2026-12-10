import { useCallback, useMemo, useRef } from "react"
import type { FlatItem } from "@/types/virtual"

/** The indexes a list keeps mounted, the same as a set, and each key's index: added to in place as rows mount. */
export interface KeptRows {
    at: number[]
    has: Set<number>
    index: Map<string, number>
}

/**
 * The rows a list keeps mounted: every row that has been mounted, the rows
 * named in `always`, and the first and last message rows. Pure.
 */
export function keptIndexes<T>(items: readonly FlatItem<T>[], mounted: ReadonlySet<string>, always: readonly string[]): KeptRows {
    const at: number[] = []
    const has = new Set<number>()
    const index = new Map<string, number>()
    const keep = (i: number) => {
        if (i < 0 || has.has(i)) return
        at.push(i)
        has.add(i)
    }
    let first = -1
    let last = -1
    items.forEach((item, i) => {
        index.set(item.key, i)
        if (item.type === "item") {
            if (first < 0) first = i
            last = i
        }
        if (mounted.has(item.key) || always.includes(item.key)) keep(i)
    })
    keep(first)
    keep(last)
    return { at, has, index }
}

/**
 * WHICH OF A CONVERSATION'S ROWS ARE MOUNTED (fluid-03 and fluid-04, 6 Dec
 * 2026). A row mounts when it first comes on screen, or into the overscan
 * beside it, and stays mounted from then on, wherever the list scrolls; the
 * virtualiser draws the rest only when they come near.
 *
 * The list used to keep every loaded row mounted (overscan 500, then every
 * index kept, 21 Oct), so that rows behind a scroll never came back mounted
 * afresh when it stopped, and a quoted message or a key's target was always
 * in the page. But it mounted every row a conversation had loaded each time
 * one opened: switching channels mounted all 50 of a channel's rows and all
 * 60 of a DM's (1,500 and 2,400 component renders, about 700 of them rows the
 * reader never scrolled to), and opening a thread re-laid every row read back
 * at the panel's width (350 rows, 700 renders).
 *
 * What is kept now: every row the virtualiser has mounted (by its key, so
 * older pages loading above don't move it), the rows named in `always` (a
 * link's message, your newest, for Up to edit it, and the screen a
 * conversation you come back to opens on), and the first and last
 * message rows, so Home and End and the newest's keys find a row in the
 * page. Each row's wrapper takes `mountRef` and carries its key
 * (data-row-key): the row says it mounted as it attaches, with no render.
 * That adds to the kept indexes in place, which the virtualiser reads on its
 * own next render, whether a scroll, a re-layout or the list brings it.
 * `reveal` keeps one row mounted ahead of a jump to it, and says where it is.
 */
export function useMountedRows<T>(items: readonly FlatItem<T>[], always: readonly (string | undefined)[]) {
    const mounted = useRef(new Set<string>())
    // The rows always kept, by their keys: a new array of the same keys keeps the same rows.
    const alwaysKey = always.filter((k) => k !== undefined).join("\n")
    const kept = useMemo(() => keptIndexes(items, mounted.current, alwaysKey ? alwaysKey.split("\n") : []), [items, alwaysKey])
    const keepKey = useCallback((key: string): number => {
        const i = kept.index.get(key) ?? -1
        if (i < 0) return i
        mounted.current.add(key)
        if (!kept.has.has(i)) {
            kept.at.push(i)
            kept.has.add(i)
        }
        return i
    }, [kept])
    const mountRef = useCallback((el: HTMLElement | null) => {
        const key = el?.dataset.rowKey
        if (key !== undefined) keepKey(key)
    }, [keepKey])
    // Whether a row is kept: drawn before the list is placed (MessageListVirtua).
    // The kept indexes as a set, as they are held: a new one with each `kept`.
    return { kept: kept.at, mountRef, reveal: keepKey, keeps: kept.has }
}
