"use client"

import * as React from "react"
import { flushSync } from "react-dom"
import type { Virtualizer } from "@tanstack/react-virtual"
import "./table.css"
import { cn } from "@/lib/utils/helpers/cn"
import { useConfirm } from "@/hooks/useConfirm"
import { FileText, LayoutTemplate, Maximize2, Pin, Plus } from "@/lib/icons"
import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance"
import { UnreadDot } from "@/components/docComments/UnreadDot"
import {
  createRow,
  alignsRight,
  parseFieldConfig,
  type AIFill,
  type TableField,
  type TableRow,
} from "@/services/tableService"
import { pressedAtRest, waitsForLiveCells, type KeyInput } from "@/lib/tables/gridKeyKinds"
import type { ColumnDrag, GridKeyHost, Held } from "@/components/table/gridMoves"
import { TABLE_VIEW_BODY } from "@/components/table/TableViewFrame"
import { useKeptRows, useViewWindow } from "@/components/table/viewWindow"
import { placeOfRow, rowMoved, type Places } from "@/lib/tables/viewPlaces"
import { controlDisabled, optionIndexOf, restCell, waitFace, type CellContext } from "@/components/table/cellFaces"
import { fieldKind } from "@/lib/fieldTypes/registry"
import { tintedFields } from "@/components/table/optionChip"
import { AddColumn, ColumnHeader, settingsPageOf, type ColumnPage } from "@/components/table/ColumnMenu"
import { sayLocked, shownValues, useCellCommit, type CellCommit, type RowEdits } from "@/lib/tables/useCellCommit"
import { Unsaved, useUnsavedAtIdle } from "@/components/table/unsavedPart"
import { commentsLabel } from "@/components/table/comments/commentsLabel"
import type { AddingRow } from "@/lib/tables/cellsWrite"
import { useCellLock, useTableEdit } from "@/lib/tables/tableEdit"
import { columnWidth, frozenCount, frozenLefts, frozenMarks, rowPx, type RowHeight, type SummaryFn } from "@/lib/tables/display"
import type { QuerySummaries } from "@/lib/querySpec/types"
import type { RefusedSums } from "@/lib/tables/types"
import type { Grouping } from "@/lib/tables/groups"
import type { CleanStep, TransformMatch } from "@/lib/tables/transform"
import type { CampHue } from "@/lib/campHue"
import { HUE_CLASS } from "@/components/ui/graphics/hues"
import type { GroupBody } from "@/components/table/groups/GroupHeaders"
import { useStableCallback } from "@/hooks/useStableCallback"
import { lazyView } from "@/lib/lazy/lazyView"
import type { RowTemplatesPart } from "@/components/table/lazyParts"
import { toast } from "@/hooks/use-toast"
import { reloadForNewBuild } from "@/lib/newBuild"
import { ix } from "@/lib/ui/interactive"
import { isComposingKey } from "@/lib/keys/ime"
import { fieldOrder } from "@/lib/tables/fieldOrder"
import type { Columns } from "@/components/table/columnOps"
import { useUndoToast } from "@/components/table/ledger/useUndoToast"
import { useGridRange } from "@/components/table/gridRange"
import type { GridWrites } from "@/components/table/rangeActions"
import { aiPromptOf } from "@/components/table/ColumnMenu"
import { Skeleton } from "@/components/ui/skeleton"
// The live cells' loaders come with the grid (V-1049).
import "@/components/table/cellLoaders"

export { groupedNumber } from "@/components/table/cellFaces"

interface DataTableGridProps {
  tableId: string
  fields: TableField[]
  rows: TableRow[]
  canManage: boolean
  onChange: () => void // ask the parent to revalidate the bundle
  /**
   * Rows this grid just added (New row, Duplicate), for a page that holds
   * rows past the first page: they're the table's last, so it reads through
   * to them. `focus` for a new row, which then takes the focus (focusRow).
   * Without it, the grid asks for the table again (onChange).
   */
  onCreated?: (rows: TableRow[], focus?: boolean) => void
  /** A row to focus the first cell of, once it's among the rows; onFocused says it was. */
  focusRow?: string | null
  /** The field to select in it instead, shut (someone's cell, from their face). */
  selectField?: string | null
  onFocused?: () => void
  /**
   * The rows in sight came near a row not read, or past one: the page reads
   * the places in sight, last and first (their places in the view, read or not).
   */
  onNearEnd?: (last: number, first?: number) => void
  /**
   * How many rows the view has, read or not (a view the server answers in
   * windows, tables T5c): the places past the rows read are drawn as rows
   * on their way. The last `tail` rows given were added here, and are kept at
   * the view's end; the rows read before them start at place `from` (0, or
   * where the view jumped). Without it, the rows given are the view's every row.
   */
  count?: number
  tail?: number
  from?: number
  /** A row kept in sight that the view's rules would hide or move, and why (a new one). */
  marked?: { rowId: string; note: string } | null
  /** A cell of a row took the focus. */
  onRowFocus?: (rowId: string) => void
  /**
   * What to say when there are no rows to show: under the column names and
   * above "New row", which both stay, so the next step is right there.
   */
  empty?: React.ReactNode
  /** The reader's row height (T06); medium by default. */
  rowHeight?: RowHeight
  /** Field ids the reader hid. */
  hidden?: string[]
  /** Column widths the reader dragged. */
  widths?: Record<string, number>
  onWidth?: (fieldId: string, px: number) => void
  /** Summary functions the reader chose; a summary bar shows when given. */
  summary?: Record<string, SummaryFn>
  onSummary?: (fieldId: string, fn: SummaryFn) => void
  /** The rows loaded, when they aren't the whole table: each summary says it's of these alone. */
  loaded?: number
  /** The server's summaries over every row the view keeps (a view read in windows; null till they come): a column it answers says the whole view's. */
  served?: QuerySummaries | null
  /** A view read in windows: a formula's or a rollup's summary is the server's alone, never its loaded rows' (airtable-03). */
  windowed?: boolean
  /** A formula's or a rollup's sums the server refused, in its words: those columns say why. */
  refusedSums?: RefusedSums | null
  /** Why the server's sums aren't here, once its last re-ask left them out too (V-118): a formula's column says it. */
  sumsOut?: string | null
  /** From a column's menu. */
  onSort?: (fieldId: string, dir: "asc" | "desc") => void
  onFilter?: (fieldId: string) => void
  onHide?: (fieldId: string) => void
  /** The expand icon in the gutter, or Space on a selected cell (named in from): opens the row's record panel. */
  onOpenRow?: (rowId: string, from?: { field: string }) => void
  openCall?: CellContext["openCall"]
  /** Record templates (airtable-17): New row from a template, and their managers' Manage, from the page's chunk of them (none in an embed); warmed as the pointer or the focus reaches Templates. */
  rowTemplates?: typeof RowTemplatesPart
  /** Saving cells, when the page shares it with a record panel. */
  commit?: CellCommit
  /** A phone: the gutter and the frozen column share PHONE_LEAD px (the column caps at 140, or 128 beside a touch gutter of two controls). */
  compact?: boolean
  /** How many leading columns stay put sideways (G2b): 1 to 3, as the reader keeps it; a phone keeps one. */
  frozen?: number
  /** From a column's menu: freeze up to it, or back to the first column alone. */
  onFreeze?: (count: number) => void
  /** The find bar's match (G2b): brought into sight, the focus left in the bar. */
  reveal?: TransformMatch | null
  /** A column menu's clean-up over that column (G2b). */
  onClean?: (step: CleanStep, fieldId: string) => void
  /** A grouped view (tables V2b): its headers, and the rows of its open groups. */
  grouping?: Grouping | null
  /** Each row's colour, as the view colours rows (V3). */
  hues?: ReadonlyMap<string, CampHue> | null
  /** Each row's cells' tints (applyRules cellTints). */
  tints?: ReadonlyMap<string, Record<string, string>> | null
}

/** The summary bar (SummaryBar.tsx): a chunk of its own, off the table's first screen. */
export const SummaryPart = lazyView(() => import("@/components/table/SummaryBar"))
/** The bar over the rows while some are selected (RowSelectionBar.tsx): a chunk of its own, off the table's first screen. */
export const SelectionPart = lazyView(() => import("@/components/table/RowSelectionBar"))
// A column's add, save, duplicate and delete: their own chunk, on first use.
// One that can't load says so and resolves unsaved (false), keeping the form;
// when a deploy took the old chunk, the page reloads once (lib/chunkRecovery).
const withColumns = <T,>(run: (m: typeof import("@/components/table/columnOps")) => T | PromiseLike<T>) =>
  import("@/components/table/columnOps").then(run, async (e: unknown) => {
    if (!(await reloadForNewBuild(e))) toast({ tone: "error", title: "Couldn't change the column: try again" })
    return false as const
  })
