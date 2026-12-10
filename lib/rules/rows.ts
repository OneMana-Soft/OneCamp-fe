import type { CellField, RowSource, RuleAction, RuleCondition, RuleDraft, RuleTrigger } from "@/lib/rules/types"

/**
 * A table's rules (#83, rules83): the same rules on the same engine
 * (business/Workflow rowTrigger.go), about a row. A row is added or its cells
 * change; the rule tests the row's cells ("cell:<field id>", as text, case
 * aside) and sets cells of it, as its owner. Pure, and free of the tables
 * code: the table's dialog hands the builder its fields as a RowCatalogue
 * (lib/tables/ruleCatalogue), so the project's rules never load a table.
 */

/** The editor a field's value is in a rule: words, a number, one option, several, a tick, a day. */
export type CellKind = "text" | "number" | "option" | "options" | "checkbox" | "date"

/** One of the table's fields, as a rule offers it. */
export interface RowField {
  id: string
  name: string
  kind: CellKind
  /** An option field's labels: its cells hold the label. */
  options?: string[]
  /** Whether a rule may write it: stored, and not a link, a person or a file. */
  settable: boolean
}

/** What a table's rule can name: its fields, in the table's order. */
export interface RowCatalogue {
  fields: RowField[]
}

export const ROW_TRIGGERS: { value: RuleTrigger; label: string }[] = [
  { value: "row_created", label: "A row is added" },
  { value: "row_changed", label: "A row changes" },
]

export const isRowTrigger = (t: RuleTrigger) => t === "row_created" || t === "row_changed"

/** How a row came to be made, as a row_created rule may ask (business/RowLedger's actors). */
export const ROW_SOURCES: { value: RowSource; label: string; said: string }[] = [
  { value: "person", label: "A person", said: "by a person" },
  { value: "form", label: "A form", said: "from a form" },
  { value: "api", label: "The API", said: "through the API" },
  { value: "agent", label: "An agent", said: "by an agent" },
]

/** What a cell condition may test (business/Workflow cellOps), in the order the builder offers them. */
export const CELL_OPS: { op: RuleCondition["op"]; label: string }[] = [
  { op: "is", label: "is" },
  { op: "is_not", label: "isn't" },
  { op: "contains", label: "says" },
  { op: "not_contains", label: "doesn't say" },
  { op: "is_empty", label: "is empty" },
  { op: "is_set", label: "isn't empty" },
]

/** The most cells one step sets (business/Workflow maxCellsPerStep). */
export const MAX_CELLS = 20

const PREFIX = "cell:"
export const cellField = (id: string): CellField => `${PREFIX}${id}`
export const isCellField = (f: string): f is CellField => f.startsWith(PREFIX)
/** A cell condition's field id, "" for any other condition. */
export const cellIdOf = (f: string) => (isCellField(f) ? f.slice(PREFIX.length) : "")

/** A value a step writes into a field of its kind, to start from. */
export function cellStart(f: RowField): unknown {
  switch (f.kind) {
    case "option":
      return f.options?.[0] ?? ""
    case "options":
      return f.options?.length ? [f.options[0]] : []
    case "checkbox":
      return true
    case "number":
      return 0
    default:
      return ""
  }
}

/** A condition on a field (the first, when none is named), testing it is its first option, ticked, or some words. */
export function newCellCondition(cat: RowCatalogue, id?: string): RuleCondition {
  const f = cat.fields.find((x) => x.id === id) ?? cat.fields[0]
  const value = f?.kind === "option" || f?.kind === "options" ? (f.options?.[0] ?? "") : f?.kind === "checkbox" ? "true" : ""
  return { field: cellField(f?.id ?? ""), op: "is", value }
}

/** A step that sets the first field a rule may write. */
export function newSetCells(cat: RowCatalogue): RuleAction {
  const f = cat.fields.find((x) => x.settable)
  return { type: "set_cells", cells: f ? { [f.id]: cellStart(f) } : {} }
}

/** A new table rule: when a row is added, set a cell. */
export const rowBlankDraft = (cat: RowCatalogue): RuleDraft => ({
  name: "",
  is_active: true,
  trigger_type: "row_created",
  trigger_config: {},
  conditions: { match: "all", items: [] },
  actions: [newSetCells(cat)],
  else_actions: [],
})

/** A value as a sentence says it: a tick, a list, or the words themselves. */
export function cellValueText(v: unknown): string {
  if (v === true || v === "true") return "ticked"
  if (v === false || v === "false") return "not ticked"
  if (Array.isArray(v)) return v.map(String).join(", ")
  if (v == null || v === "") return "empty"
  return String(v)
}

/** What's missing in a table rule's steps before it saves, in words, or "". */
export function rowStepProblem(a: RuleAction): string {
  if (a.type !== "set_cells") return ""
  const cells = Object.entries(a.cells ?? {})
  if (!cells.length) return "Pick the cells the rule sets."
  if (cells.length > MAX_CELLS) return `A step sets at most ${MAX_CELLS} cells.`
  if (cells.some(([id, v]) => !id || (typeof v === "number" && !Number.isFinite(v)))) return "Fill in each cell it sets."
  return ""
}
