"use client"

import * as React from "react"
import "./table.css"
import { Button } from "@/components/ui/button"
import { ChevronDown, ChevronUp, Link2, Loader2, Lock, Maximize2, MessageSquare, Minimize2, MoreHorizontal, Quote, Trash2, X } from "@/lib/icons"
import dynamic from "next/dynamic"
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard"
import type { RowTemplatesPart } from "@/components/table/lazyParts"
import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance"
import { LayoutTemplate } from "@/lib/icons"
import { tablePath } from "@/lib/tables/route"
import { cn } from "@/lib/utils/helpers/cn"
import { Spark } from "@/components/ui/graphics"
import { useConfirm } from "@/hooks/useConfirm"
import { onEscape } from "@/lib/keys/onEscape"
import { fillTableAIColumn, parseFieldConfig, type TableField, type TableRow } from "@/services/tableService"
import { batchRows, undoableWrite } from "@/lib/tables/ledger"
import { putBackRow } from "@/lib/tables/putBack"
import { useCellLock, useTableEdit } from "@/lib/tables/tableEdit"
import { useUndoToast } from "@/components/table/ledger/useUndoToast"
import { RowHistory } from "@/components/table/history/RowHistory"
import { Cell, lineBreakKey } from "@/components/table/gridCells"
import { optionIndexOf, type CellContext } from "@/components/table/cellFaces"
import { useGrowWithText } from "@/components/ui/textarea"
import { fieldKind } from "@/lib/fieldTypes/registry"
import { fieldKeyDown } from "@/lib/keys/ime"
import { fieldOrder } from "@/lib/tables/fieldOrder"
import { formatLocale } from "@/lib/tables/numberFormat"
import { placeOfRow, rowAtPlace } from "@/lib/tables/viewPlaces"
import { tintedFields } from "@/components/table/optionChip"
import { aiPromptOf } from "@/components/table/ColumnMenu"
import { TableGlyph } from "@/components/table/TableGlyph"
import { commentsLabel } from "@/components/table/comments/commentsLabel"
import { shownValues, type CellEdits } from "@/lib/tables/useCellCommit"
import { relativeTime } from "@/lib/utils/relativeTime"
import { ix } from "@/lib/ui/interactive"
import { useAIAvailable } from "@/hooks/useClientConfig"
import { useToast } from "@/hooks/use-toast"
import { useRecordAsPage } from "@/components/table/rowPage/recordWidth"
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useSheetMode } from "@/components/ui/overlayMode"
import { fieldInSightRef } from "@/lib/ui/fieldInSight"
import store from "@/store/store"
import { openUI } from "@/store/slice/uiSlice"
import { useIsMember } from "@/hooks/useIsMember"
import { exportText } from "@/lib/tables/cellText"

// A row's comments are a chunk of their own: the editor and the thread cards
// load when a record opens, never with the grid. So is its page (T2), whose
// editor is a chunk of its own again, loaded only for a row with a page.
const RowComments = dynamic(() => import("@/components/table/comments/RowComments"), { loading: () => null })
// The row's follow bell (gsheets-collab-02), off the table's first load.
const RowFollow = dynamic(() => import("@/components/table/follow/RowFollow"), { ssr: false, loading: () => null })
const RowPage = dynamic(() => import("@/components/table/rowPage/RowPage"), { loading: () => null })

/**
 * Under an AI column's value [AI]: whether a person wrote it, which the AI
 * then leaves be, and "Fill again", which asks the AI for this row's cell
 * whoever wrote it (TAB-BUG-4), where AI is on and the reader edits the
 * table's rows: with AI off (or on the edition without it), for a reader
 * who may only view the table (V-170), or on a cell the table's edit rules
 * lock for them (or before it's known who they are), the button could only fail.
 */
