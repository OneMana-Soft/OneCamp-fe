// Who else is on a table, and where (tables A7, Live Rows #65), drawn on the
// grid without drawing it again: one stylesheet of rules that find the cells
// by their row and field (tr[data-row] > td[data-field]). A cell someone has
// selected gets a ring in their hue, and their name when it's pointed at; one
// they're editing, a thicker ring and their name always. Pure.

import { firstNameOf } from "@/lib/personName"
import { personHue } from "@/lib/utils/getAvatarColor"
import { BELOW, ID, TAG, cssText, roomFor } from "@/lib/tables/cellTags"

/** One person on a table, and where. */
export interface TableHere {
  user: string
  name?: string
  row?: string
  field?: string
  editing?: boolean
  at: number
}

/** The stylesheet that marks each person's cell, others only (the caller leaves me out). */
export function presenceCss(people: TableHere[]): string {
  let css = ""
  for (const p of people) {
    if (!p.row || !p.field || !ID.test(p.row) || !ID.test(p.field)) continue
    const hue = personHue(p.name || p.user)
    const cell = `tr[data-row="${p.row}"]>td[data-field="${p.field}"]`
    const first = `tr[data-index="0"][data-row="${p.row}"]>td[data-field="${p.field}"]`
    css += `${cell}{box-shadow:inset 0 0 0 ${p.editing ? 2 : 1.5}px var(--camp-${hue})}` + roomFor(cell, first)
    // Their name: always on a cell they're editing; on one they've selected, while it's pointed at.
    const tag = `content:"${cssText(firstNameOf(p.name) || "Someone")}";${TAG};background:var(--camp-${hue}-ink);color:var(--camp-${hue}-tint)`
    css += p.editing
      ? `${cell}::before{${tag}}${first}::before{${BELOW}}`
      : `@media (hover:hover){${cell}:hover::before{${tag}}${first}:hover::before{${BELOW}}}`
  }
  return css
}
