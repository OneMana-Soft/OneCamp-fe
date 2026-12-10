"use client"

import { useEffect } from "react"

/**
 * The open view that owns a key-table row takes it while mounted: the table
 * (lib/keys/chatKeys) asks with emitChatKey from the conversation's root, and
 * `run` gets that root; `run` returning false leaves the key alone. Pass a
 * stable run.
 */
export function useChatKey(id: string, run: (at: EventTarget | null) => boolean | void) {
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<string>).detail === id && run(e.target) !== false) e.preventDefault()
    }
    window.addEventListener("chatkey", on)
    return () => window.removeEventListener("chatkey", on)
  }, [id, run])
}