/** A grouped view's headers: a chunk of its own. */
export const GroupPart = lazyView(() => import("@/components/table/groups/GroupHeaders"))
/** A link cell's chips at rest (cellFaces' restCell): a chunk of its own, asked for by a table that shows a link field. */
const RelationFaces = lazyView(() => import("@/components/table/relationFace"))
/** The table's keys (lib/tables/tableKeys): a chunk of their own, which the page binds (the live cells read a cell's). */
export const TableKeysPart = lazyView(() => import("@/lib/tables/tableKeys"))

/**
 * The live cells (gridCells): the one cell in use draws through them, every
 * other at rest (cellFaces). A chunk of its own, off the table's first
 * screen, asked for as the grid mounts, with the grid's moves (gridMoves: the
 * keys between cells, a click's text, a column's drag); live holds it once it
 * is in.
 */
let live: typeof import("@/components/table/gridCells") | null = null
export const LiveCells = lazyView(() =>
  import("@/components/table/gridCells").then((m) => {
    live = m
    return m
  }),
)
/** A load of the live cells failed: till one lands, Tab is the browser's (CR-498). */
let liveFailed = false
const warmLiveCells = () => LiveCells.warm().then(
  () => true,
  () => {
    liveFailed = true
    return false
  },
)
/** A move that waited for the live cells when they failed to load (the next asks again): dropped, and said. */
const couldNot = (verb: string) => void toast({ tone: "error", title: `Couldn't ${verb}: try again` })

const HEADER_HEIGHT = 36
/**
 * The summary row's height, stuck to the grid's foot under the rows while it
 * shows: its sums' --grid-sum-row (table.css) and the hairline over them. A
 * cell brought into sight stops clear of it, as of the header row (V-226).
 */
const SUMMARY_HEIGHT = 33
/**
 * On a phone the gutter and the frozen first column share this many pixels:
 * 44 + 140, or 56 + 128 where a touch gutter holds two controls. So a 390 px
 * screen keeps 174 px beside them, where a 168 px choice cell fits whole
 * rather than partly under the frozen column.
 */
const PHONE_LEAD = 184

/** The open button's name: the row, its comments and its page. Pure. */
const openRowLabel = (n: number, row: Pick<TableRow, "comments" | "page">) =>
  `Open row ${n}${row.comments ? `, ${commentsLabel(row.comments)}` : ""}${row.page ? ", which has a page" : ""}`
const ADD_COL = 48
/** Rows shown before the grid's frame has been measured. */
const FIRST_SCREEN_ROWS = 40
/** How near the last row given the view gets before the page reads more: about three screens. */
const NEAR_END_ROWS = 60

const touchScreen = () => typeof window !== "undefined" && !!window.matchMedia?.("(hover: none)").matches

const FillWatch = lazyView(() => import("@/components/table/AIFillWatch"))
const NO_FILLS = new Map<string, AIFill>()

/**
 * A table's grid on the v3 sheet (content.md T06–T10, T14, T19): no outer
 * box, a 36 px sticky header, hairline rows, a row-number gutter that turns
 * into a checkbox and expand icon on hover, the primary column frozen with a
 * shadow once the grid scrolls sideways, one brand ring gliding to the focused
 * cell, a summary bar and a bulk bar.
 *
 * Only the rows in view (and a screenful either side) are in the page: a
 * thousand rows of nine editable cells was 35,000 elements and 7,000 inputs.
 * Scrolling does no React work: the frozen shadow and the ring's place in a
 * frozen column are written from one scroll listener straight to the DOM.
 */
