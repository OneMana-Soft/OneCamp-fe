"use client"

// Write this up (claude-boards-09 1, miro-30 2): the AI panel's scope (Whole board, This frame, Selection) becomes an
// outline of its themes, decisions and actions, each with the notes it came from, and where its doc will go; Create doc
// makes ONE doc of that outline and opens it; the actions go to the shared Make tasks list (the page's draftTasks).
// The server reads the board's own scene and cuts it to the scope: only the scope's ids go, never words. Its refusals
// are read through refusalReason (the page's, handed in: the panel's chunk reaches no shared core): a label's own
// words, and a model that is off or a connection that is down as one calm line with Try again; a server without the
// route (lib/utils/notOnThisServerYet, a leaf off lib/http that Ask reads too) is one calm line with no Try again,
// as Ask says it. AI-only (AI_ONLY).

import * as React from "react"
import { useRouter } from "next/navigation"
import { BoardWriteUpRoutes } from "@/services/endpoints/boards.writeup"
import { isAppOffline } from "@/lib/connectivity"
import { notOnThisServerYet } from "@/lib/utils/notOnThisServerYet"
import { themeText } from "@/lib/board/boardAI"
import { flowOf, outwardScene } from "@/lib/board/sceneOut"
import type { AskSource, BoardScope, ScopeKind } from "@/components/board/boardAIAsk"
import type { BoardAIHands } from "@/components/board/boardUIStudio"

export type WriteUpOutline = {
  title: string
  themes: { title: string; points: string[]; itemIds: string[] }[]
  decisions: { text: string; itemIds: string[] }[]
  actions: { text: string; owner: { uuid: string; name: string } | null; due: string | null; itemIds: string[] }[]
}
/** Where the doc goes (the board's project, or the writer's private docs), said before anything is written. */
type WriteUpDestination = { kind: "project" | "private"; id: string; name: string }
/** A cited note's words, as they may leave this tab, by its text's id (what a cite press selects). */
export type Cite = { id: string; text: string }
type Cites = { themes: Cite[][]; decisions: Cite[][]; actions: Cite[][] }
type WriteUpState =
  | { kind: "loading" }
  | { kind: "empty" }
  | { kind: "refused"; text: string; calm?: true }
  | { kind: "failed"; text: string }
  | { kind: "ready"; outline: WriteUpOutline; destination: WriteUpDestination | null; cites: Cites }

type Where = { scope: ScopeKind; frameId?: string; elementIds?: string[] }
type Preview = Partial<WriteUpOutline> & { empty?: boolean; destination?: WriteUpDestination }
type Made = { docId?: string; url?: string; destination?: WriteUpDestination }
/** A line the write-up says: an alert, or calm (an older server: news, not a failure). */
type Said = { text: string; calm?: true }

const OFFLINE = "You're offline. Connect, then try again."
const UNREACHED = "Couldn't reach the server. Try again in a moment."
const MODEL_OFF = "The AI can't write this up just now. Try again in a moment."
// The server cuts the scope from the board's stored scene, a few seconds behind the canvas: an id it hasn't saved yet is a 400.
const NOT_SAVED = "What you just drew hasn't saved yet. Try again in a moment."
const CITES_EACH = 6

/** Why a call didn't come back: a refusal in the server's own words (a label's), else one calm line to try again. */
function why(e: unknown, refusal: BoardAIHands["refusal"]): Said & { kind: "refused" | "failed" } {
  const status = refusal.status(e)
  if (status === 0) return { kind: "failed", text: isAppOffline() ? OFFLINE : UNREACHED }
  const here = notOnThisServerYet(status, e, "Write this up")
  if (here) return { kind: "refused", text: here, calm: true }
  if (status === 400) return { kind: "failed", text: NOT_SAVED }
  const reason = refusal.reason(e)
  return reason ? { kind: "refused", text: reason } : { kind: "failed", text: MODEL_OFF }
}

/** Each row's cited notes, by their words as they may leave this tab (a note's id or its text's: one cite each). */
function citesOf(scene: Parameters<typeof flowOf>[0], outline: WriteUpOutline): Cites {
  const of = (ids: readonly string[]) => {
    const seen = new Set<string>()
    const out: Cite[] = []
    for (const id of ids) {
      const hit = flowOf(scene, 1, new Set([id])).items[0]
      if (!hit || seen.has(hit.id)) continue
      seen.add(hit.id)
      out.push(hit)
      if (out.length >= CITES_EACH) break
    }
    return out
  }
  return { themes: outline.themes.map((t) => of(t.itemIds)), decisions: outline.decisions.map((d) => of(d.itemIds)), actions: outline.actions.map((a) => of(a.itemIds)) }
}

