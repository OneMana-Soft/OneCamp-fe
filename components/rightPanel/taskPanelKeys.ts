/**
 * A task's keys on its own panel or page (linear-27): the list's Work Command
 * keys (lib/work/workKeys) that the panel's "This task" offer has an entry
 * for, on a task opened from anywhere, a doc's task embed and a chat's task
 * card included. That is S (status), A (assignee), I (take), T or L (tags),
 * P (priority), Shift + C (cycle), Shift + M (milestone), Ctrl/⌘ + Shift + ,
 * (copy link), Ctrl/⌘ + Shift + . (copy branch) and Ctrl/⌘ + Backspace
 * (delete); Ctrl/⌘ + . (copy key) is the header's own
 * (components/rightPanel/RightPanelTaskHeader). A list's D and Shift + D (due),
 * H (remind) and M then B or X (relations) have no entry in the offer, so the
 * panel leaves them alone. Each key opens its command's entry in the palette
 * (lib/work/taskPaletteEntries), so the key, the palette and the panel's
 * menus run the one definition through the panel's own handlers: a change
 * only where the panel lets this person edit (the offer leaves it out
 * otherwise, and the palette then opens on Search).
 *
 * Heard while the focus is in the panel (or nowhere, with one task panel on
 * the page), never while typing, nor in a menu, a list box or after G. A
 * list's task in the panel is the list's to answer first (hooks/useListKeyboard
 * takes the key, which arrives here spent). It loads with the list's keys, in
 * their chunk (lib/work/listCommands), never on a task's first screen: the
 * panel hears its keys through lib/work/workCode onCommandKeys, which holds a
 * press that comes before the chunk.
 */

import { goArmed, isTyping } from "@/lib/goKeys"
import { openPalette } from "@/lib/ui/palette"
import { commandOfKey, type WorkCommandId } from "@/lib/work/workKeys"

/** The commands the panel's "This task" offer lists, so a key never opens an entry that isn't there. */
const ON_THE_PANEL: ReadonlySet<WorkCommandId> = new Set<WorkCommandId>(["status", "priority", "assignee", "tags", "cycle", "milestone", "take", "copy-link", "copy-branch", "delete"])

/**
 * The keys for the task panel `root`: a keydown's handler. No sequence: the offer has no entry a sequence's key (M,
 * then B or X) opens, so M arms nothing here and the key after it is its own.
 */
export function taskPanelKeys(root: HTMLElement): (e: KeyboardEvent) => void {
  return (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.repeat || goArmed() || isTyping(e.target as Element | null)) return
    if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) return
    const el = e.target instanceof Element ? e.target : null
    const nowhere = !el || el === document.body || el === document.documentElement
    if (nowhere ? document.querySelectorAll("[data-task-panel]").length !== 1 || !root.isConnected : !root.contains(el)) return
    if (el?.closest("[role=menu],[role=listbox],[role=combobox]")) return
    const c = commandOfKey(e, "list")
    if (!c || !ON_THE_PANEL.has(c.id)) return
    e.preventDefault()
    openPalette({ entry: `task:${c.id}` })
  }
}
