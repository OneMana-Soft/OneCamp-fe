/**
 * The Work Commands' code, loaded apart (linear-27): their keys
 * (lib/work/listCommands, with workKeys' table) and their words
 * (lib/work/workWords), each one chunk for every surface, fetched by the
 * surfaces that use them and never on a first screen. A list fetches the keys
 * as it mounts, a task as it opens; the surfaces that show words (the
 * selection's bar, the Display menu, the task's menus and its palette offer)
 * are handed them as they load or open.
 */

import { once } from "@/lib/lazy/once"

type ListCommands = typeof import("@/lib/work/listCommands")
type WorkWords = typeof import("@/lib/work/workWords")

let commands: ListCommands | undefined

/** Fetches the keys' chunk: once, and again after a fetch that failed (offline for a moment). */
export const loadListCommands: () => Promise<ListCommands> = once(() => import("@/lib/work/listCommands").then((m) => (commands = m)))

/** The keys' chunk, once it has landed. */
export const listCommandsNow = () => commands

/** The most presses held for the keys' chunk: a burst while it comes, never a page's worth. */
const HELD = 16

/**
 * Hears keys on `target` that `handle` answers with the keys' chunk, fetched
 * now if it isn't here. A press that comes before it lands is held, unless
 * `early` takes it at once (a list's moves need no chunk), then handed over
 * once it has: in order, each once. An Esc drops what's held, as it would
 * have cancelled them. Returns the unbind.
 */
export function onCommandKeys(target: Window | Document, handle: (code: ListCommands, e: KeyboardEvent) => void, early?: (e: KeyboardEvent) => boolean): () => void {
  let held: KeyboardEvent[] = []
  let live = true
  const land = () => {
    const was = held
    held = []
    if (live && commands) for (const e of was) handle(commands, e)
  }
  const drop = () => void (held = [])
  const onKey = (e: Event) => {
    const press = e as KeyboardEvent
    if (commands) return handle(commands, press)
    if (press.key === "Escape") return drop()
    // Once one is held, the rest wait behind it, so they're answered in the order they came.
    if ((held.length > 0 || !early?.(press)) && held.length < HELD) held.push(press)
    void loadListCommands().then(land, drop)
  }
  void loadListCommands().then(land, drop)
  target.addEventListener("keydown", onKey)
  return () => {
    live = false
    target.removeEventListener("keydown", onKey)
  }
}

let words: WorkWords | undefined

/** Fetches the words' chunk: after the keys' chunk, which holds the table they're written against (lib/work/listCommands loadWords). */
export const loadWorkWords = () => loadListCommands().then((code) => code.loadWords().then((m) => (words = m)))

/** The words, once their chunk has landed (lib/work/useWorkWords, for a surface that shows them once open). */
export const workWordsNow = () => words
