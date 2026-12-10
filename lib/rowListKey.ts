import { listKey, type Keys } from "@/lib/listKeys"

// Its own module: lib/listKeys loads with the shell, and only Home and Later need this.

/**
 * A hub list's rows (Home's What needs me now, Later), each a focusable row
 * with its own keys: J and K or the arrows move the focus to the next or the
 * previous of `rows`, Enter and O open the row's link. True when it took the
 * key, so the caller stops it there.
 */
export function rowListKey(e: Keys & { currentTarget: HTMLElement }, rows: readonly HTMLElement[]): boolean {
  const go = listKey(e)
  const row = e.currentTarget
  if (go?.type === "move") rows[rows.indexOf(row) + go.by]?.focus()
  else if (go?.type === "open") row.querySelector<HTMLAnchorElement>("a[href]")?.click()
  else return false
  return true
}
