/**
 * Work Commands (linear-27, A6): their words, keyed by their ids
 * (lib/work/workKeys, where their keys are). A command's words, its keys and
 * its mark are read from here by everything that shows them: the selection's
 * bar (components/task/BulkTaskBar), the palette's "This task" and "N
 * selected" actions (lib/work/taskPaletteEntries, handed PALETTE_WORDS), the
 * task's menus (components/rightPanel/RightPanelTaskHeader), the Display
 * menu (components/task/displayMenu) and the keys list behind "?"
 * (components/shortcuts/ShortcutsDialog, as it opens). Only those load it, a
 * list's first screen never: its keys are workKeys alone. Nothing else writes
 * a command's words (workCommandsGuard.test.ts holds every copy to these).
 */

import { chordWords, isMacLike } from "@/lib/keys/chord"
import type { PaletteGlyph } from "@/components/ui/paletteMark"
import { WORK_KEYS, type WorkCommandId, type WorkKeys } from "@/lib/work/workKeys"

export type { WorkCommandId } from "@/lib/work/workKeys"

/** A command's words: no keys here, they are workKeys' alone. */
export interface WorkWords {
  /** What the palette and the menus call it. */
  label: string
  /** The selection bar's word for it, where the bar has a button. */
  short?: string
  /** More words it is found by in the palette. */
  keywords: readonly string[]
  /** Its glyph in the palette (components/ui/paletteMark). */
  mark: PaletteGlyph
  /** What the keys list says it does, when that isn't its label. */
  does?: string
}

/** A command whole: its keys (workKeys) and its words. */
export type WorkCommand = WorkKeys & WorkWords

/** Every command's words, by its id: one entry for each, and no other (workCommandsGuard.test.ts). */
export const WORK_WORDS: Readonly<Record<WorkCommandId, WorkWords>> = {
  status: { label: "Change status…", short: "Status", keywords: ["status", "state", "done", "complete", "progress"], mark: "status" },
  assignee: { label: "Assign to…", short: "Assignee", keywords: ["assign", "assignee", "owner", "unassign", "who", "ai", "agent"], mark: "people" },
  take: { label: "Assign to me", keywords: ["take", "me", "mine", "self", "assign"], mark: "take", does: "Take it: assign it to yourself" },
  tags: { label: "Add or remove tag…", short: "Tags", keywords: ["tag", "tags", "label", "labels"], mark: "tag" },
  priority: { label: "Set priority…", short: "Priority", keywords: ["priority", "urgent", "high", "medium", "low"], mark: "priority" },
  due: { label: "Set due date…", short: "Due date", keywords: ["due", "date", "deadline", "today", "tomorrow", "week"], mark: "due" },
  cycle: { label: "Move to cycle…", short: "Cycle", keywords: ["cycle", "sprint", "iteration", "move"], mark: "cycle", does: "Move it into a cycle, on a project's backlog" },
  milestone: { label: "Move to milestone…", short: "Milestone", keywords: ["milestone", "release", "target", "move"], mark: "milestone", does: "Put it in one of the project's milestones" },
  "blocked-by": { label: "Mark as blocked by…", keywords: ["blocked", "blocker", "depends", "dependency", "relation", "waits"], mark: "blocked" },
  blocking: { label: "Mark as blocking…", keywords: ["blocking", "blocks", "dependency", "relation"], mark: "blocking" },
  remind: { label: "Remind me…", keywords: ["remind", "reminder", "snooze", "later", "save"], mark: "remind", does: "Remind me about it (Later)" },
  "copy-key": { label: "Copy key", keywords: ["copy", "key", "id"], mark: "key", does: "Copy the task's key" },
  "copy-link": { label: "Copy link", keywords: ["copy", "link", "url", "share"], mark: "link" },
  "copy-branch": { label: "Copy branch name", keywords: ["copy", "branch", "git", "github"], mark: "branch" },
  delete: { label: "Delete task", keywords: ["delete", "remove", "trash", "archive"], mark: "delete", does: "Delete it; Undo brings it back" },
  peek: { label: "Peek beside the list", keywords: ["peek", "preview", "side", "split"], mark: "peek", does: "Peek: the task beside the list, J and K move it along; Space or Esc closes it" },
  layout: { label: "Switch list and board", keywords: ["layout", "board", "list", "kanban", "swap"], mark: "layout" },
  "save-view": { label: "Save as view…", keywords: ["save", "view", "filter"], mark: "view" },
}

