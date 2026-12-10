import { expect, type Browser, type BrowserContext, type BrowserContextOptions, type Locator, type Page, type Request, type Route, type TestInfo } from "@playwright/test"

import { brokerOn, mqttConfig, SAM, stubBackend, type Answers } from "../stubbedApp"

/** A table's live messages' type (services/mqttService Table_Row, the backend's MESSAGE_TABLE_ROW). */
const TABLE_ROW = 26

/** A second person, for a table to have two editors. */
export const PRIYA = {
  user_uuid: "8a1d4e2b-6c3f-4b7a-9e5d-1f2a3b4c5d6e",
  user_name: "priya",
  user_full_name: "Priya Shah",
  user_email_id: "priya@example.com",
  user_is_admin: false,
}

export type Person = typeof SAM
type Values = Record<string, unknown>
interface Field {
  id: string
  name: string
  type: string
  config?: Record<string, unknown>
}
interface Row {
  id: string
  position: number
  values: Values
  updated_at: string
}

/** A view's query as the page sends it (POST /tables/{id}/query; business/QuerySpec's shape). */
type Condition = { field: string; operator: string; values?: ({ text: string } | { number: number })[] }
type Group = { op: "and" | "or" | "not"; filters: (Group | Condition)[] }
export interface ViewQuery {
  spec: {
    filter?: Group
    groups?: { field: string; desc?: boolean; collapsed?: string[]; granularity?: string }[]
    sorts?: { field: string; desc?: boolean }[]
    summaries?: { field: string; fns: string[] }[]
    /** The find box's words: the rows with every word in some cell, in any case (business/RowQuery searchSQL). */
    search?: string
  }
  cursor?: string
  /** A window at a place in the view's order (a jump, airtable-04): the answer says it back. */
  at?: number
  n: number
  count?: boolean
}

/** Where the table's files are served from in a test (a test answers it on its context). */
export const FILES_HOST = "https://files.e2e.test"

/** A window's cursor as a spec reads it: "after" the place in the table of the last row read before it (the row it names); "" for none. */
export function afterOf(cursor?: string): string {
  if (!cursor) return ""
  const keys = (JSON.parse(Buffer.from(cursor, "base64url").toString()) as { v: unknown[] }).v
  return `after ${keys[keys.length - 2]}`
}

/** Rows the bundle carries, as the API's does. */
const BUNDLE_ROWS = 500

/** The most rows, or cells, one read by id names (business/DataTable MaxRowsByID). */
const MOST_BY_ID = 500

/** Fields a row's own facts fill: its number, who made or last changed it, and when (business/DataTable rowStamp). */
const STAMPS = new Set(["autonumber", "created_time", "created_by", "modified_time", "modified_by"])

/**
 * Whether every read works a field out (business/DataTable readsWorkOut): a
 * formula, a rollup, a link to a table, or a row's stamp. A read of a row's
 * named cells (tables L1) carries these too, as a change may move them.
 */
const readsWorkOut = (f: Field) => f.type === "formula" || f.type === "rollup" || (f.type === "relation" && f.config?.target === "table") || STAMPS.has(f.type)

/** The least time a test that opens a table page has (attach). */
const PAGE_TEST_BUDGET = 90_000

/**
 * The order a sort puts text in, numbers by their value ("9" before "10"),
 * through one collator: localeCompare with a locale makes its own for each
 * comparison, so sorting a 100,000-row view took ~4.7 s (~0.16 s this way),
 * on the thread that runs the test's own waits.
 */
const TEXT_ORDER = new Intl.Collator("en", { numeric: true })

/** A table's fields as the API lists them, each config as stored text. */
const fieldsJson = (table: string, fields: Field[]) => fields.map((f, i) => ({ id: f.id, table_id: table, name: f.name, type: f.type, config: JSON.stringify(f.config ?? {}), position: i }))

/**
 * One table on a fake server that every browser in a test shares, answering
 * as the API does: the bundle (its first 500 rows and the count), the rows
 * endpoint, row writes and the table's own settings. It keeps every write, so
 * a test can say what each person sent. No live message reaches a page: each
 * holds its copy until it asks again, as when MQTT is down; unless the table
 * is live, when the page hears its topic and say() speaks there.
 */
