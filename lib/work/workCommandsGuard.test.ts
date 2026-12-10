import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { listKey, listShortcuts } from "@/lib/listKeys"
import { LIST_COMMAND_KEYS, WORK_KEYS, commandOfKey } from "@/lib/work/workKeys"
import { WORK_COMMANDS, WORK_WORDS, commandKeyWords, commandShortcutRows, hintCaps, keyHint, workCommand } from "@/lib/work/workWords"

/** The keys list behind "?" as a list shows it. */
const LIST_SHORTCUTS = listShortcuts(commandShortcutRows("list", "toolbar"))

const press = (key: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; code: string }> = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
})

/** Every press a list could hear: each letter and digit, bare and with Shift, Space, and each with Ctrl or Alt. */
function everyPress() {
  const keys = [..."abcdefghijklmnopqrstuvwxyz0123456789", " ", "Backspace", "Enter", ".", ","]
  const out = []
  for (const k of keys) {
    for (const mods of [{}, { shiftKey: true }, { ctrlKey: true }, { ctrlKey: true, shiftKey: true }, { altKey: true }]) {
      const shifted = "shiftKey" in mods && k.length === 1 && /[a-z]/.test(k) ? k.toUpperCase() : k
      out.push(press(shifted, { ...mods, code: k === "." ? "Period" : k === "," ? "Comma" : undefined }))
    }
  }
  return out
}

