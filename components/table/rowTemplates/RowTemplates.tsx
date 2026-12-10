"use client"

/**
 * Record templates (airtable-17): a table's named rows to start from, a chunk
 * of its own, loaded as the pointer or the focus reaches the grid's
 * Templates button or a record's "Save as a template". Whoever edits the
 * rows makes a row from one; its managers (its creator or an admin) save a
 * row as one, rename, reorder and delete them. The server decides
 * (business/DataTable rowTemplates.go): a viewer's list is refused
 * read_only, and the button is then drawn no more. The app's client and the
 * grid's own write come in as props: this chunk imports none of the grid's
 * data modules.
 */

import * as React from "react"
import { SheetDialog } from "@/components/table/sheetDialog"
import { Button } from "@/components/ui/button"
import { ArrowDown, ArrowUp, Trash2 } from "@/lib/icons"
import type { TableRow } from "@/services/tableService"
import type { UndoOrder } from "@/lib/tables/undoOrder"

/** A table's record template as the server answers it. */
export interface RowTemplate {
  id: string
  table_id: string
  name: string
  cells: Record<string, unknown>
  position: number
  created_by: string
  created_at: string
  updated_at: string
}

/** The app's client (lib/axiosInstance) with its own-errors config, passed in. */
export interface TemplateCalls {
  call: {
    get(url: string, config?: object): Promise<{ data?: unknown }>
    post(url: string, body?: unknown, config?: object): Promise<{ data?: unknown }>
  }
  own: object
}

interface Refusal {
  status: number
  msg?: string
  read_only?: boolean
}
function refusalOf(e: unknown): Refusal {
  const r = (e as { response?: { status?: number; data?: Refusal } } | null)?.response
  return { ...(r?.data ?? {}), status: r?.status ?? 0 }
}
const wordsOf = (r: Refusal) => (r.status === 0 || r.status >= 500 ? "That didn't go through. Try again in a moment." : r.msg || "That couldn't be done.")
const dataOf = <T,>(res: { data?: unknown }): T => (res.data as { data: T }).data
const at = (tableId: string) => `/tables/${encodeURIComponent(tableId)}/row-templates`

const inputClass = "h-9 w-full rounded-lg bg-raised px-2.5 text-ui text-ink shadow-e1 outline-none placeholder:text-ink-3 focus:focus-halo"

function Problem({ words }: { words: string | null }) {
  if (!words) return null
  return (
    <p role="alert" className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-ui-sm text-danger-ink">
      {words}
    </p>
  )
}

/**
 * New row from a template: the table's templates, each a new row on a
 * press; for its managers, Manage (rename, move up or down, delete). A list
 * refused read_only (a viewer) calls onRefused, and the grid hides its button.
 */
