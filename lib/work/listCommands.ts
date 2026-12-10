/**
 * The Work Commands' keys where they're heard (linear-27), loaded apart: the
 * keys' table (lib/work/workKeys) with what a list does with a command beyond
 * its fields (the peek), the toolbar's keys (Ctrl/⌘ + B, Alt + V) and the open
 * task's (components/rightPanel/taskPanelKeys, Ctrl/⌘ + .). One chunk for
 * every list and task, fetched as one mounts (lib/work/workCode
 * loadListCommands); a press that comes before it lands is held there and
 * handed over in order, so a list's first screen carries no key table.
 */

import type { Store } from "@reduxjs/toolkit"
import type { RootState } from "@/store/store"
import { openRightPanel } from "@/store/slice/desktopRightPanelSlice"
import { closeSplit, openInSplit, replacePane, selectSplitOn, setActive } from "@/store/slice/splitActions"
import { isTyping } from "@/lib/goKeys"
import { commandOfKey } from "@/lib/work/workKeys"

export { LIST_COMMAND_KEYS, SEQUENCE_WINDOW_MS } from "@/lib/work/workKeys"
export { taskPanelKeys } from "@/components/rightPanel/taskPanelKeys"

/**
 * A list's peek (Space, hooks/useListKeyboard): the task opens in a side view
 * beside the list (split view; the panel where views can't sit side by side),
 * J and K move it along, and Space or Esc closes it. `view` is the list's own
 * side view, which stays the active one: the list keeps the keys, and `reveal`
 * keeps the focus on its row.
 */
export function listPeek(app: Store<RootState>, view: () => number, reveal: (id: string) => void) {
  // The task this list opened beside it, while that side view is open.
  let peeked: string | null = null
  const at = () => (peeked ? (app.getState().split?.panes ?? []).findIndex((p) => p.kind === "task" && p.id === peeked) : -1)
  const close = () => {
    const i = at()
    peeked = null
    if (i < 0) return false
    app.dispatch(closeSplit(i))
    return true
  }
  return {
    /**
     * Space (`e`), typed on a row: the task beside the list, or the peek that's open closed, and the key taken. On a
     * row's Select box, chip or button, Space is that control's (it ticks the box), so nothing here.
     */
    toggle(id: string, e: KeyboardEvent) {
      if (!(e.target instanceof Element) || !e.target.matches("[data-task-id]")) return
      e.preventDefault()
      if (close()) return
      if (!selectSplitOn(app.getState())) return void app.dispatch(openRightPanel({ taskUUID: id }))
      app.dispatch(openInSplit({ kind: "task", id }))
      peeked = id
      app.dispatch(setActive(view()))
      reveal(id)
    },
    /** The keys moved to `id`: an open peek follows. */
    follow(id: string) {
      const i = at()
      if (i < 0 || peeked === id) return
      app.dispatch(replacePane({ index: i, pane: { kind: "task", id } }))
      peeked = id
    },
    /** Esc: closes the peek, if one is open. */
    close,
  }
}

/** Not a toolbar's key: typed into a field, or in a dialog or a menu. */
const elsewhere = (e: KeyboardEvent) => {
  const at = e.target instanceof Element ? e.target : null
  return isTyping(at) || !!at?.closest("[role=dialog],[role=menu]")
}

/**
 * Whether a toolbar key is for the page `root` (its list page, its toolbar): the page is on screen (not a kept tab or
 * a view Focus set aside), and the key was typed in its view, or, typed outside every view (the body, the panel), its
 * view is the active one (split view: the side view SplitPane marks data-split-active, the store's split.active drawn;
 * none marked, the main view, MAIN's "-1"). With a project's page in a side view beside another list, only one
 * answers, as a list's own keys (hooks/useListKeyboard, which reads split.active from the store).
 */
function pageOf(e: KeyboardEvent, root: HTMLElement | null) {
  if (!root?.isConnected || root.checkVisibility?.() === false) return false
  // The body and the panel sit in no view: a key typed there is the active view's.
  const viewOf = (el: unknown) => (el as Element | null)?.closest?.("[data-split-view]")?.getAttribute("data-split-view")
  return (viewOf(e.target) ?? viewOf(document.querySelector("[data-split-active]")) ?? "-1") === (viewOf(root) ?? "-1")
}

/**
 * Ctrl/⌘ + B (hooks/useLayoutKey), as Linear's ⌘B: from the list to the board,
 * and from the board (or any other layout) back to the list. Not while typing
 * (an editor's Ctrl/⌘ + B is Bold), nor in a dialog or a menu, nor for a page
 * that isn't on screen in the active view (pageOf).
 */
export function layoutKey(
  e: KeyboardEvent,
  page: { current: { layout: string; onLayout: (next: "list" | "kanban") => void } },
  root: { current: HTMLElement | null },
) {
  if (e.defaultPrevented || e.repeat || commandOfKey(e, "toolbar")?.id !== "layout" || elsewhere(e) || !pageOf(e, root.current)) return
  e.preventDefault()
  page.current.onLayout(page.current.layout === "list" ? "kanban" : "list")
}

/**
 * Alt + V on the list's toolbar that is on screen in the active view
 * (components/task/WorkToolbar, `bar`; a kept tab's is hidden; pageOf): `save`
 * opens its Display menu naming a view, and says whether it had one to open.
 */
export function saveViewKey(e: KeyboardEvent, bar: HTMLElement | null, save: () => boolean) {
  if (e.defaultPrevented || commandOfKey(e, "toolbar")?.id !== "save-view" || elsewhere(e)) return
  if (pageOf(e, bar) && save()) e.preventDefault()
}

/** Ctrl/⌘ + . on an open task (components/rightPanel/RightPanelTaskHeader): its key's copy. */
export const isCopyKey = (e: KeyboardEvent) => commandOfKey(e, "task")?.id === "copy-key"

/**
 * The words' chunk (lib/work/workWords), fetched from here, so it comes after
 * this one and finds the keys' table (lib/work/workKeys) here: the table ships
 * once, in this chunk, rather than again in the words'. Every surface that
 * shows words fetches them this way (lib/work/workCode loadWorkWords, and "?").
 */
export const loadWords = () => import("@/lib/work/workWords")