export class TableServer {
  readonly id = "6c0f5a1e-2b3d-4e5f-8a9b-0c1d2e3f4a5b"
  name = "Deals"
  visibility: "workspace" | "private" = "workspace"
  readonly fields: Field[]
  rows: Row[]
  readonly writes: { kind: "create" | "patch" | "update" | "table" | "field" | "view" | "form" | "batch"; rowId?: string; body: Record<string, unknown> }[] = []
  /** The tables' trash (A2), as GET /tables/trash lists it: other tables, deleted. */
  readonly trash: { table: { id: string; name: string } & Record<string, unknown>; deleted_by_name?: string }[] = []
  /** The tables deleted for good from the trash (POST /tables/{id}/purge, V-121), in order. */
  readonly purged: string[] = []
  /** How many times the trash was read, and how many of the next reads fail with a server error (V-130). */
  trashReads = 0
  trashReadsFail = 0
  /** Trash tables whose base was deleted (airtable-17): their restore answers 409 base_deleted until a base is named. */
  readonly baseDeleted = new Set<string>()
  /** Each table restore from the tables' trash (POST /tables/{id}/restore): the table and its body. */
  readonly tableRestores: { id: string; body: Record<string, unknown> }[] = []
  /** When set, those reads are refused instead (403), with these words, as the server refuses one. */
  trashRefusal = ""
  /** The table's own forms (B5), as GET /tables/{id}/forms lists them. */
  readonly forms: Record<string, unknown>[] = []
  /** Its automations (#83, business/Workflow tableRules.go): its rules, what they did, and each write to them, in order. */
  readonly rules: Record<string, unknown>[] = []
  readonly ruleRuns: Record<string, unknown>[] = []
  readonly ruleWrites: { path: string; body: Record<string, unknown> }[] = []
  /** Other tables' fields, by table id, for a link's or a rollup's settings (tables B2). */
  readonly linked = new Map<string, Field[]>()
  /** Why the preview can't read a formula, by the formula's text, as the server says it; every other formula gives a number. */
  readonly previewErrors = new Map<string, string>()
  /**
   * The AI's formula for the editor's Write and Fix (POST /tables/{id}/formula/assist, claude-sheets-03), by the ask,
   * or by the formula for a fix (no ask): its formula, why, and the server's preview of it. An ask it has no answer
   * for is refused in the server's words for a second miss.
   */
  readonly assists = new Map<string, { formula: string; why: string; preview: { result: string; values: unknown[]; error?: string } }>()
  /** What the editor asked the AI, in order. */
  readonly assistAsks: Record<string, unknown>[] = []
  /** Rows' pages (rows as pages), by row: none until one is made, or a test seeds one. */
  readonly pages = new Map<string, { doc: string; body: string }>()
  /** The rows whose pages were made here. */
  readonly pagesMade: string[] = []
  /** Who else is on the table, and where (tables A7): set, the bundle names a presence topic and /presence answers them. */
  here: Record<string, unknown>[] | null = null
  /**
   * The table's cell index answers its views (tables T5c): the bundle says so,
   * and /query answers a view's windows in its order, as business/RowQuery
   * does, for the filters and sorts these tests use.
   */
  answersQuery = false
  /** More of the app's answers, beside the table's: a test's search (notion-db-13), say. */
  answers: Answers = {}
  /**
   * How many counts to come answer without their sums and groups, as
   * business/RowQuery does when those run past their budget (SummaryBudget,
   * V-48): the count and the window stand.
   */
  countsLeavingOut = 0
  /**
   * Why the server won't work out a view's window or count (business/RowQuery
   * ErrTooManyToWorkOut: a formula or a rollup past what one read works out),
   * by the query: in those words it answers a 422. None by default. A
   * formula or a rollup still being filled (airtable-03b) answers its words
   * with the code "working_out" and how far the fill has got.
   */
  refuses: (q: ViewQuery) => string | { msg: string; progress: { done: number; total: number } } | null = () => null
  /** How many windows of a view's rows answer a 500 (a server fault), before the refusals; none by default. */
  windowsFailing = 0
  /** How many grouped counts (a chart's numbers) answer a 500 (a server fault), before the refusals; none by default. */
  groupCountsFailing = 0
  /** Every view query a page sent, in order. */
  readonly queries: ViewQuery[] = []
  /** Each /aggregate asked (the chart's fallback when a view's rules can't go to the query). */
  readonly aggregates: Record<string, unknown>[] = []
  /** How many times a page read the table's bundle (GET /tables/<id>). */
  bundleReads = 0
  /** The workspace's optional features, as /config/client answers them (AI's, for an AI column's fill). */
  features: Record<string, boolean> | null = null
  /** The workspace's other tables, as GET /tables lists them after this one (a table's ⌘J switcher, airtable-04); a base_id puts one in a base (airtable-17). */
  others: { id: string; name: string; base_id?: string }[] = []
  /** The base this table is in (airtable-17): none is the Tables base, as a server before bases answered. */
  baseId?: string
  /**
   * Each Move to base asked (POST /tables/{id}/move, airtable-17), for any listed table. Until a move is sent again with
   * confirm, one that closes the table to someone answers 409 with moveLoses, as business/Base MoveTable does; then the
   * table is in the base it named.
   */
  readonly moves: Record<string, unknown>[] = []
  moveLoses: { workspace?: boolean; maker?: boolean } | null = null
  /**
   * Its record templates (airtable-17), as GET /tables/{id}/row-templates lists them by position: whoever edits the
   * rows reads and uses them (a reader who doesn't is refused 403 read_only), its managers make, change and delete
   * them, as business/DataTable rowTemplates.go decides. Each call is kept in templateAsks: its path after the
   * templates' and its body.
   */
  rowTemplates: { id: string; name: string; cells: Values; position: number }[] = []
  readonly templateAsks: { path: string; body: Record<string, unknown> }[] = []
  /**
   * Live (V-124): a page opened after this is set connects to a realtime
   * broker of the test's own (stubbedApp brokerOn) and hears the table's
   * topic, where say() sends what the server's fan-out would: to every page
   * open on the table.
   */
  live = false
  private readonly brokers: { publish(topic: string, payload: unknown): number; subscriptions(): string[] }[] = []
  /**
   * A column's AI fill (TABLES-LEAD-26): fillAnswers answer its requests in
   * turn (POST .../ai-fill), aiFill is the fill as GET /ai-fills lists it and
   * a stop stops, and undos keeps each change set an undo named.
   */
  readonly fillAnswers: Record<string, unknown>[] = []
  readonly fillAsks: Record<string, unknown>[] = []
  /** Whether the person manages the table, as the bundle says. */
  canManage = true
  /**
   * Whether the person edits the table's rows, as the bundle says (V-170): a
   * row write by one who doesn't is refused as the server refuses it (403,
   * read_only), and nothing is written.
   */
  canEdit = true
  /** Who edits the table's rows (V-170), as GET /tables/{id}/editing answers it and the bundle carries it for a manager. */
  editing: { general: "edit" | "comment"; people: { user_id: string; name: string; email: string; granted_at: string }[] } = { general: "edit", people: [] }
  /**
   * Whether no one chosen goes out as people: null, as a server before V-1459's
   * fix sends it (Go's empty slice), in the bundle and each /editing answer.
   */
  peopleAsNull = false
  /** Its edit rules (gsheets-collab-05), as GET /tables/{id}/edit-rules answers them and the bundle carries them for every member. */
  editRules: { rows_by: "anyone" | "owner_or_assignee"; assignee_field?: string; columns: Record<string, string[]> } = { rows_by: "anyone", columns: {} }
  /** Each PUT /tables/{id}/edit-rules body, in order. */
  readonly editRulesAsks: Record<string, unknown>[] = []
  /** Who added each row, by its id (SAM when not named). */
  readonly addedBy = new Map<string, string>()
  /** The words every row write is refused with, as an edit rule refuses it (none: rows are written). */
  refusedBy = ""
  /** Each POST /tables/{id}/editing body, in order. */
  readonly editingAsks: Record<string, unknown>[] = []
  /** Who edits the table's rows, as the server sends it. */
  private editingOut() {
    return this.peopleAsNull && this.editing.people.length === 0 ? { ...this.editing, people: null } : this.editing
  }
  /**
   * The table's saved views (migration 512), as the bundle lists them for its
   * reader: one made "personal" is the reader's own (owner_id), as on the server.
   */
  savedViews: { id: string; table_id: string; name: string; type: string; config: string; position: number; owner_id?: string; locked?: boolean }[] = []
  /** Its deleted views, newest first, as its trash lists them (H2b: a delete sets deleted_at, a restore clears it). */
  deletedViews: (TableServer["savedViews"][number] & { deleted_at: string })[] = []
  /** Each restore from the table's trash (POST /tables/{id}/trash/restore): its body, as sent. */
  readonly restores: Record<string, unknown>[] = []
  /** Each Excel export a page asked for (POST /tables/{id}/export): its body, as sent. */
  readonly exports: Record<string, unknown>[] = []
  /** The export answers as for a table the reader can't open: not found. */
  exportRefused = false
  /** Each export of every table a page asked for (POST /tables/export): its query, as sent. */
  readonly exportsAll: string[] = []
  /** The export of every table is refused in these words (a 422), as past what one workbook holds. */
  exportAllRefused: string | null = null
  /** The list of tables answers none, as for a reader who can open no table. */
  listsNoTable = false
  /** The export of every table answers only once this settles, so a test can see it while it runs. */
  exportAllHeld: Promise<void> | null = null
  private reader = ""
  aiFill: { id: string; table_id: string; field_id: string; started_by?: string; change_set?: string; total: number; asked: number; filled: number; state: string } | null = null
  readonly undos: string[] = []
  /**
   * Batches (POST .../rows/batch, tables G1): each body as sent; a number
   * column refuses text that isn't a number, cell by cell, as Batch does
   * (400 with errors); batchForbidden answers as for someone who can't
   * change the table (403). changeSets keeps what each batch and each cell's
   * edit changed, as the server's ledger does, so an undo takes it back: the
   * one it names, or with none named the latest (V-360: a Ctrl+Z pressed while
   * a fill was on its way took back the edit before it).
   */
  readonly batches: Record<string, unknown>[] = []
  batchForbidden = false
  readonly changeSets: { id: string; kind?: string; before: { id: string; values: Values }[]; created: string[]; deleted?: Row[]; undone?: boolean }[] = []
  /**
   * Steps over a view's rows (POST .../rows/transform, tables G2b): each body
   * as sent. A find, a dry run and a write answer whoever opens the table, as
   * the server's do (a write is a paste's, and whoever may open a table writes
   * its rows). A write keeps a change set (the values before, the rows deleted)
   * that one undo takes back.
   */
  readonly transforms: Record<string, unknown>[] = []

