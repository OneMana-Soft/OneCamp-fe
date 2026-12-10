"use client"

import { useSyncExternalStore } from "react"
import { COARSE_QUERY, rightPanelPlacement, shellBand, type ShellBand } from "@/lib/ui/shellBand"

// The window's width and pointer, kept while anything follows them and read
// afresh only when the window says they changed. A phone's Chrome lays the
// page out to answer innerWidth (components/activeTheme/ThemeColorMeta), and
// React reads a store again in each commit of a component that follows it:
// the Inbox's header read it inside its commits as it opened, a style
// recalculation and a layout each time (fluid-02).
let kept: { width: number; coarse: boolean } | null = null
let following = 0

function subscribe(onChange: () => void): () => void {
  const mq = window.matchMedia?.(COARSE_QUERY)
  const changed = () => {
    kept = null
    onChange()
  }
  following++
  window.addEventListener("resize", changed)
  mq?.addEventListener?.("change", changed)
  return () => {
    following--
    if (!following) kept = null
    window.removeEventListener("resize", changed)
    mq?.removeEventListener?.("change", changed)
  }
}

function screenNow(): { width: number; coarse: boolean } {
  if (kept) return kept
  const now = { width: window.innerWidth, coarse: !!window.matchMedia?.(COARSE_QUERY).matches }
  if (following) kept = now
  return now
}

const bandOf = (s: { width: number; coarse: boolean }): ShellBand => shellBand(s.width, s.coarse)
const snapshot = (): ShellBand => bandOf(screenNow())

/**
 * The shell band this screen is in (lib/ui/shellBand), followed as the window
 * or the pointer changes. A string, so a resize that keeps the band re-renders
 * nothing. "desktop" on the server: the shell only mounts in the browser.
 */
export function useShellBand(): ShellBand {
  return useSyncExternalStore(subscribe, snapshot, () => "desktop")
}

const placement = () => {
  const s = screenNow()
  return rightPanelPlacement(s.width, bandOf(s))
}

/**
 * Where the right panel opens on this screen (lib/ui/shellBand): beside the
 * page, or over it. "beside" on the server.
 */
export function usePanelPlacement(): "beside" | "over" {
  return useSyncExternalStore(subscribe, placement, () => "beside")
}
