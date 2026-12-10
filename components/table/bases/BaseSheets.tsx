"use client"

/**
 * Bases (airtable-17): the sheets the tables list opens for them, a chunk of
 * their own (app/app/tables/page.tsx BasesPart), loaded as the pointer or the
 * focus reaches a base, or with the list's own reads when its address names a
 * base. New base; a base's home (its tables, a short guide, and its menu:
 * Share, Snapshots, Duplicate, Rename, Delete); Move to base; a base from a
 * sentence. Each is a dialog on a computer and a sheet with its actions in a
 * pinned footer on a phone (SheetDialog).
 *
 * The server decides who may do what (business/Base): what is offered here
 * only mirrors the base's can_add and can_change, and every refusal's words
 * are shown as the server says them, but for what a close shuts who out of,
 * put in words here from the 409's counts (closeWords). The app's client, its
 * toast, the confirm and the list's reads come in as BaseDeps, so this chunk
 * imports none of the list's own modules for them (a lazy chunk that did re-cut
 * the shared chunks of every route).
 */

import * as React from "react"
import { SheetDialog } from "@/components/table/sheetDialog"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { cn } from "@/lib/utils/helpers/cn"
import { TableGlyph } from "@/components/table/TableGlyph"
import { Camera, ChevronRight, Copy, Globe, Layers, Lock, Pencil, Share2, Trash2 } from "@/lib/icons"
import type { DataTable } from "@/services/tableService"

/** The "Tables" base: every table not in another base. It is never closed or deleted. */
export const TABLES_BASE = "7ab1e5ba-5e00-4000-8000-000000000001"

/** A base as GET /bases lists it, for its reader. */
export interface BaseItem {
  id: string
  name: string
  description?: string
  icon?: string
  visibility: "private" | "workspace"
  general_level: "edit" | "view"
  /** Absent for the admins' own, the "Tables" base. */
  created_by?: string
  created_at: string
  updated_at: string
  /** How many of its tables the reader opens. */
  tables: number
  mine: boolean
  /** May make tables in it, or move tables into it. */
  can_add: boolean
  /** May rename, share or delete it: its owner or an admin. */
  can_change: boolean
  is_default?: boolean
}

/** The base a table is in (GET /tables' base_id): one with none is in the "Tables" base. */
export const baseOf = (t: DataTable): string => (t as DataTable & { base_id?: string }).base_id || TABLES_BASE

/**
 * Who sees a base, in words for its chip. An admin sees someone else's private base: theirs, not the admin's.
 * The words are the picker's that sets it ("Everyone in the workspace", "Can add tables" / "Can only view"),
 * not a setting's key and value ("Workspace: edit"; DESIGN-REVIEWER-3 item 11).
 */
export function audienceOf(b: Pick<BaseItem, "visibility" | "general_level" | "mine">): string {
  if (b.visibility !== "workspace") return b.mine ? "Only you" : "Private"
  return b.general_level === "view" ? "Everyone can view" : "Everyone can add"
}

/**
 * The tables list by base, once there is a base besides the "Tables" one: a
 * switcher (all bases, or one), then each base with its icon, its name (its
 * home), its audience and its tables, drawn by the list's own row. A table
 * whose base isn't listed shows under the "Tables" base.
 */
export function BaseGroups({
  bases,
  tables,
  only,
  onOnly,
  row,
  onOpen,
  searching,
}: {
  bases: BaseItem[]
  tables: DataTable[]
  only: string | null
  onOnly(id: string | null): void
  row(t: DataTable, i: number): React.ReactNode
  onOpen(id: string): void
  searching: boolean
}) {
  const known = new Set(bases.map((b) => b.id))
  const groups = bases
    .filter((b) => !only || b.id === only)
    .map((b) => ({ b, tables: tables.filter((t) => (known.has(baseOf(t)) ? baseOf(t) : TABLES_BASE) === b.id) }))
    .filter((g) => g.tables.length > 0 || !searching)
  return (
    <>
      <div role="group" aria-label="Bases" data-base-switcher="" className="-mx-1 mb-1 flex gap-1.5 overflow-x-auto px-1 py-1">
        {[null, ...bases].map((b) => (
          <button
            key={b?.id ?? "all"}
            type="button"
            aria-pressed={only === (b?.id ?? null)}
            onClick={() => onOnly(b?.id ?? null)}
            data-touch-target=""
            className="chip h-7 shrink-0 cursor-pointer gap-1.5 text-ink-2 transition-colors hover:bg-press hover:text-ink aria-pressed:bg-brand/10 aria-pressed:text-ink focus-visible:focus-halo"
          >
            {b?.icon ? <span aria-hidden="true">{b.icon}</span> : null}
            {b ? b.name : "All bases"}
          </button>
        ))}
      </div>
      {groups.map(({ b, tables: inBase }) => (
        <section key={b.id} data-base-group={b.id} aria-label={b.name} className="mt-4">
          {/* The base's name is the only way into its home: a finger's 44px reach,
              kept inside a header row as tall, and a chevron that says it opens,
              where hover:underline was its only cue (DESIGN-REVIEWER-3 item 4). */}
          <div className="flex min-h-10 items-center gap-2.5 pointer-coarse:min-h-11">
            <TableGlyph icon={b.icon} id={b.id} size="sm" />
            <button
              type="button"
              aria-label={`Open ${b.name}`}
              onClick={() => onOpen(b.id)}
              data-touch-target=""
              className="inline-flex min-w-0 items-center gap-1 rounded-md text-ui font-semibold text-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-brand"
            >
              <span className="truncate">{b.name}</span>
              <ChevronRight className="size-3.5 shrink-0 text-ink-3" aria-hidden />
            </button>
            <span className="chip h-5 shrink-0 text-meta text-ink-3">{audienceOf(b)}</span>
            {/* Says what it counts: a bare "1" at the row's end did not (DESIGN-REVIEWER-3 item 11). */}
            <span className="ml-auto shrink-0 text-meta text-ink-3">{plural(inBase.length, "table")}</span>
          </div>
          {inBase.length ? <ul className="-mx-3">{inBase.map(row)}</ul> : <p className="py-2 pl-[34px] text-ui-sm text-ink-3">No tables yet</p>}
        </section>
      ))}
    </>
  )
}

