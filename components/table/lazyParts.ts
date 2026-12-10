"use client"

/**
 * The parts of a table's page that aren't its first screen, the grid: each a
 * chunk of its own, loaded when its view, panel or dialog first opens, and
 * warmed (lazyView's warm) as the pointer or the focus reaches what opens it,
 * or when the page is idle. A loaded part draws at once (no Suspense), so a
 * tab switched back and forth never shows its fallback again.
 *
 * The table route carried every view, the record, the trash, the share
 * dialog and the column menu's settings in its first load (1.63 MB of source,
 * T3's trim, 18 Oct 2026). app/firstLoad.test.ts holds the route to its line.
 */

import { withSvgChart } from "@/components/charts/svgChartCode"
import { lazyView } from "@/lib/lazy/lazyView"

export const BoardPart = lazyView(() => import("@/components/table/DataTableBoard"))
export const CalendarPart = lazyView(() => import("@/components/table/DataTableCalendar"))
export const ChartPart = lazyView(() => withSvgChart(import("@/components/table/DataTableChart")))
/** B4's gallery: the view's rows as cards, a cover and the fields shown. */
export const GalleryPart = lazyView(() => import("@/components/table/layouts/TableGallery"))
/** B4's timeline and Gantt: the view's rows as bars across their days, and what each waits on. */
export const TimelinePart = lazyView(() => import("@/components/table/layouts/TableTimeline"))
export const RecordPart = lazyView(() => import("@/components/table/RecordPanel"))
export const TrashPart = lazyView(() => import("@/components/table/trash/TableTrash"))
export const CommentsPart = lazyView(() => import("@/components/table/comments/TableComments"))
export const PublishPart = lazyView(() => import("@/components/marketplace/PublishTemplateDialog"))
export const SharePart = lazyView(() => import("@/components/table/ShareTableDialog"))
/** The table's own forms (B5): each answer a row of the table; for its managers. */
export const FormsPart = lazyView(() => import("@/components/project/ProjectFormsDialog"))
export const AutomationsPart = lazyView(() => import("@/components/project/projectRuleDialogs"))
// A view's rules applied to the rows the page holds: the server's windows come ruled.
export const RulesPart = lazyView(() => import("@/lib/tables/applyRules"))
// What a table's edit rules lock: only a table with rules asks.
export const LocksPart = lazyView(() => import("@/lib/tables/editLocks"))
/** Who else is on the table, and where (tables A7): drawn once the table is open. */
export const PresencePart = lazyView(() => import("@/components/table/presence/TablePresence"))
/** What AI, agents and automations changed since you looked (claude-sheets-02): its marks and its list, drawn once the table is open, from the trash part's chunk (TableTrash says why). */
export const ChangesPart = lazyView(() => import("@/components/table/trash/TableTrash"))
/**
 * Tables T5c paid for the windows with these. The phone's list (a table with
 * more than four fields, on a phone), warmed as soon as the page knows it's
 * narrow; the page's dropdown menus, warmed as the pointer or the focus
 * reaches a trigger; and the save dot, whose place is held until it comes.
 */
export const ListPart = lazyView(() => import("@/components/table/TableRowList"))
export const MenusPart = lazyView(() => import("@/components/table/TableMenus"))
export const SaveDotPart = lazyView(() => import("@/components/docEditor/SaveDot"))
/** The table's saved views (migration 512). */
export const ViewsPart = lazyView(() => import("@/components/table/views/TableViews"))
/** A table AI made, opened from the AI bar (?made=ai). */
export const MadeByAiPart = lazyView(() => import("@/components/table/MadeByAiNote"))
/** G2b: find and replace over the view (warmed when the page is idle), and the clean-ups' dialogs. */
export const FindPart = lazyView(() => import("@/components/table/find/FindBar"))
export const CleanupPart = lazyView(() => import("@/components/table/cleanup/CleanupDialog"))
/**
 * Record templates (airtable-17): the grid's New row from a template (and its managers' Manage) and the record's Save as
 * a template, handed to both by the page. Here, not in the grid, whose embeds in docs and tasks would carry the loader
 * too (and the chunk's dialog and icons, which their first loads don't hold).
 */
export const RowTemplatesPart = lazyView(() => import("@/components/table/rowTemplates/RowTemplates"))

/** Every part's chunk, loaded: what a test of the page waits for first (not FindPart's or CleanupPart's: see tablePage.test). */
export const loadTablePageParts = () =>
  Promise.all([
    RulesPart.warm(),
    BoardPart.warm(),
    CalendarPart.warm(),
    ChartPart.warm(),
    GalleryPart.warm(),
    TimelinePart.warm(),
    RecordPart.warm(),
    TrashPart.warm(),
    CommentsPart.warm(),
    PublishPart.warm(),
    SharePart.warm(),
    ListPart.warm(),
    MenusPart.warm(),
    SaveDotPart.warm(),
    ViewsPart.warm(),
    MadeByAiPart.warm(),
  ])

/** Starts loading a view's chunk: a tab under the pointer or the focus. */
export function warmView(view: string): void {
  const part = view === "board" ? BoardPart : view === "calendar" ? CalendarPart : view === "chart" ? ChartPart : view === "gallery" ? GalleryPart : view === "list" ? ListPart : view === "timeline" || view === "gantt" ? TimelinePart : null
  void part?.prefetch()
}