export function RowTemplatesSheet({
  tableId,
  canManage,
  calls,
  write,
  onMade,
  onRefused,
  onClose,
}: {
  tableId: string
  canManage: boolean
  calls: TemplateCalls
  write: UndoOrder["write"]
  /** A row made from a template: the grid shows it as its own New row's. */
  onMade(row: TableRow): void
  onRefused(): void
  onClose(): void
}) {
  const [list, setList] = React.useState<RowTemplate[] | null>(null)
  const [managing, setManaging] = React.useState(false)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [problem, setProblem] = React.useState<string | null>(null)
  const read = React.useCallback(async () => {
    try {
      const got = dataOf<RowTemplate[]>(await calls.call.get(at(tableId), calls.own)) ?? []
      setList([...got].sort((a, b) => a.position - b.position))
    } catch (e) {
      const r = refusalOf(e)
      if (r.status === 403) {
        onRefused()
        onClose()
        return
      }
      setList([])
      setProblem(wordsOf(r))
    }
  }, [calls, tableId, onRefused, onClose])
  React.useEffect(() => void read(), [read])

  // One press at a time: a second while one is on its way does nothing.
  const run = async (id: string, act: () => Promise<void>) => {
    if (busy) return
    setBusy(id)
    setProblem(null)
    try {
      await act()
    } catch (e) {
      setProblem(wordsOf(refusalOf(e)))
    } finally {
      setBusy(null)
    }
  }
  const use = (t: RowTemplate) =>
    run(t.id, async () => {
      const row = await write("row", async () => dataOf<TableRow>(await calls.call.post(`${at(tableId)}/${encodeURIComponent(t.id)}/use`, {}, calls.own)))
      if (row) onMade(row)
      onClose()
    })
  const change = (t: RowTemplate, body: { name?: string; position?: number }) =>
    run(t.id, async () => {
      await calls.call.post(`${at(tableId)}/${encodeURIComponent(t.id)}/update`, body, calls.own)
      await read()
    })
  const remove = (t: RowTemplate) =>
    run(t.id, async () => {
      await calls.call.post(`${at(tableId)}/${encodeURIComponent(t.id)}/delete`, undefined, calls.own)
      await read()
    })
  // A place between its neighbours': moving up takes the one above's, less half the gap to the one above that.
  const moveTo = (i: number, by: -1 | 1) => {
    if (!list) return
    const t = list[i]
    const next = list[i + by]
    if (!next) return
    const beyond = list[i + 2 * by]
    const position = beyond ? (next.position + beyond.position) / 2 : next.position + by
    void change(t, { position })
  }

  const empty = list !== null && list.length === 0
  return (
    <SheetDialog
      title={managing ? "Manage templates" : "New row from a template"}
      description={managing ? "Rename, reorder or delete this table's templates." : "A new row starts with the template's cells. Formulas and links work themselves out."}
      onClose={onClose}
      footer={
        <>
          {canManage && !empty ? (
            <Button variant="secondary" onClick={() => setManaging(!managing)} data-templates-manage="">
              {managing ? "Done managing" : "Manage templates"}
            </Button>
          ) : null}
          {/* A dismissal, secondary as Manage beside it (DESIGN-REVIEWER-3 item 6). */}
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      {list === null ? (
        <div className="h-16 animate-shimmer rounded-xl bg-sunken" role="status" aria-label="Loading templates" />
      ) : empty ? (
        <p className="text-ui-sm text-ink-3" data-templates-empty="">
          No templates yet.{canManage ? " Open a row and choose Save as a template to make one." : " This table's managers can make some."}
        </p>
      ) : (
        <ul className="-mx-2 space-y-0.5" data-row-templates="">
          {list.map((t, i) => (
            // Managing, Up, Down and Delete are 28px icons side by side: a touch group,
            // so one's reach never takes its neighbour's tap (app/phone.css F3b; DESIGN-REVIEWER-3 item 5).
            <li key={t.id} className="flex items-center gap-1.5 rounded-lg px-2 hover:bg-hover" data-touch-group={managing ? "" : undefined}>
              {managing ? (
                <>
                  <input
                    defaultValue={t.name}
                    maxLength={120}
                    aria-label={`Name of ${t.name}`}
                    onBlur={(e) => {
                      const name = e.target.value.trim()
                      if (name && name !== t.name) void change(t, { name })
                    }}
                    className={`${inputClass} my-1 flex-1`}
                  />
                  <Button variant="ghost" size="icon-sm" aria-label={`Move ${t.name} up`} disabled={i === 0 || !!busy} onClick={() => moveTo(i, -1)}>
                    <ArrowUp className="size-4" />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Move ${t.name} down`} disabled={i === list.length - 1 || !!busy} onClick={() => moveTo(i, 1)}>
                    <ArrowDown className="size-4" />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Delete ${t.name}`} disabled={!!busy} onClick={() => void remove(t)}>
                    <Trash2 className="size-4 text-danger-ink" />
                  </Button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => void use(t)}
                  // 44px on a touch screen (DESIGN-REVIEWER-3 item 3).
                  className="flex min-h-10 w-full items-center gap-2 rounded-md py-2 text-left text-ui text-ink outline-none focus-visible:focus-halo disabled:opacity-60 pointer-coarse:min-h-11"
                >
                  <span className="min-w-0 flex-1 truncate font-medium">{t.name}</span>
                  <span className="shrink-0 text-meta text-ink-3">{busy === t.id ? "Adding…" : `${Object.keys(t.cells ?? {}).length} cells`}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Problem words={problem} />
    </SheetDialog>
  )
}

/** Save as a template: a record's cells under a name, for the table's managers. */
export function SaveRowTemplate({ tableId, row, calls, onClose, onSaved }: { tableId: string; row: TableRow; calls: TemplateCalls; onClose(): void; onSaved(name: string): void }) {
  const [name, setName] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [problem, setProblem] = React.useState<string | null>(null)
  const save = async () => {
    if (busy || !name.trim()) return
    setBusy(true)
    setProblem(null)
    try {
      let cells: Record<string, unknown> = {}
      try {
        cells = JSON.parse(row.values || "{}") || {}
      } catch {
        cells = {}
      }
      // The server keeps what a row write keeps: formulas, rollups and links to rows are worked out, so left out.
      await calls.call.post(at(tableId), { name: name.trim(), cells }, calls.own)
      onSaved(name.trim())
      onClose()
    } catch (e) {
      setProblem(wordsOf(refusalOf(e)))
    } finally {
      setBusy(false)
    }
  }
  return (
    <SheetDialog
      title="Save as a template"
      description="New rows can start with this row's cells. Formulas and links work themselves out."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} disabled={!name.trim()} onClick={() => void save()} data-template-save="">
            Save template
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Weekly check-in" aria-label="Template name" className={inputClass} />
      </form>
      <Problem words={problem} />
    </SheetDialog>
  )
}