/** What the list gives the sheets: its client and its ways to answer. */
export interface BaseDeps {
  /** The app's client (lib/axiosInstance), with the list's own-errors config: every refusal is shown here, in words. */
  call: {
    get(url: string, config?: object): Promise<{ data?: unknown }>
    post(url: string, body?: unknown, config?: object): Promise<{ data?: unknown }>
  }
  own: object
  toast(t: { title: string; description?: string; variant?: "destructive" }): void
  confirm(c: { title: string; description: string; confirmText: string; destructive?: boolean; onConfirm: () => void | Promise<void> }): void
  /** Opens a table's page, or a base's home (by its id). */
  openTable(id: string): void
  openBase(id: string): void
  /** Closes a base's home: the list's address without it. */
  closeBase(): void
  /** The list's reads again: its tables and its bases. */
  refresh(): void
  /** "3 hours ago" for a time. */
  ago(at: string): string
}

/** What a change would close (business/Base Loss): the workspace, a table's maker, and for a base's close how many tables, of how many makers. */
export interface Loss {
  workspace?: boolean
  maker?: boolean
  tables?: number
  makers?: number
}
/** A refusal as the server sends it: its status, its words, and what a change would close. */
interface Refusal {
  status: number
  msg?: string
  read_only?: boolean
  loses?: Loss
}
function refusalOf(e: unknown): Refusal {
  const r = (e as { response?: { status?: number; data?: Refusal } } | null)?.response
  return { ...(r?.data ?? {}), status: r?.status ?? 0 }
}
/** A refusal in words: the server's own, or ours for a fault it didn't expect. */
function wordsOf(r: Refusal): string {
  if (r.status === 503 || r.status === 0 || r.status >= 500) return "That didn't go through. Try again in a moment."
  return r.msg || "That couldn't be done."
}
const dataOf = <T,>(res: { data?: unknown }): T => (res.data as { data: T }).data

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/**
 * What closing a base to the workspace shuts who out of, in the person's words,
 * from the 409's counts (business/Base mayClose: `tables` it shuts anyone out of,
 * those shown to the workspace and the private tables of people beside its
 * owner, made by `makers` people; counted, never named). The server's own
 * sentence read as a log line ("… of 1 member to the member who made them:
 * confirm to go on"; DESIGN-REVIEWER-3 item 12). The answer doesn't split its
 * count between the two, so a close that shuts out both says the total. Null
 * with no count to say: the server's words stand.
 */
export function closeWords(l: Loss): string | null {
  const n = l.tables ?? 0
  const makers = l.makers ?? 0
  if (n <= 0 || (!l.workspace && makers <= 0)) return null
  const them = n === 1 ? "it" : "them"
  if (l.workspace && makers > 0) {
    const who = makers === 1 ? "1 person loses" : `${plural(makers, "person", "people")} lose`
    return `Others lose ${plural(n, "table")}: the workspace stops seeing the ones shown to it, and ${who} the private ones they made. Only the base's owner and admins keep them.`
  }
  if (l.workspace) return `${plural(n, "table")} ${n === 1 ? "stops" : "stop"} showing to the workspace; only the base's owner and admins keep ${them}.`
  return `${plural(n, "private table")} ${n === 1 ? "closes" : "close"} to ${makers === 1 ? "the person" : `the ${plural(makers, "person", "people")}`} who made ${them}.`
}

/** A few icons to start from; any emoji may be typed instead. */
const ICONS = ["📁", "📊", "🚀", "🎯", "🧾", "🗂️", "💼", "🧪"]

const inputClass = "h-9 w-full rounded-lg bg-raised px-2.5 text-ui text-ink shadow-e1 outline-none placeholder:text-ink-3 focus:focus-halo"
const labelClass = "mb-1 block text-ui-sm font-medium text-ink-2"

function Problem({ words }: { words: string | null }) {
  if (!words) return null
  return (
    <p role="alert" data-base-problem="" className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-ui-sm text-danger-ink">
      {words}
    </p>
  )
}

/** Its icon: one of ours, or any typed. */
function IconPick({ value, onChange }: { value: string; onChange(v: string): void }) {
  return (
    <fieldset>
      <legend className={labelClass}>Icon</legend>
      <div className="flex flex-wrap items-center gap-1.5">
        {ICONS.map((i) => (
          <button
            key={i}
            type="button"
            aria-pressed={value === i}
            aria-label={`Icon ${i}`}
            data-touch-target=""
            onClick={() => onChange(value === i ? "" : i)}
            className="inline-flex size-9 items-center justify-center rounded-lg text-lg ring-1 ring-inset ring-line transition-colors hover:bg-hover focus-visible:focus-halo aria-pressed:bg-brand-muted aria-pressed:ring-brand"
          >
            {i}
          </button>
        ))}
        {/* 112px, through cn(): appended as a plain class, w-28 lost to inputClass's w-full by the built CSS's order, and the box ran the sheet's width (DESIGN-REVIEWER-3 item 8). */}
        <input aria-label="Or type an emoji" value={ICONS.includes(value) ? "" : value} maxLength={8} onChange={(e) => onChange(e.target.value.trim())} placeholder="Or type one" className={cn(inputClass, "w-28")} />
      </div>
    </fieldset>
  )
}

