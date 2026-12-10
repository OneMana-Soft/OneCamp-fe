"use client"

/**
 * ExtractTasksDialog — "Create tasks from this".
 *
 * Reads a conversation (channel/dm/group) or pasted text, proposes action
 * items via /ai/extract-tasks, and lets the user pick a target project, tick
 * which tasks to create, and confirm. Read-then-approve: nothing is created
 * until the user confirms, and creation happens AS them (project-admin enforced
 * server-side). Provider-agnostic; the heavy lifting is server-side.
 *
 * Opted in with owners (a board's themes, claude-boards-02), the drafts are
 * grouped by person and each one's owner and date are set here before Make
 * tasks: an owner is someone who can see the chosen project (its members, as
 * the task page's assignee picker lists them; the server refuses anyone else).
 * Its requests are quiet, so a refusal reads as one line in the list and no
 * toast says it again.
 */

import React, { useState, useEffect, useCallback, useMemo } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"
import { OverlayBody } from "@/components/ui/overlay"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { useProjectMembers } from "@/hooks/useProjectMembers"
import { useProjectsForNewTask } from "@/hooks/useProjectsForNewTask"
import { ProjectsForNewTaskNote } from "@/components/task/ProjectsForNewTaskNote"
import { Sparkles, Loader2, Check, User, Calendar, CheckSquare } from "@/lib/icons"
import {
  extractTasks,
  createTasksFromExtraction,
  type ExtractTasksOpen,
  type ProposedTask,
} from "@/services/taskExtractService"
import { withAI } from "@/components/common/withFeature"
import { apiErrorStatus, refusalReason } from "@/lib/utils/apiError"
import { notOnThisServerYet } from "@/lib/utils/notOnThisServerYet"
import { isAppOffline } from "@/lib/connectivity"
import { lazyPart } from "@/lib/lazy/lazyPart"
import { PieceUnavailable } from "@/lib/lazy/pieceUnavailable"
import { cn } from "@/lib/utils/helpers/cn"
import { panelSection } from "@/lib/ui/propertyRow"
import type { DraftOwnerAndDateProps } from "@/components/ai/extractTasksOwners"

