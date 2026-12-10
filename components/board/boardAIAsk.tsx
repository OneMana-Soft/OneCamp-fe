"use client"

// Ask AI on a selection or a frame (claude-boards-03, claude-boards-02 3), in Ask AI's panel, a chunk of its own.
// What the AI reads is a scope: the selection, the frame it is or sits in, or the whole board, read as the board may
// leave this tab (lib/board/sceneOut: a held note never goes). Cluster, "Ask about this" and "What's missing?" all
// read it. "Ask about this" answers from the notes in scope and names those it used; "What's missing?" suggests the
// steps a flow lacks as drafts, which stay in the panel until Keep puts one on the board by the panel's one way in:
// before that nothing is written, nothing syncs, and nothing is ever deleted.

import * as React from "react"
import { BoardAskRoutes } from "@/services/endpoints/boards.ask"
import { Button } from "@/components/ui/button"
import { ChipChoice } from "@/components/ui/chipChoice"
import { Input } from "@/components/ui/input"
import { Check, HelpCircle, Loader2, Workflow, X } from "@/lib/icons"
import { isAppOffline } from "@/lib/connectivity"
import { notOnThisServerYet } from "@/lib/utils/notOnThisServerYet"
import { fieldKeyDown } from "@/lib/keys/ime"
import { AI_NO_RESULT, themeText, type BoardTheme } from "@/lib/board/boardAI"
import type { DraftStep } from "@/lib/board/aiDraw"
import { flowOf, outwardFlow, outwardNow, outwardTexts, type Scope } from "@/lib/board/sceneOut"
import { centreInView, roomBeside } from "@/lib/board/panelView"
import { isFrame } from "@/lib/board/frameKind"
import { prefersReducedMotion } from "@/lib/reducedMotion"
import { boardTopFoot } from "@/lib/board/canvasRoom"
import type { BoardAIHands } from "@/components/board/boardUIStudio"
import { NoteChips } from "@/components/board/boardCites"

/** At most this many texts go (as Cluster's), and a question this long. */
export const ASK_MAX_ITEMS = 120
export const ASK_MAX_QUESTION = 500
const MAX_STEPS = 6

export type ScopeKind = "selection" | "frame" | "board"
const SCOPE_LABEL: Record<ScopeKind, string> = { selection: "Selection", frame: "This frame", board: "Whole board" }
const EMPTY: Record<ScopeKind, string> = {
  selection: "The selection has no words to read. Select notes or text, or choose Whole board.",
  frame: "This frame has no words to read yet.",
  board: "Add a few notes or text to the board first.",
}
const NO_FLOW = "Join two or more notes with an arrow to make a flow first."
const OFFLINE = "You're offline. Connect, then ask again."
const GONE = "That note is no longer on the board."

type Selected = Record<string, boolean> | undefined
type Placed = { id: string; type: string; frameId?: string | null; containerId?: string | null; isDeleted?: boolean }
const sceneVersion = (elements: readonly unknown[]) => {
  let n = 0
  for (const e of elements as readonly { version: number; isDeleted?: boolean }[]) if (!e.isDeleted) n += e.version
  return n
}
/** What the scope reads from Excalidraw's API, or a test's stand-in. */
export interface ScopeSource {
  getAppState(): { selectedElementIds?: Selected }
  getSceneElements(): readonly unknown[]
  onChange(listener: (elements: readonly unknown[], appState: { selectedElementIds?: Selected }) => void): () => void
}
/** What Ask also does with the board: select a cited note and bring it into view. */
export interface AskSource extends ScopeSource {
  /** The selection, and where the board looks: a cite's jump remembers it for Back (lib/board/cameraJump). */
  getAppState(): { selectedElementIds?: Selected; scrollX: number; scrollY: number; zoom: { value: number } }
  updateScene(scene: { appState: { selectedElementIds: Record<string, boolean> } }): void
  scrollToContent(target: readonly unknown[], opts?: { fitToContent?: boolean; animate?: boolean }): void
}

/** Where Excalidraw's board is looking (its appState), which a cite press centres in. */
type ViewState = { scrollX: number; scrollY: number; zoom: { value: number }; width: number; height: number; offsetLeft: number; offsetTop: number }