/** Who sees it: only its maker, or the workspace, editing or viewing. */
function AudiencePick({
  visibility,
  level,
  onChange,
}: {
  visibility: BaseItem["visibility"]
  level: BaseItem["general_level"]
  onChange(v: BaseItem["visibility"], l: BaseItem["general_level"]): void
}) {
  const card = "flex cursor-pointer items-start gap-3 rounded-xl p-3 ring-1 ring-inset ring-line transition-colors hover:bg-hover has-[:checked]:bg-brand-muted has-[:checked]:ring-brand has-[:focus-visible]:focus-halo"
  return (
    <fieldset className="space-y-2" data-base-audience="">
      <legend className={labelClass}>Who sees it</legend>
      <label className={card}>
        <input type="radio" name="base-audience" className="sr-only" checked={visibility === "private"} onChange={() => onChange("private", level)} />
        <Lock className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />
        <span>
          <span className="block text-ui font-medium text-ink">Only you</span>
          <span className="block text-ui-sm text-ink-3">Admins can still open it. Tables you add stay yours.</span>
        </span>
      </label>
      <label className={card}>
        <input type="radio" name="base-audience" className="sr-only" checked={visibility === "workspace"} onChange={() => onChange("workspace", level)} />
        <Globe className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />
        <span>
          <span className="block text-ui font-medium text-ink">Everyone in the workspace</span>
          <span className="block text-ui-sm text-ink-3">They see the tables shown to the workspace. A private table stays private.</span>
        </span>
      </label>
      {visibility === "workspace" ? (
        <div role="radiogroup" aria-label="What the workspace can do" className="ml-1 flex gap-1.5 pt-1">
          {(["edit", "view"] as const).map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={level === l}
              onClick={() => onChange(visibility, l)}
              data-touch-target=""
              className="chip h-8 cursor-pointer px-3 text-ui-sm text-ink-2 transition-colors hover:bg-press aria-checked:bg-brand-muted aria-checked:text-ink focus-visible:focus-halo"
            >
              {l === "edit" ? "Can add tables" : "Can only view"}
            </button>
          ))}
        </div>
      ) : null}
    </fieldset>
  )
}

/** A sheet the list opens besides a base's home: which, and for what. */
export type BaseSheet = { kind: "new" } | { kind: "generate" } | { kind: "move"; table: DataTable }

/**
 * The sheets the list draws: the home its address names (?base=), or New
 * base, a base from a sentence, or Move to base. Moving a table from a home
 * closes the home first, so one sheet is open at a time.
 */
export function Sheets({ deps, home, sheet, bases, onSheet }: { deps: BaseDeps; home: string | null; sheet: BaseSheet | null; bases: BaseItem[]; onSheet(s: BaseSheet | null): void }) {
  const close = () => onSheet(null)
  if (sheet?.kind === "new") return <NewBase deps={deps} onClose={close} />
  if (sheet?.kind === "generate") return <GenerateBase deps={deps} onClose={close} />
  if (sheet?.kind === "move") return <MoveToBase deps={deps} table={sheet.table} bases={bases} onClose={close} />
  if (!home) return null
  return (
    <BaseHome
      key={home}
      deps={deps}
      id={home}
      onClose={deps.closeBase}
      onMove={(t) => {
        deps.closeBase()
        onSheet({ kind: "move", table: t })
      }}
    />
  )
}

/** New base: a name, an icon and who sees it. */
export function NewBase({ deps, onClose }: { deps: BaseDeps; onClose(): void }) {
  const [name, setName] = React.useState("")
  const [icon, setIcon] = React.useState("")
  const [visibility, setVisibility] = React.useState<BaseItem["visibility"]>("private")
  const [level, setLevel] = React.useState<BaseItem["general_level"]>("edit")
  const [busy, setBusy] = React.useState(false)
  const [problem, setProblem] = React.useState<string | null>(null)
  const make = async () => {
    if (busy || !name.trim()) return
    setBusy(true)
    setProblem(null)
    try {
      const made = dataOf<BaseItem>(await deps.call.post("/bases", { name: name.trim(), icon: icon || undefined, visibility, general_level: level }, deps.own))
      deps.refresh()
      onClose()
      deps.openBase(made.id)
    } catch (e) {
      setProblem(wordsOf(refusalOf(e)))
    } finally {
      setBusy(false)
    }
  }
  return (
    <SheetDialog
      title="New base"
      description="A base groups tables, with its own home, snapshots and who sees it."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void make()} busy={busy} disabled={!name.trim()} data-base-make="">
            Make base
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        data-new-base=""
        onSubmit={(e) => {
          e.preventDefault()
          void make()
        }}
      >
        <label className="block">
          <span className={labelClass}>Name</span>
          <input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Marketing launch" className={inputClass} aria-label="Base name" />
        </label>
        <IconPick value={icon} onChange={setIcon} />
        <AudiencePick
          visibility={visibility}
          level={level}
          onChange={(v, l) => {
            setVisibility(v)
            setLevel(l)
          }}
        />
      </form>
      <Problem words={problem} />
    </SheetDialog>
  )
}

