/**
 * What changed in a table since you last looked (claude-sheets-02): the cells
 * OneCamp's AI, an agent or an automation changed, as the server reads them
 * from the Row Ledger for the reader (only a table they may open, only its
 * fields now), and the stylesheet that marks them on the grid
 * (tr[data-row] > td[data-field]) and on the phone's list (li[data-row])
 * without drawing either again, as presence marks a cell. A mark is a soft
 * tint and a dot, never the colour alone: pointing at the cell, or the focus
 * in it, says who changed it and when ("Changed by AI for Asha · 12m ago"),
 * and the list says it all. In the trash part's chunk (ChangesPart), never the
 * table's first load.
 */

import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance"
import { whoDid } from "@/lib/tables/history"
import type { HistoryChange } from "@/lib/tables/ledger"
import { BELOW, ID, TAG, cssText, roomFor } from "@/lib/tables/cellTags"
import type { ActorKind } from "@/lib/tables/types"
import { agoOrDate } from "@/lib/utils/date/dateWords"
import { TableChangesRoutes } from "@/services/endpoints/tables.changes"

/** One change made since you looked: who, how and when, its row, and the change as a row's history says it. */
export interface UnseenItem {
  change_set: string
  seq: number
  kind: string
  actor_kind: ActorKind
  actor_id?: string
  actor_name?: string
  at: string
  row_id: string
  change: HistoryChange
}

/** A page of what changed since you looked; the first also says how many in all (count_over: more than that). */
export interface Unseen {
  since?: string
  count?: number
  count_over?: boolean
  items: UnseenItem[]
  more: boolean
}

/** A cell to mark (no field: the whole row), and who changed it last, how and when. */
export interface ChangeMark {
  row_id: string
  field?: string
  actor_kind: ActorKind
  actor_id?: string
  actor_name?: string
  at: string
}

/**
 * The most rows one read of marks asks about. Their ids go in the GET's URL, 37 characters each with its comma, and a
 * URL may be no longer than 16 KB (V-647): 400 ask about 14,800 characters, under the 15,000 tableService's ID_CHARS
 * keeps to for the same reason. The server takes up to 500.
 */
export const MARK_ROWS = 400

/**
 * A page of what changed since you looked, after the last change of the page before (none: the first page, counted).
 * countOnly reads the first page's count and seen point alone, no changes (items is empty): the header's count on
 * each open, without the list's read of a page with its values and names.
 */
export async function readUnseen(tableId: string, after?: Pick<UnseenItem, "change_set" | "seq">, countOnly = false): Promise<Unseen> {
  const q = countOnly ? "?count_only=1" : after ? `?after_set=${encodeURIComponent(after.change_set)}&after_seq=${after.seq}` : ""
  const res = await axiosInstance.get(`${TableChangesRoutes.GetTableChanges}/${tableId}/changes${q}`, OWN_ERRORS)
  return (res.data?.data as Unseen) ?? { items: [], more: false }
}

/** The cells to mark among rows (at most MARK_ROWS, the first of them). */
export async function readMarks(tableId: string, rows: readonly string[]): Promise<ChangeMark[]> {
  if (!rows.length) return []
  const ids = rows.slice(0, MARK_ROWS).join(",")
  const res = await axiosInstance.get(`${TableChangesRoutes.GetTableChangeMarks}/${tableId}/changes/marks?rows=${ids}`, OWN_ERRORS)
  return (res.data?.data as ChangeMark[] | null) ?? []
}

/**
 * You've seen what changed up to change set uptoSet: the newest change the list showed you (its first item's
 * change_set), never the moment you clicked, so a change made after the list was read stays marked. The server
 * never moves the point back, nor past now.
 */
export async function markSeen(tableId: string, uptoSet: string): Promise<void> {
  await axiosInstance.post(`${TableChangesRoutes.MarkTableChangesSeen}/${tableId}/changes/seen`, { upto_set: uptoSet }, OWN_ERRORS)
}

