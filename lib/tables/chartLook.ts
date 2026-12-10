// A table's chart as its view keeps it (TABLES-BOARDS-11): what it draws and by what, and its numbers from the
// view's own rows, through the query the grid asks (POST /tables/{id}/query): the view's filter, its rows grouped
// by the chart's field, the measure as each group's summary. A stacked chart groups by a second field too, a combo
// asks a second measure beside the first, a single number asks no group, and a scatter reads one window of the
// view's rows that have both its numbers (gsheets-views-03). Pure.

import { isNumeric, parseRowValues, type AggregateOp, type TableField, type TableRow } from "@/services/tableService"
import type { GroupCount, QuerySummaries } from "@/lib/querySpec/types"
import type { RowQueryAnswers, RowSpec, SpecFilter } from "@/lib/tables/query"
import type { ViewRules } from "@/lib/tables/viewRules"
import { MAX_DOTS } from "@/lib/utils/chartLimits"

/**
 * The two helpers a chart's numbers need, handed over by the table's page: the grid's own query (lib/tables/query,
 * in the page's chunk) and the grouped list's group names (lib/tables/groups, in the GroupHeaders chunk). Imported
 * here they would tie the chart's lazy chunk to lib/fieldTypes/registry, whose icons the /app shell shares, and
 * re-cut every /app route (UX-TB-H3 size-table-2); taken through the rules chunk they put lib/tables/groups in
 * every chunk that carries lib/tables/applyRules (UX-TB-H3 size-table-5).
 */
export interface ChartRules {
  rulesToSpec: typeof import("@/lib/tables/query").rulesToSpec
  groupLabel: typeof import("@/lib/tables/groups").groupLabel
}

export const CHART_TYPES = ["bar", "line", "area", "pie", "stacked", "combo", "scatter", "number"] as const
export type ChartType = (typeof CHART_TYPES)[number]
export const CHART_OPS: AggregateOp[] = ["count", "sum", "avg", "min", "max"]

/** What a view's chart draws: its kind, the field it groups rows by, its measure and the number field measured. */
export interface ChartLook {
  type: ChartType
  groupBy: string
  op: AggregateOp
  valueField: string
  /** Stacked: the field each bar is split by. */
  stackBy: string
  /** Combo: the line's measure, and the number field it measures. */
  op2: AggregateOp
  valueField2: string
  /** Scatter: the number fields across (x) and up (y). */
  xField: string
  yField: string
}

/** The most bars a chart draws; the rest of a count or a sum is one "Other". */
export const CHART_BARS = 50
/** The most dots a scatter draws: one window of the view's rows, the most the server's query answers at once. */
export const SCATTER_DOTS = MAX_DOTS
// The most stacks a bar is split into; past them, the rest of a count or a sum is one "Other" (eight colours in all).
const STACKS = 7

// What groups rows, for a chart that hasn't chosen: a choice, a person, a date.
const GROUPS = ["status", "select", "multi_select", "people", "person", "date"]

/** The look a view keeps, made good against the table's fields; the first field that groups rows, counted, when there's none. */
export function readChartLook(stored: unknown, fields: TableField[]): ChartLook {
  const byPosition = [...fields].sort((a, b) => a.position - b.position)
  const numbers = byPosition.filter(isNumeric)
  const s = (stored && typeof stored === "object" ? stored : {}) as Partial<Record<keyof ChartLook, unknown>>
  const has = (id: unknown, among: TableField[]) => typeof id === "string" && among.some((f) => f.id === id)
  const groupBy = has(s.groupBy, byPosition) ? (s.groupBy as string) : ((byPosition.find((f) => GROUPS.includes(f.type)) ?? byPosition[0])?.id ?? "")
  const second = (numbers[1] ?? numbers[0])?.id ?? ""
  return {
    type: CHART_TYPES.includes(s.type as ChartType) ? (s.type as ChartType) : "bar",
    groupBy,
    op: CHART_OPS.includes(s.op as AggregateOp) ? (s.op as AggregateOp) : "count",
    valueField: has(s.valueField, numbers) ? (s.valueField as string) : (numbers[0]?.id ?? ""),
    stackBy: has(s.stackBy, byPosition) && s.stackBy !== groupBy ? (s.stackBy as string) : (byPosition.find((f) => GROUPS.includes(f.type) && f.id !== groupBy)?.id ?? ""),
    op2: CHART_OPS.includes(s.op2 as AggregateOp) ? (s.op2 as AggregateOp) : "count",
    valueField2: has(s.valueField2, numbers) ? (s.valueField2 as string) : second,
    xField: has(s.xField, numbers) ? (s.xField as string) : (numbers[0]?.id ?? ""),
    yField: has(s.yField, numbers) ? (s.yField as string) : second,
  }
}