/** A base's home as GET /bases/{id} answers it. */
type Home = BaseItem & { table_list: DataTable[] }

interface Snapshot {
  id: string
  name: string
  at: string
  created_by: string
  tables: number
  by_name?: string
}
interface RestoreAnswer {
  tables: { table_id: string; name: string; result?: { rows: number; rows_back: number; rows_removed: number; cells: number; skipped: number }; problem?: string }[]
  skipped: number
  preview?: boolean
}
interface Copied {
  base: BaseItem
  tables: Record<string, string>
  rows: number
  notes?: { Table?: string; Field?: string; Row?: string; Code?: string; Msg: string }[]
}

type Page = "home" | "share" | "snapshots" | "duplicate" | "edit"

/** What a restore brings back, in words: "Restores 12 rows in 3 tables". */
export function restoreWords(a: RestoreAnswer): string {
  const moved = a.tables.filter((t) => (t.result?.rows ?? 0) > 0)
  const rows = moved.reduce((n, t) => n + (t.result?.rows ?? 0), 0)
  if (rows === 0) return "Nothing to restore: these tables are as they were then."
  return `Restores ${plural(rows, "row")} in ${plural(moved.length, "table")}`
}

/** One table's part of a restore, in words. */
export function tableRestoreWords(t: RestoreAnswer["tables"][number]): string {
  if (t.problem) return t.problem
  const r = t.result
  if (!r || r.rows === 0) return "No change"
  const verb = (n: number, one: string, many: string) => (n === 1 ? one : many)
  const parts = [
    r.rows_back ? `${plural(r.rows_back, "row")} ${verb(r.rows_back, "comes", "come")} back` : "",
    r.rows_removed ? `${plural(r.rows_removed, "row")} ${verb(r.rows_removed, "goes", "go")}` : "",
    r.cells ? `${plural(r.cells, "cell")} ${verb(r.cells, "changes", "change")}` : "",
  ]
  return parts.filter(Boolean).join(", ") || `${plural(r.rows, "row")} change`
}

