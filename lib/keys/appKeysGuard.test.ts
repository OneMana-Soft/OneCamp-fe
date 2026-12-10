import { describe, expect, it } from "vitest"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { CHAT_KEYS } from "@/lib/keys/chatKeys"

/**
 * The app's keys are one table (lib/keys/chatKeys: the shell's listener runs
 * it, the shortcuts list reads it), so a key bound anywhere else is a key the
 * list can't name, or a second owner for one it does (slack-11, 7 Dec: "never
 * a second registry"). This reads every source file for a handwritten binding
 * of one of the table's chords: chordMatches(…, "<chord>"), or a key compared
 * with the chord's key on a line that holds its modifier. A page's own use of
 * a chord on that page alone, which comes first there (the shell answers last:
 * onKeyLast), is named here with why; nothing else may bind one.
 */

const ROOTS = ["app", "components", "hooks", "lib"]
const TABLE = "lib/keys/chatKeys.ts"

/** Each page's own use of a table chord, on its page only, and why it comes first there. */
const PAGE_OWN: Record<string, { chord: string; why: string }[]> = {
  "components/navigationBar/desktop/SettingsNav.tsx": [{ chord: "Mod-,", why: "On Settings, Ctrl/⌘+, finds a setting (its search); everywhere else it opens Settings." }],
  "components/docEditor/FindBar.tsx": [
    { chord: "Mod-f", why: "In a doc's find bar, Ctrl/⌘+F selects what it finds again: the doc's own find, never a conversation's." },
    { chord: "Mod-Shift-h", why: "In a doc's find bar, Ctrl/⌘+Shift+H opens replace, as every editor's: a doc has no huddle." },
  ],
  "components/minimal-tiptap/extensions/find-replace/findReplace.ts": [
    { chord: "Mod-Shift-h", why: "In a doc, Ctrl/⌘+Shift+H is find and replace, as every editor's: a doc has no huddle." },
  ],
  "components/docEditor/SelectionBar.tsx": [
    { chord: "Mod-Shift-m", why: "In a doc with text chosen, Ctrl/⌘+Shift+M comments on it (C1); with none chosen it goes to the Inbox." },
    { chord: "Mod-Shift-|", why: "In a doc with text chosen, Ctrl/⌘+Shift+\\ moves to the selection's bar (as Alt+F10); a doc has no last message." },
  ],
  "components/board/exportRecord.ts": [{ chord: "Mod-Shift-s", why: "On a board, Ctrl/⌘+Shift+S is Excalidraw's save to disk; everywhere else it opens Later." }],
}

function sources(): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name.startsWith(".")) continue
      const p = join(dir, name)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.tsx?$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.endsWith(".d.ts")) out.push(p)
    }
  }
  for (const r of ROOTS) walk(join(process.cwd(), r))
  return out
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** The table's chords the shell binds (never a row bound where it lives, a browser's, or an Escape's: lib/keys/escape has those). */
function boundChords(): string[] {
  return CHAT_KEYS.filter((r) => !r.own && !r.kept && !r.escape).flatMap((r) => [r.chord, ...(r.alt ?? [])])
}

