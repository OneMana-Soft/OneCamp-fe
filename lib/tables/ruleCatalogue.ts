import type { FieldOption, FieldType, TableField } from "@/services/tableService"
import type { CellKind, RowCatalogue, RowField } from "@/lib/rules/rows"

/**
 * A table's fields as its rules name them (#83, rules83; lib/rules/rows): what
 * a condition can test and what a step can set. A rule reads every cell as
 * text (business/Workflow cellText), so a link's, a file's or a person's cell,
 * which reads as ids, is offered to neither; a field worked out on each read
 * (a formula, a rollup, a number, a time stamp) is tested and never set.
 */
const KINDS: Partial<Record<FieldType, [CellKind, boolean]>> = {
  text: ["text", true],
  long_text: ["text", true],
  url: ["text", true],
  email: ["text", true],
  phone: ["text", true],
  number: ["number", true],
  rating: ["number", true],
  select: ["option", true],
  status: ["option", true],
  multi_select: ["options", true],
  checkbox: ["checkbox", true],
  date: ["date", true],
  duration: ["text", false],
  formula: ["text", false],
  rollup: ["text", false],
  autonumber: ["text", false],
  created_time: ["text", false],
  modified_time: ["text", false],
}

/**
 * The table's fields a rule offers, in the table's order; none in its trash. Pure.
 * optionsOf is services/tableService's, handed in by the table page: the rules'
 * lazy group (components/project/projectRuleDialogs) imports none of the
 * table's core, which would give its modules a new signature.
 */
export function ruleCatalogue(fields: TableField[], optionsOf: (f: TableField) => FieldOption[]): RowCatalogue {
  const out: RowField[] = []
  for (const f of [...fields].sort((a, b) => a.position - b.position)) {
    const kind = KINDS[f.type]
    if (!kind || f.deleted_at) continue
    const options = kind[0] === "option" || kind[0] === "options" ? optionsOf(f).map((o) => o.label) : undefined
    out.push({ id: f.id, name: f.name || "Untitled field", kind: kind[0], settable: kind[1], ...(options ? { options } : {}) })
  }
  return { fields: out }
}
