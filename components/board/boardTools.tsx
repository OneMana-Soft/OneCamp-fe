"use client"

// BoardTools: the empty board's first move, and the dialog that makes notes
// into tasks.
//
//  - Templates. A blank canvas is where a new board loses people, so a board
//    with nothing on it offers the five templates teams start with most, the
//    whole library a press away (the picker), and the sticky tool's key.
//    Templates are ordinary Excalidraw shapes (lib/board/templates), synced
//    like any drawing.
//  - Notes into tasks. Select sticky notes and make each one a task in a
//    project (from the notes bar). Miro needs a Jira or Asana integration for
//    this; here the tasks are OneCamp's own. Each note keeps a link to its
//    task (and the task's id in customData), so selecting it again never
//    makes a duplicate.

import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance"
import * as React from "react"
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useDragOverPage } from "@/hooks/useDragOverPage"
import { useTaskUpdate } from "@/hooks/useTaskUpdate"
import { useToast } from "@/hooks/use-toast"
import { useProjectsForNewTask } from "@/hooks/useProjectsForNewTask"
import { ProjectsForNewTaskNote } from "@/components/task/ProjectsForNewTaskNote"
import { BOARD_TEMPLATES, centreAt, lockedBackground, type BoardTemplate } from "@/lib/board/templates"
import { loadConvert, stampLaidOut, type SceneElement } from "@/components/board/boardOps"
import { STYLE_FONT, makeTasksLabel, type BoardElementLike, type BoardStyle, type SelectedNote } from "@/lib/board/notes"
import { CAPTURE, bumped } from "@/lib/board/binding"
import { outwardNow } from "@/lib/board/sceneOut"
import { veiledBy } from "@/lib/board/privateNotes"
import { plural } from "@/lib/board/plural"
import { TemplatePreview } from "@/components/board/templatePreview"
import { cn } from "@/lib/utils/helpers/cn"
import { jumpToContent } from "@/lib/board/cameraJump"

interface BoardToolsProps {
  api: ExcalidrawImperativeAPI | null
  editable: boolean
  /** The board (kept for callers; the empty card no longer wears its hue). */
  boardId?: string
  /**
   * Whether the board's shared drawing has arrived. Until it has, the canvas
   * is empty because nothing has loaded, not because nothing is drawn: a
   * full board opened on "Start with a template" for as long as the sync
   * took. Defaults to true for callers without a sync to wait for.
   */
  synced?: boolean
  /** Another card is open over the canvas (the AI composer): the empty card steps aside. */
  quiet?: boolean
  /** Opens the whole template library (the picker). */
  onMoreTemplates?: () => void
  /** The board's style, for a template's words. */
  style?: BoardStyle
}

/**
 * Lays a template on the board, centred on what the person is looking at,
 * and brings it into view. The shapes are ordinary Excalidraw elements,
 * synced like any drawing.
 */