/** A base's home: its tables, a short guide, and its menu. */
export function BaseHome({ deps, id, onClose, onMove }: { deps: BaseDeps; id: string; onClose(): void; onMove(t: DataTable): void }) {
  const [home, setHome] = React.useState<Home | null>(null)
  const [missing, setMissing] = React.useState<string | null>(null)
  const [page, setPage] = React.useState<Page>("home")
  const read = React.useCallback(async () => {
    try {
      setHome(dataOf<Home>(await deps.call.get(`/bases/${encodeURIComponent(id)}`, deps.own)))
      setMissing(null)
    } catch (e) {
      setMissing(wordsOf(refusalOf(e)))
    }
  }, [deps, id])
  React.useEffect(() => void read(), [read])
  const changed = () => {
    void read()
    deps.refresh()
  }

  if (!home) {
    return (
      <SheetDialog title={missing ? "This base can't be opened" : "Opening the base…"} onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
        {missing ? <Problem words={missing === "base not found" ? "It isn't there, or it isn't shown to you." : missing} /> : <div className="h-24 animate-shimmer rounded-xl bg-sunken" role="status" aria-label="Loading the base" />}
      </SheetDialog>
    )
  }
  const back = () => setPage("home")
  if (page === "share") return <ShareBase deps={deps} home={home} onBack={back} onClose={onClose} onDone={changed} />
  if (page === "snapshots") return <Snapshots deps={deps} home={home} onBack={back} onClose={onClose} onDone={changed} />
  if (page === "duplicate") return <DuplicateBase deps={deps} home={home} onBack={back} onClose={onClose} />
  if (page === "edit") return <EditBase deps={deps} home={home} onBack={back} onClose={onClose} onDone={changed} />

  const empty = home.tables === 0 && home.table_list.length === 0
  const remove = () =>
    deps.confirm({
      title: `Delete the base “${home.name}”?`,
      description: "It holds no table, so nothing else goes with it.",
      confirmText: "Delete base",
      destructive: true,
      onConfirm: async () => {
        try {
          await deps.call.post(`/bases/${encodeURIComponent(home.id)}/delete`, undefined, deps.own)
          deps.toast({ title: "Base deleted" })
          deps.refresh()
          onClose()
        } catch (e) {
          deps.toast({ title: "Couldn't delete the base", description: wordsOf(refusalOf(e)), variant: "destructive" })
        }
      },
    })
  // Each action takes a finger's 44px (data-touch-target, app/phone.css F3), and
  // the row sets them apart as a touch group of 32px controls (F3b), so one's
  // reach never covers its neighbour. Delete's red goes through cn(): appended
  // to `item` as plain classes, the built CSS's order, not this line, picked
  // the grey (DESIGN-REVIEWER-3 item 1).
  const item = "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-ui-sm text-ink-2 ring-1 ring-inset ring-line transition-colors hover:bg-hover hover:text-ink focus-visible:focus-halo"
  return (
    <SheetDialog
      wide
      title={home.name}
      description={[audienceOf(home), home.description].filter(Boolean).join(" · ")}
      onClose={onClose}
      // A lone dismissal is secondary, as the Trash sheet beside it draws its Done: a
      // full-width brand Done was the loudest thing in the home (DESIGN-REVIEWER-3 item 6).
      footer={
        <Button variant="secondary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div data-base-home={home.id} className="space-y-5">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Base actions" data-touch-group="32">
          {home.can_change ? (
            <button type="button" className={item} data-touch-target="" onClick={() => setPage("share")}>
              <Share2 className="size-3.5" aria-hidden /> Share
            </button>
          ) : null}
          <button type="button" className={item} data-touch-target="" onClick={() => setPage("snapshots")}>
            <Camera className="size-3.5" aria-hidden /> Snapshots
          </button>
          <button type="button" className={item} data-touch-target="" onClick={() => setPage("duplicate")}>
            <Copy className="size-3.5" aria-hidden /> Duplicate
          </button>
          {home.can_change && !home.is_default ? (
            <button type="button" className={item} data-touch-target="" onClick={() => setPage("edit")}>
              <Pencil className="size-3.5" aria-hidden /> Rename
            </button>
          ) : null}
          {home.can_change && !home.is_default && empty ? (
            <button type="button" className={cn(item, "text-danger-ink hover:text-danger-ink")} data-touch-target="" onClick={remove}>
              <Trash2 className="size-3.5" aria-hidden /> Delete
            </button>
          ) : null}
        </div>

        {/* The summary is the band's whole top line, 44px, with the house's turning
            chevron (components/ui/disclosure): a bare "Start here" read as a label,
            and only its 18px of text took a press (DESIGN-REVIEWER-3 item 2). */}
        <details open={empty} className="group rounded-xl bg-sunken px-4 text-ui-sm text-ink-2" data-base-guide="">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-medium text-ink outline-none focus-visible:focus-halo [&::-webkit-details-marker]:hidden">
            <Layers className="size-3.5 shrink-0 text-brand" aria-hidden />
            Start here
            <ChevronRight className="ml-auto size-3.5 shrink-0 text-ink-3 transition-transform duration-[140ms] ease-out group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
          </summary>
          <ul className="list-disc space-y-1 pb-3 pl-5">
            <li>A base keeps related tables together, with one home, its own snapshots and copies.</li>
            <li>
              {home.visibility === "workspace"
                ? "Everyone in the workspace sees this base and the tables in it that are shown to the workspace. A private table stays private."
                : "Only you (and admins) can see this base. Tables in it stay yours until you share the base."}
            </li>
            <li>{home.can_add ? "Add a table from the tables list's New table, or move one here from its More menu." : "You can open its tables, but not add any."}</li>
            <li>Take a snapshot before a big change: restoring one brings rows back as they were.</li>
          </ul>
        </details>

        <section aria-label="Tables in this base">
          <h3 className="mb-1.5 text-ui-sm font-medium text-ink-3">
            {home.tables > home.table_list.length
              ? `The first ${plural(home.table_list.length, "table")} by name, of ${home.tables.toLocaleString()} you open: search the list for the rest`
              : home.table_list.length
                ? plural(home.table_list.length, "table")
                : "No tables yet"}
          </h3>
          <ul className="-mx-2">
            {home.table_list.map((t) => (
              <li key={t.id} className="flex items-center gap-2 rounded-lg px-2 hover:bg-hover">
                {/* 44px on a touch screen, as the list's own rows are taller there (DESIGN-REVIEWER-3 item 3). */}
                <button type="button" onClick={() => deps.openTable(t.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-md py-2 text-left outline-none focus-visible:focus-halo pointer-coarse:min-h-11">
                  <TableGlyph icon={t.icon} id={t.id} size="sm" />
                  <span className="truncate text-ui font-medium text-ink">{t.name}</span>
                  {t.visibility === "private" ? <span className="text-meta text-ink-3">Private</span> : null}
                </button>
                {t.can_manage ? (
                  <Button variant="ghost" size="sm" onClick={() => onMove(t)} aria-label={`Move ${t.name} to another base`}>
                    Move
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </SheetDialog>
  )
}


function BackButton({ onBack }: { onBack(): void }) {
  return (
    <Button variant="secondary" onClick={onBack}>
      Back
    </Button>
  )
}

/** Share: who sees it. Closing it says what it closes, and asks first. */
function ShareBase({ deps, home, onBack, onClose, onDone }: { deps: BaseDeps; home: Home; onBack(): void; onClose(): void; onDone(): void }) {
  const [visibility, setVisibility] = React.useState(home.visibility)
  const [level, setLevel] = React.useState(home.general_level)
  const [busy, setBusy] = React.useState(false)
  const [problem, setProblem] = React.useState<string | null>(null)
  // What it would close, in words from the server's 409 counts (it counts tables the closer can't open, never names them): shown, then confirmed.
  const [closes, setCloses] = React.useState<string | null>(null)
  const same = visibility === home.visibility && level === home.general_level
  const save = async (confirm: boolean) => {
    if (busy) return
    setBusy(true)
    setProblem(null)
    try {
      await deps.call.post(`/bases/${encodeURIComponent(home.id)}/update`, { visibility, general_level: level, confirm: confirm || undefined }, deps.own)
      deps.toast({ title: visibility === "workspace" ? "The workspace sees this base" : "Only you see this base now" })
      onDone()
      onBack()
    } catch (e) {
      const r = refusalOf(e)
      if (r.status === 409 && r.loses) setCloses(closeWords(r.loses) ?? wordsOf(r))
      else setProblem(wordsOf(r))
    } finally {
      setBusy(false)
    }
  }
  return (
    <SheetDialog
      title={`Share “${home.name}”`}
      description="Who sees this base. Each table in it still opens by its own setting."
      onClose={onClose}
      footer={
        <>
          <BackButton onBack={onBack} />
          {closes !== null ? (
            // Names the change it makes: "Close it" beside Back read as closing the sheet (DESIGN-REVIEWER-3 item 12).
            // Only a close to the workspace is ever confirmed (business/Base Update: workspace to private).
            <Button variant="destructive" busy={busy} onClick={() => void save(true)} data-base-confirm="">
              Make it private
            </Button>
          ) : (
            <Button busy={busy} disabled={same} onClick={() => void save(false)}>
              Save
            </Button>
          )}
        </>
      }
    >
      <AudiencePick
        visibility={visibility}
        level={level}
        onChange={(v, l) => {
          setVisibility(v)
          setLevel(l)
          setCloses(null)
        }}
      />
      {closes !== null ? (
        <p role="alert" data-base-loses="" className="mt-3 rounded-lg bg-warning/10 px-3 py-2 text-ui-sm text-ink">
          {closes}
        </p>
      ) : null}
      <Problem words={problem} />
    </SheetDialog>
  )
}

/** Snapshots: take one by name; restore one, its preview first. */
function Snapshots({ deps, home, onBack, onClose, onDone }: { deps: BaseDeps; home: Home; onBack(): void; onClose(): void; onDone(): void }) {
  const [list, setList] = React.useState<Snapshot[] | null>(null)
  const [name, setName] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [problem, setProblem] = React.useState<string | null>(null)
  const [preview, setPreview] = React.useState<{ snap: Snapshot; answer: RestoreAnswer } | null>(null)
  const at = `/bases/${encodeURIComponent(home.id)}/snapshots`
  const read = React.useCallback(async () => {
    try {
      setList(dataOf<Snapshot[]>(await deps.call.get(at, deps.own)) ?? [])
    } catch (e) {
      setList([])
      setProblem(wordsOf(refusalOf(e)))
    }
  }, [deps, at])
  React.useEffect(() => void read(), [read])

  const take = async () => {
    if (busy || !name.trim()) return
    setBusy(true)
    setProblem(null)
    try {
      const taken = dataOf<Snapshot & { skipped: number }>(await deps.call.post(at, { name: name.trim() }, deps.own))
      deps.toast({
        title: `Snapshot “${taken.name}” taken`,
        description: taken.skipped ? `${plural(taken.skipped, "table")} you can only view ${taken.skipped === 1 ? "was" : "were"} left out.` : undefined,
      })
      setName("")
      void read()
    } catch (e) {
      setProblem(wordsOf(refusalOf(e)))
    } finally {
      setBusy(false)
    }
  }
  const restore = async (snap: Snapshot, really: boolean) => {
    if (busy) return
    setBusy(true)
    setProblem(null)
    try {
      const answer = dataOf<RestoreAnswer>(await deps.call.post(`${at}/${encodeURIComponent(snap.id)}/restore`, really ? {} : { preview: true }, deps.own))
      if (!really) return setPreview({ snap, answer })
      deps.toast({ title: restoreWords(answer).replace(/^Restores/, "Restored") })
      setPreview(null)
      onDone()
    } catch (e) {
      setProblem(wordsOf(refusalOf(e)))
    } finally {
      setBusy(false)
    }
  }

  if (preview) {
    const { snap, answer } = preview
    const moves = answer.tables.some((t) => (t.result?.rows ?? 0) > 0)
    return (
      <SheetDialog
        title={`Restore “${snap.name}”?`}
        description={`Rows go back to how they were ${deps.ago(snap.at)}. Columns stay as they are now.`}
        onClose={onClose}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPreview(null)}>
              Back
            </Button>
            <Button busy={busy} disabled={!moves} onClick={() => void restore(snap, true)} data-snapshot-restore="">
              Restore
            </Button>
          </>
        }
      >
        <p className="text-ui font-medium text-ink" data-restore-words="">
          {restoreWords(answer)}
        </p>
        <ul className="mt-3 space-y-1.5" data-restore-preview="">
          {answer.tables.map((t) => (
            <li key={t.table_id} className="flex items-baseline justify-between gap-3 rounded-lg bg-sunken px-3 py-2 text-ui-sm">
              <span className="truncate font-medium text-ink">{t.name}</span>
              <span className={t.problem ? "text-danger-ink" : "text-ink-2"}>{tableRestoreWords(t)}</span>
            </li>
          ))}
        </ul>
        {answer.skipped ? <p className="mt-3 text-ui-sm text-ink-3">{plural(answer.skipped, "table")} you don&apos;t manage {answer.skipped === 1 ? "stays as it is" : "stay as they are"}.</p> : null}
        <Problem words={problem} />
      </SheetDialog>
    )
  }

  return (
    <SheetDialog
      title="Snapshots"
      description={`Saved moments of “${home.name}”'s tables. Restoring one brings rows back; columns stay.`}
      onClose={onClose}
      footer={<BackButton onBack={onBack} />}
    >
      {home.can_add ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void take()
          }}
        >
          <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Before the Q3 clean-up" aria-label="Snapshot name" className={inputClass} />
          {/* As tall as the 36px field beside it (DESIGN-REVIEWER-3 item 9). */}
          <Button type="submit" busy={busy} disabled={!name.trim()} className="h-9 shrink-0" data-snapshot-take="">
            <Camera className="size-3.5" aria-hidden /> Take
          </Button>
        </form>
      ) : null}
      <Problem words={problem} />
      {list === null ? (
        <div className="mt-4 h-16 animate-shimmer rounded-xl bg-sunken" role="status" aria-label="Loading snapshots" />
      ) : list.length === 0 ? (
        <p className="mt-4 text-ui-sm text-ink-3">No snapshots yet.{home.can_add ? " Name one above to keep this moment." : ""}</p>
      ) : (
        <ul className="-mx-2 mt-3" data-snapshot-list="">
          {list.map((s) => (
            <li key={s.id} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-hover">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ui font-medium text-ink">{s.name}</span>
                <span className="block truncate text-meta text-ink-3">{[deps.ago(s.at), s.by_name, plural(s.tables, "table")].filter(Boolean).join(" · ")}</span>
              </span>
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => void restore(s, false)} aria-label={`Restore ${s.name}`}>
                Restore…
              </Button>
            </li>
          ))}
        </ul>
      )}
    </SheetDialog>
  )
}

/** Duplicate: a copy of the tables the person opens, in a private base of theirs. */
function DuplicateBase({ deps, home, onBack, onClose }: { deps: BaseDeps; home: Home; onBack(): void; onClose(): void }) {
  const [name, setName] = React.useState(`Copy of ${home.name}`)
  const [rows, setRows] = React.useState(true)
  const [busy, setBusy] = React.useState(false)
  const [problem, setProblem] = React.useState<string | null>(null)
  const [copied, setCopied] = React.useState<Copied | null>(null)
  const copy = async () => {
    if (busy) return
    setBusy(true)
    setProblem(null)
    try {
      const done = dataOf<Copied>(await deps.call.post(`/bases/${encodeURIComponent(home.id)}/duplicate`, { name: name.trim() || undefined, with_rows: rows }, deps.own))
      deps.refresh()
      if (done.notes?.length) setCopied(done)
      else {
        onClose()
        deps.openBase(done.base.id)
      }
    } catch (e) {
      setProblem(wordsOf(refusalOf(e)))
    } finally {
      setBusy(false)
    }
  }
  if (copied) return <MadeNotes deps={deps} made={copied} onClose={onClose} />
  return (
    <SheetDialog
      title={`Duplicate “${home.name}”`}
      description="Copies the tables you can open into a new base that only you see."
      onClose={onClose}
      footer={
        <>
          <BackButton onBack={onBack} />
          <Button busy={busy} onClick={() => void copy()} data-base-duplicate="">
            Duplicate
          </Button>
        </>
      }
    >
      <label className="block">
        <span className={labelClass}>Name</span>
        <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} aria-label="Name of the copy" className={inputClass} />
      </label>
      {/* The house checkbox, with its touch reach: a native box here was the app's only one (DESIGN-REVIEWER-3 item 5). */}
      <label className="mt-3 flex items-center gap-2 text-ui text-ink">
        <Checkbox checked={rows} onCheckedChange={(v) => setRows(v === true)} />
        Copy the rows too (up to 50,000)
      </label>
      <Problem words={problem} />
    </SheetDialog>
  )
}

/** What a copy or a generated base didn't bring, then its home. */
function MadeNotes({ deps, made, onClose }: { deps: BaseDeps; made: Copied; onClose(): void }) {
  return (
    <SheetDialog
      title={`“${made.base.name}” is ready`}
      description={`${plural(Object.keys(made.tables).length, "table")}, ${plural(made.rows, "row")}. Some things didn't come:`}
      onClose={onClose}
      footer={
        <Button
          onClick={() => {
            onClose()
            deps.openBase(made.base.id)
          }}
        >
          Open the base
        </Button>
      }
    >
      <ul className="space-y-1 text-ui-sm text-ink-2" data-base-notes="">
        {(made.notes ?? []).slice(0, 50).map((n, i) => (
          <li key={i} className="rounded-lg bg-sunken px-3 py-1.5">
            {[n.Table, n.Field].filter(Boolean).join(" › ")}
            {n.Table || n.Field ? ": " : ""}
            {n.Msg}
          </li>
        ))}
      </ul>
    </SheetDialog>
  )
}

/** Rename: its name, icon and description. */
function EditBase({ deps, home, onBack, onClose, onDone }: { deps: BaseDeps; home: Home; onBack(): void; onClose(): void; onDone(): void }) {
  const [name, setName] = React.useState(home.name)
  const [icon, setIcon] = React.useState(home.icon ?? "")
  const [description, setDescription] = React.useState(home.description ?? "")
  const [busy, setBusy] = React.useState(false)
  const [problem, setProblem] = React.useState<string | null>(null)
  const save = async () => {
    if (busy || !name.trim()) return
    setBusy(true)
    setProblem(null)
    try {
      await deps.call.post(`/bases/${encodeURIComponent(home.id)}/update`, { name: name.trim(), icon, description }, deps.own)
      onDone()
      onBack()
    } catch (e) {
      setProblem(wordsOf(refusalOf(e)))
    } finally {
      setBusy(false)
    }
  }
  return (
    <SheetDialog
      title="Rename the base"
      onClose={onClose}
      footer={
        <>
          <BackButton onBack={onBack} />
          <Button busy={busy} disabled={!name.trim()} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="block">
          <span className={labelClass}>Name</span>
          <input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} aria-label="Base name" className={inputClass} />
        </label>
        <IconPick value={icon} onChange={setIcon} />
        <label className="block">
          <span className={labelClass}>Description</span>
          <input value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} aria-label="Base description" placeholder="What it's for" className={inputClass} />
        </label>
      </div>
      <Problem words={problem} />
    </SheetDialog>
  )
}