/** The one list, in the order the palette and the keys list show them: workKeys' order, each with its words. */
export const WORK_COMMANDS: readonly WorkCommand[] = WORK_KEYS.map((k) => ({ ...k, ...WORK_WORDS[k.id] }))

const BY_ID = new Map(WORK_COMMANDS.map((c) => [c.id, c]))

/** A command by its id. */
export function workCommand(id: WorkCommandId): WorkCommand {
  return BY_ID.get(id)!
}

/** A key as the keys list writes it: "Shift + D", "M then B", "Ctrl/⌘ + B". */
export function keyWords(key: string): string {
  return key
    .split(" ")
    .map((k) => chordWords(k))
    .join(" then ")
}

/** A command's keys as the keys list writes them: "D or Shift + D". */
export function commandKeyWords(c: WorkCommand): string {
  return c.keys.map(keyWords).join(" or ")
}

/**
 * A command's first key as the palette draws it, one cap a piece: "⇧ C",
 * "M B", "Ctrl ⇧ ." ("⌘ ⇧ ." on a Mac), "Space". Shift is ⇧ everywhere, as
 * the selection bar has always drawn it.
 */
export function hintCaps(c: WorkCommand, mac = isMacLike()): string[] {
  const key = c.keys[0]
  return key ? key.split(" ").flatMap((chord) => chord.split(/-(?!$)/).map((p) => capOf(p, mac))) : []
}

/** What the palette's task actions read of a command (lib/work/taskPaletteEntries PaletteWords), handed in by the surfaces that offer them. */
export const PALETTE_WORDS = { command: workCommand, caps: (c: WorkCommand) => hintCaps(c) }

/** The same as a menu's hint or a button's cap writes it: "⇧C", "M B", "Ctrl+⇧.", "⌘⇧.". */
export function keyHint(c: WorkCommand, mac = isMacLike()): string {
  const key = c.keys[0]
  if (!key) return ""
  return key
    .split(" ")
    .map((chord) =>
      chord
        .split(/-(?!$)/)
        .map((p, i, all) => capOf(p, mac) + (i < all.length - 1 && capOf(p, mac).length > 1 ? "+" : ""))
        .join(""),
    )
    .join(" ")
}

/** A command's keys as aria-keyshortcuts names them ("Control+Shift+.", "Meta+B"; a sequence's keys apart: "M B"). */
export function keyShortcuts(c: WorkCommand, mac = isMacLike()): string {
  const names: Record<string, string> = { Mod: mac ? "Meta" : "Control", Ctrl: "Control", Space: "Space" }
  return c.keys.map((k) => k.split(" ").map((chord) => chord.split(/-(?!$)/).map((p) => names[p] ?? (p.length === 1 ? p.toUpperCase() : p)).join("+")).join(" ")).join(" ")
}

function capOf(part: string, mac: boolean): string {
  switch (part) {
    case "Mod":
      return mac ? "⌘" : "Ctrl"
    case "Shift":
      return "⇧"
    case "Alt":
      return mac ? "⌥" : "Alt"
    case "Ctrl":
      return mac ? "⌃" : "Ctrl"
    case "Backspace":
      return "⌫"
    default:
      return part.length === 1 ? part.toUpperCase() : part
  }
}

/** The keys list's rows for the commands heard in these places, by their own words. */
export function commandShortcutRows(...where: NonNullable<WorkCommand["where"]>[]): { keys: string; does: string }[] {
  return WORK_COMMANDS.filter((c) => c.keys.length > 0 && where.includes(c.where ?? "list")).map((c) => ({ keys: commandKeyWords(c), does: c.does ?? c.label.replace(/…$/, "") }))
}