/** The measure in words: "Count of rows", "Sum of Amount", "Average of Amount", "Lowest Amount", "Highest Amount". */
export function measureWords(op: AggregateOp, field?: TableField): string {
  const name = field?.name ?? "a number field"
  return op === "count" ? "Count of rows" : op === "sum" ? `Sum of ${name}` : op === "avg" ? `Average of ${name}` : op === "min" ? `Lowest ${name}` : `Highest ${name}`
}

// The server's summary for each measure (business/RowQuery).
const FN: Record<Exclude<AggregateOp, "count">, string> = { sum: "sum", avg: "average", min: "min", max: "max" }
// A count's or a sum's rest adds up to one Other; an average's, a lowest's or a highest's doesn't.
const adds = (op: AggregateOp) => op === "count" || op === "sum"

/** The chart's query: the view's filter, its rows grouped by the chart's field(s), each measure a summary; null when the server can't answer it. */
export function chartSpec(using: ChartRules, rules: ViewRules, look: ChartLook, fields: TableField[], answers: RowQueryAnswers | null | undefined): RowSpec | null {
  if (look.type === "scatter") {
    // The view's rows in its own order, those with both numbers: the dots one window holds.
    const spec = using.rulesToSpec({ ...rules, groups: [] }, fields, answers)
    if (!spec) return null
    delete spec.groups
    const both: SpecFilter[] = [...new Set([look.xField, look.yField])].map((id) => ({ field: `field:${id}`, operator: "not_empty" }))
    return { ...spec, filter: { op: "and", filters: [...(spec.filter ? [spec.filter] : []), ...both] } }
  }
  const levels = look.type === "number" ? [] : look.type === "stacked" && look.stackBy ? [look.groupBy, look.stackBy] : [look.groupBy]
  const spec = using.rulesToSpec({ ...rules, sort: [], groups: levels.map((field) => ({ field, dir: "asc" as const })) }, fields, answers)
  if (!spec || (levels.length > 0 && !spec.groups)) return null
  if (levels.length === 0) delete spec.groups
  const measures: [AggregateOp, string][] = look.type === "combo" ? [[look.op, look.valueField], [look.op2, look.valueField2]] : [[look.op, look.valueField]]
  const summaries: { field: string; fns: string[] }[] = []
  for (const [op, id] of measures) {
    if (op === "count") continue
    const field = `field:${id}`
    const at = summaries.find((s) => s.field === field)
    if (!at) summaries.push({ field, fns: [FN[op]] })
    else if (!at.fns.includes(FN[op])) at.fns.push(FN[op])
  }
  if (summaries.length > 0) spec.summaries = summaries
  return spec
}

// A group's number for a measure: its count, or its summary of the number field.
function valueOf(g: { count: number; summaries?: QuerySummaries }, op: AggregateOp, id: string): number {
  if (op === "count") return g.count
  const v = g.summaries?.[`field:${id}`]?.[FN[op]]
  return typeof v === "number" ? v : 0
}

/**
 * The bars: each group's name and number, the largest CHART_BARS; the rest of a count or a sum as one Other, else left
 * out (others says how many). A combo's line is each kept group's second measure, its Other too when both add up.
 */