/** Move to base: the bases the person may add to; a move that closes the table says so first. */
export function MoveToBase({ deps, table, bases, onClose }: { deps: BaseDeps; table: DataTable; bases: BaseItem[]; onClose(): void }) {
  const from = baseOf(table)
  const open = bases.filter((b) => b.can_add && b.id !== from)
  const [to, setTo] = React.useState(open[0]?.id ?? "")
  const [busy, setBusy] = React.useState(false)
  const [problem, setProblem] = React.useState<string | null>(null)
  const [loses, setLoses] = React.useState<Refusal["loses"] | null>(null)
  const target = bases.find((b) => b.id === to)
  const move = async (confirm: boolean) => {
    if (busy || !to) return
    setBusy(true)
    setProblem(null)
    try {
      await deps.call.post(`/tables/${encodeURIComponent(table.id)}/move`, { base_id: to, confirm: confirm || undefined }, deps.own)
      deps.toast({ title: `Moved to “${target?.name ?? "the base"}”` })
      deps.refresh()
      onClose()
    } catch (e) {
      const r = refusalOf(e)
      if (r.status === 409 && r.loses) setLoses(r.loses)
      else setProblem(wordsOf(r))
    } finally {
      setBusy(false)
    }
  }
  return (
    <SheetDialog
      title={`Move “${table.name}”`}
      description="To a base you can add tables to. Who opens the table is still its own setting."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          {loses ? (
            <Button variant="destructive" busy={busy} onClick={() => void move(true)} data-move-confirm="">
              Move anyway
            </Button>
          ) : (
            <Button busy={busy} disabled={!to} onClick={() => void move(false)} data-move-table="">
              Move
            </Button>
          )}
        </>
      }
    >
      {open.length === 0 ? (
        <p className="text-ui-sm text-ink-3">There&apos;s no other base you can add tables to. Make one from New table › New base.</p>
      ) : (
        <div role="radiogroup" aria-label="Base to move to" className="-mx-1 space-y-1">
          {open.map((b) => (
            <button
              key={b.id}
              type="button"
              role="radio"
              aria-checked={to === b.id}
              onClick={() => {
                setTo(b.id)
                setLoses(null)
              }}
              // 44px on a touch screen (DESIGN-REVIEWER-3 item 3).
              className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-hover focus-visible:focus-halo aria-checked:bg-brand-muted pointer-coarse:min-h-11"
            >
              <TableGlyph icon={b.icon} id={b.id} size="sm" />
              <span className="min-w-0 flex-1 truncate text-ui text-ink">{b.name}</span>
              <span className="chip h-5 text-meta text-ink-3">{audienceOf(b)}</span>
            </button>
          ))}
        </div>
      )}
      {loses ? (
        <ul role="alert" data-move-loses="" className="mt-3 space-y-1 rounded-lg bg-warning/10 px-3 py-2 text-ui-sm text-ink">
          {loses.workspace ? <li>People in the workspace who open it today won&apos;t see it in “{target?.name}”.</li> : null}
          {loses.maker ? <li>Its maker can&apos;t open “{target?.name}”, so they lose it.</li> : null}
        </ul>
      ) : null}
      <Problem words={problem} />
    </SheetDialog>
  )
}