/** The selection's ids, and the frame it is or sits in: a frame selected, else the first selected element's frame. */
export function selectionScope(selected: Selected, scene: readonly Placed[]): { ids: string[]; frame: string | null } {
  const ids = Object.keys(selected ?? {}).filter((id) => selected?.[id])
  if (!ids.length) return { ids, frame: null }
  const byId = new Map(scene.map((e) => [e.id, e]))
  let frame: string | null = null
  for (const id of ids) {
    const e = byId.get(id)
    if (e && isFrame(e)) return { ids, frame: e.id }
    if (!frame && e?.frameId) frame = e.frameId
  }
  return { ids, frame }
}

/** `scene` counts the drawings since the panel opened, so what reads the board's elements reads them again. */
export type BoardScope = { kind: ScopeKind; options: ScopeKind[]; ids: Scope | undefined; scene: number; choose: (kind: ScopeKind) => void }

/**
 * The scope while the panel is open: Selection when the canvas has one, else Whole board, unless the person chose.
 * Read again only when the selection changes (Excalidraw hands its listeners the same ids until then).
 */
export function useBoardScope(api: ScopeSource | null, open: boolean): BoardScope {
  const [sel, setSel] = React.useState<{ ids: string[]; frame: string | null }>({ ids: [], frame: null })
  const [chosen, setChosen] = React.useState<ScopeKind | null>(null)
  const [scene, setScene] = React.useState(0)
  React.useEffect(() => {
    if (!api || !open) return
    let last: Selected | null = null
    const read = (selected: Selected) => {
      if (selected === last) return
      last = selected
      const next = selectionScope(selected, api.getSceneElements() as Placed[])
      setSel((prev) => (prev.frame === next.frame && prev.ids.join() === next.ids.join() ? prev : next))
    }
    // A drawing is read again once a frame, on the scene's version (its live elements' versions summed, as Excalidraw's
    // getSceneVersion), not on a new array: Excalidraw binds a hand-drawn arrow at pointer up in place, and a pan moves no version.
    let drawn = sceneVersion(api.getSceneElements())
    let latest: readonly unknown[] = []
    let frame = 0
    read(api.getAppState().selectedElementIds)
    const off = api.onChange((elements, appState) => {
      read(appState.selectedElementIds)
      latest = elements
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const now = sceneVersion(latest)
        if (now === drawn) return
        drawn = now
        setScene((n) => n + 1)
      })
    })
    return () => {
      off()
      cancelAnimationFrame(frame)
    }
  }, [api, open])
  const options = React.useMemo<ScopeKind[]>(() => [...(sel.ids.length ? (["selection"] as const) : []), ...(sel.frame ? (["frame"] as const) : []), "board"], [sel])
  const kind = chosen && options.includes(chosen) ? chosen : options[0]
  const ids = React.useMemo(() => (kind === "selection" ? new Set(sel.ids) : kind === "frame" && sel.frame ? new Set([sel.frame]) : undefined), [kind, sel])
  return { kind, options, ids, scene, choose: setChosen }
}

/**
 * The scope's chips (the shared ChipChoice: one tab stop, arrow keys): what the AI reads. The row is a touch group (phone.css F3b) with its space above at
 * --touch-gap, as the diagram types' row above it: the margin meets the depth toggle's 12px and the larger stands
 * (margins collapse), so under a finger the chips sit 20px under the toggle and its 44px reach and theirs never
 * cover each other, while a mouse keeps the toggle's 12px.
 */
export function ScopeChips({ scope, action }: { scope: BoardScope; action?: React.ReactNode }) {
  return (
    <div data-touch-group="24" className="mb-3 mt-[var(--touch-gap,6px)] flex flex-wrap items-center gap-2">
      <span className="shrink-0 text-meta text-ink-3">Reads</span>
      <ChipChoice label="What the AI reads" value={scope.kind} onValueChange={scope.choose} options={scope.options.map((k) => ({ value: k, label: SCOPE_LABEL[k] }))} />
      {/* What acts on the scope as a whole (Write this up), at the row's end; it wraps under the chips when they fill it. */}
      {action ? <div className="ml-auto shrink-0">{action}</div> : null}
    </div>
  )
}

/** Draft tasks' words: the notes Cluster grouped (scope: the ids it read), under their themes, as they may leave this tab. */
export async function themeDraft(api: AskSource, themes: readonly BoardTheme[], scope?: Scope): Promise<string> {
  return themeText(themes, await outwardTexts(api, 120, scope))
}

