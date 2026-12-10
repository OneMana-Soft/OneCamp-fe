/**
 * Keys on a list of tasks or a board, as Linear, GitHub and Gmail have them:
 * J and K (or the arrows) move, X selects, Enter opens, and a letter changes
 * a field of what is selected. Pure, for its test.
 */

import type { WorkCommandId } from "@/lib/work/workKeys"

export type ListField = "status" | "assignee" | "tags" | "priority" | "due" | "cycle" | "milestone"

/**
 * What every list's selection can change. A cycle is the backlog's alone: only it offers one. A milestone is a
 * project's: its lists offer one (PROJECT_FIELDS).
 */
export const LIST_FIELDS: readonly ListField[] = ["status", "assignee", "tags", "priority", "due"]

/** A project's lists: every list's fields, and its milestones. */
export const PROJECT_FIELDS: readonly ListField[] = [...LIST_FIELDS, "milestone"]

export type ListAction =
  | { type: "move"; by: 1 | -1; extend: boolean }
  | { type: "column"; by: 1 | -1 }
  | { type: "open" }
  | { type: "toggle" }
  | { type: "edit"; field: ListField }
  /** A Work Command that isn't a field's picker (lib/work/workKeys): I, H, M then B, Space, … */
  | { type: "command"; id: WorkCommandId }
  /** A sequence's first key (M): the next key says which command. */
  | { type: "arm"; key: string }

export interface Keys {
  key: string
  code?: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}

/**
 * The Work Commands' keys as a list reads them (lib/work/workKeys
 * LIST_COMMAND_KEYS), handed in by the lists that run them: this module is
 * the shell's ("?" shows its rows), which never carries the keys' table.
 */
export interface CommandKeys {
  /** The command a press runs on a list, or null; `after` is a sequence's first key pressed just before. */
  of(e: Keys, after: string | null): WorkCommandId | null
  /** Whether a press is a sequence's first key (M). */
  starts(e: Keys): boolean
}

const FIELD_IDS: ReadonlySet<string> = new Set<ListField>(["status", "assignee", "tags", "priority", "due", "cycle", "milestone"])

/**
 * What a key press means on a list, or null; `after` is a sequence's first
 * key pressed just before it (M). A task's keys are the Work Commands'
 * (lib/work/workKeys), read from `commands`; without them, as on a list that
 * runs none, they mean nothing here. The rest move and select. Other
 * modified keys belong to others (Ctrl/⌘ K, the split view's Ctrl + Alt).
 */
export function listKey(e: Keys, after: string | null = null, commands?: CommandKeys): ListAction | null {
  const id = commands?.of(e, after)
  if (id) return FIELD_IDS.has(id) ? { type: "edit", field: id as ListField } : { type: "command", id }
  if (after !== null || e.ctrlKey || e.metaKey || e.altKey) return null
  if (commands?.starts(e)) return { type: "arm", key: e.key }
  switch (e.key) {
    case "j":
    case "J":
    case "ArrowDown":
      return { type: "move", by: 1, extend: e.shiftKey }
    case "k":
    case "K":
    case "ArrowUp":
      return { type: "move", by: -1, extend: e.shiftKey }
    case "ArrowRight":
      return e.shiftKey ? null : { type: "column", by: 1 }
    case "ArrowLeft":
      return e.shiftKey ? null : { type: "column", by: -1 }
    case "Enter":
    case "o":
      return e.shiftKey ? null : { type: "open" }
    case "x":
      return { type: "toggle" }
  }
  return null
}

/** The id `by` steps from `current`, kept within the list; with none yet, the first (or the last, going up). */
export function stepIn(order: string[], current: string | null, by: 1 | -1): string | null {
  if (order.length === 0) return null
  const i = current === null ? -1 : order.indexOf(current)
  if (i < 0) return by > 0 ? order[0] : order[order.length - 1]
  return order[Math.min(order.length - 1, Math.max(0, i + by))]
}

/** Everything from `a` to `b`, both included, in the list's order: a run selected with Shift. */
export function rangeOf(order: string[], a: string, b: string): string[] {
  const i = order.indexOf(a)
  const j = order.indexOf(b)
  if (i < 0 || j < 0) return j < 0 ? [] : [b]
  return order.slice(Math.min(i, j), Math.max(i, j) + 1)
}

/**
 * On a board: the card at the same height in the nearest column `by` away
 * that has any, or the last card there if it is shorter. Columns that are
 * empty or folded are passed over.
 */
export function stepAcross(columns: string[][], current: string | null, by: 1 | -1): string | null {
  const from = current === null ? -1 : columns.findIndex((c) => c.includes(current))
  if (from < 0) return columns.find((c) => c.length > 0)?.[0] ?? null
  const row = columns[from].indexOf(current as string)
  for (let k = from + by; k >= 0 && k < columns.length; k += by) {
    if (columns[k].length > 0) return columns[k][Math.min(row, columns[k].length - 1)]
  }
  return current
}

/** A row of the keys list behind "?". */
export interface ShortcutRow {
  keys: string
  does: string
}

/**
 * The keys, for the list behind "?": moving and selecting, then every Work
 * Command's keys by their own words (lib/work/workWords commandShortcutRows,
 * which components/shortcuts/ShortcutsDialog loads as it opens), then the
 * project's manual order and Esc. The list's own rows are the shell's, as this
 * module is, so every list route shares its one copy.
 */
export function listShortcuts(commands: readonly ShortcutRow[]): ShortcutRow[] {
  return [
    { keys: "J / K (or ↓ / ↑)", does: "Move down or up a list or a board's column" },
    { keys: "← / →", does: "The next column on a board" },
    { keys: "Enter (or O)", does: "Open the task. J and K then move from task to task" },
    { keys: "X", does: "Select it. Shift + J / K, or Shift-click, selects a run; Ctrl/⌘-click picks" },
    ...commands,
    { keys: "Alt + ↓ / ↑", does: "Move it one place in a project's manual order" },
    { keys: "Esc", does: "Clear the selection, or close the peek" },
  ]
}