function AiCellNote({ tableId, field, row, onFilled }: { tableId: string; field: TableField; row: TableRow; onFilled: () => void }) {
  const ai = useAIAvailable()
  const canEdit = useTableEdit()
  const lock = useCellLock()
  const refill = ai && canEdit && lock?.(row, field.id) == null
  const { toast } = useToast()
  const [filling, setFilling] = React.useState(false)
  const kept = !!row.ai_kept?.includes(field.id)
  const fill = async () => {
    setFilling(true)
    try {
      // The model failing is an answer that filled nothing, not an error.
      const res = await fillTableAIColumn(tableId, field.id, [row.id])
      if (!res?.filled) toast({ title: "Couldn't fill this cell", description: "Try again in a moment.", variant: "destructive" })
    } catch {
      // surfaced by the interceptor
    } finally {
      setFilling(false)
      onFilled()
    }
  }
  // This edition has no AI, so it says nothing about AI under a cell, even one
  // an AI edition once filled and a person then wrote over.
  if (!ai) return null
  if (!kept && !refill) return null
  // A second dd under the value: a dt may have several.
  return (
    <dd className="col-start-2 -mt-0.5 flex items-center gap-2 pb-1 text-meta text-ink-3 max-sm:col-start-1" data-ai-cell-note="">
      {kept ? <span>Written by a person, so AI leaves it be</span> : null}
      {refill ? (
        <button type="button" onClick={() => void fill()} disabled={filling} className="inline-flex items-center gap-1 rounded-sm font-medium text-agent-ink hover:underline disabled:opacity-60">
          {filling ? <Loader2 className="size-3 animate-spin" aria-hidden="true" /> : <Spark size={12} className="text-agent" />}
          {filling ? "Filling…" : "Fill again"}
        </button>
      ) : null}
    </dd>
  )
}

/** Whether a key comes from a field being typed in, which keeps J, K and Escape. */
const typingIn = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

/**
 * A row opened as a record (content.md T15): a panel at the right, 480 px on
 * the sheet with e3, the primary field as its title and every other field as
 * a label-and-value line, each value the same editor the grid uses and saved
 * through the same path (useCellCommit). J and K (or the arrows in its header)
 * step through the rows the view shows; Escape closes it. On a phone
 * (useSheetMode) it is the shared sheet (components/ui/drawer, TABLES-BOARDS-25):
 * the grabber, a swipe down or the scrim closes it; its head steps and closes,
 * Copy link and Delete are in its More menu, and Comment is pinned in its foot.
 */
