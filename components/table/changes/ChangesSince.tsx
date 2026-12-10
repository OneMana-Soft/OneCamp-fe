"use client"

// What changed since you last looked (claude-sheets-02): the cells OneCamp's
// AI, an agent or an automation changed in this table since the reader last
// looked, marked on the grid and the phone's list (one stylesheet,
// lib/tables/changesSince), and "Changes since you looked (N)" in the header,
// which opens their list: who, how, the cell, its value before and after, and
// a way to go to the cell. A dialog beside the grid, the shared sheet on a
// phone with "Mark all seen" pinned in its foot (ResponsiveDialog), as the
// table's comments are.
//
// THE SEEN POINT is the server's, the reader's own. Opening the list moves it
// to the newest change listed; this visit keeps its marks (a chat's "new" line
// stays while you read) and counts what the list moved past with what came
// since, the next one starts after them. "Mark all seen"
// moves it too and clears them now. A change made after the list was read
// stays new.
//
// One read of marks for the rows the page holds (the first MARK_ROWS), and
// one of the count alone (count_only: the list reads its page when it opens),
// both again once the rows settle after a change, a live one too (the AI's
// edit while you look). In the trash part's chunk (ChangesPart; TableTrash
// says why), drawn once the table is open, so the table's first load carries
// none of it.

import * as React from "react"
import { ResponsiveDialog } from "@/components/ui/responsive-dialog"
import { Button } from "@/components/ui/button"
import { RESOURCE_ROW, ResourceListEmpty, ResourceListSkeleton } from "@/components/dialog/resourceListParts"
import { ArrowUpRight, type LucideIcon } from "@/lib/icons"
import { Spark } from "@/components/ui/graphics/motifs"
import { changeText, valueText, whoDid } from "@/lib/tables/history"
import { changeMarksCss, markSeen, readMarks, readUnseen, type ChangeMark, type Unseen, type UnseenItem } from "@/lib/tables/changesSince"
import { agoOrDate } from "@/lib/utils/date/dateWords"
import type { TableField, TableRow } from "@/services/tableService"

/** How long the rows must hold still before their marks are read again. */
const SETTLE_MS = 600

/**
 * The empty list's mark: motifs' Spark, the AI's mark (app/aiMarkGuard.test.ts), in the slot ResourceListEmpty keeps
 * for a lucide icon, drawn at that icon's size and ink from the className it is handed. A memo, so it is the kind of
 * component the slot's type asks for.
 */
const SparkIcon: LucideIcon = React.memo(function SparkIcon({ className }: { className?: string }) {
  return <Spark className={className} />
})

/**
 * A change's dusk dot, on the header's button and on each row of the list: 8 px across, so the scale's rounded-md, 8 px
 * (pinned by app/radiusScale.test.ts), draws it round. StatusDot would bring components/ui/statusWord into this lazy
 * chunk as a second copy of a shared module.
 */
const DOT = "size-2 rounded-md bg-[var(--camp-dusk)]"

/** The marks of both reads, the held ones first: a cell keeps its newest. Pure. */
export function joinMarks(held: readonly ChangeMark[], read: readonly ChangeMark[]): ChangeMark[] {
  const by = new Map<string, ChangeMark>()
  for (const m of [...held, ...read]) {
    const k = `${m.row_id}|${m.field ?? ""}`
    const was = by.get(k)
    if (!was || was.at < m.at) by.set(k, m)
  }
  return [...by.values()]
}

/**
 * The changes a list shows: the ones just read, and the ones this visit was already shown (opening the list moved the
 * server's point past them, so a second read no longer has them), each once, newest first. Pure.
 */
export function joinItems(read: readonly UnseenItem[], held: readonly UnseenItem[]): UnseenItem[] {
  const by = new Map<string, UnseenItem>()
  for (const it of [...read, ...held]) {
    const k = `${it.change_set}|${it.seq}`
    if (!by.has(k)) by.set(k, it)
  }
  return [...by.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || (a.change_set < b.change_set ? 1 : a.change_set > b.change_set ? -1 : b.seq - a.seq))
}

/** A count as the header says it: "12", or "1,000+" past what the server counts. */
export function countText(n: number, over?: boolean): string {
  return `${n.toLocaleString("en-US")}${over ? "+" : ""}`
}

