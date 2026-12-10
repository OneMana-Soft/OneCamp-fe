"use client"

import { useEffect } from "react"
import { useStore } from "react-redux"
import { useAppRouter } from "@/lib/navigation/appRouter"
import { armGo, disarmGo, goArmed, goTarget, isTyping, pageTakesG } from "@/lib/goKeys"
import { chordMatches, isMacLike } from "@/lib/keys/chord"
import { onEscape } from "@/lib/keys/onEscape"
import { inAppDepth } from "@/lib/navigation/back"
import { showPageKeys } from "@/lib/shortcuts/pageGroups"
import { once } from "@/lib/lazy/once"
import { whenIdle } from "@/lib/whenIdle"
import { closeRightPanel, openRightPanel } from "@/store/slice/desktopRightPanelSlice"
import { openUI } from "@/store/slice/uiSlice"

let keys: typeof import("@/lib/keys/chatKeys") | undefined
export const loadKeys = once(() => import("@/lib/keys/chatKeys").then((m) => (keys = m)))

/**
 * What a page's own lazy keys take from the layout at run time (a conversation's message keys,
 * components/conversation/messageFocusKeys): the Go-to chord's state and the keys list. They ask with
 * this event and the answer comes in the dispatch, so no lazy chunk of theirs imports lib/goKeys or
 * lib/shortcuts/pageGroups: one that did gave them one more chunk group, and the layout's chunks
 * were cut again (+422 gz on every /app route, MAIN 03:0x 3 Dec).
 */
export const APP_KEYS_ASK = "onecamp:app-keys"
const hand = (e: Event) => (e as CustomEvent).detail?.({ goArmed, showPageKeys })

/** G then a letter goes to a page (lib/goKeys); never while typing. The key table (lazy) takes the rest. */
export function useAppKeys(enabled: boolean) {
  const router = useAppRouter()
  const store = useStore()
  useEffect(() => {
    if (!enabled) return
    const app = { push: router.push, store, chordMatches, isMacLike, isTyping, openUI, closeRightPanel, openRightPanel, inAppDepth }
    const onKey = (e: KeyboardEvent) => {
      // A whiteboard's tools and the calendar's Go to take G, wherever their focus sits.
      if (!(e.ctrlKey || e.metaKey || e.altKey || e.repeat || isTyping(e.target as Element | null) || pageTakesG(window.location.pathname))) {
        const now = Date.now()
        if (goArmed(now)) {
          disarmGo()
          const to = goTarget(e.key)
          if (to) {
            e.preventDefault()
            router.push(to)
          }
          return
        }
        if (e.key === "g" || e.key === "G") return armGo(now)
        disarmGo()
      }
      keys?.onKeyLast(e, app)
    }
    const stop = whenIdle(() => void loadKeys())
    // The table's Escape rows, Shift+Esc (Mark all read) among them: the one answer that hears a modified Escape.
    const off = onEscape("toast", Object.assign((e: KeyboardEvent) => keys?.onKey(e, app, true), { modified: true as const }))
    document.addEventListener("keydown", onKey)
    document.addEventListener(APP_KEYS_ASK, hand)
    return () => {
      stop()
      off()
      document.removeEventListener("keydown", onKey)
      document.removeEventListener(APP_KEYS_ASK, hand)
    }
  }, [enabled, router, store])
}