export function RecordPanel({
  tableId,
  tableName,
  fields,
  rows,
  count,
  tail = 0,
  from = 0,
  alone = false,
  onReach,
  rowId,
  canManage,
  commit,
  onStep,
  onClose,
  onChange,
  focusThread,
  openCall,
  rowTemplates,
}: {
  tableId: string
  tableName: string
  fields: TableField[]
  /** The rows the view shows, in its order: in a view read in windows, its rows read, then its last `tail`, added here. */
  rows: TableRow[]
  /** How many rows the view has, read or not (lib/tables/viewPlaces): rows' own length unless it reads in windows. */
  count?: number
  tail?: number
  /** The first row read's place: 0, or where the view jumped. */
  from?: number
  /** A row the view hasn't reached (the address named it): opened by itself, with no place and no steps. */
  alone?: boolean
  /** The record stepped to a place: the view reads on to the place after it. */
  onReach?: (place: number) => void
  rowId: string
  canManage: boolean
  commit: CellEdits
  onStep: (rowId: string) => void
  onClose: () => void
  onChange: () => void
  /** A thread on the row a link named, which its comments open at. */
  focusThread?: string | null
  openCall?: CellContext["openCall"]
  /** Save as a template (airtable-17), for the table's managers: the page's chunk of record templates, the grid's too. */
  rowTemplates?: typeof RowTemplatesPart
}) {
  const confirm = useConfirm()
  // Only a member adds a customer request (hooks/useIsMember); the server decides the rest.
  const member = useIsMember()
  const offerUndo = useUndoToast(onChange)
  const { toast } = useToast()
  const sorted = React.useMemo(() => fieldOrder(fields), [fields])
  const index = rows.findIndex((r) => r.id === rowId)
  const row = index >= 0 ? rows[index] : undefined
  const [saving, setSaving] = React.useState(false)
  const warmTemplates = () => void rowTemplates?.prefetch()
  // Its place in the view, and the row a step away, read or not (viewPlaces).
  const of = count ?? rows.length
  const place = index >= 0 && !alone ? placeOfRow(index, rows.length, of, tail, from) : -1
  const stepTo = React.useCallback(
    (by: number): TableRow | undefined => {
      if (place < 0) return undefined
      const at = rowAtPlace(place + by, rows.length, of, tail, from)
      return at >= 0 ? rows[at] : undefined
    },
    [place, rows, of, tail, from],
  )
  React.useEffect(() => {
    if (place >= 0) onReach?.(place + 1)
  }, [place, onReach])
  // Its values as the grid's cells show them, an edit still saving included.
  const rowEdits = row ? commit.edits.get(row.id) : undefined
  const values = React.useMemo(() => (row ? shownValues(row, rowEdits) : {}), [row, rowEdits])
  const ctx = React.useMemo<CellContext>(
    () => ({ options: optionIndexOf(fields), tinted: tintedFields(fields), rowHeight: "medium", panel: true, tableId, openCall }),
    [fields, tableId, openCall],
  )
  const panelRef = React.useRef<HTMLDivElement>(null)
  // A cell a new comment goes on, and each cell's count of open comments.
  const [commentOn, setCommentOn] = React.useState<string | null>(null)
  // A reader who may only view the table (V-170) reads every field and comments; nothing takes typing.
  const readOnly = !useTableEdit()
  const lock = useCellLock()
  const [cellCounts, setCellCounts] = React.useState<Record<string, number>>({})
  const { copy } = useCopyToClipboard()
  // A record opens beside the grid, or as a page across the window (T2).
  const [asPage, setAsPage] = useRecordAsPage()
  // A phone's sheet, or the panel beside the grid (the one sheet rule, components/ui/overlayMode).
  const sheet = useSheetMode()
  // Each press of the sheet's Comment, with the row it was made on: that row's comments bring their box up for the
  // whole row, at their mount too (a press before their chunk came in). A press goes as the record leaves its row, in
  // render: the next row's comments mount in that same commit, before any effect here could let it go.
  const [press, setPress] = React.useState({ rowId, n: 0 })
  if (press.n && press.rowId !== rowId) setPress({ rowId, n: 0 })
  React.useEffect(() => {
    setCommentOn(null)
    setCellCounts({})
  }, [rowId])

  const step = React.useCallback(
    (by: number) => {
      const next = stepTo(by)
      if (next) onStep(next.id)
    },
    [stepTo, onStep],
  )

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!typingIn(e.target) && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "j" || e.key === "k")) {
        e.preventDefault()
        step(e.key === "j" ? 1 : -1)
      }
    }
    window.addEventListener("keydown", onKey)
    // Esc closes it, after a picker open in it; not from a field. On a phone the sheet's own Escape does (Radix).
    const stopEscape = sheet ? undefined : onEscape("panel", (e) => (typingIn(e.target) ? false : onClose()))
    return () => {
      window.removeEventListener("keydown", onKey)
      stopEscape?.()
    }
  }, [onClose, step, sheet])

  React.useEffect(() => {
    panelRef.current?.focus({ preventScroll: true })
  }, [])

  // A row's body in the sheet (each row's is new, key={row.id}; the sheet's body stays): a row stepped to opens at
  // its top, as beside the grid, where the row's body is the scroller; and the field typed in stays in sight.
  const sheetRowRef = React.useCallback((el: HTMLDivElement | null) => {
    const body = el?.closest<HTMLElement>("[data-sheet-body]")
    if (body) body.scrollTop = 0
    return fieldInSightRef(el)
  }, [])

  if (!row) return null
  const [primary, ...rest] = sorted
  const title = primary ? String(values[primary.id] ?? "") : ""
  // The table's edit rules (gsheets-collab-05): a row they lock for the reader says so once, at the
  // top, and every field rests; on a row they may edit, a locked column rests and says why under it.
  // While it isn't yet known who the reader is (""), every field rests and nothing says a lock.
  // A row that rests offers no page either (CR-621 L10): the server refuses to make one there.
  const rowLocked = lock?.(row, "") ?? null
  const rowRests = readOnly || rowLocked != null
  const lockedWhy = (id: string) => (rowLocked ? null : (lock?.column(id) ?? null))
  const fixed = (id: string) => rowRests || lockedWhy(id) != null

  const remove = () =>
    confirm({
      title: "Delete this row?",
      description: "It's removed for everyone, and kept in the table's trash.",
      confirmText: "Delete row",
      destructive: true,
      onConfirm: async () => {
        try {
          const next = stepTo(1) ?? stepTo(-1)
          // Its answer names its change set (V-360): the Undo pressed on its way, or the toast's, takes that. None:
          // someone else's delete got there first, or an Undo pressed on its way took it back already (V-381).
          const { set } = await undoableWrite(commit.write, "delete", () => batchRows(tableId, { delete: [row.id] }))
          if (set) offerUndo("Row deleted", () => commit.undo(set))
          if (next) onStep(next.id)
          else onClose()
        } catch {
          // surfaced
        } finally {
          onChange()
        }
      },
    })

  const label = title ? `${title}, a row of ${tableName}` : `A row of ${tableName}`
  const where = place >= 0 ? `${tableName} · ${formatLocale(place + 1, {})} of ${formatLocale(of, {})}` : tableName
  const copyLink = () => void copy(`${window.location.origin}${tablePath(tableId, { row: row.id })}`, "A link to this row is on your clipboard.")
  // Add as a request (linear-25): a row (a form's answer among them) quoted as its fields say it, each on a line.
  const addAsRequest = () => {
    const quote = sorted
      .map((f) => {
        const text = exportText(f, values[f.id]).trim()
        return text ? `${f.name}: ${text}` : ""
      })
      .filter(Boolean)
      .join("\n")
    store.dispatch(openUI({ key: "customerRequest", data: { quote: quote.slice(0, 4000), source: { kind: "table_row", id: row.id, link: tablePath(tableId, { row: row.id }), words: `from a row in ${tableName}` } } }))
  }
  const steps = (
    <>
      <Button variant="ghost" size="icon-sm" aria-label="Previous row (K)" disabled={!stepTo(-1)} onClick={() => step(-1)}>
        <ChevronUp className="size-4" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="Next row (J)" disabled={!stepTo(1)} onClick={() => step(1)}>
        <ChevronDown className="size-4" />
      </Button>
    </>
  )
  const close = (
    <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
      <X className="size-4" />
    </Button>
  )
  const saveSheet = saving && rowTemplates ? (
    <rowTemplates.View
      fallback={null}
      render={(m) => (
        <m.SaveRowTemplate tableId={tableId} row={row} calls={{ call: axiosInstance, own: OWN_ERRORS }} onClose={() => setSaving(false)} onSaved={(name) => toast({ title: `Saved “${name}” as a template` })} />
      )}
    />
  ) : null
  const body = (
    // On a phone, the field being typed in stays in sight over the keyboard (the phone pair).
    <div key={row.id} ref={sheet ? sheetRowRef : undefined} className={cn("table-sub-in", sheet ? "px-4 pb-6 pt-1" : "min-h-0 flex-1 overflow-y-auto px-6 pb-8 pt-2")}>
      <div className={cn(asPage && "mx-auto w-full max-w-[760px]")}>
      {rowLocked ? (
        <p data-row-locked="" className="mb-3 flex items-start gap-2 rounded-lg bg-sunken px-3 py-2 text-ui-sm text-ink-2">
          <Lock className="mt-0.5 size-3.5 shrink-0 text-ink-3" aria-hidden />
          <span className="min-w-0 text-pretty">{rowLocked}</span>
        </p>
      ) : null}
      {primary ? (
        <PanelTitle
          key={`${row.id}:${title}`}
          label={primary.name}
          value={title}
          readOnly={fixed(primary.id) || primary.type === "formula" || primary.type === "rollup"}
          onCommit={(v) => void commit.commitCell(row, primary.id, v)}
        />
      ) : null}
      {primary && lockedWhy(primary.id) ? <LockedNote as="p" why={lockedWhy(primary.id)!} /> : null}
      <dl className="space-y-0.5">
        {rest.map((f) => {
          const Glyph = fieldKind(f.type).glyph
          return (
            // A field's row is the group its controls show on, as a grid's row is its cells' (V-957): under
            // the pointer anywhere on the field, or with the focus in it, the cell's "+" (a link, a person,
            // files), its hints and the field's comment button show.
            <div key={f.id} className="group grid min-h-9 grid-cols-[148px_minmax(0,1fr)] items-start gap-2 max-sm:grid-cols-1 max-sm:gap-0.5">
              <dt className="flex h-9 items-center gap-1.5 text-ui-sm text-ink-3">
                <Glyph className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">{f.name}</span>
                <CellCommentButton field={f} count={cellCounts[f.id] ?? 0} onClick={() => setCommentOn(f.id)} />
              </dt>
              <dd className="-mx-3 flex min-h-9 items-stretch rounded-lg transition-colors hover:bg-hover focus-within:bg-raised focus-within:shadow-e1 [&>*]:min-h-9 [&>*]:w-full">
                <Cell
                  field={f}
                  value={values[f.id]}
                  cellId={`panel:${f.id}`}
                  readOnly={fixed(f.id)}
                  ctx={ctx}
                  onCommit={(v) => commit.commitCell(row, f.id, v)}
                  onLink={(change) => void commit.linkCell(row.id, f.id, change)}
                />
              </dd>
              {lockedWhy(f.id) ? <LockedNote why={lockedWhy(f.id)!} /> : null}
              {f.description?.trim() ? (
                // What the field is for, under its value: a dt may have several dds.
                <dd className="col-start-2 -mt-0.5 whitespace-pre-wrap break-words pb-1 text-meta text-ink-3 max-sm:col-start-1" data-field-description="">
                  {f.description.trim()}
                </dd>
              ) : null}
              {aiPromptOf(parseFieldConfig(f)) ? <AiCellNote tableId={tableId} field={f} row={row} onFilled={onChange} /> : null}
            </div>
          )
        })}
      </dl>
      <RowPage tableId={tableId} rowId={row.id} page={row.page} rests={rowRests} />
      <RowComments
        rowId={row.id}
        tableId={tableId}
        fields={fields}
        target={commentOn}
        onTargetDone={() => setCommentOn(null)}
        focusThread={focusThread}
        onCellCounts={setCellCounts}
        compose={press.n}
      />
      <p className="mt-6 text-meta text-ink-3">
        {row.updated_at ? `Edited ${relativeTime(row.updated_at)}` : null}
        {row.created_at ? ` · Added ${relativeTime(row.created_at)}` : null}
      </p>
      <RowHistory
        tableId={tableId}
        rowId={row.id}
        updatedAt={row.updated_at}
        fields={fields}
        // A column the rules lock for the reader rests here, and so does a put back of its cells alone (CR-714 F3).
        cellRests={fixed}
        onPutBack={
          rowRests
            ? undefined
            : async (changeSet, only) => {
                // A new change set through the table's undo order (its Undo, or a Ctrl+Z on its way, takes it back).
                try {
                  const { answer, set } = await undoableWrite(commit.write, "put back", () => putBackRow(tableId, row.id, changeSet, only))
                  if (set) offerUndo(only ? "Cell put back" : "Row put back", () => commit.undo(set))
                  else if (!answer?.change_set) toast({ title: "Nothing to put back", description: "The row is already as it was then." })
                } finally {
                  onChange()
                }
              }
        }
      />
      </div>
    </div>
  )

  if (sheet) {
    return (
      // Tall, but the page behind stays put: scaling a table's whole grid back and forth on every record
      // opened and closed cost each step a repaint, and moved the rows under the next tap as it settled.
      <Drawer open onOpenChange={(open) => !open && onClose()} detent="large" shouldScaleBackground={false}>
        <DrawerContent
          data-record-panel=""
          aria-describedby={undefined}
          // Escape from a field it is typed in stays the field's, as beside the grid.
          onEscapeKeyDown={(e) => typingIn(e.target) && e.preventDefault()}
          header={
            <div className="flex w-full items-center gap-1" data-touch-group="">
              <DrawerTitle className="sr-only">{label}</DrawerTitle>
              {steps}
              <span className="min-w-0 flex-1 truncate text-center text-ui-sm text-ink-3">{where}</span>
              <RowFollow rowId={row.id} />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="More for this row">
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {canManage && rowTemplates ? (
                    <DropdownMenuItem onSelect={() => setSaving(true)} onFocus={warmTemplates}>
                      <LayoutTemplate /> Save as a template
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuItem onSelect={copyLink}>
                    <Link2 /> Copy a link to this row
                  </DropdownMenuItem>
                  {member ? (
                    <DropdownMenuItem onSelect={addAsRequest}>
                      <Quote /> Add as a request
                    </DropdownMenuItem>
                  ) : null}
                  {canManage ? (
                    <DropdownMenuItem variant="destructive" onSelect={remove}>
                      <Trash2 /> Delete this row
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
              {close}
            </div>
          }
          footer={
            <Button size="lg" className="w-full gap-2" onClick={() => { setCommentOn(null); setPress((p) => ({ rowId, n: p.n + 1 })) }}>
              <MessageSquare className="size-4" aria-hidden="true" /> Comment
            </Button>
          }
        >
          {body}
          {saveSheet}
        </DrawerContent>
      </Drawer>
    )
  }

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      role="dialog"
      data-escape-own=""
      aria-label={label}
      data-record-panel=""
      data-record-as-page={asPage ? "" : undefined}
      className={cn(
        "content-float fixed inset-y-2 right-2 z-[var(--z-popover)] flex flex-col overflow-hidden rounded-[16px] bg-sheet shadow-e3 outline-none [--float-from-y:0px]",
        asPage ? "left-2 sm:w-auto" : "w-[min(480px,calc(100vw-16px))]",
      )}
    >
      <header className="flex h-12 shrink-0 items-center gap-1 px-3" data-touch-group="">
        <TableGlyph id={tableId} size="sm" />
        <span className="ml-1.5 min-w-0 flex-1 truncate text-ui-sm text-ink-3">{where}</span>
        {steps}
        <Button
          variant="ghost"
          size="icon-sm"
          className="max-sm:hidden"
          aria-label={asPage ? "Back to the side panel" : "Open as a page"}
          aria-pressed={asPage}
          onClick={() => setAsPage(!asPage)}
        >
          {asPage ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
        </Button>
        <RowFollow rowId={row.id} />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Copy a link to this row"
          onClick={copyLink}
        >
          <Link2 className="size-4" />
        </Button>
        {canManage && rowTemplates ? (
          <Button variant="ghost" size="icon-sm" aria-label="Save as a template" title="Save as a template" onPointerEnter={warmTemplates} onFocus={warmTemplates} onClick={() => setSaving(true)}>
            {/* The house's template icon (NewDocButton): FileText is the row page's mark on these screens (DESIGN-REVIEWER-3 item 7). */}
            <LayoutTemplate className="size-4" />
          </Button>
        ) : null}
        {canManage ? (
          <Button variant="ghost" size="icon-sm" aria-label="Delete this row" onClick={remove}>
            <Trash2 className="size-4" />
          </Button>
        ) : null}
        {close}
      </header>
      {body}
      {saveSheet}
    </aside>
  )
}

/** Why one of the table's edit rules leaves a field to others, under its value. */
function LockedNote({ why, as: Tag = "dd" }: { why: string; as?: "dd" | "p" }) {
  return (
    <Tag data-field-locked="" className="col-start-2 -mt-0.5 flex items-start gap-1.5 pb-1 text-meta text-ink-3 max-sm:col-start-1">
      <Lock className="mt-0.5 size-3 shrink-0" aria-hidden />
      <span className="min-w-0 text-pretty">{why}</span>
    </Tag>
  )
}

/**
 * A field's comment button in the record: shown on its field's hover and
 * focus (always on a touch screen), and kept in view with its count while its
 * cell has open comments; hidden, it takes no click (a press there is the
 * field's). It starts a comment on that cell in the comments below.
 */
function CellCommentButton({ field, count, onClick }: { field: TableField; count: number; onClick: () => void }) {
  const label = count > 0 ? `Comment on ${field.name}, ${commentsLabel(count)}` : `Comment on ${field.name}`
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      data-touch-target=""
      data-cell-comments={count || undefined}
      className={cn(
        "ml-auto flex h-6 shrink-0 items-center gap-0.5 rounded-md px-1 text-meta text-ink-3 transition-[opacity,color,background-color] duration-[140ms] ease-out hover:bg-hover hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
        count > 0 ? "opacity-100" : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100",
      )}
    >
      <MessageSquare className="size-3.5" aria-hidden="true" />
      {count > 0 ? <span className="tabular-nums">{count}</span> : null}
    </button>
  )
}

/**
 * The record's title: its primary value at title size, saved on blur or
 * Enter. A text area as tall as its lines, as a text cell is, so a title
 * with line breaks keeps them (TAB-BUG-7).
 */
function PanelTitle({ label, value, readOnly, onCommit }: { label: string; value: string; readOnly?: boolean; onCommit: (v: string) => void }) {
  const [text, setText] = React.useState(value)
  const ref = React.useRef<HTMLTextAreaElement>(null)
  // As tall as its text, not fitLines: a title's parent is the whole record,
  // and a cell's least height made it as tall as the record's visible part.
  useGrowWithText(ref, text)
  if (readOnly) return <h2 className="mb-4 whitespace-pre-wrap break-words font-display text-title-2 text-ink">{value || "Untitled"}</h2>
  return (
    <textarea
      ref={ref}
      rows={1}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && onCommit(text)}
      data-escape-own={text !== value ? "" : undefined}
      onKeyDown={fieldKeyDown((e) => {
        const next = lineBreakKey(e)
        if (next !== null) setText(next)
        if (e.key === "Escape" && text !== value) {
          e.stopPropagation()
          setText(value)
        }
      })}
      aria-label={label}
      placeholder="Untitled"
      {...ix("field")}
      className="-mx-2 mb-4 block w-[calc(100%+16px)] resize-none overflow-hidden break-words rounded-lg bg-transparent px-2 py-1 font-display text-title-2 text-ink placeholder:text-ink-3"
    />
  )
}