/** The actions as Make tasks reads a board's words (themeText's "## Actions", then a line each with its owner and date). */
function actionsText(actions: WriteUpOutline["actions"]): string {
  const items = actions.map((a, i) => {
    const who = [a.owner?.name, a.due && `due ${a.due}`].filter(Boolean).join(", ")
    return { id: `a${i}`, text: who ? `${a.text} (${who})` : a.text }
  })
  return themeText([{ theme: "Actions", item_ids: items.map((i) => i.id) }], items)
}

/** The doc's own route: the answer's app path, never a url off the app. */
const docPath = (made: Made) => (made.url && /^\/app\/[^/]/.test(made.url) ? made.url : `/app/doc/${encodeURIComponent(made.docId ?? "")}`)

export type BoardWriteUp = ReturnType<typeof useBoardWriteUp>

export function useBoardWriteUp({
  api,
  boardId,
  makeRequest,
  scope,
  refusal,
  open,
  draftTasks,
  done,
}: {
  api: AskSource | null
  boardId: string
  makeRequest: BoardAIHands["post"]["makeRequest"]
  scope: Pick<BoardScope, "kind" | "ids">
  refusal: BoardAIHands["refusal"]
  open: boolean
  draftTasks?: (text: string) => void
  /** The doc opened (its success line), or the actions went to Make tasks: the panel closes. */
  done: (said?: string) => void
}) {
  const router = useRouter()
  const [state, setState] = React.useState<WriteUpState | null>(null)
  const [creating, setCreating] = React.useState(false)
  const [createError, setCreateError] = React.useState<Said | null>(null)
  // The scope the preview was asked for (Create doc writes that one), and the newest ask (a closed panel drops a late answer).
  const asked = React.useRef<Where | null>(null)
  const seq = React.useRef(0)

  const close = React.useCallback(() => {
    seq.current++
    setState(null)
    setCreateError(null)
  }, [])
  React.useEffect(() => {
    if (!open) close()
  }, [open, close])

  const preview = React.useCallback(
    async (at: Where) => {
      const n = ++seq.current
      setCreateError(null)
      if (isAppOffline()) return setState({ kind: "failed", text: OFFLINE })
      setState({ kind: "loading" })
      try {
        const reply = await makeRequest<{ boardId: string } & Where, Preview>({ apiEndpoint: BoardWriteUpRoutes.WriteUp, payload: { boardId, ...at }, quiet: true })
        if (n !== seq.current) return
        if (!reply) return setState({ kind: "failed", text: MODEL_OFF })
        const outline: WriteUpOutline = { title: reply.title ?? "", themes: reply.themes ?? [], decisions: reply.decisions ?? [], actions: reply.actions ?? [] }
        if (reply.empty || !(outline.themes.length + outline.decisions.length + outline.actions.length)) return setState({ kind: "empty" })
        // The cites go only as they may leave this tab: when private mode's code is late (outwardScene gives up after
        // 10 s), the good outline stays, without cites, and says no error.
        const scene = api ? await outwardScene<Parameters<typeof flowOf>[0][number]>(api).catch(() => []) : []
        if (n !== seq.current) return
        setState({ kind: "ready", outline, destination: reply.destination ?? null, cites: citesOf(scene, outline) })
      } catch (e) {
        if (n === seq.current) setState(why(e, refusal))
      }
    },
    [api, boardId, makeRequest, refusal],
  )

  const start = React.useCallback(() => {
    const ids = [...(scope.ids ?? [])]
    asked.current = scope.kind === "frame" ? { scope: "frame", frameId: ids[0] } : scope.kind === "selection" ? { scope: "selection", elementIds: ids } : { scope: "board" }
    void preview(asked.current)
  }, [scope, preview])
  const retry = React.useCallback(() => {
    if (asked.current) void preview(asked.current)
  }, [preview])

  const ready = state?.kind === "ready" ? state : null
  const create = React.useCallback(async () => {
    const at = asked.current
    if (!ready || !at || creating) return
    setCreateError(null)
    if (isAppOffline()) return setCreateError({ text: OFFLINE })
    setCreating(true)
    try {
      // The scope as the preview sent it (a selection's ids too: ADDENDUM 2), and the outline it previewed.
      const payload = { boardId, ...at, outline: ready.outline }
      const made = await makeRequest<typeof payload, Made>({ apiEndpoint: BoardWriteUpRoutes.WriteUpDoc, payload, quiet: true })
      if (!made?.docId) return setCreateError({ text: MODEL_OFF })
      router.push(docPath(made))
      const where = made.destination ?? ready.destination
      done(where ? `Written up in ${where.name}.` : "Written up.")
    } catch (e) {
      setCreateError(why(e, refusal))
    } finally {
      setCreating(false)
    }
  }, [ready, creating, boardId, makeRequest, router, done, refusal])

  const makeTasks =
    draftTasks && ready && ready.outline.actions.length
      ? () => {
          draftTasks(actionsText(ready.outline.actions))
          done()
        }
      : undefined

  return { on: state !== null, state, kind: scope.kind, start, retry, close, create, creating, createError, makeTasks }
}