// linear-27 A6: every task action is one Work Command, defined once: its id and keys in lib/work/workKeys (a list's
// first load), its words in lib/work/workWords, keyed by those ids. Every surface reads its words and keys from there.
describe("Work Commands", () => {
  it("are one definition each: unique ids, and no key heard in one place for two commands", () => {
    const ids = WORK_KEYS.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    const seen = new Map<string, string>()
    for (const c of WORK_COMMANDS)
      for (const k of c.keys) {
        const at = `${c.where ?? "list"}:${k.toLowerCase()}`
        expect(seen.get(at), `${k} is ${seen.get(at)}'s and ${c.id}'s`).toBeUndefined()
        seen.set(at, c.id)
      }
  })

  // The split's guard: the words are keyed by the keys' ids, one entry each and none over, and hold no key.
  it("have words for every id, and their keys live only in workKeys", () => {
    expect(Object.keys(WORK_WORDS).sort()).toEqual(WORK_KEYS.map((c) => c.id).sort())
    for (const [id, words] of Object.entries(WORK_WORDS)) {
      expect(Object.keys(words).filter((f) => !["label", "short", "keywords", "mark", "does"].includes(f)), `${id}'s words hold more than words`).toEqual([])
      expect(words.label, `${id} has no label`).toBeTruthy()
    }
    expect(WORK_COMMANDS.map((c) => [c.id, c.keys])).toEqual(WORK_KEYS.map((c) => [c.id, c.keys]))
    const root = join(__dirname, "..", "..")
    const words = readFileSync(join(root, "lib/work/workWords.ts"), "utf8")
    for (const c of WORK_KEYS) for (const k of c.keys) if (/[- ]/.test(k)) expect(words.includes(`"${k}"`), `workWords writes ${c.id}'s key "${k}"`).toBe(false)
    expect(/\bkeys:\s*\[/.test(words), "workWords lists keys of its own").toBe(false)
    const keys = readFileSync(join(root, "lib/work/workKeys.ts"), "utf8")
    for (const c of WORK_COMMANDS) expect(keys.includes(`"${c.label}"`), `workKeys writes "${c.label}"`).toBe(false)
  })

  it("answer each of their own keys, and the sequence's second key only after its first", () => {
    expect(commandOfKey(press("i"), "list", null, false)?.id).toBe("take")
    expect(commandOfKey(press("D", { shiftKey: true }), "list", null, false)?.id).toBe("due")
    expect(commandOfKey(press("b"), "list", "m", false)?.id).toBe("blocked-by")
    expect(commandOfKey(press("b"), "list", null, false)).toBeNull()
    expect(commandOfKey(press(" "), "list", null, false)?.id).toBe("peek")
    expect(commandOfKey(press("b", { metaKey: true }), "toolbar", null, true)?.id).toBe("layout")
    expect(commandOfKey(press("b", { ctrlKey: true }), "toolbar", null, false)?.id).toBe("layout")
    // A Mac's ⌥V types √: read by its place.
    expect(commandOfKey(press("√", { altKey: true, code: "KeyV" }), "toolbar", null, true)?.id).toBe("save-view")
    expect(commandOfKey(press(".", { metaKey: true, code: "Period" }), "task", null, true)?.id).toBe("copy-key")
    expect(commandOfKey(press(">", { metaKey: true, shiftKey: true, code: "Period" }), "list", null, true)?.id).toBe("copy-branch")
  })

  // The registry guard: a list key bound anywhere but workKeys (a case in lib/listKeys, a second map) answers a command
  // the registry doesn't, or one the keys list doesn't show.
  it("are the only task keys a list answers, and every one is in the keys list behind ?", () => {
    const listed = LIST_SHORTCUTS.map((r) => r.keys)
    for (const e of everyPress()) {
      for (const after of [null, "m"]) {
        const action = listKey(e, after, LIST_COMMAND_KEYS)
        if (!action || (action.type !== "edit" && action.type !== "command")) continue
        const id = action.type === "edit" ? action.field : action.id
        const c = commandOfKey(e, "list", after)
        expect(c?.id, `${JSON.stringify(e)} after ${after} answers ${id}, which isn't its Work Command's key`).toBe(id)
        expect(listed, `${id}'s keys aren't in the keys list`).toContain(commandKeyWords(workCommand(c!.id)))
      }
    }
    for (const c of WORK_COMMANDS.filter((c) => (c.where ?? "list") !== "task" && c.keys.length > 0)) expect(listed).toContain(commandKeyWords(c))
  })

  it("write their keys one way: words in the keys list, caps in the palette, a hint in menus and buttons", () => {
    expect(commandKeyWords(workCommand("due"))).toBe("D or Shift + D")
    expect(commandKeyWords(workCommand("blocked-by"))).toBe("M then B")
    expect(commandKeyWords(workCommand("layout"))).toBe("Ctrl/⌘ + B")
    expect(hintCaps(workCommand("cycle"), false)).toEqual(["⇧", "C"])
    expect(hintCaps(workCommand("copy-branch"), true)).toEqual(["⌘", "⇧", "."])
    expect(keyHint(workCommand("cycle"), false)).toBe("⇧C")
    expect(keyHint(workCommand("layout"), false)).toBe("Ctrl+B")
    expect(keyHint(workCommand("layout"), true)).toBe("⌘B")
    expect(keyHint(workCommand("blocking"), false)).toBe("M X")
  })

  // CODE-REVIEWER-849 item 4: the keys list said a list's delete asks first; it deletes at once, with Undo
  // (hooks/useDeleteTasks, and the panel's handleDeleteTask).
  it("say what their key does: delete goes at once, and Undo brings it back", () => {
    const row = LIST_SHORTCUTS.find((r) => r.keys === commandKeyWords(workCommand("delete")))
    expect(row?.does).toBe("Delete it; Undo brings it back")
    expect(LIST_SHORTCUTS.filter((r) => /confirm/i.test(r.does))).toEqual([])
  })

  // No second copy: the task surfaces read the commands' words and keys, never write their own.
  it("are written nowhere else: the task surfaces hold none of their labels or key literals", () => {
    const root = join(__dirname, "..", "..")
    const files = [
      "lib/listKeys.ts",
      "hooks/useListKeyboard.ts",
      "components/task/BulkTaskBar.tsx",
      "components/task/KeyboardList.tsx",
      "components/task/WorkToolbar.tsx",
      "lib/work/taskPaletteEntries.ts",
      "components/rightPanel/RightPanelTaskHeader.tsx",
      "components/rightPanel/taskPanelKeys.ts",
      "hooks/useLayoutKey.ts",
      "components/task/displayMenu.tsx",
      "components/shortcuts/ShortcutsDialog.tsx",
      "lib/work/listCommands.ts",
      "lib/work/workCode.ts",
      "components/task/bulkRelate.ts",
    ]
    for (const f of files) {
      const text = readFileSync(join(root, f), "utf8")
      for (const c of WORK_COMMANDS) expect(text.includes(`"${c.label}"`), `${f} writes "${c.label}"`).toBe(false)
      expect(/chordMatches\(\s*\w+\s*,\s*["'`]/.test(text), `${f} matches a chord of its own`).toBe(false)
      expect(/case "[a-z]":\s*\n?\s*return \{ type: "(edit|command)"/.test(text), `${f} binds a task key of its own`).toBe(false)
    }
  })
})