export function DataTableGrid({
  tableId,
  fields,
  rows,
  canManage,
  onChange,
  onCreated,
  focusRow,
  selectField,
  onFocused,
  onNearEnd,
  count,
  tail = 0,
  from = 0,
  marked,
  onRowFocus,
  empty,
  rowHeight = "medium",
  hidden,
  widths,
  onWidth,
  summary,
  onSummary,
  loaded,
  served,
  windowed,
  refusedSums,
  sumsOut,
  onSort,
  onFilter,
  onHide,
  onOpenRow,
  openCall,
  rowTemplates,
  commit: shared,
  compact,
  frozen = 1,
  onFreeze,
  reveal,
  onClean,
  grouping,
  hues,
  tints,
}: DataTableGridProps) {
  const confirm = useConfirm()
  const offerUndo = useUndoToast(onChange)
  // AI fills, watched on a table with an AI column (AIFillWatch).
  const [fills, setFills] = React.useState<Map<string, AIFill>>(NO_FILLS)
  const hasAI = fields.some((f) => aiPromptOf(parseFieldConfig(f)) !== "")
  const fillEnded = useStableCallback((f: AIFill, note: { title: string; description: string }) => {
    if (f.change_set && f.filled > 0) offerUndo(note.title, () => import("@/lib/tables/ledger").then((m) => m.undoChange(tableId, f.change_set)), note.description, "Undo fill")
    onChange()
  })
  const [adding, setAdding] = React.useState(false)
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set())
  const [menu, setMenu] = React.useState<{ field: string; page: ColumnPage } | null>(null)

  const sortedFields = React.useMemo(() => {
    const hide = new Set(hidden || [])
    return fieldOrder(fields).filter((f) => !hide.has(f.id))
  }, [fields, hidden])

  // A reader who may only view the table (V-170) writes no cell, adds no row and pastes, fills or clears nothing.
  const canEdit = useTableEdit()
  useUnsavedAtIdle(canEdit)
  const lock = useCellLock()
  const own = useCellCommit({ tableId, rows, onChange, canEdit, lock })
  const { commitCell, retryCell, cells, linkCell, write, undo, edits, adding: onTheirWay } = shared ?? own

  // A grouped view's open rows under their headers: until those and the counts are in, rows on their way, never ungrouped first.
  const heads = GroupPart.useLoaded(!!grouping)
  const linkFaces = RelationFaces.useLoaded(sortedFields.some((f) => f.type === "relation"))
  const counts = grouping?.counts
  const body = React.useMemo(() => {
    if (!grouping) return null
    return heads && counts ? heads.groupedBody(rows, grouping, counts, tail) : { rows: [], layout: null }
  }, [grouping, heads, counts, rows, tail])
  const shown = body?.rows ?? rows

  const latest = React.useRef({ rows: shown })
  latest.current = { rows: shown }

  // A selection keeps only rows still shown.
  React.useEffect(() => {
    setSelected((s) => {
      if (!s.size) return s
      const ids = new Set(rows.map((r) => r.id))
      const next = new Set([...s].filter((id) => ids.has(id)))
      return next.size === s.size ? s : next
    })
  }, [rows])

  const toggleRow = React.useCallback((id: string) => {
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  // Templates: shut, open, or refused (a viewer's list is refused read_only, and the button goes).
  const [templates, setTemplates] = React.useState<"shut" | "open" | "refused">("shut")
  const handleAddRow = async () => {
    setAdding(true)
    try {
      const r = await write("row", () => createRow(tableId, {}))
      if (onCreated && r?.id) onCreated([r], true)
      else onChange()
    } catch {
      // surfaced by interceptor
    } finally {
      setAdding(false)
    }
  }

  // A column's changes, from the columns' own chunk (columnOps).
  const cols: Columns = { tableId, fields, onChange, confirm, offerUndo, openMenu: (id) => setMenu({ field: id, page: "main" }), write }

  // ---- layout -------------------------------------------------------------
  const touch = React.useMemo(touchScreen, [])
  const height = rowPx(rowHeight, touch)
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const frameRef = React.useRef<HTMLDivElement>(null)
  const tableRef = React.useRef<HTMLTableElement>(null)
  // The rows' window lives in GridBody, so scrolling renders the rows and
  // nothing else: the header's column menus and the summary bar stay put.
  // focusCell reaches the virtualizer through this ref.
  const virtualizerRef = React.useRef<Virtualizer<HTMLElement, Element> | null>(null)

  // ---- a block of cells: ranges, copy, paste and fill (gridRange) --------
  // The view as a paste reads it first (rangeActions' readThrough).
  const viewRef = React.useRef({ count, tail, from, grouped: !!grouping, onNearEnd })
  viewRef.current = { count, tail, from, grouped: !!grouping, onNearEnd }
  // A range's far corner brought into view, the focus left on its anchor.
  const revealCell = React.useCallback((row: number, col: number) => {
    const td = scrollRef.current?.querySelector<HTMLElement>(`[data-cell="${row}:${col}"]`)?.closest("td")
    if (td) td.scrollIntoView({ block: "nearest", inline: "nearest" })
    else virtualizerRef.current?.scrollToIndex(placeOf.current(row), { align: "auto" })
  }, [])
  const moveFocus = React.useRef<(row: number, col: number, shut?: boolean) => void>(() => undefined)
  const rangeWrites = useStableCallback(
    (): GridWrites => ({
      tableId,
      canEdit,
      rows: () => latest.current.rows,
      fields: () => sortedFields,
      valuesOf: (r) => shownValues(r, edits.get(r.id)),
      view: () => ({ ...viewRef.current, given: latest.current.rows.length }),
      placeOf: (id) => {
        const i = latest.current.rows.findIndex((r) => r.id === id)
        return i < 0 ? null : placeOf.current(i)
      },
      offerUndo,
      onChange,
      onCreated,
      select: (box) => selectRange(box),
      cells,
      undo,
    }),
  )
  const {
    overlay: rangeOverlay,
    place: placeRange,
    inFrozen: rangeInFrozen,
    select: selectRange,
    onFocusIn: rangeFocusIn,
    clear: clearRange,
    moved: rangeMoved,
    onKey: rangeKey,
    onCopy: rangeCopy,
    onPaste: rangePaste,
    onPointerDown: rangePointerDown,
    onMouseDown: rangeMouseDown,
    onClick: rangeClick,
    onContextMenu: rangeMenu,
    warm: warmRange,
  } = useGridRange({ tableRef, scrollRef, writes: rangeWrites, focusCell: (row, col, shut) => moveFocus.current(row, col, shut), revealCell })
  const widthOf = (f: TableField) => widths?.[f.id] ?? columnWidth(f)
  // The gutter's width is table.css's --grid-gutter: 44px, or 56px on a touch
  // screen where it holds both a checkbox and an open button (gutterPair). On
  // a phone the frozen first column gives up what the gutter takes past 44
  // (PHONE_LEAD).
  const frozenWidth = sortedFields.length === 0 ? "0px" : compact ? `min(${widthOf(sortedFields[0])}px, calc(${PHONE_LEAD}px - var(--grid-gutter)))` : `${widthOf(sortedFields[0])}px`
  // The gutter, the fields and a last column (Add column for an editor) that
  // takes the room left: with every column fixed, a fixed-layout table spread
  // spare room across all, and a new table's one column started a third of the
  // way across.
  const colCount = sortedFields.length + 2
  const tableWidth = `calc(var(--grid-gutter) + ${frozenWidth} + ${sortedFields.slice(1).reduce((w, f) => w + widthOf(f), 0) + ADD_COL}px)`
  // Up to three leading columns stay put sideways (G2b), each past the
  // widths before it (table.css); a phone keeps one.
  const nFrozen = frozenCount(frozen, sortedFields.length, !!compact)
  const frozenPx = sortedFields.slice(0, nFrozen).map(widthOf)
  // How far the gutter and the frozen columns reach in from the grid's start:
  // a cell brought into view stops beside them (globals.css's data-scroll-lead).
  const gridLead = `calc(var(--grid-gutter) + ${nFrozen > 1 ? `${frozenPx.reduce((a, w) => a + w, 0)}px` : frozenWidth})`
  const gutterPair = canManage && !!onOpenRow

  // ---- the gliding ring and the frozen shadow ----------------------------
  const ringRef = React.useRef<HTMLDivElement>(null)
  const ruleRef = React.useRef<HTMLDivElement>(null)
  const ringCell = React.useRef<HTMLElement | null>(null)
  const placeRing = React.useCallback(() => {
    const ring = ringRef.current
    const td = ringCell.current
    const table = tableRef.current
    if (!ring || !table) return
    if (!td || !td.isConnected) {
      ring.dataset.on = "false"
      return
    }
    const t = table.getBoundingClientRect()
    const c = td.getBoundingClientRect()
    ring.style.width = `${c.width}px`
    ring.style.height = `${c.height}px`
    ring.style.transform = `translate(${c.left - t.left}px, ${c.top - t.top}px)`
    ring.dataset.inFrozen = td.hasAttribute("data-frozen") ? "true" : "false"
    ring.dataset.on = "true"
  }, [])
  const onFocusIn = React.useCallback(
    (e: React.FocusEvent) => {
      const t = e.target as HTMLElement
      const td = t.closest<HTMLElement>("tbody td[data-kind]")
      ringCell.current = td
      // A browser brings a cell into view under the gutter and frozen columns:
      // one focused there comes out beside them. Not a control a press focuses
      // (a chip, "+2"): its release would miss it (V-1072).
      const frozen = scrollRef.current?.querySelector<HTMLElement>("thead th[data-frozen-edge]")
      if (td && frozen && scrollRef.current && !td.hasAttribute("data-frozen") && t.matches("[data-cell], :not(button, a), :focus-visible")) {
        const under = frozen.getBoundingClientRect().right - td.getBoundingClientRect().left
        if (under > 0) scrollRef.current.scrollLeft -= under
      }
      placeRing()
      const at = t.closest<HTMLElement>("tbody tr[data-index]")?.dataset.index
      const id = at === undefined ? undefined : latest.current.rows[Number(at)]?.id
      if (id) onRowFocus?.(id)
      rangeFocusIn(e.target)
    },
    [placeRing, onRowFocus, rangeFocusIn],
  )
  const onFocusOut = React.useCallback((e: React.FocusEvent) => {
    const to = e.relatedTarget as HTMLElement | null
    if (to && tableRef.current?.contains(to) && to.closest("tbody td[data-kind]")) return
    ringCell.current = null
    if (ringRef.current) ringRef.current.dataset.on = "false"
    clearRange()
  }, [clearRange])
  React.useEffect(() => {
    const el = scrollRef.current
    const frame = frameRef.current
    if (!el || !frame) return
    let raf = 0
    let wasX = false
    const onScroll = () => {
      const x = el.scrollLeft > 0
      if (x !== wasX) {
        wasX = x
        frame.dataset.scrolledX = x ? "true" : "false"
      }
      // Only a ring, or a range, in the frozen column moves against the content.
      if ((ringRef.current?.dataset.inFrozen === "true" || rangeInFrozen()) && !raf) {
        raf = requestAnimationFrame(() => {
          raf = 0
          placeRing()
          placeRange()
        })
      }
    }
    el.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      el.removeEventListener("scroll", onScroll)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [placeRing, placeRange, rangeInFrozen])
  // Rows re-rendered (scrolled, new heights or columns): the ring follows
  // its cell, or hides when the cell has scrolled out of the window, and the
  // range its cells.
  const afterRows = React.useCallback(() => {
    if (ringCell.current) placeRing()
    placeRange()
  }, [placeRing, placeRange])
  React.useLayoutEffect(() => {
    afterRows()
  })

  // The hover rule at a column's right edge, and dragging it to resize.
  const showRule = React.useCallback((index: number | null) => {
    const rule = ruleRef.current
    const table = tableRef.current
    if (!rule || !table || rule.dataset.resizing === "true") return
    if (index === null) {
      rule.dataset.on = "false"
      return
    }
    const th = table.querySelector<HTMLElement>(`thead th[data-col-index="${index}"]`)
    if (!th) return
    rule.style.height = `${table.offsetHeight}px`
    rule.style.transform = `translateX(${th.offsetLeft + th.offsetWidth - 1}px)`
    rule.dataset.on = "true"
  }, [])
  // The drag itself is the live cells' (gridMoves' columnDrag). Before they
  // land, the pointer is followed, and the drag goes on from where it got to,
  // or ends there if the button came up meanwhile.
  const startResize = React.useCallback(
    (e: React.PointerEvent, index: number) => {
      const field = sortedFields[index]
      const table = tableRef.current
      const rule = ruleRef.current
      if (!field || !table || !rule) return
      e.preventDefault()
      e.stopPropagation()
      const drag: ColumnDrag = { table, rule, index, startX: e.clientX, done: (w) => onWidth?.(field.id, w) }
      if (live) return live.columnDrag(drag, e.clientX, false)
      let x = e.clientX
      let ended = false
      const move = (ev: PointerEvent) => void (x = ev.clientX)
      const end = () => void (ended = true)
      window.addEventListener("pointermove", move)
      window.addEventListener("pointerup", end)
      void warmLiveCells().then((ok) => {
        window.removeEventListener("pointermove", move)
        window.removeEventListener("pointerup", end)
        if (ok && live) live.columnDrag(drag, x, ended)
        else couldNot("resize that column")
      })
    },
    [sortedFields, onWidth],
  )
  const autoFit = React.useCallback(
    (index: number) => {
      const field = sortedFields[index]
      if (field) onWidth?.(field.id, columnWidth(field))
    },
    [sortedFields, onWidth],
  )

  // ---- cells at rest, and the one in use ------------------------------------
  // Every cell is drawn at rest, as plain markup (gridCells' restCell), but
  // the one in use, drawn live (Cell): a row entering the window is one
  // component. A cell comes to life as the mouse comes onto it or a finger
  // presses it; by its click when the mouse found it at rest or the click had
  // no press (made again on the live control, with a press's caret); and
  // before a key that types in it. Arrows move between cells at rest. It stays
  // live until another comes to life; GridBody holds it (held here, each hover
  // rendered every column header).
  const liveRef = React.useRef<(cell: LiveCell) => void>(null)
  // The cell under the mouse: brought to life once the chunk is in, if it came first.
  const hovered = React.useRef<Element | null>(null)
  // A cell comes to life once the live cells' chunk is in (asked for as the
  // grid mounts); a click before then is made again once it is.
  const bringToLife = React.useCallback((td: Element | null | undefined): boolean => {
    const row = td?.closest<HTMLElement>("tr[data-row]")?.dataset.row
    const field = (td as HTMLElement | null | undefined)?.dataset.field
    if (!live || !td || !row || !field || !td.querySelector("[data-rest]")) return false
    flushSync(() => liveRef.current?.({ row, field }))
    return true
  }, [])
  // The mouse never takes the focus from the cell holding it: drawn anew, that
  // cell's focus went with its old box, and a word typed where the keys had
  // reached lost every key after the first. Nor from a cell whose picker is
  // open, its focus in the picker, out of the rows (V-1368): the cell under a
  // resting mouse, drawn anew at rest as the keys opened another, came back
  // to life over it, and the picker went. Its click still opens a cell the
  // mouse left at rest (onRestClick).
  const bringToLifeUnderMouse = React.useCallback(
    (td: Element | null) => {
      const focused = document.activeElement?.closest("tbody td[data-field]")
      if (focused && tableRef.current?.contains(focused) && (focused === td || !focused.querySelector("[data-rest]"))) return
      if (tableRef.current?.querySelector('tbody tr[data-row] td[data-field] [aria-expanded="true"]')) return
      bringToLife(td)
    },
    [bringToLife],
  )
  React.useEffect(() => {
    // Not once the grid has gone: a chunk can land after (a test's whole page, torn down).
    let gone = false
    void warmLiveCells().then(() => {
      if (!gone) bringToLifeUnderMouse(hovered.current)
    })
    return () => {
      gone = true
    }
  }, [bringToLifeUnderMouse])
  // A mouse's or pen's press is aimed at what was under it as it went down, and
  // a cell brought to life then is drawn after, so its click would go nowhere:
  // such a pointer brings a cell to life as it comes onto it (one still at rest
  // opens by its click, onRestClick). A tap is aimed afresh as the finger
  // lifts, so a finger's press brings its cell to life as it goes down.
  const onPointerOver = React.useCallback(
    (e: React.PointerEvent) => {
      // The pointer reached the grid: the range's piece starts coming.
      warmRange()
      // A finger's cell comes to life as it presses; a drag growing a range brings none to life.
      if (e.pointerType === "touch" || tableRef.current?.hasAttribute("data-ranging")) return
      hovered.current = (e.target as HTMLElement).closest("tbody td[data-field]")
      bringToLifeUnderMouse(hovered.current)
    },
    [bringToLifeUnderMouse, warmRange],
  )
  const onPointerDown = React.useCallback(
    (e: React.PointerEvent) => {
      rangePointerDown(e)
      // Before the press moves the focus: what its click does with a cell's text (gridMoves' cellPress).
      live?.cellPress(e)
      if (e.pointerType !== "touch") return
      bringToLife((e.target as HTMLElement).closest("tbody td[data-field]"))
    },
    [bringToLife, rangePointerDown],
  )
  // Before they land, a key that moves, one typed at a cell at rest (with its
  // cell, V-474) and a click on one are held (no page key sees them), and
  // every key after a typed one or a click waits too: gridMoves' playHeld
  // plays them in order. A failed load says so, unless only clicks waited.
  const heldKeys = React.useRef<Held[]>([])
  const playHeld = useStableCallback((ok: boolean) => {
    const held = heldKeys.current.splice(0)
    if (ok && live) return live.playHeld(held, tableRef.current, keyHost(), couldNot)
    if (held.some((k) => !("click" in k))) couldNot(held.some((k) => !("click" in k) && k.cell) ? "type in the cell" : "move between cells")
  })
  const hold = useStableCallback((e: React.UIEvent, k: Held) => {
    e.preventDefault()
    e.stopPropagation()
    if (heldKeys.current.push({ ...k, from: document.activeElement }) === 1) void warmLiveCells().then(playHeld)
  })

  // A click is the live cells' (gridMoves' cellClick): one on a cell at rest
  // before they land is made again once they do.
  const onRestClick = React.useCallback(
    (e: React.MouseEvent) => {
      // A range's drag, Shift+click or long press ends with a click that opens nothing.
      if (rangeClick(e)) return
      if (live) return live.cellClick(e, bringToLife)
      if (!pressedAtRest(e.target as HTMLElement)) return
      hold(e, { click: e })
    },
    [bringToLife, rangeClick, hold],
  )
  // A double-click's second press puts the caret back where its first put it (gridMoves' cellMouseDown).
  const onMouseDown = React.useCallback(
    (e: React.MouseEvent) => {
      rangeMouseDown(e)
      live?.cellMouseDown(e)
    },
    [rangeMouseDown],
  )

  // A row given's place in the view: the rows read are its first, the rows
  // added here its last.
  const layout = body?.layout
  const length = layout ? layout.length : body ? Math.min(count ?? rows.length, FIRST_SCREEN_ROWS) : (count ?? rows.length)
  const placeOf = React.useRef((i: number) => i)
  placeOf.current = (i: number) => (layout ? layout.placeOf(i) : placeOfRow(i, rows.length, length, tail, from))
  // Rows read before those given, or a jump: a range keeps its places (gridRange's moved).
  const placesWere = React.useRef<Places>({ given: rows.length, count: length, tail, from })
  React.useLayoutEffect(() => {
    const was = placesWere.current
    const now = { given: rows.length, count: length, tail, from }
    placesWere.current = now
    if (was.from !== now.from) rangeMoved((row) => rowMoved(row, was, now))
  }, [rows.length, length, tail, from, rangeMoved])

  // ---- keyboard -----------------------------------------------------------
  const focusCell = React.useCallback(
    (row: number, col: number, shut = false) => {
      const root = scrollRef.current
      if (!root) return
      const place = () => {
        const el = root.querySelector<HTMLElement>(`[data-cell="${row}:${col}"]`)
        if (!el) return false
        // Selected and shut: a text box's cell takes the focus, not the box.
        const to = shut ? (el.closest<HTMLElement>("[data-cell-box]") ?? el) : el
        to.focus()
        if (to instanceof HTMLTextAreaElement || (to instanceof HTMLInputElement && to.type !== "checkbox" && to.type !== "date")) to.select()
        // A box at rest is read-only, and a browser reveals no selection in one: brought into view here.
        to.scrollIntoView({ block: "nearest", inline: "nearest" })
        return true
      }
      if (place()) return
      virtualizerRef.current?.scrollToIndex(placeOf.current(row), { align: "auto" })
      requestAnimationFrame(() => {
        if (!place()) requestAnimationFrame(() => void place())
      })
    },
    [],
  )
  moveFocus.current = focusCell

  // The row the page asked to focus (one just added, or someone's), once it's here.
  React.useEffect(() => {
    if (!focusRow) return
    const index = shown.findIndex((r) => r.id === focusRow)
    if (index < 0) return
    focusCell(index, Math.max(0, sortedFields.findIndex((f) => f.id === selectField)), !!selectField)
    onFocused?.()
  }, [focusRow, selectField, shown, sortedFields, focusCell, onFocused])

  // Once per match, so rows arriving never pull the view back; a row not drawn
  // yet by its place in the view, then its cell a frame later, sideways too.
  const revealed = React.useRef<TransformMatch | null>(null)
  React.useEffect(() => {
    if (!reveal || revealed.current === reveal) return
    revealed.current = reveal
    const index = shown.findIndex((r) => r.id === reveal.row)
    const at = index < 0 ? reveal.at : index
    const col = Math.max(0, sortedFields.findIndex((f) => f.id === reveal.field))
    revealCell(at, col)
    requestAnimationFrame(() => revealCell(at, col))
  }, [reveal, shown, sortedFields, revealCell])

  // The keys between cells are the live cells' (gridMoves' gridKeyDown), with
  // the grid's size, rows, focus and selection as they are when one comes.
  const keyHost = useStableCallback(
    (): GridKeyHost => ({
      rows: latest.current.rows.length,
      cols: sortedFields.length,
      rowId: (row) => latest.current.rows[row]?.id,
      focusCell,
      toggleRow,
      bringToLife,
      openRecord: (row, col) => {
        const id = latest.current.rows[row]?.id
        const field = sortedFields[col]?.id
        if (!id || !field || !onOpenRow) return false
        onOpenRow(id, { field })
        return true
      },
      // A date column's day, as its calendar's pick writes it (DateCell). A
      // reader who may only view the table (V-170) has no key to save it with.
      setDay: (row, col, day) => {
        const r = latest.current.rows[row]
        const field = sortedFields[col]
        if (!canEdit || !r || field?.type !== "date") return false
        void commitCell(r, field.id, day)
        return true
      },
      disabled: (_row, col) => controlDisabled(sortedFields[col]?.type, !canEdit),
    }),
  )
  const onGridKeyUp = React.useCallback((e: React.KeyboardEvent<HTMLTableElement>) => live?.gridKeyUp(e), [])

  const onGridKey = React.useCallback(
    (e: React.KeyboardEvent<HTMLTableElement>) => {
      // Shift+arrows, Escape, Delete on a range and Ctrl/Cmd+D are the range's (gridRange).
      if (rangeKey(e)) return
      const target = e.target as HTMLElement
      const composing = isComposingKey(e.nativeEvent)
      const k: KeyInput = { key: e.key, shiftKey: e.shiftKey, altKey: e.altKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey }
      const key = { ...k, code: e.code, target, composing, preventDefault: () => e.preventDefault(), stopPropagation: () => e.stopPropagation() }
      // A selected cell's keys (Space, ⌘;: gridMoves' cellKeyDown) come first, so a Space at rest never types.
      if (live?.cellKeyDown(key, keyHost())) return
      // A key that would type in a text box at rest: the cell comes to life,
      // and the key goes on to its live box, everything selected for it to
      // replace (as a move between cells leaves a box).
      // Before them, a shut cell's (a finger's tap selects one so) is its box's.
      const rest = !live && target.hasAttribute("data-cell-box") ? (target.querySelector<HTMLElement>("[data-rest]") ?? target) : target
      if (rest.hasAttribute("data-rest") && (rest instanceof HTMLInputElement || rest instanceof HTMLTextAreaElement) && typesIn(e) && (e.key === "Process" || !composing)) {
        const id = rest.dataset.cell
        const td = rest.closest("tbody td[data-field]")
        // Until the chunk is in, the key is held with its cell (an input
        // method's key, a cut or a Space before any text only warms it).
        if (!bringToLife(td)) {
          e.preventDefault()
          const typing = heldKeys.current.some((h) => !("click" in h) && h.cell)
          if (id && e.key !== "Process" && !e.ctrlKey && !e.metaKey && (e.key !== " " || typing)) hold(e, { ...k, cell: id })
          else void warmLiveCells()
          return
        }
        const box = td?.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-cell="${id}"]`)
        box?.focus()
        box?.select()
        return
      }
      if (live) return live.gridKeyDown(key, keyHost())
      // After a failed load, a Tab is the browser's own (no trap) and asks again.
      if (liveFailed && k.key === "Tab" && !heldKeys.current.length) return void warmLiveCells()
      if (composing || !(waitsForLiveCells(k, target) || heldKeys.current.some((h) => "click" in h || h.cell))) return
      hold(e, k)
    },
    [bringToLife, rangeKey, keyHost, hold],
  )

  const ctx = React.useMemo<CellContext>(
    () => ({
      options: optionIndexOf(fields),
      tinted: tintedFields(fields),
      rowHeight,
      onEditField: canManage ? (fieldId) => setMenu({ field: fieldId, page: settingsPageOf(fields.find((f) => f.id === fieldId)?.type) ?? "formula" }) : undefined,
      tableId,
      relationFaces: linkFaces,
      openCall,
    }),
    [fields, rowHeight, canManage, tableId, linkFaces, openCall],
  )

  const anySelected = selected.size > 0
  const allSelected = rows.length > 0 && selected.size === rows.length
  const showSummary = !!summary && rows.length > 0
  // The room a cell brought into sight keeps from the frame's foot: the summary row's, while it shows.
  const footRoom = showSummary ? SUMMARY_HEIGHT : 0
  // One function for every footer's menu, whatever the page passes: a new one each render re-rendered every footer.
  const pickSummary = useStableCallback((fieldId: string, fn: SummaryFn) => onSummary?.(fieldId, fn))
  const toggleGroup = useStableCallback((path: string[]) => grouping && heads && counts && grouping.onShut(heads.toggleShut(grouping.shut, path, counts)))
  const groups = React.useMemo(
    () =>
      layout && heads && grouping
        ? { layout, heads, levels: grouping.levels, all: fields, summary, held: grouping.read ? undefined : rows, onToggle: toggleGroup, px: heads.headerPx(touch), partial: grouping.partial }
        : null,
    [layout, heads, grouping, fields, summary, rows, toggleGroup, touch],
  )

  return (
    <div ref={frameRef} className="v3-grid relative" data-scrolled-x="false" data-row-height={rowHeight} data-gutter-pair={gutterPair ? "" : undefined}>
      {/* The grid scrolls inside its own frame so the header row can stay in
          view; its scroll padding keeps a cell brought into sight (a find's
          step, a move by the keys) out from under the header row and the
          summary row, and data-scroll-lead the cells out from under the gutter
          and the frozen column, which are data-sticky-lead (globals.css). */}
      <div ref={scrollRef} className={TABLE_VIEW_BODY} style={{ "--scroll-lead": gridLead, scrollPaddingTop: HEADER_HEIGHT, scrollPaddingBottom: footRoom, ...frozenLefts(frozenPx, nFrozen) } as React.CSSProperties} data-scroll-lead="" data-table-grid="">
        <div className="relative" style={{ minWidth: tableWidth }}>
          <table
            ref={tableRef}
            className="w-full table-fixed border-separate border-spacing-0 text-ui"
            style={{ minWidth: tableWidth }}
            aria-rowcount={length + 1}
            aria-busy={(!!body && !layout) || undefined}
            onKeyDownCapture={onGridKey}
            onKeyUpCapture={onGridKeyUp}
            onPointerOver={onPointerOver}
            onPointerDownCapture={onPointerDown}
            onClickCapture={onRestClick}
            onMouseDownCapture={onMouseDown}
            onContextMenuCapture={rangeMenu}
            onCopyCapture={rangeCopy}
            onPasteCapture={rangePaste}
            onFocus={onFocusIn}
            onBlur={onFocusOut}
          >
            <colgroup>
              <col style={{ width: "var(--grid-gutter)" }} />
              {sortedFields.map((f, i) => (
                <col key={f.id} style={{ width: i === 0 ? frozenWidth : widthOf(f) }} />
              ))}
              <col data-spare="" />
            </colgroup>
            <thead className="sticky top-0 z-[4]">
              <tr>
                <th scope="col" data-gutter="" data-sticky-lead="" className="h-9 p-0">
                  {canManage && rows.length > 0 ? (
                    // Above the rows' checkboxes, where they stand (GridRow).
                    <span className="flex h-9 items-center pl-1.5 [@media(hover:none)]:pl-0">
                      <input
                        type="checkbox"
                        aria-label={allSelected ? "Clear the selection" : "Select every row"}
                        checked={allSelected}
                        onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))}
                        className={cn("v3-check transition-opacity", anySelected ? "opacity-100" : "opacity-0 hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto")}
                      />
                    </span>
                  ) : null}
                </th>
                {sortedFields.map((f, i) => (
                  <ColumnHeader
                    key={f.id}
                    index={i}
                    field={f}
                    fields={sortedFields}
                    tableId={tableId}
                    canManage={canManage}
                    frozen={nFrozen}
                    onFreeze={compact ? undefined : onFreeze}
                    onClean={canManage && onClean ? (step) => onClean(step, f.id) : undefined}
                    openPage={menu?.field === f.id ? menu.page : null}
                    onOpenPage={(page) => setMenu(page ? { field: f.id, page } : null)}
                    onSave={(input) => withColumns((m) => m.saveColumn(cols, f, input))}
                    onDelete={() => void withColumns((m) => m.deleteColumn(cols, f))}
                    onDuplicate={f.type === "relation" || f.type === "rollup" ? undefined : () => void withColumns((m) => m.duplicateColumn(cols, f))}
                    onSort={onSort ? (dir) => onSort(f.id, dir) : undefined}
                    onFilter={onFilter ? () => onFilter(f.id) : undefined}
                    onHide={onHide && i > 0 ? () => onHide(f.id) : undefined}
                    onFilled={onChange}
                    fill={fills.get(f.id)}
                    onStopFill={canManage || fills.get(f.id)?.mine ? fills.get(f.id)?.stop : undefined}
                    locked={lock?.column(f.id) ?? undefined}
                    onHover={showRule}
                    onResizeStart={onWidth ? startResize : undefined}
                    onAutoFit={onWidth ? autoFit : undefined}
                  />
                ))}
                {canManage ? <AddColumn tableId={tableId} fields={sortedFields} onCreate={(input) => withColumns((m) => m.createColumn(cols, input))} /> : <th aria-hidden="true" className="h-9 p-0" />}
                {hasAI ? <FillWatch.View fallback={null} render={(m) => <m.AIFillWatch tableId={tableId} onFills={setFills} onEnded={fillEnded} />} /> : null}
              </tr>
            </thead>
            <GridBody
              rows={shown}
              count={length}
              tail={tail}
              from={from}
              height={height}
              scrollRef={scrollRef}
              virtualizerRef={virtualizerRef}
              colCount={colCount}
              fields={sortedFields}
              frozen={nFrozen}
              canManage={canManage}
              selected={selected}
              ctx={ctx}
              onCommit={commitCell}
              onRetry={retryCell}
              onLink={linkCell}
              edits={edits}
              adding={onTheirWay}
              onToggle={toggleRow}
              onOpen={onOpenRow}
              afterRows={afterRows}
              floatRoom={anySelected && canManage && showSummary}
              footRoom={footRoom}
              onNearEnd={onNearEnd}
              marked={marked}
              liveRef={liveRef}
              groups={groups}
              hues={hues}
              tints={tints}
            />
            {showSummary ? (
              <SummaryPart.View
                // Its height held while its chunk comes, so the rows don't move.
                fallback={
                  <tfoot className="sticky bottom-0 z-[4]">
                    <tr>
                      <td colSpan={colCount} className="h-[var(--grid-sum-row)] border-t border-line bg-sheet p-0" />
                    </tr>
                  </tfoot>
                }
                render={(m) => <m.SummaryBar rows={rows} fields={sortedFields} summary={summary} loaded={loaded} served={served} windowed={windowed} refusedSums={refusedSums} sumsOut={sumsOut} onPick={onSummary ? pickSummary : undefined} frozen={nFrozen} />}
              />
            ) : null}
          </table>
          {/* The range, then the ring over it: both go under the frozen column (table.css). */}
          {rangeOverlay}
          <div ref={ringRef} className="v3-cell-ring pointer-events-none absolute left-0 top-0 z-[1] data-[in-frozen=true]:z-[5]" data-cell-ring="" data-on="false" aria-hidden="true" />
          <div ref={ruleRef} className="v3-col-rule pointer-events-none absolute left-0 top-0 z-[3]" data-on="false" aria-hidden="true" />

        </div>
      </div>

      {/* Outside the scrolling frame, so it is as wide as the grid's sheet
          however wide the columns run. */}
      {length === 0 && empty && <div>{empty}</div>}

      {canEdit ? (
        <div className="flex items-center">
          <button
            type="button"
            onClick={handleAddRow}
            disabled={adding}
            data-new-row=""
            {...ix("row")}
            className="flex h-[var(--grid-new-row)] min-w-0 flex-1 items-center gap-2 pl-3.5 text-ui text-ink-3 hover:text-ink"
          >
            <Plus className="size-4" aria-hidden="true" /> New row
          </button>
          {!rowTemplates || templates === "refused" ? null : (
            <button
              type="button"
              aria-label="Row templates"
              data-row-templates-button=""
              onPointerEnter={() => void rowTemplates.prefetch()}
              onFocus={() => void rowTemplates.prefetch()}
              onClick={() => setTemplates("open")}
              // A finger's 44px (app/phone.css F3; DESIGN-REVIEWER-3 item 5).
              data-touch-target=""
              {...ix("row")}
              className="flex h-[var(--grid-new-row)] shrink-0 items-center gap-1.5 px-3.5 text-ui-sm text-ink-3 hover:text-ink"
            >
              {/* The house's template icon: FileText is this grid's mark for a row with a page (DESIGN-REVIEWER-3 item 7). */}
              <LayoutTemplate className="size-3.5" aria-hidden="true" /> Templates
            </button>
          )}
        </div>
      ) : null}
      {rowTemplates && templates === "open" ? (
        <rowTemplates.View
          fallback={null}
          render={(m) => (
            <m.RowTemplatesSheet
              tableId={tableId}
              canManage={canManage}
              calls={{ call: axiosInstance, own: OWN_ERRORS }}
              write={write}
              onMade={(r) => (onCreated ? onCreated([r], true) : onChange())}
              onRefused={() => setTemplates("refused")}
              onClose={() => setTemplates((s) => (s === "refused" ? s : "shut"))}
            />
          )}
        />
      ) : null}

      {anySelected && canManage ? (
        // The bar floats on the New row line, stuck to the screen's foot while that line is under it (DB-23). On a phone
        // that line is often under the foot, and the bar lay over the summary bar's sums (A4, 29 Oct): there it floats
        // over the rows, 8 px over the summary bar, and the rows end with room for it (table.css, --float-foot).
        <div className="contents" data-float-over-sums={showSummary ? "" : undefined}>
          <div className="pointer-events-none sticky bottom-4 z-[6] flex justify-center" data-selection-float="">
            <SelectionPart.View
              fallback={null}
              render={(m) => {
                // Its actions are the chunk's too, off the table's first load.
                const s = { tableId, fields, rows, ids: selected, clear: () => setSelected(new Set()), confirm, offerUndo, onChange, onCreated, write, undo }
                return <m.RowSelectionBar count={selected.size} onDuplicate={() => void m.duplicateRows(s)} onDelete={() => m.deleteRows(s)} onClear={s.clear} />
              }}
            />
          </div>
        </div>
      ) : null}
    </div>
  )
}

/** The one cell drawn live: its row and field. */
interface LiveCell {
  row: string
  field: string
}

/**
 * Whether a key would type in a text box: a character, a deletion, a cut, or
 * an input method's first key. A paste isn't: it reaches the range's paste
 * (gridRange), which writes the cell, or every cell a block covers, at once.
 * F2 isn't: it opens a selected cell (gridMoves' gridKeyDown).
 */
function typesIn(e: React.KeyboardEvent): boolean {
  if (e.key === "Backspace" || e.key === "Delete" || e.key === "Process") return true
  if ((e.metaKey || e.ctrlKey) && !e.altKey) return e.key === "x"
  return e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.key === " " && e.shiftKey)
}

/**
 * The grid's rows: the virtualizer and the window of rows it shows. Scrolling
 * renders this and the rows that enter, never the rest of the grid (the
 * header's menus, the summary bar, the toolbar), which re-rendered on every
 * scroll frame while the virtualizer lived in DataTableGrid.
 */
const GridBody = React.memo(function GridBody({
  rows,
  count,
  tail,
  from,
  height,
  scrollRef,
  virtualizerRef,
  colCount,
  fields,
  frozen,
  canManage,
  selected,
  ctx,
  onCommit,
  onRetry,
  onLink,
  onToggle,
  onOpen,
  afterRows,
  floatRoom,
  footRoom,
  onNearEnd,
  marked,
  edits,
  adding,
  liveRef,
  groups,
  hues,
  tints,
}: {
  rows: TableRow[]
  /** The view's rows, read or not; the last tail of rows are its last, and those read start at place `from`. */
  count: number
  tail: number
  from: number
  height: number
  scrollRef: React.RefObject<HTMLDivElement | null>
  virtualizerRef: React.MutableRefObject<Virtualizer<HTMLElement, Element> | null>
  colCount: number
  fields: TableField[]
  frozen: number
  canManage: boolean
  selected: Set<string>
  ctx: CellContext
  onCommit: (row: TableRow, fieldId: string, value: unknown) => Promise<boolean>
  /** Sends a cell's kept edit again (useCellCommit's retryCell, V-640): its mark's Retry. */
  onRetry: (row: TableRow, fieldId: string) => unknown
  onLink: (rowId: string, fieldId: string, change: { add?: string[]; remove?: string[] }) => void
  onToggle: (rowId: string) => void
  onOpen?: (rowId: string) => void
  afterRows: () => void
  /** Room after the last row for the selection bar, which on a phone floats over the rows' foot (A4): the last row scrolls clear of it. */
  floatRoom: boolean
  /** The summary row's height while it shows, stuck under the rows (0 without it): the room a row brought into sight keeps from the frame's foot. */
  footRoom: number
  onNearEnd?: (last: number, first?: number) => void
  marked?: { rowId: string; note: string } | null
  /** What each row's cells show over its copy until it's read again (useCellCommit). */
  edits: ReadonlyMap<string, RowEdits>
  adding: readonly AddingRow[]
  /** Where bringToLife sets the one cell drawn live: every other is drawn at rest. */
  liveRef: React.RefObject<((cell: LiveCell) => void) | null>
  groups: GroupBody | null
  hues?: ReadonlyMap<string, CampHue> | null
  tints?: ReadonlyMap<string, Record<string, string>> | null
}) {
  // The window over the view's places (viewWindow): a row read, one added
  // here (the last tail), or a row on its way, drawn as a placeholder.
  const layout = groups?.layout
  const head = groups?.px
  const sizeOf = React.useMemo(() => layout && ((p: number) => (layout.header(p) ? (head as number) : height)), [layout, head, height])
  const { virtualizer, items, padTop, padBottom, rowAt } = useViewWindow({
    given: rows.length,
    count,
    tail,
    from,
    rowPx: height,
    sizeOf,
    readTo: layout?.readTo,
    scrollRef,
    overscan: 12,
    scrollPaddingStart: HEADER_HEIGHT,
    // Its places start under the header row, HEADER_HEIGHT into the frame, so
    // a row it brings into sight at the foot stops that much higher, clear of
    // the summary row where the frame's scroll padding leaves a cell (V-226).
    scrollPaddingEnd: HEADER_HEIGHT + footRoom,
    initialRect: { width: 1024, height: 640 },
    firstScreen: FIRST_SCREEN_ROWS,
    nearEnd: NEAR_END_ROWS,
    onNearEnd,
  })
  virtualizerRef.current = virtualizer
  const [live, setLive] = React.useState<LiveCell | null>(null)
  liveRef.current = setLive
  React.useLayoutEffect(() => {
    afterRows()
  })
  const anySelected = selected.size > 0
  const keep = useKeptRows(sameRow)
  return (
    <tbody>
      {padTop > 0 && (
        <tr aria-hidden="true">
          <td colSpan={colCount} style={{ height: padTop, padding: 0, border: 0 }} />
        </tr>
      )}
      {items.map((item) => {
        const spot = layout?.at(item.index)
        if (spot && "group" in spot) {
          const H = groups?.heads.GroupHeaderRow
          return H && groups && <H key={`g${JSON.stringify(spot.group.key)}`} {...spot} place={item.index} height={groups.px} fields={fields} frozen={frozen} levels={groups.levels} all={groups.all} summary={groups.summary} held={groups.held} onToggle={groups.onToggle} partial={groups.partial} />
        }
        const at = spot ? spot.row : rowAt(item.index)
        const row = rows[at]
        if (!row) return <PlaceholderRow key={`~${item.index}`} height={height} colCount={colCount} />
        const props: GridRowProps = {
          row,
          rowIndex: at,
          place: item.index,
          num: spot ? spot.n : item.index,
          hue: hues?.get(row.id),
          tints: tints?.get(row.id),
          height,
          fields,
          frozen,
          canManage,
          selected: selected.has(row.id),
          selecting: anySelected,
          ctx,
          onCommit,
          onRetry,
          onLink,
          onToggle,
          onOpen,
          note: marked?.rowId === row.id ? marked.note : undefined,
          liveField: live?.row === row.id ? live.field : null,
          edits: edits.get(row.id),
        }
        // The same element as last time while sameRow holds: React skips it.
        return keep(row.id, props, (p) => <GridRow key={row.id} {...p} />)
      })}
      {adding.length > 0 && (count === 0 || items[items.length - 1]?.index === count - 1)
        ? adding.map((a, i) => <RowOnItsWay key={a.key} values={a.values} num={count + i} height={height} fields={fields} frozen={frozen} ctx={ctx} />)
        : null}
      {padBottom > 0 && (
        <tr aria-hidden="true">
          <td colSpan={colCount} style={{ height: padBottom, padding: 0, border: 0 }} />
        </tr>
      )}
      {floatRoom && (
        <tr aria-hidden="true" data-float-room="">
          <td colSpan={colCount} />
        </tr>
      )}
    </tbody>
  )
})

// A row a paste adds, on its way (V-360): with no id yet it takes no press or focus.
function RowOnItsWay({ values, num, height, fields, frozen, ctx }: { values: Record<string, unknown>; num: number; height: number; fields: TableField[]; frozen: number; ctx: CellContext }) {
  return (
    <tr inert data-adding="" aria-busy="true" style={{ height }}>
      <td data-gutter="" data-sticky-lead="" className="p-0">
        <span className="flex h-full items-center justify-center text-meta tabular-nums text-ink-3">{num + 1}</span>
      </td>
      {fields.map((f, col) => (
        <td key={f.id} data-field={f.id} data-kind={fieldKind(f.type).cell} {...frozenMarks(col, frozen)} data-saving="" className={cn("overflow-hidden p-0 align-middle", alignsRight(f) && "text-right")}>
          {restCell({ field: f, value: values[f.id], cellId: "", primary: col === 0, readOnly: true, ctx }) ?? waitFace({ field: f, value: values[f.id], cellId: "" })}
        </td>
      ))}
      <td className="p-0" />
    </tr>
  )
}

/**
 * A row of the view on its way from the server (a window not read yet): its
 * height held, so the scrollbar is the view's, with a quiet bar where its
 * first cell's text will be.
 */
function PlaceholderRow({ height, colCount }: { height: number; colCount: number }) {
  return (
    <tr aria-hidden="true" data-placeholder="" style={{ height }}>
      <td data-gutter="" data-sticky-lead="" className="p-0" />
      <td colSpan={Math.max(1, colCount - 1)} className="px-3 py-0">
        <Skeleton className="h-2 w-32 max-w-[40%]" />
      </td>
    </tr>
  )
}

/**
 * One row of the grid: one render as it enters the window. GridBody keeps its
 * element while sameRow holds (id and values, not the object), so a refetch or
 * a scroll renders only rows that changed or came into view. React.memo with a
 * comparator made two components a row, half of a scroll's renders.
 */
interface GridRowProps {
row: TableRow
/** Its index among the rows given: its cells' addresses, which the keyboard reads. */
rowIndex: number
/** Its place in the grid, and its number in the view (a grouped view's headers have places, not numbers). */
place: number
num: number
hue?: CampHue
/** Its cells' tints, by field. */
tints?: Record<string, string>
height: number
fields: TableField[]
/** How many leading columns stay put sideways. */
frozen: number
canManage: boolean
selected: boolean
selecting: boolean
ctx: CellContext
onCommit: (row: TableRow, fieldId: string, value: unknown) => Promise<boolean>
/** Sends a cell's kept edit again (useCellCommit's retryCell, V-640): its mark's Retry. */
onRetry: (row: TableRow, fieldId: string) => unknown
onLink: (rowId: string, fieldId: string, change: { add?: string[]; remove?: string[] }) => void
onToggle: (rowId: string) => void
onOpen?: (rowId: string) => void
/** Why the row shows here though the view's rules would hide or move it. */
note?: string
/** The field of this row's that is drawn live (Cell); the rest are drawn at rest (restCell). */
liveField: string | null
/** The edits its copy doesn't show yet: its cells show them, those on their way as saving. */
edits?: RowEdits
}

function GridRow({
  row,
  rowIndex,
  place,
  num,
  hue,
  tints,
  height,
  fields,
  frozen,
  canManage,
  selected,
  selecting,
  ctx,
  onCommit,
  onRetry,
  onLink,
  onToggle,
  onOpen,
  note,
  liveField,
  edits,
}: GridRowProps) {
  const values = React.useMemo(() => shownValues(row, edits), [row, edits])
  // A reader who may only view the table (V-170): every cell rests, never brought to life. So does
  // a cell the table's edit rules lock for them (gsheets-collab-05), saying why, and every cell
  // of such a table while it isn't yet known who they are (""), saying nothing.
  const viewOnly = !useTableEdit()
  const lock = useCellLock()
  return (
    <tr
      data-index={rowIndex}
      data-row={row.id}
      data-selected={selected || undefined}
      aria-rowindex={place + 2}
      aria-selected={selected || undefined}
      data-marked={note ? "" : undefined}
      className="group"
      style={{ height }}
    >
      <td data-gutter="" data-sticky-lead="" className="p-0" title={note}>
        <span className="relative flex h-full items-center justify-center">
          {hue ? <span aria-hidden="true" data-row-hue={hue} className={cn("absolute inset-y-0 left-0 w-[3px] bg-hue", HUE_CLASS[hue])} /> : null}
          {/* The number gives way to the row's checkbox and open button where they show:
              under the pointer, and always on a touch screen (DB-26: "1↗" at 390). */}
          <span
            className={cn(
              "text-meta tabular-nums text-ink-3 transition-opacity",
              (selecting || selected) && canManage && "opacity-0",
              (canManage || onOpen) && "group-hover:opacity-0 [@media(hover:none)]:opacity-0",
            )}
          >
            {note ? <Pin className="size-3.5 text-camp-sun-ink" aria-label={`New row. ${note}`} /> : num + 1}
          </span>
          {canManage ? (
            <input
              type="checkbox"
              aria-label={`Select row ${num + 1}`}
              checked={selected}
              onChange={() => onToggle(row.id)}
              className={cn(
                // 6-22 px under the pointer, ending where the open button starts; 0-24 on a touch screen.
                "v3-check absolute left-1.5 transition-opacity [@media(hover:none)]:left-0",
                selected || selecting ? "opacity-100" : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100",
              )}
            />
          ) : null}
          {row.comments ? (
            // People are talking about this row: a dot in the corner, and
            // the open button says how many comments its open threads hold.
            <span data-row-comments={row.comments} title={commentsLabel(row.comments)} className="pointer-events-none absolute right-1 top-1 flex group-hover:opacity-0">
              <UnreadDot className="block" />
            </span>
          ) : null}
          {row.page ? (
            // The row has a page of its own (rows as pages): a small page
            // mark in the other corner, and the open button says so.
            <span data-row-page="" title="This row has a page" className="pointer-events-none absolute bottom-1 right-1 flex text-ink-3 group-hover:opacity-0">
              <FileText className="size-2.5" aria-hidden />
            </span>
          ) : null}
          {onOpen ? (
            // On touch: a 24 px tap, 8 px clear of the first cell and beside the
            // checkbox's 24 px (table.css widens the gutter): a browser gives a
            // tap near a small button to it, and this took the cell's (TAB-BUG-15).
            <button
              type="button"
              aria-label={openRowLabel(num + 1, row)}
              onClick={() => onOpen(row.id)}
              className="pointer-events-none absolute right-0.5 inline-flex size-5 items-center justify-center rounded-md text-ink-3 opacity-0 transition-opacity hover:bg-press hover:text-ink group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:right-2 [@media(hover:none)]:size-6 [@media(hover:none)]:opacity-100"
            >
              <Maximize2 className="size-3" />
            </button>
          ) : null}
        </span>
      </td>
      {fields.map((f, col) => {
        const cellId = `${rowIndex}:${col}`
        const locked = lock?.(row, f.id) ?? undefined
        const readOnly = viewOnly || locked !== undefined
        // At rest, plain markup: one render a row, not one a cell.
        const rest = f.id === liveField ? null : restCell({ field: f, value: values[f.id], cellId, primary: col === 0, readOnly, ctx })
        const saving = !!edits && f.id in edits.saving
        // Kept from a save the server asked to have again (V-583): shown, and marked by a Retry of its
        // own (V-640), as the same value entered again is.
        const unsaved = !!edits && f.id in edits.unsaved
        // People are talking about this cell (gsheets-collab-02): a sun
        // corner, from the page's one read of open comments.
        const talk = row.cell_comments?.[f.id] ?? 0
        return (
          <td key={f.id} data-field={f.id} data-kind={fieldKind(f.type).cell} {...frozenMarks(col, frozen)} data-tint={tints?.[f.id]} data-comments={talk || undefined} aria-busy={saving || undefined} data-saving={saving || undefined} data-unsaved={unsaved || undefined} data-locked={locked ? "" : undefined} title={unsaved ? "Not saved" : locked || (talk ? commentsLabel(talk) : undefined)} onDoubleClick={locked ? () => sayLocked(locked) : undefined} className={cn("overflow-hidden p-0 align-middle", alignsRight(f) && "text-right")}>
            {rest ?? (
              <LiveCells.View
                // Until the live cells' chunk is in: the cell as it rests, or its text.
                fallback={restCell({ field: f, value: values[f.id], cellId, primary: col === 0, readOnly, ctx }) ?? waitFace({ field: f, value: values[f.id], cellId })}
                render={(m) => (
                  <m.Cell
                    field={f}
                    value={values[f.id]}
                    cellId={cellId}
                    primary={col === 0}
                    readOnly={readOnly}
                    ctx={ctx}
                    unsaved={unsaved}
                    onCommit={(v) => onCommit(row, f.id, v)}
                    onLink={(change) => onLink(row.id, f.id, change)}
                  />
                )}
              />
            )}
            {unsaved ? <Unsaved names={[edits?.named?.[f.id] ?? f.name]} onRetry={() => void onRetry(row, f.id)} /> : null}
            {/* Drawn only: the td's title says the count, where a hover and a screen reader get it. */}
            {talk ? <span data-cell-comments="" aria-hidden="true" /> : null}
          </td>
        )
      })}
      <td className="p-0" />
    </tr>
  )
}

/** Whether two rows' comment counts by cell are the same (a page read again brings new objects). Pure. */
function sameCounts(a: Record<string, number> | undefined, b: Record<string, number> | undefined): boolean {
  if (a === b) return true
  const ka = a ? Object.keys(a) : []
  if (ka.length !== (b ? Object.keys(b).length : 0)) return false
  return ka.every((k) => a?.[k] === b?.[k])
}

/** Whether a row drawn with a renders as it would with b (GridBody keeps its element). */
function sameRow(a: GridRowProps, b: GridRowProps): boolean {
  return (
    a.row.id === b.row.id &&
    a.row.values === b.row.values &&
    a.row.comments === b.row.comments &&
    sameCounts(a.row.cell_comments, b.row.cell_comments) &&
    a.row.page === b.row.page &&
    a.rowIndex === b.rowIndex &&
    a.place === b.place &&
    a.num === b.num &&
    a.hue === b.hue &&
    a.tints === b.tints &&
    a.height === b.height &&
    a.fields === b.fields &&
    a.frozen === b.frozen &&
    a.canManage === b.canManage &&
    a.selected === b.selected &&
    a.selecting === b.selecting &&
    a.ctx === b.ctx &&
    a.onCommit === b.onCommit &&
    a.onRetry === b.onRetry &&
    a.onLink === b.onLink &&
    a.onToggle === b.onToggle &&
    a.onOpen === b.onOpen &&
    a.note === b.note &&
    a.liveField === b.liveField &&
    a.edits === b.edits
  )
}

