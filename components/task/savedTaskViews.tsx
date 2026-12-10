"use client"

// Saved views for a task list: Linear's and Asana's saved filters. Name what
// the list shows now (filters, sort, columns) and come back to it in one
// click. Private to the person, kept per project and for My Tasks. The panel
// is shared by the desktop toolbar (a popover) and the phone filter drawers
// (a tab), which own their own list state and pass it in. Each view can be
// put on a dashboard (B9-b4, Add to dashboard), as the Display menu's can.

import * as React from "react"
import { Button } from "@/components/ui/button"
import { ErrorState } from "@/components/ui/error-state"
import { AddViewToDashboard } from "@/components/dashboards/addViewToDashboard"
import { Input } from "@/components/ui/input"
import { Trash2 } from "@/lib/icons"
import { useToast } from "@/hooks/use-toast"
import { useConfirm } from "@/hooks/useConfirm"
import { useTaskViews } from "@/hooks/useTaskViews"
import { sameView, scopeProject, type SavedTaskView, type TaskViewState } from "@/lib/tasks/views"
import { viewDeleteNote } from "@/lib/tasks/viewDeleteNote"
import { ix } from "@/lib/ui/interactive"
import { MenuCheck } from "@/components/ui/menuCheck"

interface PanelProps {
  scope: string
  current: TaskViewState
  apply: (state: TaskViewState) => void
  /** False where the list has no column choices (the phone drawers). */
  withColumns?: boolean
  enabled?: boolean
  /** Picks made in the sheet and not applied, which a view picked instead drops: it asks first (UX review A19). */
  unapplied?: boolean
}

export function SavedTaskViewsPanel({ scope, current, apply, withColumns = true, enabled = true, unapplied = false }: PanelProps) {
  const { views, isLoading, isError, refresh, save, remove, busy } = useTaskViews(scope, enabled)
  const { toast } = useToast()
  const confirm = useConfirm()
  const use = (state: TaskViewState) =>
    unapplied
      ? confirm({
          title: "Use this view instead?",
          description: "The filters and sort you picked here and haven't applied are dropped.",
          confirmText: "Use this view",
          cancelText: "Keep my picks",
          onConfirm: () => apply(state),
        })
      : apply(state)
  // One tap on the bin deleted a view, for everyone it was shared with too (UX review A20).
  const askRemove = (v: SavedTaskView) =>
    confirm({
      title: `Delete the view “${v.name}”?`,
      description: viewDeleteNote(v),
      confirmText: "Delete view",
      destructive: true,
      onConfirm: () => void remove(v.id),
    })
  const [name, setName] = React.useState("")
  const active = views.find((v) => sameView(v.state, current, withColumns))

  const onSave = async (e: React.FormEvent) => {
    e.preventDefault()
    // In the phone's filter sheet this form sits inside the filters' own:
    // its submit reached that one too, which applied the filters and closed
    // the sheet as a view was named.
    e.stopPropagation()
    const trimmed = name.trim()
    if (!trimmed) return
    const replacing = views.some((v) => v.name.toLowerCase() === trimmed.toLowerCase())
    const view = await save(trimmed, current)
    if (view) {
      setName("")
      toast({ title: replacing ? `Updated “${view.name}”` : `Saved “${view.name}”` })
    }
  }

  return (
    <div className="grid gap-2">
      {isLoading ? (
        <p className="px-1 text-xs text-muted-foreground">Loading views…</p>
      ) : isError ? (
        // A failed read, said with Try again: "No saved views yet" invited saving again what is there (UX review A27).
        <ErrorState compact subject="the saved views" onRetry={() => void refresh()} className="px-1" />
      ) : views.length === 0 ? (
        <p className="px-1 text-xs text-muted-foreground">
          No saved views yet. Set the filters and sort you want, then name them here.
        </p>
      ) : (
        <ul className="grid gap-0.5" aria-label="Saved views">
          {views.map((v) => (
            <li key={v.id} className="group flex items-center gap-1">
              <button
                type="button"
                onClick={() => use(v.state)}
                aria-current={active?.id === v.id ? "true" : undefined}
                {...ix("item")}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm"
              >
                <span className="min-w-0 flex-1 truncate">{v.name}</span>
                {/* The view in use: the shared check at the row's end, as a select's chosen option has it. */}
                <MenuCheck checked={active?.id === v.id} />
              </button>
              <AddViewToDashboard view={v} project={scopeProject(scope)} className="sm:pointer-events-none sm:opacity-0 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 [@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto" />
              {/* Shared views (linear-30) list beside the person's own: only those the server lets them delete offer it. */}
              {v.rights?.delete !== false && (
                <Button
                  // A button, not a submit: in the phone's filter sheets this panel sits inside the filters' own
                  // form, and with no type the bin was that form's submit. Its tap applied the picks not yet applied
                  // and closed the sheet under the ask it opens (sharedTaskViews.spec, 9 Dec).
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0 text-muted-foreground sm:pointer-events-none sm:opacity-0 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 [@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto"
                  aria-label={`Delete view ${v.name}`}
                  disabled={busy}
                  onClick={() => askRemove(v)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={onSave} className="flex gap-1.5 border-t pt-2">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          placeholder={active ? `Save as… (showing “${active.name}”)` : "Name this view"}
          aria-label="View name"
          className="h-8 min-w-0 flex-1"
        />
        <Button type="submit" size="sm" className="h-8" disabled={!name.trim()} busy={busy}>
          Save
        </Button>
      </form>
    </div>
  )
}