/** Who changed it, as a mark's label and the list say it after "Changed by": "AI for Asha", "an agent for Asha". */
export function changedBy(m: Pick<ChangeMark, "actor_kind" | "actor_name">): string {
  const who = whoDid(m)
  // "An agent for Asha" starts a line; after "Changed by" it reads "an agent".
  return who.startsWith("An ") ? `a${who.slice(1)}` : who
}

/** A mark's label: "Changed by AI for Asha · 12m ago". Pure given now. */
export function markLabel(m: ChangeMark, now: Date = new Date()): string {
  return `Changed by ${changedBy(m)} · ${agoOrDate(new Date(m.at), now)}`
}

/** The mark's tint and dot: the AI's dusk, softly, over the sheet in both themes; the dot sits in the cell's top left corner. */
const TINT = "background-image:linear-gradient(var(--changed),var(--changed))"
const CHANGED = "--changed:color-mix(in oklab,var(--camp-dusk) 13%,transparent)"
const DOT = `content:"";position:absolute;z-index:1;top:4px;left:4px;width:6px;height:6px;border-radius:9999px;background:var(--camp-dusk);pointer-events:none`
/** The list's row: the dot by its trailing edge's top (the row is positioned for it: a row with a colour is already). */
const ROW_DOT = `content:"";position:absolute;top:10px;right:10px;width:8px;height:8px;border-radius:9999px;background:var(--camp-dusk);pointer-events:none`

/**
 * The stylesheet that marks each changed cell, and each whole row made or
 * brought back, on the grid; and each row with a change on the phone's list.
 * Rows and fields are uuids or name nothing. A cell draws its dot and its
 * words in ::before (the frozen column's edge draws its shadow in ::after);
 * a list's row its dot in ::after. Cells that read the same label share one
 * rule, so a batch the AI wrote is a few rules, however many cells.
 */
export function changeMarksCss(marks: readonly ChangeMark[], now: Date = new Date()): string {
  const cells: string[] = []
  const firsts: string[] = []
  const rows = new Set<string>()
  const labels = new Map<string, string[]>()
  for (const m of marks) {
    if (!ID.test(m.row_id) || (m.field && !ID.test(m.field))) continue
    const td = m.field ? `td[data-field="${m.field}"]` : "td[data-field]"
    const cell = `tr[data-row="${m.row_id}"]>${td}`
    cells.push(cell)
    firsts.push(`tr[data-index="0"][data-row="${m.row_id}"]>${td}`)
    rows.add(m.row_id)
    const label = markLabel(m, now)
    labels.set(label, [...(labels.get(label) ?? []), cell])
  }
  if (!cells.length) return ""
  const after = (list: readonly string[], suffix: string) => list.map((c) => c + suffix).join(",")
  const all = `:is(${cells.join(",")})`
  const first = `:is(${firsts.join(",")})`
  let css = `.v3-grid{${CHANGED}}${all}{${TINT}}${all}::before{${DOT}}`
  // Its words hang off the cell's top edge (its bottom edge on the first row) while it's pointed at or holds the focus: room for them only then.
  css += roomFor(`${all}:hover`, `${first}:hover`) + roomFor(`${all}:focus-within`, `${first}:focus-within`)
  css += `${first}:is(:hover,:focus-within)::before{${BELOW}}`
  for (const [label, at] of labels) {
    const tag = `content:"${cssText(label)}";${TAG};width:auto;height:auto;top:auto;left:auto;background:var(--camp-dusk-ink);color:var(--camp-dusk-tint)`
    css += `${after(at, ":hover::before")},${after(at, ":focus-within::before")}{${tag}}`
  }
  const li = [...rows].map((r) => `li[data-row="${r}"]`)
  css += `${li.join(",")}{${CHANGED};${TINT};position:relative}${after(li, "::after")}{${ROW_DOT}}`
  return css
}