/** Where a file binds `chord` by hand: its lines' numbers. */
function bindings(text: string, chord: string): number[] {
  const parts = chord.split(/-(?!$)/)
  const key = parts.pop()!
  const mod = parts.includes("Mod") || parts.includes("Ctrl") || parts.includes("Meta")
  const alt = parts.includes("Alt")
  const quoted = `["'\`]${esc(key)}["'\`]`
  const byName = new RegExp(`chordMatches\\([^)]*["'\`]${esc(chord)}["'\`]`, "i")
  const letter = /^[a-z]$/i.test(key)
  const shift = parts.includes("Shift")
  // A letter with Shift held is a capital: compared in lower case only through toLowerCase() (Ctrl+H, a picker's
  // move, is never Ctrl+Shift+H however its line tests Shift for Tab), or through a `key` the file lowered once
  // (const key = e.key.toLowerCase(): components/docEditor/SelectionBar's key === "m").
  const lowered = /\bkey\s*=\s*\w+\.key\.toLowerCase\(\)/.test(text)
  const byKey = letter
    ? shift
      ? new RegExp(
          `\\bkey\\.toLowerCase\\(\\)\\s*===?\\s*["'\`]${esc(key.toLowerCase())}["'\`]|\\bkey\\s*===?\\s*["'\`]${esc(key.toUpperCase())}["'\`]` +
            (lowered ? `|(?<![.\\w])key\\s*===?\\s*["'\`]${esc(key.toLowerCase())}["'\`]` : ""),
        )
      : new RegExp(`\\bkey(?:\\.toLowerCase\\(\\))?\\s*===?\\s*["'\`]${esc(key.toLowerCase())}["'\`]`)
    : new RegExp(`\\bkey\\s*===?\\s*${quoted}`)
  // A modifier as held (never one tested for being up: !e.ctrlKey), by name or as the line's own `mod`.
  const held = (line: string, name: string) => new RegExp(`(?<![!\\w.])(?:\\w+\\.)?${name}\\b`).test(line)
  const lines: number[] = []
  text.split("\n").forEach((line, i) => {
    const hasMod = (held(line, "ctrlKey") || held(line, "metaKey") || held(line, "mod")) && (!alt || held(line, "altKey"))
    // Shift as the chord has it: held for a Shift chord (or the key compared in capitals), not held for one without.
    const hasShift = shift ? held(line, "shiftKey") || new RegExp(`===?\\s*["'\`]${esc(key.toUpperCase())}["'\`]`).test(line) : !held(line, "shiftKey")
    if (byName.test(line) || (mod && hasMod && hasShift && byKey.test(line))) lines.push(i + 1)
  })
  return lines
}

describe("the app's keys are bound in one table", () => {
  it("binds none of the table's chords anywhere else, but a page's own named here", () => {
    const chords = boundChords()
    expect(chords.length).toBeGreaterThan(10)
    const found: string[] = []
    for (const file of sources()) {
      const rel = relative(process.cwd(), file)
      if (rel === TABLE) continue
      const text = readFileSync(file, "utf8")
      for (const chord of chords) {
        if (PAGE_OWN[rel]?.some((o) => o.chord === chord)) continue
        for (const line of bindings(text, chord)) found.push(`${rel}:${line} binds ${chord}`)
      }
    }
    expect(found).toEqual([])
  })

  it("names only page uses that are still there, each with why", () => {
    for (const [rel, own] of Object.entries(PAGE_OWN)) {
      const text = readFileSync(join(process.cwd(), rel), "utf8")
      for (const o of own) {
        expect(o.why.length, `${rel} ${o.chord}`).toBeGreaterThan(20)
        expect(boundChords(), `${o.chord} is a table chord`).toContain(o.chord)
        expect(bindings(text, o.chord).length, `${rel} still binds ${o.chord}`).toBeGreaterThan(0)
      }
    }
  })

  it("sees a binding by hand: by the chord's name, or by its key beside its modifier", () => {
    expect(bindings(`if (chordMatches(e, "Mod-Shift-k", mac)) open()`, "Mod-Shift-k")).toEqual([1])
    expect(bindings(`if ((e.metaKey || e.ctrlKey) && e.key === ",") go()`, "Mod-,")).toEqual([1])
    expect(bindings(`if (e.ctrlKey && e.key.toLowerCase() === "g") find()`, "Mod-g")).toEqual([1])
    expect(bindings(`if (mod && e.shiftKey && e.key.toLowerCase() === "m") inbox()`, "Mod-Shift-m")).toEqual([1])
    expect(bindings(`const key = e.key.toLowerCase()\nif (mod && e.shiftKey && key === "m") comment()`, "Mod-Shift-m")).toEqual([2])
    expect(bindings(`if (mod && e.shiftKey && e.key === "m") comment()`, "Mod-Shift-m")).toEqual([])
    // A key compared without its modifier is another key (a plain "g" is Go to's), a modifier tested for being up
    // is none, Shift must be as the chord has it, and a word in a string is no binding.
    expect(bindings(`if (e.key === "g") arm()`, "Mod-g")).toEqual([])
    expect(bindings(`if (!e.metaKey && !e.ctrlKey && e.key === "k") down()`, "Mod-Shift-k")).toEqual([])
    expect(bindings(`if ((e.key === "k") && (e.metaKey || e.ctrlKey) && !e.shiftKey) palette()`, "Mod-Shift-k")).toEqual([])
    expect(bindings(`return (e.key === 'Tab' && e.shiftKey) || (e.ctrlKey && e.key === 'h')`, "Mod-Shift-h")).toEqual([])
    expect(bindings(`const label = "Mod-g in words"`, "Mod-g")).toEqual([])
  })
})