export async function insertBoardTemplate(api: ExcalidrawImperativeAPI, t: BoardTemplate, style?: BoardStyle) {
  // The notes' converter (boardOps), which also names the faces, so each note's words carry the face they're laid out in.
  const convertToExcalidrawElements = await loadConvert()
  const s = api.getAppState()
  // The middle of what the person is looking at, in scene coordinates.
  const cx = -s.scrollX + s.width / 2 / s.zoom.value
  const cy = -s.scrollY + s.height / 2 / s.zoom.value
  const prefix = `${t.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  // Its words in the board's style (a clean board's plain sans, O4).
  const font = style ? STYLE_FONT[style] : undefined
  const built = centreAt(t.build(prefix), cx, cy).map((sk) =>
    font === undefined ? sk : sk.type === "rectangle" ? { ...sk, label: { ...sk.label, fontFamily: font } } : sk.type === "text" ? { ...sk, fontFamily: font } : sk,
  )
  // Laid out before their face has come (a phone's first board), the notes say so, and are fitted again when it lands (V-229).
  // Its background (its frames) lands locked, its notes free (miro-03).
  const generated = lockedBackground(stampLaidOut(convertToExcalidrawElements(built as never, { regenerateIds: false }) as unknown as SceneElement[]))
  // One undo step (lib/board/binding).
  api.updateScene({ elements: [...api.getSceneElements(), ...generated] as never, captureUpdate: CAPTURE.IMMEDIATELY })
  jumpToContent(api, generated, { fitToContent: true, animate: true })
}

export default function BoardTools({ api, editable, synced = true, quiet = false, onMoreTemplates, style }: BoardToolsProps) {
  const [empty, setEmpty] = React.useState(false)
  // A tool other than select in hand (a shape, the pen, text, the hand): a press in the canvas's middle met the card, not the canvas.
  const [drawing, setDrawing] = React.useState(false)

  // Follow the scene: is the board empty, and which tool is in hand. Excalidraw
  // calls onChange on every frame of a pan or a zoom, with the same elements:
  // those frames are skipped, rather than each walking every shape on the board.
  React.useEffect(() => {
    if (!api) return
    let lastElements: readonly unknown[] | null = null
    const read = (elements: readonly unknown[], state: Partial<Pick<AppState, "activeTool">>) => {
      setDrawing((state.activeTool?.type ?? "selection") !== "selection")
      if (elements === lastElements) return
      lastElements = elements
      setEmpty(!(elements as BoardElementLike[]).some((e) => !e.isDeleted))
    }
    read(api.getSceneElements(), api.getAppState())
    return api.onChange((elements, state) => read(elements, state))
  }, [api])

  // The empty-canvas card leaves on the first shape: a 160 ms fade and a
  // small scale, then it unmounts. It comes a beat after the sync, since the
  // shared shapes land on the scene a tick after it, so a full board never
  // flashes it.
  // It steps aside while anything is dragged over the page, too. It sits
  // where a first drop lands, and what is let go on it never reaches the
  // board: Excalidraw takes drops on its own container, and the card is no
  // part of it. So for a drag (a task from Add from OneCamp, a file, a link)
  // it takes no pointer and fades, and the drop lands on the board under it;
  // a drag that ends anywhere else brings it back.
  // And it steps aside the same way while a drawing tool is in hand, so the
  // first shape can start in the middle; the select tool brings it back.
  const dragging = useDragOverPage()
  const offer = empty && synced && !quiet && !dragging && !drawing
  const [cardShown, setCardShown] = React.useState(false)
  React.useEffect(() => {
    const t = setTimeout(() => setCardShown(offer), offer ? 250 : 160)
    return () => clearTimeout(t)
  }, [offer])

  if (!editable || !api || !cardShown) return null

  return (
    // A layer a finger meets over the canvas: it steps behind a phone's style sheet (excalidrawTheme.css).
    <div data-canvas-layer="" className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
      <div
        data-empty-canvas=""
        className={cn(
          // 500 px gives each of the five a name's width: at 420 they read
          // "Retrosp…" and "User jou…". A phone lays them three to a row.
          "content-float w-[min(92vw,500px)] rounded-[16px] bg-pop p-5 shadow-e3 transition-[opacity,transform] duration-[160ms] ease-[var(--ease-out)]",
          // On its way out it takes no pointer: a press or a drop goes to the board.
          offer ? "pointer-events-auto" : "pointer-events-none scale-[0.98] opacity-0",
        )}
      >
        <p className="text-heading text-ink">Start with a template</p>
        <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5" aria-label="Templates">
          {BOARD_TEMPLATES.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => void insertBoardTemplate(api, t, style)}
                className="group/tpl flex w-full flex-col items-center gap-1.5 rounded-lg p-0.5 text-center outline-none focus-visible:ring-2 focus-visible:ring-brand"
                title={t.description}
              >
                <span className="block w-full overflow-hidden rounded-lg shadow-e1 transition-transform duration-[140ms] group-hover/tpl:-translate-y-px">
                  <TemplatePreview template={t} height={64} pad={8} />
                </span>
                <span className="w-full truncate text-meta font-medium text-ink-2 group-hover/tpl:text-ink">{t.name}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex items-center justify-center gap-3 text-meta text-ink-3">
          {onMoreTemplates && (
            <>
              <button type="button" onClick={onMoreTemplates} className="rounded-md px-1 font-medium text-ink-2 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-brand" data-more-templates="">
                See all templates
              </button>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span>
            or press <kbd className="rounded-[4px] bg-sunken px-1 font-sans text-ink-2">N</kbd> for a note
          </span>
        </div>
      </div>
    </div>
  )
}

/** The dialog that makes selected notes into tasks, each linked from its note. */
export function NotesToTasksDialog({
  open,
  onOpenChange,
  api,
  notes,
  what = "note",
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  api: ExcalidrawImperativeAPI
  notes: SelectedNote[]
  /** What each one is called: a note, or a mind map's idea (miro-15's Make tasks from a branch). */
  what?: "note" | "idea"
}) {
  // The projects you may add tasks to, a member's as well as an admin's (UX-PROJECTS-H2).
  const { projects, status: projectsStatus, retry: retryProjects } = useProjectsForNewTask(open)
  const { revalidateTaskKeys } = useTaskUpdate()
  const { toast } = useToast()
  const [project, setProject] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  // Private mode (miro-25): a note held in this tab isn't the board's until its round ends, so it stays a note
  // (lib/board/sceneOut). While a round's private mode is still coming, every note waits.
  const held = React.useMemo(() => {
    if (!open) return new Set<string>()
    const out = outwardNow<{ id: string }>(api)
    return new Set((out ?? (api.getSceneElements() as readonly { id: string }[])).filter((e) => !out || veiledBy(e)).map((e) => e.id))
  }, [open, api])
  const already = notes.filter((n) => n.taskUuid).length
  const fresh = notes.filter((n) => !n.taskUuid && !held.has(n.noteId))
  const waiting = notes.length - already - fresh.length
  // Each note is ticked when the dialog opens; one unticked (a template's
  // prompt, a duplicate) is left a note.
  const [left, setLeft] = React.useState<ReadonlySet<string>>(new Set())
  React.useEffect(() => {
    if (open) setLeft(new Set())
  }, [open])
  const chosen = fresh.filter((n) => !left.has(n.noteId))
  const tick = (noteId: string, on: boolean) =>
    setLeft((was) => {
      const next = new Set(was)
      if (on) next.delete(noteId)
      else next.add(noteId)
      return next
    })
  const create = async () => {
    if (!project || chosen.length === 0) return
    setBusy(true)
    const made = new Map<string, string>()
    // One request for them all (POST /task/createTasks, PR2), made in order:
    // a failure stops cleanly with the earlier notes linked, so trying again
    // only makes the rest.
    const res = await axiosInstance
      .post<{ data?: { made?: string[] } }>("/task/createTasks", { project_uuid: project, tasks: chosen.map((n) => ({ task_name: n.text })) }, OWN_ERRORS)
      .catch(() => undefined)
    for (const [i, uuid] of (res?.data.data?.made ?? []).entries()) made.set(chosen[i].noteId, uuid)
    if (made.size > 0) {
      // Link each note to its task, bumped so everyone sees it, and never
      // undone, or Make tasks could make it twice.
      const next = api.getSceneElements().map((el) => {
        const uuid = made.get(el.id)
        if (!uuid) return el
        return bumped(el, { link: `/app/task/${uuid}`, customData: { ...(el.customData ?? {}), taskUuid: uuid } })
      })
      api.updateScene({ elements: next as never, captureUpdate: CAPTURE.NEVER })
      revalidateTaskKeys(project)
    }
    setBusy(false)
    if (made.size === chosen.length) {
      toast({ title: made.size === 1 ? "Made a task" : `Made ${made.size} tasks`, description: `Each ${what} now links to its task.` })
      onOpenChange(false)
    } else {
      toast({
        title: `Made ${made.size} of ${plural(chosen.length, "task")}`,
        description: "The rest could not be created. Try again to make only those.",
        variant: "destructive",
      })
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          {/* No count here: the ticks change it, and the button says it (DB-27). */}
          <DialogTitle>{fresh.length === 1 ? `Make this ${what} a task` : `Make ${what}s into tasks`}</DialogTitle>
          <DialogDescription>
            Each {what} becomes a task in the project you choose, and links to it from the board.
            {already > 0 && ` ${already} selected ${already === 1 ? `${what} is` : `${what}s are`} already a task and will be skipped.`}
            {waiting > 0 && ` ${waiting} private ${waiting === 1 ? "note waits" : "notes wait"} for the round to end.`}
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-48 overflow-y-auto rounded-xl bg-sunken p-1 text-ui">
          {fresh.map((n) => (
            <li key={n.noteId}>
              <label className="flex min-h-8 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 hover:bg-hover max-md:min-h-11">
                <Checkbox checked={!left.has(n.noteId)} onCheckedChange={(v) => tick(n.noteId, v === true)} disabled={busy} />
                <span className="min-w-0 truncate text-ink">{n.text}</span>
              </label>
            </li>
          ))}
        </ul>
        {projectsStatus !== "loading" && !projects?.length ? (
          <ProjectsForNewTaskNote status={projectsStatus} none retry={retryProjects} className="rounded-xl bg-sunken p-3" />
        ) : (
        <Select value={project} onValueChange={setProject}>
          <SelectTrigger aria-label="Project">
            <SelectValue placeholder={projects ? "Choose a project" : "Loading projects…"} />
          </SelectTrigger>
          <SelectContent>
            {(projects ?? []).map((p) => (
              <SelectItem key={p.project_uuid} value={p.project_uuid}>
                {p.project_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={create} disabled={!project || chosen.length === 0} busy={busy}>
            {makeTasksLabel(chosen.length)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
