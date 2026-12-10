/**
 * Work Commands (linear-27, A6): every action on a task, defined once. This is
 * their ids and their keys, with the matchers that read a press: all a list's
 * first load needs, read by the list's keys (lib/listKeys, handed in by
 * hooks/useListKeyboard), the toolbar's layout keys (hooks/useLayoutKey,
 * components/task/WorkToolbar) and the task panel's
 * (components/rightPanel/taskPanelKeys). Their words (the palette's, the
 * menus', the keys list behind "?") are lib/work/workWords, keyed by these
 * ids, which only the surfaces that show words load. Nothing else binds a
 * task's key or writes its words (workCommandsGuard.test.ts holds every copy
 * to these).
 *
 * Who may run a command is the surface's own rule, the one its menu uses: a
 * change only on a task this person may edit (lib/work/access canEditTask, a
 * list's canEdit), Delete only where they may delete it (lib/work/canDelete),
 * the copies and Remind me wherever they can see the task (a reminder is the
 * person's own). The server checks every write as before.
 *
 * Pure data with its matchers: a list's first load carries it.
 */

import { chordMatches, isMacLike } from "@/lib/keys/chord"
import type { CommandKeys, ListField } from "@/lib/listKeys"

export type WorkCommandId =
  | ListField
  | "take"
  | "blocked-by"
  | "blocking"
  | "remind"
  | "copy-key"
  | "copy-link"
  | "copy-branch"
  | "delete"
  | "peek"
  | "layout"
  | "save-view"

export interface WorkKeys {
  id: WorkCommandId
  /**
   * Its keys in the app's chord notation (lib/keys/chord), the first the one
   * shown: "Shift-d", "Mod-b"; "m b" is M, then B. None: the palette's alone.
   */
  keys: readonly string[]
  /**
   * Where its keys are heard: a list of tasks ("list", the default), the task
   * that's open ("task": the panel's own), a list's toolbar ("toolbar").
   */
  where?: "list" | "task" | "toolbar"
}

/** The one list, in the order the palette and the keys list show them. */
export const WORK_KEYS: readonly WorkKeys[] = [
  { id: "status", keys: ["s"] },
  { id: "assignee", keys: ["a"] },
  { id: "take", keys: ["i"] },
  // T for tags; L as Linear and GitHub call them labels.
  { id: "tags", keys: ["t", "l"] },
  { id: "priority", keys: ["p"] },
  // Shift + D as well, as Linear has it.
  { id: "due", keys: ["d", "Shift-d"] },
  // Shift + C, as Linear has it: C alone makes a new task.
  { id: "cycle", keys: ["Shift-c"] },
  // Shift + M, as Linear has it: a milestone of the list's project.
  { id: "milestone", keys: ["Shift-m"] },
  // M, then B or X, as Linear marks a relation.
  { id: "blocked-by", keys: ["m b"] },
  { id: "blocking", keys: ["m x"] },
  { id: "remind", keys: ["h"] },
  { id: "copy-key", keys: ["Mod-."], where: "task" },
  { id: "copy-link", keys: ["Mod-Shift-,"] },
  // Ctrl/⌘ + . is the key's copy (Linear's ⌘. copies the ID); Shift with it, as Linear's, the branch.
  { id: "copy-branch", keys: ["Mod-Shift-."] },
  { id: "delete", keys: ["Mod-Backspace"] },
  // Space peeks, as Linear's: the task beside the list, in a side view.
  { id: "peek", keys: ["Space"] },
  { id: "layout", keys: ["Mod-b"], where: "toolbar" },
  { id: "save-view", keys: ["Alt-v"], where: "toolbar" },
]

/** The first key of a sequence ("m b"): a key that waits for the next. */
export const SEQUENCE_STARTS: ReadonlySet<string> = new Set(WORK_KEYS.flatMap((c) => c.keys.filter((k) => k.includes(" ")).map((k) => k.split(" ")[0])))

/** How long after a sequence's first key its second still counts (as G's, lib/goKeys). */
export const SEQUENCE_WINDOW_MS = 1200

type Press = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey"> & { code?: string }

/** Space is " " to a key event. */
const chordOf = (k: string) => (k === "Space" ? " " : k)

/** The places of the symbols a chord takes with Shift, which types another symbol there ("<" for ","). */
const SHIFTED_AT: Record<string, string> = { ".": "Period", ",": "Comma" }

/**
 * Whether a press is a chord (lib/keys/chord chordMatches). A symbol with
 * Shift is read by its place, as Shift changes what it types, and only with
 * Shift: Ctrl/⌘ + . alone is the key's copy (and the panel's), never the branch's.
 */
function pressMatches(e: Press, chord: string, mac: boolean): boolean {
  const parts = chord.split(/-(?!$)/)
  const key = parts[parts.length - 1]
  if (parts.includes("Shift") && SHIFTED_AT[key]) return e.shiftKey && e.code === SHIFTED_AT[key] && chordMatches({ ...e, key }, chord, mac)
  return chordMatches(e, chordOf(chord), mac)
}

/**
 * The command a press runs where it's heard (`where`), or null; `after` is a
 * sequence's first key pressed just before ("m"), whose second this press may
 * be. A press that starts a sequence answers null (SEQUENCE_STARTS). Pure.
 */
export function commandOfKey(e: Press, where: NonNullable<WorkKeys["where"]>, after: string | null = null, mac = isMacLike()): WorkKeys | null {
  for (const c of WORK_KEYS) {
    if ((c.where ?? "list") !== where) continue
    for (const k of c.keys) {
      const [first, second] = k.split(" ")
      if (second === undefined ? after === null && pressMatches(e, first, mac) : after === first && pressMatches(e, second, mac)) return c
    }
  }
  return null
}

/** Whether a press is a sequence's first key ("m", with no modifier). */
function startsSequence(e: Press): boolean {
  return !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && SEQUENCE_STARTS.has(e.key)
}

/** A list's keys for lib/listKeys listKey, handed in by the lists that run the commands (hooks/useListKeyboard). */
export const LIST_COMMAND_KEYS: CommandKeys = { of: (e, after) => commandOfKey(e, "list", after)?.id ?? null, starts: startsSequence }