  constructor(fields: Field[], rows: Values[]) {
    // Its own copy: a field's change in one test isn't the next test's field.
    this.fields = fields.map((f) => ({ ...f, config: f.config ? { ...f.config } : undefined }))
    this.rows = rows.map((values, i) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, position: i, values, updated_at: new Date(0).toISOString() }))
  }

  /** A row's values now, on the server. */
  valuesOf(index: number): Values {
    return this.rows[index].values
  }

  /** The people a row's cells name, as the server names them for each reader (tables B1). */
  readonly people: Person[] = [SAM, PRIYA]

  /** What the server names a linked task, project, doc or board, by its id: a link is written as its id and type, and named on each read. */
  readonly names = new Map<string, string>()
  /** What the reader can't open, by its id: the server sends its link with no name, hidden (business/DataTable itemLinks). */
  readonly hidden = new Set<string>()

  /** A row's cells as a read gives them: people named, as the server names a link to people, and links to what names has. */
  private named(values: Values): Values {
    const kinds = new Set(["people", "created_by", "modified_by"])
    const out: Values = { ...values }
    for (const f of this.fields) {
      const refs = out[f.id]
      if (f.type === "relation" && Array.isArray(refs)) out[f.id] = refs.map((r: { id: string; type?: string; label?: string }) =>
          this.hidden.has(r.id) ? { id: r.id, type: r.type, hidden: true } : this.names.has(r.id) ? { ...r, label: this.names.get(r.id) } : r,
        )
      if (!kinds.has(f.type) || !Array.isArray(refs)) continue
      out[f.id] = refs.map((r: { id: string }) => {
        const who = this.people.find((p) => p.user_uuid === r.id)
        return who ? { id: r.id, type: "user", label: who.user_full_name } : { id: r.id, type: "user" }
      })
    }
    return out
  }

  /** What the rows read adds to a row beyond its values, by row id: its comment marks (comments, cell_comments). */
  readonly marks = new Map<string, Record<string, unknown>>()

  private rowJson(r: Row) {
    return { id: r.id, table_id: this.id, values: JSON.stringify(this.named(r.values)), position: r.position, created_at: r.updated_at, updated_at: r.updated_at, created_by: this.addedBy.get(r.id) ?? SAM.user_uuid, ...this.marks.get(r.id) }
  }

  private table() {
    return { id: this.id, name: this.name, visibility: this.visibility, created_by: SAM.user_uuid, created_at: new Date(0).toISOString(), updated_at: new Date().toISOString(), ...(this.baseId ? { base_id: this.baseId } : {}) }
  }

  /** A record templates' call (airtable-17): `rest` is the path after /row-templates. */
  private templates(rest: string[], method: string, body: Record<string, unknown>, json: (status: number, body: unknown) => Promise<void>) {
    if (method === "GET") {
      if (!this.canEdit) return json(403, { msg: "You can view this table", read_only: true })
      const at = new Date(0).toISOString()
      const out = [...this.rowTemplates].sort((a, b) => a.position - b.position).map((t) => ({ ...t, table_id: this.id, created_by: SAM.user_uuid, created_at: at, updated_at: at }))
      return json(200, { data: out })
    }
    this.templateAsks.push({ path: rest.join("/"), body })
    const t = rest[0] ? this.rowTemplates.find((x) => x.id === rest[0]) : undefined
    if (rest[1] === "use") {
      if (!this.canEdit) return json(403, { msg: "You can view this table", read_only: true })
      if (!t) return json(404, { msg: "template not found" })
      const r: Row = { id: `00000000-0000-4000-b000-${String(this.rows.length).padStart(12, "0")}`, position: this.rows.length ? Math.max(...this.rows.map((x) => x.position)) + 1 : 0, values: { ...t.cells, ...((body.values as Values) ?? {}) }, updated_at: new Date().toISOString() }
      this.rows.push(r)
      const set = `c${String(this.changeSets.length + 1).padStart(7, "0")}`
      this.changeSets.push({ id: set, kind: "create", before: [], created: [r.id] })
      return json(201, { data: { ...this.rowJson(r), change_set: set } })
    }
    if (!this.canManage) return json(403, { msg: "you can't change this table" })
    const named = (name: unknown, not?: string) => this.rowTemplates.some((x) => x.id !== not && x.name.toLowerCase() === String(name).trim().toLowerCase())
    if (rest.length === 0) {
      if (named(body.name)) return json(400, { msg: "Another template of this table has that name" })
      const made = { id: `7e000000-0000-4000-8000-${String(this.rowTemplates.length).padStart(12, "0")}`, name: String(body.name).trim(), cells: (body.cells as Values) ?? {}, position: this.rowTemplates.length }
      this.rowTemplates.push(made)
      return json(201, { data: made })
    }
    if (!t) return json(404, { msg: "template not found" })
    if (rest[1] === "delete") {
      this.rowTemplates = this.rowTemplates.filter((x) => x !== t)
      return json(200, { data: t })
    }
    if (body.name !== undefined && named(body.name, t.id)) return json(400, { msg: "Another template of this table has that name" })
    if (typeof body.name === "string") t.name = body.name.trim()
    if (typeof body.position === "number") t.position = body.position
    return json(200, { data: t })
  }

  private bundle() {
    const rows = [...this.rows].sort((a, b) => a.position - b.position)
    return {
      table: this.table(),
      fields: fieldsJson(this.id, this.fields),
      views: this.savedViews,
      rows: rows.slice(0, BUNDLE_ROWS).map((r) => this.rowJson(r)),
      can_manage: this.canManage,
      can_edit: this.canEdit,
      ...(this.canManage ? { editing: this.editingOut() } : {}),
      ...(this.editRules.rows_by === "owner_or_assignee" || Object.keys(this.editRules.columns).length ? { edit_rules: this.editRules } : {}),
      mqtt_topic: `table/${this.id}`,
      ...(this.here ? { presence_topic: `here/${this.id}` } : {}),
      rows_truncated: rows.length > BUNDLE_ROWS,
      row_count: rows.length,
      ...(this.answersQuery ? { row_query: { indexed: true, sorts_text: true } } : {}),
    }
  }

  /** A cell's text as a filter or a sort on the server reads it: trimmed, in lower case. */
  private textOf(r: Row, field: string): string {
    const v = r.values[field.replace(/^field:/, "")]
    return v === undefined || v === null ? "" : String(v).trim().toLowerCase()
  }

  /** Whether a row passes a filter: the operators these tests send, on text and numbers, and a people cell on me. */
  private passes(r: Row, f: Group | Condition): boolean {
    if ("op" in f) {
      if (f.op === "not") return !f.filters.every((g) => this.passes(r, g))
      return f.op === "and" ? f.filters.every((g) => this.passes(r, g)) : f.filters.some((g) => this.passes(r, g))
    }
    const have = this.textOf(r, f.field)
    const want = f.values?.[0]
    if (want && "number" in want) {
      const n = Number(r.values[f.field.replace(/^field:/, "")])
      if (!Number.isFinite(n)) return f.operator === "is_not"
      return { is: n === want.number, is_not: n !== want.number, gt: n > want.number, lt: n < want.number, gte: n >= want.number, lte: n <= want.number }[f.operator] ?? true
    }
    const w = want && "text" in want ? want.text.trim().toLowerCase() : ""
    // QuerySpec Me: whoever asks, as the API reads it for the reader.
    if (w === "@me") {
      const named = ((r.values[f.field.replace(/^field:/, "")] ?? []) as { id: string }[]).some((p) => p.id === this.reader)
      return f.operator === "is_not" ? !named : named
    }
    switch (f.operator) {
      case "contains":
        return have.includes(w)
      case "is":
        return have === w
      case "is_not":
        return have !== w
      case "empty":
        return have === ""
      case "not_empty":
        return have !== ""
    }
    return true
  }

  /** Views worked out, by spec, until the next write: a deep scroll asks for many windows of one view. */
  private readonly views = new Map<string, { rows: Row[]; at: number }>()

  /** A view's rows in its order: its filter, then its sorts (blanks last), then the table's order. */
  /** A view's summaries as business/RowQuery works out the bar's defaults: a number's sum (null of none), the rows' count and a field's filled. */
  private summed(asks: { field: string; fns: string[] }[], rows: Row[]) {
    return Object.fromEntries(
      asks.map((a) => {
        const nums = rows.map((r) => r.values[a.field.replace(/^field:/, "")]).filter((v): v is number => typeof v === "number")
        const of = (fn: string) => (fn === "sum" ? (nums.length ? nums.reduce((s, n) => s + n, 0) : null) : fn === "count" ? rows.length : fn === "filled" ? nums.length : null)
        return [a.field, Object.fromEntries(a.fns.map((fn) => [fn, of(fn)]))]
      }),
    )
  }

  private viewOf(spec: ViewQuery["spec"]): Row[] {
    const key = JSON.stringify(spec)
    const kept = this.views.get(key)
    if (kept && kept.at === this.writes.length && kept.rows.length <= this.rows.length) return kept.rows
    const rows = this.worked(spec)
    this.views.set(key, { rows, at: this.writes.length })
    return rows
  }

  /** A row's key at each group level, as business/RowQuery keys a choice or a number: its value as it is ("" for none). */
  private pathOf(r: Row, groups: NonNullable<ViewQuery["spec"]["groups"]>): string[] {
    return groups.map((g) => {
      const v = r.values[g.field.replace(/^field:/, "")]
      return v === undefined || v === null ? "" : String(v)
    })
  }

  /** A group level's order of a key: a choice's by its options' place, anything else by its text. */
  private placeOf(field: string, key: string): string | number {
    const options = this.fields.find((f) => `field:${f.id}` === field)?.config?.options as { label: string }[] | undefined
    const at = options ? options.findIndex((o) => o.label === key) : -1
    return at >= 0 ? at : key.toLowerCase()
  }

  /** A view's levels of order: its groups, then its sorts. */
  private levelsOf(spec: ViewQuery["spec"]) {
    return [...(spec.groups ?? []).map((g) => ({ field: g.field, desc: g.desc, group: true })), ...(spec.sorts ?? [])]
  }

  /** A row's keys in a view's order: a key at each level, then its place in the table and its id. */
  private keysOf(spec: ViewQuery["spec"], r: Row): (string | number)[] {
    return [...this.levelsOf(spec).map((s) => ("group" in s ? this.placeOf(s.field, this.pathOf(r, [s])[0]) : this.textOf(r, s.field))), r.position, r.id]
  }

  /** Two rows' keys in a view's order: at each level blanks last, the other way where it says desc; then the table's order. */
  private compareKeys(spec: ViewQuery["spec"], a: (string | number)[], b: (string | number)[]): number {
    const levels = this.levelsOf(spec)
    for (let k = 0; k < levels.length; k++) {
      const x = a[k]
      const y = b[k]
      if ((x === "") !== (y === "")) return x === "" ? 1 : -1
      const c = typeof x === "number" && typeof y === "number" ? x - y : TEXT_ORDER.compare(String(x), String(y))
      if (c !== 0) return levels[k].desc ? -c : c
    }
    const n = levels.length
    return Number(a[n]) - Number(b[n]) || (a[n + 1] < b[n + 1] ? -1 : a[n + 1] > b[n + 1] ? 1 : 0)
  }

  /**
   * Where a window goes on from: the first of a view's rows (in its order) after the row its cursor names, by that
   * row's keys, as business/RowQuery reads a keyset cursor; so a row deleted or made before it moves nothing on.
   * -1 for a cursor that isn't a view's (the server's ErrBadCursor).
   */
  private after(spec: ViewQuery["spec"], shown: Row[], cursor: string): number {
    let keys: unknown
    try {
      keys = (JSON.parse(Buffer.from(cursor, "base64url").toString()) as { v?: unknown }).v
    } catch {
      return -1
    }
    if (!Array.isArray(keys) || keys.length !== this.levelsOf(spec).length + 2) return -1
    let lo = 0
    let hi = shown.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.compareKeys(spec, this.keysOf(spec, shown[mid]), keys) <= 0) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  /** A view's rows in its order: its filter, its groups (blanks last), its sorts, then the table's; a window's without the groups it collapsed. */
  private worked(spec: ViewQuery["spec"]): Row[] {
    const words = (spec.search ?? "").toLowerCase().split(/\s+/).filter(Boolean)
    const has = (r: Row) => {
      const cells = Object.values(r.values).flatMap((v) => (Array.isArray(v) ? v : [v])).map((v) => String(v ?? "").toLowerCase())
      return words.every((w) => cells.some((c) => c.includes(w)))
    }
    const rows = [...this.rows].sort((a, b) => a.position - b.position).filter((r) => (!spec.filter || this.passes(r, spec.filter)) && has(r))
    const groups = spec.groups ?? []
    if (!this.levelsOf(spec).length) return rows
    const ordered = rows
      .map((r) => ({ r, keys: this.keysOf(spec, r) }))
      .sort((a, b) => this.compareKeys(spec, a.keys, b.keys))
      .map((x) => x.r)
    const shut = groups.flatMap((g) => g.collapsed ?? []).map((c) => JSON.parse(c) as string[])
    if (!shut.length) return ordered
    return ordered.filter((r) => {
      const path = this.pathOf(r, groups)
      return !shut.some((s) => s.every((k, i) => path[i] === k))
    })
  }

  /** Every level's groups of a view's rows, depth first, with their counts and the bar's summaries (business/RowQuery groups.go). */
  private grouped(spec: ViewQuery["spec"], rows: Row[]) {
    const groups = spec.groups ?? []
    const out: { key: string[]; count: number; rows: Row[] }[] = []
    let open: typeof out = []
    let prev: string[] = []
    rows.forEach((r, i) => {
      const path = this.pathOf(r, groups)
      let d = 0
      while (i > 0 && d < path.length && path[d] === prev[d]) d++
      open = open.slice(0, d)
      for (let l = d; l < path.length; l++) {
        const g = { key: path.slice(0, l + 1), count: 0, rows: [] as Row[] }
        out.push(g)
        open.push(g)
      }
      for (const g of open) {
        g.count++
        g.rows.push(r)
      }
      prev = path
    })
    return out.map((g) => ({ key: g.key, count: g.count, ...(spec.summaries ? { summaries: this.summed(spec.summaries, g.rows) } : {}) }))
  }

  private answer(route: Route, req: Request) {
    const origin = req.headers()["origin"] || "*"
    const headers = {
      "access-control-allow-origin": origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": req.headers()["access-control-request-headers"] || "*",
      "access-control-allow-methods": "GET,POST,OPTIONS",
    }
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers })
    const url = new URL(req.url())
    const json = (status: number, body: unknown) => route.fulfill({ status, headers, json: body })
    const body = (req.postDataJSON() ?? {}) as Record<string, unknown>
    const parts = url.pathname.slice(url.pathname.indexOf("/tables")).split("/").filter(Boolean)
    // ["tables"], ["tables", id], ["tables", id, "rows"], ["tables", id, "rows", rowId, "patch"], ...
    // The reader made every table the list holds, so manages each (can_manage, as business ListTables marks them).
    if (parts.length === 1 && req.method() === "GET") return json(200, { data: this.listsNoTable ? [] : [{ ...this.table(), can_manage: true }, ...this.others.map((t) => ({ ...this.table(), can_manage: true, base_id: undefined, ...t }))] })
    if (parts.length === 2 && parts[1] === "export" && req.method() === "POST") {
      // Every table the reader can open as one workbook (business/DataTable tablesExport.go), or its refusal in words.
      this.exportsAll.push(url.search)
      const workbook = () =>
        this.exportAllRefused
          ? json(422, { msg: this.exportAllRefused })
          : route.fulfill({
              status: 200,
              headers: {
                ...headers,
                "access-control-expose-headers": "Content-Disposition",
                "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "content-disposition": `attachment; filename="Tables.xlsx"; filename*=UTF-8''Tables.xlsx`,
              },
              body: Buffer.from("PK\u0003\u0004"),
            })
      return this.exportAllHeld ? this.exportAllHeld.then(workbook) : workbook()
    }
    const theirs = this.linked.get(parts[1])
    if (theirs && parts[2] === "fields" && req.method() === "GET") return json(200, { data: fieldsJson(parts[1], theirs) })
    // Its automations (#83): everyone who opens it reads them and their runs; its keepers make, save, switch and
    // delete them, and whoever saves one becomes its owner; anyone else is refused, as business/Workflow tableRules.go does.
    if (parts[1] === this.id && parts[2] === "rules") {
      if (req.method() === "GET") return json(200, { data: parts[3] === "runs" ? this.ruleRuns.filter((r) => !url.searchParams.get("rule") || r.workflow_id === url.searchParams.get("rule")) : this.rules })
      if (!this.canManage) return json(403, { msg: "Only the table's owner or an admin changes its rules." })
      this.ruleWrites.push({ path: parts.slice(3).join("/"), body })
      const now = new Date().toISOString()
      if (parts.length === 3) {
        const rule = { ...body, id: `r${this.rules.length + 1}`, created_by: this.reader, run_count: 0, updated_at: now }
        this.rules.push(rule)
        return json(201, { data: rule })
      }
      const at = this.rules.findIndex((r) => r.id === parts[3])
      if (at < 0) return json(404, { msg: "That isn't in this table." })
      if (parts[4] === "delete") return json(200, { data: { deleted: !!this.rules.splice(at, 1).length } })
      if (parts[4] === "active") this.rules[at] = { ...this.rules[at], is_active: body.is_active, created_by: this.reader }
      else this.rules[at] = { ...this.rules[at], ...body, created_by: this.reader, updated_at: now }
      return json(200, { data: parts[4] === "active" ? { is_active: body.is_active } : this.rules[at] })
    }
    // Its edit rules (gsheets-collab-05): its managers read them and set them whole, as business/DataTable
    // GetEditRules and SetEditRules do; anyone else is refused.
    if (parts.length === 3 && parts[2] === "edit-rules") {
      if (!this.canManage) return json(403, { msg: "you can't change this table" })
      if (req.method() === "GET") return json(200, { data: this.editRules })
      this.editRulesAsks.push(body)
      this.editRules = { rows_by: body.rows_by === "owner_or_assignee" ? "owner_or_assignee" : "anyone", ...(body.assignee_field ? { assignee_field: String(body.assignee_field) } : {}), columns: { ...((body.columns as Record<string, string[]>) ?? {}) } }
      return json(200, { data: this.editRules, changed: true })
    }
    // A write an edit rule refuses anyway (the rules changed since the page read them), in the rule's words.
    if (this.refusedBy && req.method() === "POST" && parts[2] === "rows") return json(403, { msg: this.refusedBy, locked: true })
    // Who edits the table (V-170): GET answers it, POST changes it as business/DataTable SetEditing does.
    if (parts.length === 3 && parts[2] === "editing") {
      if (req.method() !== "POST") return json(200, { data: this.editingOut() })
      this.editingAsks.push(body)
      const before = JSON.stringify(this.editing)
      const remove = new Set((body.remove as string[] | undefined) ?? [])
      const add = ((body.add as string[] | undefined) ?? []).filter((id) => !this.editing.people.some((p) => p.user_id === id))
      this.editing = {
        general: body.general === "edit" || body.general === "comment" ? body.general : this.editing.general,
        people: [
          ...this.editing.people.filter((p) => !remove.has(p.user_id)),
          ...add.map((id) => ({ user_id: id, name: id, email: "", granted_at: new Date().toISOString() })),
        ],
      }
      return json(200, { data: this.editingOut(), changed: JSON.stringify(this.editing) !== before })
    }
    if (!this.canEdit && req.method() === "POST" && parts[1] === this.id && parts[2] === "rows") return json(403, { msg: "You can view this table", read_only: true })
    // The trash, and a delete for good from it: the table leaves the trash at once (202), as the server answers.
    if (parts.length === 2 && parts[1] === "trash" && req.method() === "GET") {
      this.trashReads++
      if (this.trashReadsFail > 0) {
        this.trashReadsFail--
        return this.trashRefusal ? json(403, { msg: this.trashRefusal }) : json(500, { msg: "internal error" })
      }
      return json(200, { data: this.trash })
    }
    if (parts.length === 3 && parts[2] === "restore" && req.method() === "POST") {
      const at = this.trash.findIndex((t) => t.table.id === parts[1])
      if (at < 0) return json(404, { msg: "Table not found" })
      this.tableRestores.push({ id: parts[1], body })
      if (this.baseDeleted.has(parts[1]) && !body.base_id) return json(409, { msg: "Its base was deleted. Pick a base to restore it into.", code: "base_deleted" })
      const [back] = this.trash.splice(at, 1)
      return json(200, { data: { ...back.table, deleted_at: undefined, base_id: body.base_id } })
    }
    if (parts.length === 3 && parts[2] === "purge" && req.method() === "POST") {
      const at = this.trash.findIndex((t) => t.table.id === parts[1])
      if (at < 0) return json(404, { msg: "Table not found" })
      this.trash.splice(at, 1)
      this.purged.push(parts[1])
      return json(202, { msg: "Deleted for good." })
    }
    // Move to base (airtable-17), for this table or another listed one.
    if (parts.length === 3 && parts[2] === "move" && req.method() === "POST") {
      this.moves.push(body)
      if (this.moveLoses && !body.confirm) return json(409, { msg: "Moving it closes it to some who open it today", loses: this.moveLoses })
      const other = this.others.find((t) => t.id === parts[1])
      if (other) other.base_id = String(body.base_id)
      else if (parts[1] === this.id) this.baseId = String(body.base_id)
      else return json(404, { msg: "table not found" })
      return json(200, { data: other ? { ...this.table(), ...other } : this.table() })
    }
    if (parts[1] !== this.id) return json(404, { msg: "table not found" })
    if (parts[2] === "row-templates") return this.templates(parts.slice(3), req.method(), body, json)
    // Its fields alone, as a sheet's import into it reads them.
    if (parts.length === 3 && parts[2] === "fields" && req.method() === "GET") return json(200, { data: fieldsJson(this.id, this.fields) })
    if (parts.length === 3 && parts[2] === "ai-fills" && req.method() === "GET") return json(200, { data: this.aiFill ? [this.aiFill] : [] })
    if (parts.length === 5 && parts[2] === "fields" && parts[4] === "ai-fill" && req.method() === "POST") {
      this.fillAsks.push(body)
      const answer = this.fillAnswers.shift()
      return answer ? json(200, { data: answer }) : json(404, { msg: "not in this test" })
    }
    if (parts.length === 6 && parts[2] === "fields" && parts[4] === "ai-fill" && parts[5] === "stop" && req.method() === "POST") {
      if (this.aiFill?.state === "running") this.aiFill = { ...this.aiFill, state: "stopped" }
      return json(200, { data: this.aiFill })
    }
    // The table's own forms (B5): listed, saved (a link of its own) and deleted, as the server keeps them.
    if (parts[2] === "forms") {
      if (parts.length === 3 && req.method() === "GET") return json(200, { data: { forms: this.forms, can_edit: true } })
      if (parts.length === 3 && req.method() === "POST") {
        this.writes.push({ kind: "form", body })
        const at = this.forms.findIndex((f) => f.id === body.id)
        const saved = { ...body, id: body.id || `f0000000-0000-4000-8000-${String(this.forms.length).padStart(12, "0")}`, token: `t${String(this.forms.length).padStart(23, "0")}`, submissions: 0 }
        if (at >= 0) this.forms[at] = saved
        else this.forms.unshift(saved)
        return json(200, { data: saved })
      }
      if (parts.length === 5 && parts[4] === "delete" && req.method() === "POST") {
        this.writes.push({ kind: "form", body: { id: parts[3], action: "delete" } })
        const at = this.forms.findIndex((f) => f.id === parts[3])
        if (at >= 0) this.forms.splice(at, 1)
        return json(at >= 0 ? 200 : 404, { msg: at >= 0 ? "Deleted" : "Form not found" })
      }
    }
    // The table's trash (H2b): its deleted views the reader may change, and a restore that brings them back
    // (rows and columns stay with the ledger's own specs). As business/DataTable TableTrash and RestoreFromTrash answer.
    if (parts.length === 3 && parts[1] === this.id && parts[2] === "trash" && req.method() === "GET") {
      return json(200, { data: { rows: [], more: false, fields: [], views: this.deletedViews.filter((v) => !v.owner_id || v.owner_id === this.reader) } })
    }
    if (parts.length === 4 && parts[1] === this.id && parts[2] === "trash" && parts[3] === "restore" && req.method() === "POST") {
      this.restores.push(body)
      const ids = (body.views as string[] | undefined) ?? []
      const back = this.deletedViews.filter((v) => ids.includes(v.id))
      if (back.length !== ids.length) return json(404, { msg: "view not found" })
      this.deletedViews = this.deletedViews.filter((v) => !ids.includes(v.id))
      const live = back.map((v) => {
        const { deleted_at, ...rest } = v
        void deleted_at
        return rest
      })
      this.savedViews = [...this.savedViews, ...live].sort((a, b) => a.position - b.position)
      return json(200, { data: { rows: [], fields: [], views: ids } })
    }
    // A saved view made, changed, deleted or locked, as the server keeps it.
    if (parts[2] === "views" && req.method() === "POST") {
      this.writes.push({ kind: "view", body: { ...body, view: parts[3], action: parts[4] ?? "create" } })
      const written = { name: String(body.name), type: String(body.type || "grid"), config: JSON.stringify(body.config ?? {}), position: Number(body.position) || 0 }
      if (parts.length === 3) {
        const made = { id: `5a7e0000-0000-4000-8000-${String(this.savedViews.length).padStart(12, "0")}`, table_id: this.id, ...written, locked: false, ...(body.personal ? { owner_id: this.reader } : {}) }
        this.savedViews.push(made)
        return json(201, { data: made })
      }
      const v = this.savedViews.find((x) => x.id === parts[3])
      if (!v) return json(404, { msg: "view not found" })
      if (parts[4] === "delete") {
        this.savedViews = this.savedViews.filter((x) => x !== v)
        this.deletedViews.unshift({ ...v, deleted_at: new Date().toISOString() })
      }
      else if (parts[4] === "lock") v.locked = body.locked === true
      else Object.assign(v, written)
      return json(200, { msg: "ok" })
    }
    if (parts.length === 3 && parts[2] === "undo" && req.method() === "POST") {
      this.undos.push(String(body.change_set ?? ""))
      const cs = body.change_set ? this.changeSets.find((c) => c.id === body.change_set) : this.changeSets.findLast((c) => !c.undone)
      if (cs && !cs.undone) {
        cs.undone = true
        for (const b of cs.before) {
          const r = this.rows.find((x) => x.id === b.id)
          if (r) r.values = b.values
        }
        this.rows = this.rows.filter((r) => !cs.created.includes(r.id))
        if (cs.deleted) this.rows = [...this.rows, ...cs.deleted].sort((a, b) => a.position - b.position)
        this.writes.push({ kind: "batch", body: { undo: cs.id } })
        return json(200, { data: { change_set: `u${cs.id.slice(1)}`, reversed: cs.id, kind: cs.kind ?? "paste", changes: cs.before.length + cs.created.length, skipped: 0 } })
      }
      return json(200, { data: { change_set: "u0000001", reversed: body.change_set, kind: "ai", changes: this.aiFill?.filled ?? 0, skipped: 0 } })
    }
    // A field's change: kept, and its config as the server keeps it.
    if (parts.length === 5 && parts[2] === "fields" && parts[4] === "update" && req.method() === "POST") {
      this.writes.push({ kind: "field", body: { ...body, field: parts[3] } })
      const f = this.fields.find((x) => x.id === parts[3])
      if (f && typeof body.name === "string") f.name = body.name
      if (f && body.config && typeof body.config === "object") f.config = { ...(body.config as Record<string, unknown>), result: f.config?.result }
      return json(200, { msg: "ok" })
    }
    // A formula being written: what the editor previews.
    if (parts.length === 4 && parts[2] === "formula" && parts[3] === "assist" && req.method() === "POST") {
      this.assistAsks.push(body)
      const answer = this.assists.get(String(body.ask || body.formula || ""))
      return answer ? json(200, { data: answer }) : json(400, { msg: "The AI's formula doesn't work here: that ask has no answer in this test" })
    }
    if (parts.length === 4 && parts[2] === "formula" && parts[3] === "preview") {
      const error = this.previewErrors.get(String(body.formula ?? ""))
      return json(200, { data: { result: "number", values: [], ...(error ? { error } : {}) } })
    }
    if (parts.length === 2 && req.method() === "GET") {
      this.bundleReads++
      return json(200, { data: this.bundle() })
    }
    if (parts.length === 3 && parts[2] === "update" && req.method() === "POST") {
      this.writes.push({ kind: "table", body })
      if (typeof body.name === "string") this.name = body.name
      if (body.visibility === "private" || body.visibility === "workspace") this.visibility = body.visibility
      return json(200, { data: this.table() })
    }
    if (parts.length === 3 && parts[2] === "presence" && req.method() === "POST") return json(200, { data: this.here ?? [] })
    if (parts.length === 3 && parts[2] === "export" && req.method() === "POST") {
      // A workbook as business/DataTable writes one, named as uploadsafe names it.
      this.exports.push(body)
      if (this.exportRefused) return json(404, { msg: "table not found" })
      return route.fulfill({
        status: 200,
        headers: {
          ...headers,
          "access-control-expose-headers": "Content-Disposition",
          "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "content-disposition": `attachment; filename="${this.name}.xlsx"; filename*=UTF-8''${encodeURIComponent(this.name)}.xlsx`,
        },
        body: Buffer.from("PK\u0003\u0004"),
      })
    }
    if (parts.length === 3 && parts[2] === "aggregate" && req.method() === "POST") {
      // The AI's engine (business/DataTable aggregate.go AggregateTable): every row, grouped by a field, a count or a
      // sum per group; the chart sends it no filter, so it counts rows a view's filter would hide.
      this.aggregates.push(body)
      const by = String(body.group_by), of = String(body.value_field ?? ""), sum = body.aggregate === "sum"
      const groups = new Map<string, number[]>()
      for (const r of this.rows) {
        const k = String(r.values[by] ?? ""), n = r.values[of]
        groups.set(k, [...(groups.get(k) ?? []), typeof n === "number" ? n : 0])
      }
      const buckets = [...groups].map(([label, ns]) => ({ label, count: ns.length, value: sum ? ns.reduce((t, n) => t + n, 0) : ns.length }))
      return json(200, { data: { aggregate: body.aggregate, group_by: by, buckets, matched_rows: this.rows.length, scanned_rows: this.rows.length, distinct_groups: buckets.length } })
    }
    if (parts.length === 3 && parts[2] === "query" && req.method() === "POST" && this.answersQuery) {
      // A window of a view's rows, on from a cursor or at a place, or its count.
      const q = body as unknown as ViewQuery
      this.queries.push(q)
      if (!q.count && this.windowsFailing > 0) {
        this.windowsFailing--
        return json(500, { msg: "internal error" })
      }
      if (q.count && q.spec?.groups && this.groupCountsFailing > 0) {
        this.groupCountsFailing--
        return json(500, { msg: "internal error" })
      }
      const why = this.refuses(q)
      if (typeof why === "string") return json(422, { msg: why })
      if (why) return json(422, { msg: why.msg, code: "working_out", progress: why.progress })
      const shown = this.viewOf(q.spec ?? {})
      if (q.count) {
        const whole = this.countsLeavingOut <= 0
        if (!whole) this.countsLeavingOut--
        return json(200, {
          data: {
            // A first window counts its set too (business/DataTable QueryRows): its rows come with the count.
            rows: shown.slice(0, Math.min(q.n || 500, 500)).map((r) => this.rowJson(r)),
            total: shown.length,
            ...(q.spec?.summaries && whole ? { summaries: this.summed(q.spec.summaries, shown) } : {}),
            ...(q.spec?.groups && whole ? { groups: this.grouped(q.spec, shown) } : {}),
          },
        })
      }
      // On from a keyset cursor (business/RowQuery cursorOf: the keys of the last row read), or at a place (a jump: that
      // many rows in, as the server skips them), which the answer says; the next cursor names this window's last row.
      const spec = q.spec ?? {}
      const at = q.at ? q.at : q.cursor ? this.after(spec, shown, q.cursor) : 0
      if (at < 0) return json(400, { msg: "that page marker isn't this query's" })
      const rows = shown.slice(at, at + Math.min(q.n || 500, 500))
      const next = at + rows.length < shown.length ? { next: Buffer.from(JSON.stringify({ k: "sql", v: this.keysOf(spec, rows[rows.length - 1]) })).toString("base64url") } : {}
      return json(200, { data: { rows: rows.map((r) => this.rowJson(r)), ...next, ...(q.at ? { at: q.at } : {}) } })
    }
    if (parts.length === 3 && parts[2] === "rows" && req.method() === "GET" && url.searchParams.has("ids")) {
      // Rows by id (tables A7), in the order asked, without rows gone since.
      const ids = (url.searchParams.get("ids") ?? "").split(",").filter(Boolean)
      const rows = ids.flatMap((id) => this.rows.filter((r) => r.id === id)).map((r) => this.rowJson(r))
      if (!url.searchParams.has("fields")) return json(200, { data: rows })
      // With &fields= (tables L1, business/DataTable CellsByID): each row's
      // named cells the table has, and every field a read works out; a kept
      // cell with no value null, so the reader clears it. 1 to 500 ids, or 400.
      const named = new Set((url.searchParams.get("fields") ?? "").split(",").map((s) => s.trim()).filter(Boolean))
      if (named.size === 0 || named.size > MOST_BY_ID) return json(400, { msg: "fields must name 1 to 500 field ids" })
      const keep = this.fields.filter((f) => named.has(f.id) || readsWorkOut(f)).map((f) => f.id)
      return json(200, {
        data: rows.map((r) => {
          const cells = JSON.parse(r.values) as Values
          return { ...r, values: JSON.stringify(Object.fromEntries(keep.map((k) => [k, cells[k] ?? null]))) }
        }),
      })
    }
    if (parts.length === 3 && parts[2] === "rows" && req.method() === "GET") {
      const offset = Number(url.searchParams.get("offset") || 0)
      const limit = Math.min(Number(url.searchParams.get("limit") || 500), 1000)
      const rows = [...this.rows].sort((a, b) => a.position - b.position).slice(offset, offset + limit)
      return json(200, { data: rows.map((r) => this.rowJson(r)) })
    }
    if (parts.length === 3 && parts[2] === "rows" && req.method() === "POST") {
      this.writes.push({ kind: "create", body })
      const at = this.rows.length ? Math.max(...this.rows.map((r) => r.position)) + 1 : 0
      const r: Row = { id: `00000000-0000-4000-9000-${String(this.rows.length).padStart(12, "0")}`, position: typeof body.position === "number" ? body.position : at, values: (body.values as Values) ?? {}, updated_at: new Date().toISOString() }
      this.rows.push(r)
      const set = `c${String(this.changeSets.length + 1).padStart(7, "0")}`
      this.changeSets.push({ id: set, kind: "create", before: [], created: [r.id] })
      // Every row write answers the change set it stored (V-360), as the API does.
      return json(201, { data: { ...this.rowJson(r), change_set: set } })
    }
    if (parts.length === 4 && parts[2] === "files" && req.method() === "GET") {
      // A file's address, as the API answers whoever may read the table: a
      // place on a file host the test answers (filesHost).
      return json(200, { msg: "Got the url!", url: `${FILES_HOST}/${parts[3]}` })
    }
    if (parts.length === 5 && parts[2] === "rows" && parts[4] === "page") {
      // A row's page (GET reads it with the row, POST makes it once).
      const r = this.rows.find((x) => x.id === parts[3])
      if (!r) return json(404, { msg: "row not found" })
      let page = this.pages.get(r.id)
      if (req.method() === "POST") {
        const made = !page
        if (!page) {
          page = { doc: `d0c00000-0000-4000-8000-${String(this.pages.size + 1).padStart(12, "0")}`, body: "" }
          this.pages.set(r.id, page)
          this.pagesMade.push(r.id)
        }
        return json(200, { data: { doc_uuid: page.doc, made } })
      }
      return json(200, { data: page ? { doc_uuid: page.doc, body: page.body, level: "edit" } : { level: "edit" } })
    }
    if (parts.length === 4 && parts[2] === "rows" && parts[3] === "transform" && req.method() === "POST") return this.transform(body, json)
    if (parts.length === 4 && parts[2] === "rows" && parts[3] === "batch" && req.method() === "POST") {
      this.batches.push(body)
      if (this.batchForbidden) return json(403, { msg: "you don't have access to this table" })
      const numbers = new Set(this.fields.filter((f) => f.type === "number").map((f) => f.id))
      const errors: { row: string; index?: number; field: string; msg: string }[] = []
      const read = (values: Values, at: { row?: string; index?: number }): Values => {
        const out: Values = {}
        for (const [id, v] of Object.entries(values ?? {})) {
          if (!numbers.has(id) || typeof v !== "string") out[id] = v
          else if (v.trim() === "") out[id] = null
          else if (Number.isFinite(Number(v.replace(/,/g, "")))) out[id] = Number(v.replace(/,/g, ""))
          else errors.push({ row: at.row ?? "00000000-0000-0000-0000-000000000000", ...(at.index === undefined ? {} : { index: at.index }), field: id, msg: `"${v}" isn't a number` })
        }
        return out
      }
      const patched = ((body.patch as { row: string; values: Values }[] | undefined) ?? []).map((p) => ({ row: this.rows.find((x) => x.id === p.row), values: read(p.values, { row: p.row }) }))
      const made = ((body.create as { values: Values }[] | undefined) ?? []).map((c, index) => read(c.values, { index }))
      if (errors.length) return json(400, { msg: errors.length === 1 ? errors[0].msg : `${errors.length} rows can't be written`, errors })
      const before = patched.flatMap(({ row }) => (row ? [{ id: row.id, values: { ...row.values } }] : []))
      const updated = patched.flatMap(({ row, values }) => {
        if (!row) return []
        row.values = { ...row.values, ...values }
        row.updated_at = new Date().toISOString()
        return [this.rowJson(row)]
      })
      const gone = this.rows.filter((r) => ((body.delete as string[] | undefined) ?? []).includes(r.id))
      this.rows = this.rows.filter((r) => !gone.includes(r))
      let at = this.rows.length ? Math.max(...this.rows.map((r) => r.position)) + 1 : 0
      const created = made.map((values) => {
        const r: Row = { id: `00000000-0000-4000-a000-${String(this.rows.length).padStart(12, "0")}`, position: at++, values, updated_at: new Date().toISOString() }
        this.rows.push(r)
        return r
      })
      const id = `c${String(this.changeSets.length + 1).padStart(7, "0")}`
      this.changeSets.push({ id, kind: typeof body.kind === "string" ? body.kind : gone.length ? "delete" : "paste", before, created: created.map((r) => r.id), ...(gone.length ? { deleted: gone } : {}) })
      this.writes.push({ kind: "batch", body })
      return json(200, { data: { change_set: id, created: created.map((r) => this.rowJson(r)), updated, deleted: gone.map((r) => r.id) } })
    }
    if (parts.length === 5 && parts[2] === "rows" && req.method() === "POST") {
      const r = this.rows.find((x) => x.id === parts[3])
      if (!r) return json(404, { msg: "row not found" })
      const values = (body.values as Values) ?? {}
      let set: string | undefined
      if (parts[4] === "patch") {
        this.writes.push({ kind: "patch", rowId: r.id, body })
        set = `c${String(this.changeSets.length + 1).padStart(7, "0")}`
        this.changeSets.push({ id: set, kind: "edit", before: [{ id: r.id, values: { ...r.values } }], created: [] })
        r.values = { ...r.values, ...values }
      } else if (parts[4] === "update") {
        this.writes.push({ kind: "update", rowId: r.id, body })
        r.values = values
      } else return json(404, { msg: "not in this test" })
      r.updated_at = new Date().toISOString()
      // A patch answers the change set it stored (V-360), as the API does.
      return json(200, { data: { ...this.rowJson(r), ...(set ? { change_set: set } : {}) } })
    }
    return json(404, { msg: "not in this test" })
  }

  /**
   * A step over the view's rows, as business/DataTable transformRows runs the
   * ones these tests use: a find and a replace of plain text (in any case
   * unless match_case; whole_cell), a trim and a dedupe (the first row of
   * each kept). The view is the rows named, in their order, or every row.
   */
  private transform(body: Record<string, unknown>, json: (status: number, body: unknown) => Promise<void>) {
    this.transforms.push(body)
    const step = String(body.step)
    const fields = (body.fields as string[] | undefined) ?? []
    const write = step !== "find" && !body.dry_run
    if (!["find", "replace", "trim", "dedupe"].includes(step)) return json(400, { msg: "not in this test" })
    const view = Array.isArray(body.rows) ? (body.rows as string[]).flatMap((id) => this.rows.filter((r) => r.id === id)) : [...this.rows].sort((a, b) => a.position - b.position)
    const find = String(body.find ?? "")
    const quoted = find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const pattern = new RegExp(body.whole_cell ? `^${quoted}$` : quoted, body.match_case ? "g" : "gi")
    const text = (v: unknown) => (v === null || v === undefined ? "" : String(v))
    // What a step makes of a cell: undefined when it leaves it as it is.
    const changed = (v: unknown): string | undefined => {
      const s = text(v)
      if (step === "trim") return s.replace(/\s+/g, " ").trim() === s ? undefined : s.replace(/\s+/g, " ").trim()
      if (!s.match(pattern)) return undefined
      return step === "replace" ? s.replace(pattern, String(body.replace ?? "")) : s
    }
    const from = Number(body.from) || 0
    const res = { walked: view.length, rows: 0, cells: 0, deleted: 0, matches: [] as { row: string; field?: string; at: number }[], capped: false, change_sets: [] as string[], skipped: [], skipped_count: 0, kept_changed: 0 }
    const patches: { row: Row; values: Values }[] = []
    const dups: Row[] = []
    const firsts = new Set<string>()
    view.forEach((row, at) => {
      if (step === "dedupe") {
        const key = JSON.stringify(fields.map((f) => row.values[f] ?? null))
        if (!firsts.has(key)) return void firsts.add(key)
        dups.push(row)
        res.rows++
        if (at >= from) res.matches.push({ row: row.id, at })
        return
      }
      const values: Values = {}
      for (const f of fields) {
        const v = changed(row.values[f])
        if (v === undefined) continue
        values[f] = v
        if (at >= from) res.matches.push({ row: row.id, field: f, at })
      }
      const n = Object.keys(values).length
      if (!n) return
      res.rows++
      res.cells += n
      patches.push({ row, values })
    })
    if (!write) return json(200, { data: res })
    const id = `c${String(this.changeSets.length + 1).padStart(7, "0")}`
    this.changeSets.push({ id, before: patches.map(({ row }) => ({ id: row.id, values: { ...row.values } })), created: [], deleted: dups })
    for (const { row, values } of patches) row.values = { ...row.values, ...values }
    this.rows = this.rows.filter((r) => !dups.includes(r))
    this.writes.push({ kind: "batch", body })
    return json(200, { data: { ...res, matches: [], rows: patches.length, deleted: dups.length, change_sets: [id], operation: `o${id.slice(1)}` } })
  }

  /**
   * Answers a page's calls as a person, with this table's calls answered here.
   * A test that attaches a page has 90 s at least, not Playwright's default 30:
   * open allows a page 120 s to load and 60 s to show its table, and a machine
   * running gates side by side can take most of that (two people's pages and
   * their reloads ran past 30 s at a load average near 50).
   */
  async attach(page: Page, testInfo: TestInfo, person: Person) {
    this.reader = person.user_uuid
    if (testInfo.timeout > 0 && testInfo.timeout < PAGE_TEST_BUDGET) testInfo.setTimeout(PAGE_TEST_BUDGET)
    const app = new URL(String(testInfo.project.use.baseURL || "http://localhost:3001"))
    await stubBackend(page, testInfo, {
      "/user/profile": { msg: "ok", data: person },
      "/auth/token": { data: { token: `e2e-${person.user_name}` } },
      // The workspace's members: a people field's picker lists them.
      "/user/allUsers": { msg: "ok", users: this.people },
      ...(this.features ? { "/config/client": { msg: "ok", data: { features: this.features } } } : {}),
      ...(this.live ? { "/config/mqttConfig": mqttConfig([`user/${person.user_uuid}`]) } : {}),
      ...this.answers,
    })
    if (this.live) this.brokers.push((await brokerOn(page)).broker)
    // Registered after the stub, so it answers first for the table's calls.
    await page.route(
      (url) => url.origin !== app.origin && url.pathname.includes("/tables"),
      (route) => (this.offline.has(page) ? route.abort("internetdisconnected") : this.answer(route, route.request())),
    )
  }

  /** Pages taken offline: a route still answers a page whose context is offline, which no network would. */
  private readonly offline = new Set<Page>()

  /** Takes a page offline or brings it back: its browser's network (navigator.onLine and its events), and the table's calls, which get no answer meanwhile. */
  async setOffline(page: Page, offline: boolean) {
    if (offline) this.offline.add(page)
    else this.offline.delete(page)
    await page.context().setOffline(offline)
  }

  /** Says a change on the table's live topic to every page open on it, as business/Mqtt PublishTableRow does: how many pages heard it. */
  say(data: Record<string, unknown>): number {
    if (!this.brokers.length) throw new Error("say() needs a live table: set live before open")
    return this.brokers.reduce((heard, b) => heard + b.publish(`table/${this.id}`, { type: TABLE_ROW, data }), 0)
  }

  /** Whether every page open on the table listens on its live topic (and one is open). */
  listening(): boolean {
    return this.brokers.length > 0 && this.brokers.every((b) => b.subscriptions().includes(`table/${this.id}`))
  }

  /** Opens the table as a person, in a browser context of their own; on one of its saved views, given its id. */
  /** `prepare` runs on the new context before the page is asked for: a route set there sees every chunk the page loads. */
  async open(browser: Browser, testInfo: TestInfo, person: Person, options: BrowserContextOptions = {}, view?: string, prepare?: (context: BrowserContext) => Promise<unknown>): Promise<{ page: Page; close: () => Promise<void> }> {
    const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL || "http://localhost:3001"), viewport: { width: 1280, height: 900 }, ...options })
    await prepare?.(context)
    // The first-run keys tip sits over the grid's rows; it's been seen.
    await context.addInitScript(() => localStorage.setItem("oc_keys_tip_seen", "1"))
    const page = await context.newPage()
    await this.attach(page, testInfo, person)
    await page.goto(`/app/tables/${this.id}${view ? `?v=${view}` : ""}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    await expect(page.locator("[data-table-page]")).toBeVisible({ timeout: 60_000 })
    return { page, close: () => context.close() }
  }
}

/**
 * Scrolls the grid sideways until a cell or header sits clear of the frozen lead (the row's gutter and its frozen
 * columns, which stick over whatever scrolls under them), as a person does before tapping it. A test that opened a
 * picker further right left the cells before it under the lead, where a tap meets the gutter's "Open row" instead.
 */
export async function scrollClearOfLead(target: Locator) {
  await target.evaluate((el) => {
    let p = el.parentElement
    while (p && !(p.scrollWidth > p.clientWidth && getComputedStyle(p).overflowX !== "visible")) p = p.parentElement
    if (!p) return
    const lead = [...(el.closest("tr")?.querySelectorAll("[data-frozen], [data-sticky-lead]") ?? [])].filter((f) => f !== el)
    const edge = Math.max(p.getBoundingClientRect().left, ...lead.map((f) => f.getBoundingClientRect().right))
    p.scrollLeft += el.getBoundingClientRect().left - edge - 4
  })
}