/** What a result read, named by the chip that chose its scope (Cluster's themes, V-1498): "From Selection · 3 notes". */
export function ScopeRead({ kind, read }: { kind: ScopeKind; read: number }) {
  return (
    <p data-board-ai-read="" className="mb-1.5 text-2xs text-muted-foreground">
      From <span className="font-medium text-foreground/80">{SCOPE_LABEL[kind]}</span> · {read} {read === 1 ? "note" : "notes"}
    </p>
  )
}

export type AskDraft = DraftStep & { key: string }
type AskBody = { board_uuid: string; mode: "ask" | "missing"; question?: string; items: { id: string; text: string }[]; links?: { from: string; to: string }[] }
/** checked (V-1687): beside a decline (no cite), the ids of the notes it read, in the order they were sent; else []. */
type AskReply = { answer?: string; cites?: string[]; checked?: string[]; steps?: DraftStep[] }
/** A note an answer names, in the words it was sent with. */
type Note = { id: string; text: string }

/**
 * Why an ask didn't come back, in one calm line the panel shows itself (its request is quiet, so no toast says it
 * again): the server's own words for a refusal, that this server has no such endpoint yet (notOnThisServerYet, the
 * one reader Write this up uses too), or that nothing answered.
 */
function refusal(e: unknown, what: string): Said {
  const res = (e as { response?: { status?: number; data?: { msg?: unknown } } } | null)?.response
  if (!res) return { text: isAppOffline() ? OFFLINE : "Couldn't reach the server. Try again in a moment." }
  const here = notOnThisServerYet(res.status ?? 0, e, what)
  if (here) return { text: here, calm: true }
  const msg = typeof res.data?.msg === "string" ? res.data.msg : ""
  return { text: (res.status ?? 500) < 500 && msg ? msg : "The AI couldn't answer just now. Try again in a moment." }
}

/** A line under the ask: an alert, or calm (an older server, nothing missing), which reads as news, not a failure. */
type Said = { text: string; calm?: boolean }

export type AskBoard = ReturnType<typeof useAskBoard>