export default function ChangesSince({
  tableId,
  rows,
  fields,
  onGoTo,
}: {
  tableId: string
  /** The rows the page holds, in the view's order: their marks are read. */
  rows: readonly TableRow[]
  fields: readonly TableField[]
  /** Goes to a row's cell on the grid (its record where the grid doesn't show it), as a face in the header does. */
  onGoTo: (rowId: string, fieldId: string) => void
}) {
  const [count, setCount] = React.useState<{ n: number; over?: boolean } | null>(null)
  const [marks, setMarks] = React.useState<ChangeMark[]>([])
  const [open, setOpen] = React.useState(false)
  // The marks this visit keeps once the list has been opened (the server's point has moved past them).
  const held = React.useRef<ChangeMark[]>([])
  // How many changes this visit's list moved the server's point past (added once the server has moved it): the
  // server counts only what came since, so the header counts both.
  const passed = React.useRef<{ n: number; over?: boolean } | null>(null)
  // The changes this visit's list has shown, which it shows again until they're marked seen (as the marks are kept).
  const listed = React.useRef<UnseenItem[]>([])
  // Bumped once the server has moved the seen point, to read the marks and the count again.
  const [reads, setReads] = React.useState(0)
  const ids = React.useMemo(() => rows.map((r) => r.id), [rows])
  const key = ids.join(",")
  // The rows' newest change: a live edit to a row the page holds (the AI's, an agent's, a person's) moves it, the ids stay.
  const stamp = React.useMemo(() => rows.reduce((m, r) => (r.updated_at > m ? r.updated_at : m), ""), [rows])

  // The rows' marks and the count, once the rows settle: on opening, and again when the rows the page holds, or their
  // newest change, change.
  React.useEffect(() => {
    let live = true
    const t = window.setTimeout(() => {
      void readMarks(tableId, key ? key.split(",") : [])
        .then((read) => live && setMarks(joinMarks(held.current, read)))
        .catch(() => undefined)
      void readUnseen(tableId, undefined, true)
        .then((u) => live && setCount({ n: (passed.current?.n ?? 0) + (u.count ?? 0), over: passed.current?.over || u.count_over }))
        .catch(() => undefined)
    }, SETTLE_MS)
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [tableId, key, stamp, reads])

  const css = React.useMemo(() => changeMarksCss(marks), [marks])
  const shown = !!count && (count.n > 0 || count.over)

  // Mark all seen: up to the newest change the list showed, never this click's moment, so a change made since
  // the list was read stays marked; the marks and the count are read again once the server has the point.
  const seenAll = React.useCallback(
    (newest: UnseenItem) => {
      const upto = Date.parse(newest.at)
      held.current = []
      listed.current = []
      passed.current = null
      setMarks((ms) => ms.filter((m) => Date.parse(m.at) > upto))
      setCount({ n: 0 })
      setOpen(false)
      void markSeen(tableId, newest.change_set)
        .then(() => setReads((n) => n + 1))
        .catch(() => undefined)
    },
    [tableId],
  )

  return (
    <>
      {css ? <style data-change-marks="">{css}</style> : null}
      {shown ? (
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5 text-ink-2"
          aria-label={`Changes since you looked (${countText(count.n, count.over)})`}
          title="What AI, agents and automations changed since you last looked"
          data-changes-since=""
          onClick={() => {
            held.current = marks
            setOpen(true)
          }}
        >
          <span aria-hidden="true" className={DOT} />
          <span className="max-sm:hidden">Changes since you looked</span>
          <span className="tabular-nums">{countText(count.n, count.over)}</span>
        </Button>
      ) : null}
      {open ? (
        <ChangesList
          tableId={tableId}
          rows={rows}
          fields={fields}
          held={listed.current}
          onShown={(items) => (listed.current = items)}
          onSeen={(n, over) => {
            passed.current = { n: (passed.current?.n ?? 0) + n, over: passed.current?.over || over }
            // Read the count again: a read that went out before the point moved is dropped (it counted these too).
            setReads((r) => r + 1)
          }}
          onClose={() => setOpen(false)}
          onSeenAll={seenAll}
          onGoTo={(row, field) => {
            setOpen(false)
            // A whole row's change goes to its first cell.
            onGoTo(row, field ?? fields[0]?.id ?? "")
          }}
        />
      ) : null}
    </>
  )
}

/** The row a change was to, as the list names it: its first field's value, or "Untitled" ("A row" when the page doesn't hold it). */
function rowName(rows: readonly TableRow[], fields: readonly TableField[], id: string): string {
  const row = rows.find((r) => r.id === id)
  const first = fields[0]
  if (!row || !first) return "A row"
  try {
    return valueText(first, (JSON.parse(row.values) as Record<string, unknown>)[first.id]) || "Untitled"
  } catch {
    return "Untitled"
  }
}

function ChangesList({
  tableId,
  rows,
  fields,
  onClose,
  held,
  onShown,
  onSeen,
  onSeenAll,
  onGoTo,
}: {
  tableId: string
  rows: readonly TableRow[]
  fields: readonly TableField[]
  /** The changes this visit's list has already shown. */
  held: readonly UnseenItem[]
  onShown: (items: UnseenItem[]) => void
  /** The server moved the point past the n changes the list's first read counted. */
  onSeen: (n: number, over?: boolean) => void
  onClose: () => void
  /** Mark all seen, up to the newest change the list showed. */
  onSeenAll: (newest: UnseenItem) => void
  onGoTo: (rowId: string, fieldId?: string) => void
}) {
  const [page, setPage] = React.useState<Unseen | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [more, setMore] = React.useState(false)
  // The last change the server's pages have given, where the next page starts (the held ones aren't its).
  const cursor = React.useRef<UnseenItem | undefined>(undefined)
  const fieldList = fields as TableField[]
  const heldRef = React.useRef(held)
  const shownRef = React.useRef(onShown)
  shownRef.current = onShown
  const seenRef = React.useRef(onSeen)
  seenRef.current = onSeen
  // Set by "Mark all seen", which moves the point past all the list showed: the list's own move, answered after
  // it, has nothing left to count.
  const allSeen = React.useRef(false)

  const first = React.useCallback(() => {
    setFailed(false)
    void readUnseen(tableId)
      .then((u) => {
        const items = joinItems(u.items, heldRef.current)
        cursor.current = u.items[u.items.length - 1]
        setPage({ ...u, items })
        shownRef.current(items)
        // Opening the list is seeing it: up to its newest change, so one made since stays new. Counted once the
        // server has the point, so a move that fails counts nothing.
        if (u.items[0])
          void markSeen(tableId, u.items[0].change_set)
            .then(() => allSeen.current || seenRef.current(u.count ?? 0, u.count_over))
            .catch(() => undefined)
      })
      .catch(() => setFailed(true))
  }, [tableId])
  React.useEffect(first, [first])

  const next = () => {
    const last = cursor.current
    if (!page || !last || more) return
    setMore(true)
    void readUnseen(tableId, last)
      .then((u) => {
        cursor.current = u.items[u.items.length - 1] ?? last
        setPage((p) => {
          const items = joinItems(u.items, p?.items ?? [])
          shownRef.current(items)
          return p ? { ...p, items, more: u.more } : { ...u, items }
        })
      })
      .catch(() => setFailed(true))
      .finally(() => setMore(false))
  }

  const footer = (
    <>
      <Button variant="ghost" onClick={onClose}>
        Close
      </Button>
      <Button
        onClick={() => {
          if (!page?.items[0]) return
          allSeen.current = true
          onSeenAll(page.items[0])
        }}
        disabled={!page?.items.length}
        data-mark-seen=""
      >
        Mark all seen
      </Button>
    </>
  )
  return (
    <ResponsiveDialog title="Changes since you looked" description="What AI, agents and automations changed in this table since you last looked." footer={footer} onClose={onClose} wide>
      {failed ? (
        <div className="flex items-center justify-between gap-2 rounded-md px-2 py-3 text-ui text-ink-2" role="alert">
          <span>Couldn&apos;t read what changed.</span>
          <Button variant="secondary" size="sm" onClick={first}>
            Try again
          </Button>
        </div>
      ) : !page ? (
        <ResourceListSkeleton label="Reading what changed" />
      ) : page.items.length === 0 ? (
        <ResourceListEmpty icon={SparkIcon} title="Nothing new" description="AI, agents and automations haven't changed anything here since you last looked." />
      ) : (
        <ul className="flex flex-col gap-0.5" aria-label="Changes since you looked" data-changes-list="">
          {page.items.map((it) => (
            <ChangeLine key={`${it.change_set}:${it.seq}`} item={it} fields={fieldList} row={rowName(rows, fields, it.row_id)} onGoTo={onGoTo} />
          ))}
          {page.more ? (
            <li className="pt-1">
              <Button variant="ghost" size="sm" className="w-full" onClick={next} disabled={more}>
                {more ? "Reading…" : "Show more"}
              </Button>
            </li>
          ) : null}
        </ul>
      )}
    </ResponsiveDialog>
  )
}

function ChangeLine({ item, fields, row, onGoTo }: { item: UnseenItem; fields: TableField[]; row: string; onGoTo: (rowId: string, fieldId?: string) => void }) {
  const field = item.change.field && fields.some((f) => f.id === item.change.field) ? item.change.field : undefined
  const gone = item.change.event === "deleted"
  return (
    <li className={RESOURCE_ROW} data-change-row={item.row_id} data-change-field={field}>
      <span aria-hidden="true" className={`mt-1 shrink-0 self-start ${DOT}`} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-ui font-medium text-ink">{row}</p>
        <p className="text-meta text-ink-2">
          {whoDid(item)} {changeText(item.change, fields)}
        </p>
        <p className="text-meta text-ink-3" title={new Date(item.at).toLocaleString()}>
          {agoOrDate(new Date(item.at))}
        </p>
      </div>
      {gone ? null : (
        <Button variant="ghost" size="icon-sm" aria-label={`Go to ${row}`} title="Go to the cell" onClick={() => onGoTo(item.row_id, field)}>
          <ArrowUpRight className="size-4" />
        </Button>
      )}
    </li>
  )
}
