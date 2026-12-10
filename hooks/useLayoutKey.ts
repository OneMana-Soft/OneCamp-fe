"use client"

import { useEffect, useRef } from "react"
import { onCommandKeys } from "@/lib/work/workCode"

/**
 * Ctrl/⌘ + B swaps a page's list and board, as Linear's ⌘B (its Work
 * Command, lib/work/workKeys "layout"): from the list to the board, and
 * from the board (or any other layout) back to the list. Not while typing
 * (an editor's Ctrl/⌘ + B is Bold), nor in a dialog or a menu, nor while the
 * page is out of sight, nor for a page in a view that isn't the active one (a
 * project's page in a side view draws its own key beside the main page's): the
 * page is the element the returned ref is on. The key is read in the list's
 * keys' chunk (lib/work/listCommands layoutKey), which holds a press that comes first.
 */
export function useLayoutKey(layout: string, onLayout: (next: "list" | "kanban") => void, enabled = true) {
  const root = useRef<HTMLDivElement>(null)
  const latest = useRef({ layout, onLayout })
  latest.current = { layout, onLayout }
  useEffect(() => (enabled ? onCommandKeys(window, (code, e) => code.layoutKey(e, latest, root)) : undefined), [enabled])
  return root
}