/** A base from a sentence (AI edition): 2 to 4 linked tables with example rows, the asker's and private. */
export function GenerateBase({ deps, onClose }: { deps: BaseDeps; onClose(): void }) {
  const [prompt, setPrompt] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [problem, setProblem] = React.useState<string | null>(null)
  const [made, setMade] = React.useState<Copied | null>(null)
  const go = async () => {
    if (busy || !prompt.trim()) return
    setBusy(true)
    setProblem(null)
    try {
      const done = dataOf<Copied>(await deps.call.post("/bases/generate", { prompt: prompt.trim() }, deps.own))
      deps.refresh()
      if (done.notes?.length) setMade(done)
      else {
        onClose()
        deps.openBase(done.base.id)
      }
    } catch (e) {
      setProblem(wordsOf(refusalOf(e)))
    } finally {
      setBusy(false)
    }
  }
  if (made) return <MadeNotes deps={deps} made={made} onClose={onClose} />
  return (
    <SheetDialog
      title="A base from a sentence"
      description="AI makes 2 to 4 linked tables with example rows, in a new base only you see."
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} disabled={!prompt.trim()} onClick={() => void go()} data-base-generate="">
            Build base
          </Button>
        </>
      }
    >
      <textarea
        autoFocus
        value={prompt}
        maxLength={2000}
        rows={3}
        disabled={busy}
        onChange={(e) => setPrompt(e.target.value)}
        aria-label="Describe the base"
        placeholder="A small CRM: companies, their contacts and the deals with each"
        className="w-full resize-none rounded-lg bg-raised px-2.5 py-2 text-ui text-ink shadow-e1 outline-none placeholder:text-ink-3 focus:focus-halo"
      />
      {busy ? (
        <p role="status" className="mt-3 flex items-center gap-2 text-ui-sm text-ink-2" data-base-building="">
          <span className="size-3 animate-shimmer rounded-[4px] bg-agent-muted" aria-hidden />
          Building the tables and their links. This can take up to a minute; keep this open.
        </p>
      ) : null}
      <Problem words={problem} />
    </SheetDialog>
  )
}