export function chartBars(using: ChartRules, groups: GroupCount[], look: ChartLook, fields: TableField[]): { labels: string[]; values: number[]; line?: number[]; others: number } {
  const by = fields.find((f) => f.id === look.groupBy)
  const combo = look.type === "combo"
  const all = groups
    .filter((g) => g.key.length === 1)
    .map((g) => ({ label: by ? using.groupLabel(by, g.key[0]) : g.key[0], value: valueOf(g, look.op, look.valueField), line: combo ? valueOf(g, look.op2, look.valueField2) : 0 }))
  const kept = all.length > CHART_BARS ? [...all].sort((a, b) => b.value - a.value).slice(0, CHART_BARS) : all
  const rest = all.length - kept.length
  const labels = kept.map((b) => b.label)
  const values = kept.map((b) => b.value)
  const line = kept.map((b) => b.line)
  const sum = (list: number[]) => list.reduce((s, v) => s + v, 0)
  if (rest > 0 && adds(look.op) && (!combo || adds(look.op2))) {
    labels.push("Other")
    values.push(sum(all.map((b) => b.value)) - sum(values))
    line.push(sum(all.map((b) => b.line)) - sum(line))
  }
  return combo ? { labels, values, line, others: rest } : { labels, values, others: rest }
}

/**
 * A stacked chart's bars and stacks: each first-level group a bar (the largest CHART_BARS), each second-level key a
 * series across them, the largest STACKS by their totals; the rest of a count or a sum is one Other stack.
 */
export function chartStacks(using: ChartRules, groups: GroupCount[], look: ChartLook, fields: TableField[]): { labels: string[]; series: { name: string; values: number[] }[]; others: number } {
  const by = fields.find((f) => f.id === look.groupBy)
  const split = fields.find((f) => f.id === look.stackBy)
  const tops = groups.filter((g) => g.key.length === 1).map((g) => ({ key: g.key[0], value: valueOf(g, look.op, look.valueField) }))
  const bars = tops.length > CHART_BARS ? [...tops].sort((a, b) => b.value - a.value).slice(0, CHART_BARS) : tops
  const cell = new Map<string, number>()
  const totals = new Map<string, number>()
  for (const g of groups) {
    if (g.key.length !== 2) continue
    const v = valueOf(g, look.op, look.valueField)
    cell.set(JSON.stringify(g.key), v)
    totals.set(g.key[1], (totals.get(g.key[1]) ?? 0) + v)
  }
  const keys = [...totals.keys()].sort((a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0))
  const kept = keys.length > STACKS + 1 ? keys.slice(0, STACKS) : keys
  const at = (bar: string, key: string) => cell.get(JSON.stringify([bar, key])) ?? 0
  const series = kept.map((key) => ({ name: split ? using.groupLabel(split, key) : key, values: bars.map((b) => at(b.key, key)) }))
  if (kept.length < keys.length && adds(look.op)) {
    const left = keys.slice(kept.length)
    series.push({ name: "Other", values: bars.map((b) => left.reduce((s, key) => s + at(b.key, key), 0)) })
  }
  return { labels: bars.map((b) => (by ? using.groupLabel(by, b.key) : b.key)), series, others: tops.length - bars.length }
}

/** A single number: the view's count of rows, or its measure over every row it keeps; null when there is none (no numbers). */
export function chartNumber(w: { total?: number; summaries?: QuerySummaries }, look: ChartLook): number | null {
  if (look.op === "count") return w.total ?? null
  const v = w.summaries?.[`field:${look.valueField}`]?.[FN[look.op]]
  return typeof v === "number" ? v : null
}

// A cell's number: a number, or text that is one.
const numberIn = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN)

/** A scatter's dots: each row with both numbers, named by its first field. */
export function chartPoints(rows: TableRow[], look: ChartLook, fields: TableField[]): { id: string; x: number; y: number; label: string }[] {
  const name = [...fields].sort((a, b) => a.position - b.position)[0]
  const out: { id: string; x: number; y: number; label: string }[] = []
  for (const r of rows) {
    const v = parseRowValues(r)
    const x = numberIn(v[look.xField])
    const y = numberIn(v[look.yField])
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    const n = name ? v[name.id] : undefined
    out.push({ id: r.id, x, y, label: typeof n === "string" || typeof n === "number" ? String(n) : "" })
  }
  return out
}