function dueLabel(due?: string): string {
  if (!due) return ""
  const d = new Date(due)
  if (isNaN(d.getTime())) return ""
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

// A draft's owner and date editors: their own chunk, fetched only when a caller sets owners (the board), never with
// the dialog for channel, chat, the recording or the palette (lib/ai/extractTasksChunkGuard.test.ts). While it comes,
// the row keeps its room: two rows of 32 px with a mouse or 44 under a finger, each with 2 px below it (TOUCH_ROWS
// there); if it can't come, the row says so and tries again.
const OwnerAndDate = lazyPart<DraftOwnerAndDateProps>(() => import("@/components/ai/extractTasksOwners").then((m) => m.DraftOwnerAndDate), {
  placeholder: () => <div aria-hidden className="h-[68px] pointer-coarse:h-[92px]" />,
  failed: ({ retry }) => <PieceUnavailable what="this draft's owner and date" retry={retry} />,
}).Part

/** A line in the list: an alert, or calm (an older server), which reads as news, not a failure. */
type Said = { text: string; calm?: boolean }

/** Why a quiet request didn't come back: the server's own words, that this server can't yet, or that nothing answered. */
function quietRefusal(e: unknown, what: string): Said {
  const status = apiErrorStatus(e)
  const notHere = notOnThisServerYet(status, e, what)
  if (notHere) return { text: notHere, calm: true }
  if (status === 0) return { text: isAppOffline() ? "You're offline. Connect, then try again." : "Couldn't reach the server. Try again in a moment." }
  return { text: refusalReason(e) ?? "Something went wrong on the server. Try again in a moment." }
}

const NO_OWNER = "No owner yet"

/** The drafts by person, in the order the drafts first name them; the ones nobody owns last. */
function byOwner(tasks: ProposedTask[]): { key: string; name: string; items: number[] }[] {
  const groups = new Map<string, { key: string; name: string; items: number[] }>()
  const nobody: number[] = []
  tasks.forEach((t, i) => {
    const name = t.assignee_name?.trim() ?? ""
    const key = t.assignee_uuid || (name ? `name:${name}` : "")
    if (!key) return void nobody.push(i)
    const group = groups.get(key) ?? { key, name: name || "Someone", items: [] }
    group.items.push(i)
    groups.set(key, group)
  })
  return [...groups.values(), ...(nobody.length ? [{ key: "", name: NO_OWNER, items: nobody }] : [])]
}

const ExtractTasksDialog: React.FC<ExtractTasksOpen & { open: boolean; onOpenChange: (v: boolean) => void }> = ({
  open,
  onOpenChange,
  sourceType,
  sourceId,
  text,
  owners: setOwners = false,
}) => {
  const { toast } = useToast()
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [tasks, setTasks] = useState<ProposedTask[]>([])
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [note, setNote] = useState<string | null>(null)
  const [said, setSaid] = useState<Said | null>(null)
  const [manualText, setManualText] = useState("")
  const [projectId, setProjectId] = useState("")
  // How many recent messages / transcript lines the assistant scanned, shown
  // as a transparent grounding caption. 0 = nothing to disclose (text mode).
  const [scanned, setScanned] = useState(0)

  // The projects you may add tasks to, a member's as well as an admin's; never an archived one (UX-PROJECTS-H2).
  const { projects: listed, status: projectsStatus, retry: retryProjects } = useProjectsForNewTask(open)
  const projects = listed ?? []
  // A picker only while there is a project to pick (or the list is on its way); otherwise the note says why.
  const picking = projects.length > 0 || projectsStatus === "loading"
  // Who can see the chosen project: the people an owner may be (read only when owners are set here).
  const people = useProjectMembers(setOwners && projectId ? projectId : undefined)

  const isTextMode = sourceType === "text"
  // Soft, Notion-style scope hint — signals recency without exposing any cap.
  const sourceLabel =
    sourceType === "text" ? "text" : sourceType === "meeting" ? "meeting" : sourceType === "board" ? "board's themes" : "recent conversation"

  // Transparent grounding: what the assistant actually looked at. Never shown
  // for pasted text or a board's (the user supplied it) or when nothing was scanned.
  const scanCaption =
    isTextMode || sourceType === "board" || scanned <= 0
      ? null
      : sourceType === "meeting"
        ? `Scanned ${scanned} line${scanned === 1 ? "" : "s"} from this meeting`
        : `Scanned ${scanned} recent message${scanned === 1 ? "" : "s"}`

  const run = useCallback(
    async (text?: string) => {
      setLoading(true)
      setNote(null)
      setSaid(null)
      setTasks([])
      setSelected(new Set())
      setScanned(0)
      try {
        const res = await extractTasks({ source_type: sourceType, source_id: sourceId, text }, setOwners ? { quiet: true } : undefined)
        if (!res.enabled) {
          if (setOwners) setSaid({ text: "AI is not enabled for this workspace." })
          else toast({ title: "AI is not enabled for this workspace", variant: "destructive" })
          return
        }
        setScanned(res.scanned_count || 0)
        setTasks(res.tasks || [])
        setSelected(new Set((res.tasks || []).map((_, i) => i))) // pre-select all
        if (!res.tasks || res.tasks.length === 0) {
          setNote(res.note || "No clear action items found.")
        }
      } catch (e) {
        // A quiet request says why in the list; otherwise the interceptor's toast does.
        if (setOwners) setSaid(quietRefusal(e, "Drafting tasks"))
      } finally {
        setLoading(false)
      }
    },
    [sourceType, sourceId, setOwners, toast],
  )

  // For conversation sources (and an opener's own words), extract on open. Text mode waits for input.
  useEffect(() => {
    if (open && !isTextMode && sourceId) {
      run(text)
    }
    if (!open) {
      setTasks([])
      setSelected(new Set())
      setNote(null)
      setSaid(null)
      setManualText("")
      setProjectId("")
      setScanned(0)
    }
  }, [open, isTextMode, sourceId, text, run])

  const toggle = (i: number) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })

  // An owner or a date set on one draft: the draft that is sent.
  const patch = (i: number, change: Partial<ProposedTask>) => setTasks((prev) => prev.map((t, j) => (j === i ? { ...t, ...change } : t)))
  const groups = useMemo(() => (setOwners ? byOwner(tasks) : []), [setOwners, tasks])

  const create = async () => {
    if (!projectId) {
      toast({ title: "Pick a project first", variant: "destructive" })
      return
    }
    const chosen = tasks.filter((_, i) => selected.has(i))
    if (chosen.length === 0) {
      toast({ title: "Select at least one task", variant: "destructive" })
      return
    }
    setCreating(true)
    setSaid(null)
    try {
      const res = await createTasksFromExtraction(projectId, chosen, setOwners ? { quiet: true } : undefined)
      toast({
        title: `Created ${res.created} task${res.created === 1 ? "" : "s"}`,
        description: res.failed > 0 ? `${res.failed} couldn't be created.` : undefined,
      })
      onOpenChange(false)
    } catch (e) {
      if (setOwners) setSaid(quietRefusal(e, "Making tasks"))
    } finally {
      setCreating(false)
    }
  }

  // A draft's owner and date, set here: an owner from the chosen project's people, once they are read.
  const ownerAndDate = (t: ProposedTask, i: number) => (
    <div className="mt-1 pl-6 pointer-coarse:mt-2.5">
      <OwnerAndDate task={t} members={people.members} onChange={(change) => patch(i, change)} />
    </div>
  )

  const row = (t: ProposedTask, i: number) => {
    const on = selected.has(i)
    // Opted in, the card holds the toggle and the owner and date beside it; else the toggle is the card.
    const card = `rounded-lg border px-3 py-2 transition-colors ${on ? "border-primary bg-primary/5" : "border-border/70 hover:border-border"}`
    return (
      <li key={i} className={setOwners ? card : undefined}>
        <button
          type="button"
          onClick={() => toggle(i)}
          aria-pressed={on}
          data-touch-target=""
          className={cn("group flex w-full items-start gap-2 text-left", setOwners ? "pointer-coarse:min-h-11" : card)}
        >
          <span
            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
              on ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40"
            }`}
          >
            {on && <Check className="h-3 w-3" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-foreground">{t.title}</span>
            {!setOwners && (
              <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-2xs text-muted-foreground">
                {t.assignee_name && (
                  <span className="inline-flex items-center gap-1">
                    <User className="h-3 w-3" />
                    {t.assignee_name}
                    {!t.assignee_uuid && " (unmatched)"}
                  </span>
                )}
                {dueLabel(t.due) && (
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    {dueLabel(t.due)}
                  </span>
                )}
                {t.priority && t.priority !== "medium" && <span className="capitalize">{t.priority}</span>}
              </span>
            )}
            {t.description && (
              <span className="mt-0.5 block truncate text-2xs text-muted-foreground/80">{t.description}</span>
            )}
          </span>
        </button>
        {setOwners && ownerAndDate(t, i)}
      </li>
    )
  }

  const projectPicker = (
    <div className="space-y-1">
      <label className="text-xs text-muted-foreground">Create in project</label>
      <ProjectsForNewTaskNote status={projectsStatus} none={projects.length === 0} retry={retryProjects} />
      {picking && (
        <Select value={projectId} onValueChange={setProjectId}>
          <SelectTrigger aria-label="Create in project">
            <SelectValue placeholder="Pick a project" />
          </SelectTrigger>
          <SelectContent>
            {projects.map((p) => (
              <SelectItem key={p.project_uuid} value={p.project_uuid}>
                {p.project_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {setOwners && picking && !projectId && <p className="text-2xs text-muted-foreground">Pick the project first: an owner is someone who can see it.</p>}
      {setOwners && projectId && people.failed && (
        <p role="alert" className="text-2xs text-danger-ink">
          Couldn&apos;t read who can see this project.{" "}
          <button type="button" className="underline" onClick={people.retry}>
            Try again
          </button>
        </p>
      )}
    </div>
  )

  const showFind = isTextMode && tasks.length === 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CheckSquare className="h-4 w-4 text-primary" /> Create tasks from this
          </DialogTitle>
          <DialogDescription>
            {setOwners
              ? `The assistant drafts action items from the ${sourceLabel}. Pick a project, set each one's owner and date, and make the ones you want.`
              : `The assistant pulls action items from the ${sourceLabel}. Pick a project, choose which to create, and confirm.`}
          </DialogDescription>
        </DialogHeader>

        <OverlayBody className="flex flex-col gap-3 min-w-0">
          {/* Text mode input */}
          {showFind && (
            <Textarea
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder="Paste meeting notes or a discussion here…"
              className="min-h-[120px] resize-none text-sm"
              maxLength={16000}
            />
          )}

          {loading && !isTextMode && (
            <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Finding action items…
            </div>
          )}

          {scanCaption && !loading && (
            <p className="flex items-center gap-1.5 text-2xs text-muted-foreground">
              <Sparkles className="h-3 w-3 shrink-0 text-primary/60" />
              {scanCaption}
            </p>
          )}

          {note && !loading && <p className="text-sm text-muted-foreground">{note}</p>}

          {said && (
            <p role={said.calm ? "status" : "alert"} className={cn("text-sm", said.calm ? "text-muted-foreground" : "text-danger-ink")}>
              {said.text}
            </p>
          )}

          {tasks.length > 0 &&
            (setOwners ? (
              <>
                {projectPicker}
                {groups.map((g) => (
                  <section key={g.key} data-owner-group={g.name} aria-label={g.name} className="space-y-1.5">
                    <h3 className={panelSection}>
                      {g.name} <span className="tabular-nums">{g.items.length}</span>
                    </h3>
                    <ul className="flex flex-col gap-1.5">{g.items.map((i) => row(tasks[i], i))}</ul>
                  </section>
                ))}
              </>
            ) : (
              <>
                <ul className="flex max-h-[40vh] flex-col gap-1.5 overflow-y-auto">{tasks.map((t, i) => row(t, i))}</ul>
                {projectPicker}
              </>
            ))}
        </OverlayBody>

        {(showFind || tasks.length > 0) && (
          <DialogFooter>
            {showFind ? (
              <Button onClick={() => run(manualText)} disabled={loading || manualText.trim().length < 40}>
                {loading ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1 h-4 w-4" />}
                {loading ? "Reading…" : "Find action items"}
              </Button>
            ) : (
              <Button onClick={create} disabled={selected.size === 0 || !projectId} busy={creating}>
                <Check className="mr-1 h-4 w-4" />
                {setOwners ? "Make" : "Create"} {selected.size} task{selected.size === 1 ? "" : "s"}
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}

export default withAI(ExtractTasksDialog)