/** "Ask about this" and "What's missing?" over the scope; drafts stay here until `keep` takes them onto the board. */
export function useAskBoard({ api, boardId, makeRequest, scope, keep, open }: { api: AskSource | null; boardId: string; makeRequest: BoardAIHands["post"]["makeRequest"]; scope: BoardScope; keep: (steps: DraftStep[]) => Promise<boolean>; open: boolean }) {
  const [question, setQuestion] = React.useState("")
  const [busy, setBusy] = React.useState<"ask" | "missing" | null>(null)
  const [answer, setAnswer] = React.useState<{ text: string; cites: Note[]; checked: Note[] } | null>(null)
  const [drafts, setDrafts] = React.useState<AskDraft[]>([])
  const [error, setError] = React.useState<Said | null>(null)
  // A flow is two notes in scope joined by an arrow, read as the board may leave the tab; unknown (a round's private
  // code still coming) counts as one, and the ask itself says so.
  const flowReason = React.useMemo(() => {
    const now = open && api ? outwardNow<Placed>(api) : null
    return now && !flowOf(now, ASK_MAX_ITEMS, scope.ids).links.length ? NO_FLOW : null
    // scope.scene: an arrow drawn with the panel open makes the flow.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, open, scope.ids, scope.scene])

  const send = React.useCallback(
    async (mode: "ask" | "missing", what: string, payload: () => Promise<AskBody | string>, done: (reply: AskReply, body: AskBody) => void) => {
      if (!api || busy) return
      setError(null)
      if (isAppOffline()) return setError({ text: OFFLINE })
      setBusy(mode)
      try {
        const body = await payload()
        if (typeof body === "string") return setError({ text: body })
        const reply = await makeRequest<AskBody, AskReply>({ apiEndpoint: BoardAskRoutes.AskBoardContent, payload: body, quiet: true })
        if (reply) done(reply, body)
        else setError({ text: AI_NO_RESULT })
      } catch (e) {
        setError(refusal(e, what))
      } finally {
        setBusy(null)
      }
    },
    [api, busy, makeRequest],
  )

  const ask = React.useCallback(() => {
    const q = question.trim().slice(0, ASK_MAX_QUESTION)
    if (!api || !q) return
    setAnswer(null)
    void send(
      "ask",
      "Ask about this",
      async () => {
        const items = await outwardTexts(api, ASK_MAX_ITEMS, scope.ids)
        return items.length ? { board_uuid: boardId, mode: "ask", question: q, items } : EMPTY[scope.kind]
      },
      (reply, body) => {
        if (!reply.answer?.trim()) return setError({ text: AI_NO_RESULT })
        // A note by an id it sent, in the words it sent, once each: an id it did not send (a held note's) never.
        const words = new Map(body.items.map((i) => [i.id, i.text]))
        const named = (ids: Iterable<string>) => [...new Set(ids)].filter((id) => words.has(id)).map((id) => ({ id, text: words.get(id) as string }))
        const cites = named(reply.cites ?? [])
        // A decline (V-1687): no cite stands, so it names what it read, in the order sent. An older server sends none.
        const read = new Set(Array.isArray(reply.checked) ? reply.checked : [])
        const checked = cites.length ? [] : named(body.items.map((i) => i.id).filter((id) => read.has(id)))
        setAnswer({ text: reply.answer.trim(), cites, checked })
      },
    )
  }, [api, boardId, question, scope, send])

  const missing = React.useCallback(() => {
    if (!api) return
    setDrafts([])
    void send(
      "missing",
      "What's missing?",
      async () => {
        const flow = await outwardFlow(api, ASK_MAX_ITEMS, scope.ids)
        if (!flow.items.length) return EMPTY[scope.kind]
        return flow.links.length ? { board_uuid: boardId, mode: "missing", items: flow.items, links: flow.links } : NO_FLOW
      },
      (reply, body) => {
        const ids = new Set(body.items.map((i) => i.id))
        const at = (id?: string) => (id && ids.has(id) ? id : undefined)
        const steps = (reply.steps ?? []).filter((s) => typeof s?.text === "string" && s.text.trim()).slice(0, MAX_STEPS)
        if (!steps.length) return setError({ text: "Nothing seems to be missing from this flow.", calm: true })
        const stamp = Date.now()
        // A frame's flow: its kept steps land in that frame (V-1527).
        const frame = scope.kind === "frame" ? [...(scope.ids ?? [])][0] : undefined
        setDrafts(steps.map((s, i) => ({ key: `${stamp}-${i}`, text: s.text.trim(), after_id: at(s.after_id), before_id: at(s.before_id), frame })))
      },
    )
  }, [api, boardId, scope, send])

  // One keep at a time: Keep and Keep all are off while one is going onto the board, so a double press adds one step.
  const keeping = React.useRef(false)
  const [kept, setKept] = React.useState(false)
  const keepDrafts = React.useCallback(
    async (some: AskDraft[]) => {
      if (!some.length || keeping.current) return
      keeping.current = true
      setKept(true)
      try {
        if (!(await keep(some.map(({ text, after_id, before_id, frame }) => ({ text, after_id, before_id, frame }))))) return
        const done = new Set(some.map((d) => d.key))
        setDrafts((all) => all.filter((d) => !done.has(d.key)))
      } finally {
        keeping.current = false
        setKept(false)
      }
    },
    [keep],
  )
  const drop = React.useCallback((key: string) => setDrafts((all) => all.filter((d) => d.key !== key)), [])

  // A named note (From or Checked): selected, and centred in what the panel leaves in view (V-1525: roomBeside, under the
  // board's bars, beside or above the card on a computer, above the sheet on a phone), at the board's zoom or out until it
  // fits. One deleted since the answer (gone from the scene, or a stand-in's isDeleted) selects nothing: one calm line says so.
  const show = React.useCallback(
    (textId: string) => {
      if (!api) return
      const els = (api.getSceneElements() as Placed[]).filter((e) => !e.isDeleted)
      const t = els.find((e) => e.id === textId)
      const target = (t?.containerId && els.find((e) => e.id === t.containerId)) || t
      if (!target) return setError({ text: GONE, calm: true })
      setError((said) => (said?.text === GONE ? null : said))
      const s = api.getAppState() as unknown as ViewState
      api.updateScene({ appState: { selectedElementIds: { [target.id]: true } } })
      try {
        const whole = { ...s, zoom: s.zoom.value }
        const panel = document.querySelector("[data-board-ai]")?.getBoundingClientRect()
        centreInView(api, [target], whole, roomBeside(whole, panel, boardTopFoot()), !prefersReducedMotion())
      } catch {
        // Non-fatal: it is selected.
      }
    },
    [api],
  )

  return { question, setQuestion, busy, answer, drafts, error, flowReason, ask, missing, keepDrafts, keeping: kept, drop, show }
}

/** Keep all and Drop all, under the drafts (a phone's drawer pins them in its footer). */
export function DraftsActions({ board }: { board: AskBoard }) {
  if (!board.drafts.length) return null
  return (
    <div className="flex items-center justify-end gap-2" data-touch-group="32">
      <Button variant="ghost" size="sm" onClick={() => board.drafts.forEach((d) => board.drop(d.key))}>
        Drop all
      </Button>
      <Button size="sm" className="gap-1.5" disabled={board.keeping} onClick={() => void board.keepDrafts(board.drafts)}>
        <Check className="h-3.5 w-3.5" /> Keep all
      </Button>
    </div>
  )
}

/**
 * "Ask about this" and "What's missing?": the question, the answer with its notes, the drafts with Keep and Drop.
 * Escape in the question closes the panel (`close`), as it does in the prompt below it: the field owns the press.
 */
export function AskBody({ board, sheet, disabled, close }: { board: AskBoard; sheet: boolean; disabled: boolean; close: () => void }) {
  const { question, setQuestion, busy, answer, drafts, error, flowReason } = board
  return (
    <div className="mb-3 space-y-2 rounded-lg bg-sunken p-2.5" data-board-ai-ask="">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          board.ask()
        }}
      >
        <HelpCircle className="size-3.5 shrink-0 text-agent" aria-hidden="true" />
        <Input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={ASK_MAX_QUESTION}
          placeholder="Ask about these notes…"
          aria-label="Ask about this"
          data-escape-own=""
          onKeyDown={fieldKeyDown((e) => {
            if (e.key === "Escape") close()
          })}
          className="h-7 min-w-0 flex-1 text-meta"
        />
        <Button type="submit" size="sm" variant="outline" className="h-7 shrink-0 gap-1.5 text-xs" disabled={disabled || !question.trim() || busy !== null}>
          {busy === "ask" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          Ask
        </Button>
      </form>

      {answer && (
        <div className="rounded-md bg-raised p-2.5 text-xs leading-relaxed text-ink" data-board-ai-answer="">
          <p className="whitespace-pre-wrap">{answer.text}</p>
          <NoteChips label="From" notes={answer.cites} show={board.show} />
          <NoteChips label="Checked" notes={answer.checked} show={board.show} />
        </div>
      )}

      <div className="flex items-center gap-2">
        <Workflow className="size-3.5 shrink-0 text-agent" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-meta text-ink-2">{flowReason ?? "Suggest the steps this flow lacks."}</span>
        <Button size="sm" variant="outline" className="h-7 shrink-0 gap-1.5 text-xs" onClick={board.missing} disabled={disabled || busy !== null || flowReason !== null}>
          {busy === "missing" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          What&apos;s missing?
        </Button>
      </div>

      {error && (
        <p className={`text-xs ${error.calm ? "text-ink-2" : "text-danger-ink"}`} role={error.calm ? "status" : "alert"}>
          {error.text}
        </p>
      )}

      {drafts.length > 0 && (
        <div className="space-y-1.5" data-board-ai-drafts="">
          <p className="text-2xs text-ink-3">Drafts: nothing is on the board until you keep it.</p>
          <ul className="space-y-1.5">
            {drafts.map((d) => (
              <li key={d.key} className="flex items-center gap-2 rounded-md border border-dashed border-line bg-raised px-2.5 py-1.5">
                <span className="min-w-0 flex-1 text-xs text-ink">{d.text}</span>
                <div className="flex shrink-0 items-center gap-1" data-touch-group="28">
                  <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Drop "${d.text}"`} onClick={() => board.drop(d.key)}>
                    <X className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" aria-label={`Keep "${d.text}"`} disabled={board.keeping} onClick={() => void board.keepDrafts([d])}>
                    <Check className="h-3.5 w-3.5" /> Keep
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          {!sheet && <DraftsActions board={board} />}
        </div>
      )}
    </div>
  )
}
