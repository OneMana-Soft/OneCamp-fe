"use client"

import { useEffect, type RefObject } from "react"
import { once } from "@/lib/lazy/once"
import { whenPrimed } from "@/components/message/primeActions"
import type { MessageKeys } from "@/components/conversation/messageFocusKeys"

let keys: MessageKeys | undefined

/** The message keys' own chunk (components/conversation/messageFocusKeys), with the Go-to chord's state and the shortcuts list, which the layout hands it at run time (appMessageKeys, hooks/useAppKeys): a chat page that imported them re-cut the layout's chunks (MAIN 00:4x 3 Dec), and so did the chunk (MAIN 03:0x 3 Dec); the registered words come in that chunk (lib/conversation/messageWords), never on the first load. */
export const loadMessageKeys = once(() =>
    import("@/components/conversation/messageFocusKeys").then((m) => (keys = m.appMessageKeys())),
)

/**
 * A conversation's message keys (slack-11 H4) on its list (`ref`, once it shows: `on`). The list is one Tab
 * stop from the start; the keys come in their own chunk, on the list's first focus, a key in its
 * conversation, or the page's first quiet moment on a computer (the one the rows build their toolbar in:
 * components/message/primeActions), and bind at once once they've come.
 */
export function useMessageFocus(ref: RefObject<HTMLElement | null>, on: boolean) {
    useEffect(() => {
        const list = ref.current
        if (!list || !on) return
        if (keys) return keys.bind(list)
        list.tabIndex = 0
        const scope = list.closest("[data-conversation]") ?? list
        let off: (() => void) | undefined
        let gone = false
        let cancelIdle = () => {}
        const listen = (add: boolean) => {
            if (add) {
                list.addEventListener("focusin", load)
                scope.addEventListener("keydown", load)
            } else {
                list.removeEventListener("focusin", load)
                scope.removeEventListener("keydown", load)
            }
        }
        const quit = () => {
            cancelIdle()
            listen(false)
        }
        // Asked once at a time, and listened for until they bind: they get the latest focus or key, so none made
        // while they are on their way is lost. A chunk that didn't come is asked for again on the next (lib/lazy/once forgets it).
        let latest: Event | undefined
        let asking = false
        function load(e?: Event) {
            latest = e ?? latest
            if (asking) return
            asking = true
            cancelIdle()
            loadMessageKeys().then(
                (k) => void (gone || (quit(), (off = k.bind(list!, latest)))),
                () => void (asking = false),
            )
        }
        listen(true)
        if (window.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? true) cancelIdle = whenPrimed(() => load())
        return () => {
            gone = true
            quit()
            off?.()
            list.removeAttribute("tabindex")
        }
    }, [ref, on])
}
