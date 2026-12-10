"use client"

// BoardAIPanel: a Notion-like floating composer that turns a prompt into a
// diagram. The server returns a validated, laid-out graph; here we convert it
// into editable Excalidraw elements and append them to the scene. The canvas's
// onChange then syncs the new elements into the Yjs document, so collaborators
// watch the diagram appear in real time.

import * as React from "react"
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types"
import { BoardsPost } from "@/services/endpoints/boards"
import type { BoardDiagramType, BoardGenerateResult, BoardLaidComponent } from "@/types/board"
import { BOARD_MAX_ELEMENTS } from "@/lib/board/boardLimits"
import { CAPTURE, bumped } from "@/lib/board/binding"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { useSheetMode } from "@/components/ui/overlayMode"
import { Sparkles, X, Loader2, Workflow, Milestone, Route, Network, Users, Smartphone, Monitor, ChevronDown, CheckSquare, FileText } from "@/lib/icons"
import { cn } from "@/lib/utils/helpers/cn"
import AiModelPicker from "@/components/ai/AiModelPicker"
import BoardUIStudio, { type BoardAIHands } from "@/components/board/boardUIStudio"
import { newElementId } from "@/lib/board/ids"
import { AI_NO_RESULT } from "@/lib/board/boardAI"
import { plural } from "@/lib/board/plural"
import { DIAGRAM_FONT, edgeSkeleton, nodeSkeleton, stepSkeletons, type DraftStep } from "@/lib/board/aiDraw"
import { joinExisting } from "@/lib/board/joinArrow"
import { AskBody, DraftsActions, ScopeChips, ScopeRead, themeDraft, useAskBoard, useBoardScope, type AskSource, type ScopeKind } from "@/components/board/boardAIAsk"
import { jumpToContent } from "@/lib/board/cameraJump"
import { useBoardWriteUp } from "@/components/board/useBoardWriteUp"
import { lazyPiece } from "@/lib/lazy/lazyPiece"
import { showAICursor, type OwnPresence } from "@/lib/board/presenceFields"

// Write this up's preview and actions (claude-boards-09 1): a piece of their own, fetched at the first Write this up.
const WriteUp = lazyPiece(() => import("@/components/board/boardWriteUp"))

export interface BoardAIPanelProps {
  boardId: string
  api: ExcalidrawImperativeAPI | null
  disabled?: boolean
  /** Controlled open state (the board's "Ask AI" button). */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Its posts, toasts, stream and model choice, from its opener (the board page): the panel's chunk reaches no shared core. */
  hands: BoardAIHands
  /** This tab's presence on the board, where the AI's cursor goes to what it made (miro-20 4). */
  presence?: OwnPresence | null
}

// A scene element as Keep writes it: what joinExisting binds and insertElements counts.
type SceneEl = { id: string; type: string; x: number; y: number; width: number; height: number; version: number; isDeleted?: boolean; containerId?: string | null }

// SidekickPlan is the /board/aiPlan response: either clarifying questions
// (ready=false) or an ordered build plan (ready=true) with a suggested type.
interface SidekickPlan {
  title: string
  ready: boolean
  questions: string[]
  steps: string[]
  suggested_type: string
}

// BoardClusterView / BoardClusterResult mirror the /board/aiCluster response:
// the AI groups the board's existing notes into themes (+ a synthesis) and
// returns a laid-out summary mind map the client inserts.
interface BoardClusterView {
  theme: string
  summary: string
  item_ids: string[]
}
interface BoardClusterResult {
  title: string
  synthesis: string
  clusters: BoardClusterView[]
  graph: BoardGenerateResult | null
}

const DIAGRAM_TYPES: { value: BoardDiagramType; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { value: "auto", label: "Auto", Icon: Sparkles },
  { value: "flow", label: "Flowchart", Icon: Workflow },
  { value: "roadmap", label: "Roadmap", Icon: Milestone },
  { value: "journey", label: "User journey", Icon: Route },
  { value: "mindmap", label: "Mind map", Icon: Network },
  { value: "orgchart", label: "Org chart", Icon: Users },
  { value: "ui-mobile", label: "Mobile UI", Icon: Smartphone },
  { value: "ui-desktop", label: "Desktop UI", Icon: Monitor },
]

// Per-type placeholder text so the composer guides the user.
const PROMPT_PLACEHOLDERS: Partial<Record<BoardDiagramType, string>> = {
  auto: "e.g. Onboarding flow for a new SaaS user, or a mind map of our 2026 strategy",
  flow: "e.g. Onboarding flow for a new SaaS user, from signup to first value",
  roadmap: "e.g. Q1-Q3 roadmap for a payments product",
  journey: "e.g. Shopper journey from discovery to checkout",
  mindmap: "e.g. Mind map of our 2026 marketing strategy",
  orgchart: "e.g. Org chart for a 30-person startup",
  "ui-mobile": "e.g. Mobile food-delivery app: home, restaurant, and checkout screens",
  "ui-desktop": "e.g. Desktop SaaS dashboard with sidebar, KPIs, and a data table",
}

// Friendly labels for the streamed generation stages (Detailed mode runs
// several model calls, so we narrate each step instead of a bare spinner).
const STAGE_LABELS: Record<string, string> = {
  understanding: "Understanding your request",
  designing: "Designing the screen",
  planning: "Planning the structure",
  expanding: "Adding depth and detail",
  drafting: "Drafting the diagram",
  "laying out": "Laying it out",
}

// UI component styling, keyed by the backend role (+ variant for text/button).
// Uses a cohesive modern palette (indigo accent, sky media, violet avatars) so
// generated mockups read as real, colourful product UI rather than grey
// wireframes. Excalidraw fills are solid colours, so we use light tints that
// keep dark labels readable while still adding colour.
const UI_INDIGO = "#4263eb"
const UI_INDIGO_SOFT = "#edf2ff"
const UI_INDIGO_LINE = "#bac8ff"

function uiComponentSkeleton(c: BoardLaidComponent): Record<string, unknown> | null {
  const base = { x: c.x, y: c.y, width: c.w, height: c.h, roughness: 0 as const }
  switch (c.role) {
    case "navbar":
      return { ...base, type: "rectangle", backgroundColor: UI_INDIGO_SOFT, strokeColor: UI_INDIGO_LINE, fillStyle: "solid", roundness: null }
    case "bar":
      return { ...base, type: "rectangle", backgroundColor: UI_INDIGO_SOFT, strokeColor: UI_INDIGO_LINE, fillStyle: "solid", roundness: null }
    case "card":
      return { ...base, type: "rectangle", backgroundColor: "#ffffff", strokeColor: "#e3e8ef", fillStyle: "solid", roundness: { type: 3 } }
    case "input":
      return { ...base, type: "rectangle", backgroundColor: "#ffffff", strokeColor: "#ced4da", fillStyle: "solid", roundness: { type: 3 } }
    case "image":
      return {
        ...base, type: "rectangle", backgroundColor: "#d0ebff", strokeColor: "#a5d8ff", fillStyle: "solid", roundness: { type: 3 },
        label: { text: c.text || "Image", fontSize: 16, fontFamily: DIAGRAM_FONT, strokeColor: "#1971c2" },
      }
    case "avatar":
      return { ...base, type: "ellipse", backgroundColor: "#d0bfff", strokeColor: "#b197fc", fillStyle: "solid" }
    case "divider":
      return { type: "line", x: c.x, y: c.y, width: c.w, height: 0, strokeColor: "#dee2e6", points: [[0, 0], [c.w, 0]] }
    case "button": {
      const primary = c.variant !== "secondary"
      return {
        ...base, type: "rectangle",
        backgroundColor: primary ? UI_INDIGO : "transparent",
        strokeColor: UI_INDIGO,
        fillStyle: "solid", roundness: { type: 3 },
        label: { text: c.text || "Button", fontSize: 16, fontFamily: DIAGRAM_FONT, strokeColor: primary ? "#ffffff" : UI_INDIGO },
      }
    }
    case "text": {
      const variant = c.variant || "body"
      const styles: Record<string, { fontSize: number; color: string }> = {
        heading: { fontSize: 28, color: "#1e1e2e" },
        subheading: { fontSize: 20, color: "#343a40" },
        title: { fontSize: 20, color: "#2b2b40" },
        body: { fontSize: 16, color: "#495057" },
        label: { fontSize: 14, color: "#495057" },
        placeholder: { fontSize: 16, color: "#adb5bd" },
        link: { fontSize: 16, color: UI_INDIGO },
        tab: { fontSize: 12, color: "#5c7cfa" },
      }
      const s = styles[variant] || styles.body
      return {
        type: "text", x: c.x, y: c.y, text: c.text || "", fontSize: s.fontSize, fontFamily: DIAGRAM_FONT, strokeColor: s.color,
        textAlign: variant === "tab" ? "center" : "left",
      }
    }
    default:
      return { ...base, type: "rectangle", backgroundColor: "#ffffff", strokeColor: "#e3e8ef", fillStyle: "solid", roundness: { type: 3 } }
  }
}

function BoardAIPanel({ boardId, api, disabled, open: openProp, onOpenChange, hands, presence }: BoardAIPanelProps) {
  // Open from the board's top-right cluster (controlled), or from its own
  // pill where nothing controls it.
  const [ownOpen, setOwnOpen] = React.useState(false)
  const controlled = openProp !== undefined
  const open = controlled ? openProp : ownOpen
  const setOpen = React.useCallback(
    (next: boolean) => {
      if (!controlled) setOwnOpen(next)
      onOpenChange?.(next)
    },
    [controlled, onOpenChange],
  )
  const [mode, setMode] = React.useState<"compose" | "refine">("compose")
  const [prompt, setPrompt] = React.useState("")
  const [type, setType] = React.useState<BoardDiagramType>("auto")
  const [detailed, setDetailed] = React.useState(false)
  const [showTypes, setShowTypes] = React.useState(false)
  const [studioOpen, setStudioOpen] = React.useState(false)
  const [studioPrompt, setStudioPrompt] = React.useState("")
  const [studioDevice, setStudioDevice] = React.useState<"mobile" | "desktop">("mobile")
  const [error, setError] = React.useState<string | null>(null)
  const [refinePrompt, setRefinePrompt] = React.useState("")
  const [refineError, setRefineError] = React.useState<string | null>(null)
  // Sidekick clarify/plan preamble: before building, the user can ask the
  // Sidekick to either clarify an underspecified goal or propose an ordered
  // plan; building happens only when they approve the plan.
  const [plan, setPlan] = React.useState<SidekickPlan | null>(null)
  const [planLoading, setPlanLoading] = React.useState(false)
  // Cluster/synthesize existing canvas notes (acts on the board, not a prompt).
  const [clustering, setClustering] = React.useState(false)
  // Cluster's last result, with the scope it read and how many texts, and whether its mind map landed (V-1498).
  const [synthesis, setSynthesis] = React.useState<(BoardClusterResult & { from: ScopeKind; read: number; mapped: boolean }) | null>(null)
  // The ids of the texts the last Cluster read: Draft tasks reads them again, as they may leave the tab then.
  const clusteredRef = React.useRef<Set<string> | undefined>(undefined)
  const [isStreaming, setIsStreaming] = React.useState(false)
  const [stage, setStage] = React.useState<string | null>(null)
  const streamAbortRef = React.useRef<AbortController | null>(null)
  const { makeRequest, isSubmitting } = hands.post
  const { toast, stream } = hands
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  // The last AI graph rendered this session: its generation id (namespaces the
  // element ids it produced), the source graph (sent back on refine), the exact
  // set of element ids it created (so refine can remove them), and the x-offset
  // it was placed at (so a refined diagram lands in the same spot).
  const lastGenRef = React.useRef<{
    genId: string
    graph: BoardGenerateResult
    elementIds: Set<string>
    offsetX: number
  } | null>(null)

  React.useEffect(() => {
    if (open && mode === "compose") textareaRef.current?.focus()
  }, [open, mode])

  // The one way AI output enters the scene: never past the board's element limit (said in `say` and a toast), one undo
  // step (lib/board/binding), then into view, and everyone on the board sees the AI's cursor go to where it landed
  // (miro-20 4). A generation's diagram and a step kept from "What's missing?".
  const insertElements = React.useCallback(
    (existing: readonly { isDeleted?: boolean }[], made: readonly unknown[], say: (message: string) => void, what = "the diagram"): boolean => {
      if (!api) return false
      const live = existing.reduce((n, e) => n + (e.isDeleted ? 0 : 1), 0)
      if (live + made.length > BOARD_MAX_ELEMENTS) {
        const message = `This board is near its ${BOARD_MAX_ELEMENTS}-element limit, so ${what} was not added. Remove some elements or start a new board, then try again.`
        say(message)
        toast({ title: "Board is full", description: message, variant: "destructive" })
        return false
      }
      api.updateScene({ elements: [...existing, ...made] as never, captureUpdate: CAPTURE.IMMEDIATELY })
      try {
        jumpToContent(api, made, { fitToContent: true, animate: true })
      } catch {
        // Non-fatal: scene already updated.
      }
      showAICursor(presence, made)
      return true
    },
    [api, toast, presence],
  )

  // Turn the laid-out graph into Excalidraw elements in the scene. A fresh
  // generation sits right of existing content; a refine (opts.replaceGenId)
  // marks the previous AI elements deleted and places the refined diagram at
  // the same offset, so it reads as an in-place edit. Graph nodes/arrows use
  // stable, generation-namespaced ids so refine can find and replace exactly
  // what it produced. Resolves true once the diagram is on the board. Cluster's map (opts.keepView) leaves the panel
  // as it is: its themes stay on screen, and Refine diagram is the step after them (V-1498).
  const renderGraph = React.useCallback(
    async (sent: BoardGenerateResult, opts?: { replaceGenId?: string; offsetX?: number; keepView?: boolean }): Promise<boolean> => {
      if (!api) return false
      // One node, or a mind map's centre alone, has no edges: null from a server before 24 Nov 2026 (V-1511). Kept
      // as [] so the edges below and a refine of what this drew (lastGenRef) read a list.
      const graph: BoardGenerateResult = { ...sent, edges: sent.edges ?? [] }
      const { convertToExcalidrawElements } = await import("@excalidraw/excalidraw")

      const isUI = !!(graph.components && graph.components.length > 0)
      const genId = newElementId("gen")

      // Start from the current scene. On refine, mark the previous AI elements
      // deleted so the replacement supersedes them (and they sync as removed).
      const scene = api.getSceneElementsIncludingDeleted()
      const prevIds = opts?.replaceGenId && lastGenRef.current ? lastGenRef.current.elementIds : null
      // Bumped, or neither undo nor the binding sees the removal.
      const existing = prevIds
        ? scene.map((e) => (prevIds.has(e.id) && !e.isDeleted ? bumped(e, { isDeleted: true }) : e))
        : scene

      // Offset: reuse the prior position on refine; else place to the right of
      // all live content so a repeat generation never lands on top.
      let offsetX = opts?.offsetX ?? 0
      {
        let maxX = -Infinity
        for (const e of existing) {
          if (e.isDeleted) continue
          const right = e.x + (e.width || 0)
          if (right > maxX) maxX = right
        }
        if (opts?.offsetX === undefined && Number.isFinite(maxX)) offsetX = maxX + 120
      }

      const skeletons: Record<string, unknown>[] = []
      let mindMap: typeof import("@/lib/board/mindMap") | null = null

      // UI mockup mode: device frame(s) + positioned UI components.
      if (isUI) {
        for (const f of graph.frames || []) {
          skeletons.push({
            type: "rectangle",
            x: f.x + offsetX,
            y: f.y,
            width: f.w,
            height: f.h,
            backgroundColor: "#ffffff",
            strokeColor: "#dee2e6",
            fillStyle: "solid",
            roughness: 0,
            roundness: { type: 3 },
          })
        }
        for (const c of graph.components || []) {
          const sk = uiComponentSkeleton({ ...c, x: c.x + offsetX })
          if (sk) skeletons.push(sk)
        }
      } else {
        // Graph mode: nodes (containers with labels) + bound arrows. Stable ids
        // (genId-namespaced) let refine target them; clean fills + non-sketchy
        // edges + shape-coded colours give a modern, production-quality look.
        const isMindmap = graph.type === "mindmap"
        const eid = (nodeId: string) => `${genId}__${nodeId}`
        const nodeById = new Map(graph.nodes.map((n) => [n.id, n]))
        // A mind map (generated, or Cluster's summary) lands as a real one (miro-15): tagged, and laid out below by
        // the one mind map layout, not where the server put it.
        mindMap = isMindmap ? await import("@/lib/board/mindMap") : null
        if (mindMap) skeletons.push(...mindMap.mindMapOf(graph, { id: eid, map: genId, dx: offsetX, font: DIAGRAM_FONT }))
        for (const n of mindMap ? [] : graph.nodes) skeletons.push(nodeSkeleton({ ...n, x: n.x + offsetX }, eid(n.id)))
        ;(mindMap ? [] : graph.edges).forEach((e, i) => {
          const from = nodeById.get(e.from)
          const to = nodeById.get(e.to)
          const centre = (n: typeof from) => n && { x: n.x + offsetX + n.w / 2, y: n.y + n.h / 2 }
          skeletons.push({
            ...edgeSkeleton(`${genId}__edge${i}`, centre(from), centre(to)),
            start: { id: eid(e.from) },
            end: { id: eid(e.to) },
            ...(isMindmap ? { endArrowhead: null } : {}),
            ...(e.label ? { label: { text: e.label, fontSize: 12, fontFamily: DIAGRAM_FONT } } : {}),
          })
        })
      }

      // Keep node ids stable for graph mode (so refine can match); UI mockups
      // have no ids to preserve, so regenerate to avoid any collision.
      const converted = convertToExcalidrawElements(skeletons as never, { regenerateIds: isUI })
      const laid = mindMap ? new Map(mindMap.relayout(converted as never[], genId).map((e: { id: string }) => [e.id, e])) : null
      const generated = laid ? converted.map((e) => (laid.get(e.id) as typeof e | undefined) ?? e) : converted
      if (!generated.length) {
        const msg = "The diagram came back empty. Try rephrasing your prompt."
        if (opts?.replaceGenId) setRefineError(msg)
        else setError(msg)
        return false
      }

      if (!insertElements(existing, generated, opts?.replaceGenId ? setRefineError : setError)) return false

      // Track this generation so it can be refined (graph mode only; UI mockups
      // are edited in the design studio).
      if (!isUI) {
        lastGenRef.current = {
          genId,
          graph,
          elementIds: new Set(generated.map((e) => e.id)),
          offsetX,
        }
        setRefinePrompt("")
        setRefineError(null)
        if (!opts?.keepView) {
          setMode("refine")
          setOpen(true)
        }
      } else {
        setOpen(false)
      }
      if (!opts?.keepView) setPrompt("")

      const verb = opts?.replaceGenId ? "Updated" : "Added to"
      toast({ title: `${verb} board`, description: `${plural(generated.length, "element")}.` })
      return true
    },
    [api, toast, setOpen, insertElements],
  )

  const handleGenerate = React.useCallback((promptOverride?: string) => {
    const trimmed = (typeof promptOverride === "string" ? promptOverride : prompt).trim()
    if (!trimmed) {
      setError("Describe what you want to draw.")
      return
    }
    if (isStreaming || isSubmitting) return
    setError(null)

    // UI screens go to the high-fidelity AI UI Designer (HTML/Tailwind,
    // exportable to PNG/HTML/Figma/Canva), not the low-fi Excalidraw mockup.
    if (type === "ui-mobile" || type === "ui-desktop") {
      setStudioDevice(type === "ui-mobile" ? "mobile" : "desktop")
      setStudioPrompt(trimmed)
      setStudioOpen(true)
      setOpen(false)
      return
    }

    if (!api) return

    // Stream the generation so the user watches the pipeline progress
    // (understanding -> planning -> expanding -> laying out) instead of a bare
    // spinner. The final "result" frame carries the laid-out graph.
    setIsStreaming(true)
    setStage(null)
    streamAbortRef.current = new AbortController()

    void (async () => {
      let finalResult: BoardGenerateResult | null = null
      let streamErr: string | null = null
      try {
        const res = await stream(BoardsPost.GenerateBoardDiagramStream, {
          jsonBody: { board_uuid: boardId, prompt: trimmed, type, detailed },
          signal: streamAbortRef.current!.signal,
        })
        if (!res.ok || !res.body) throw new Error(`request failed: ${res.status}`)
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ""
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split("\n")
          buffer = lines.pop() || "" // keep any partial trailing line
          for (const line of lines) {
            if (!line.startsWith("data: ")) continue
            try {
              const data = JSON.parse(line.slice(6))
              if (data.stage) setStage(String(data.stage))
              if (data.error) streamErr = String(data.error)
              if (data.result) finalResult = data.result as BoardGenerateResult
            } catch {
              // skip malformed frame
            }
          }
        }
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return
        streamErr = "Generation failed. Please try again in a moment."
      } finally {
        setIsStreaming(false)
        setStage(null)
      }

      if (streamErr) {
        setError(streamErr)
        return
      }
      const hasGraph = finalResult && Array.isArray(finalResult.nodes) && finalResult.nodes.length > 0
      const hasUI = finalResult && Array.isArray(finalResult.components) && finalResult.components.length > 0
      if (finalResult && (hasGraph || hasUI)) {
        void renderGraph(finalResult)
      } else {
        setError(AI_NO_RESULT)
      }
    })()
  }, [prompt, type, detailed, isStreaming, isSubmitting, api, boardId, renderGraph, setOpen, stream])

  // Abort an in-flight stream on unmount.
  React.useEffect(() => {
    return () => streamAbortRef.current?.abort()
  }, [])

  // Ask the Sidekick to clarify or plan before building. Non-destructive: it
  // never touches the canvas — the user approves the plan to build.
  const handlePlan = React.useCallback(() => {
    const trimmed = prompt.trim()
    if (!trimmed) {
      setError("Describe what you want to build first.")
      return
    }
    if (planLoading || isStreaming || isSubmitting) return
    setError(null)
    setPlan(null)
    setPlanLoading(true)
    makeRequest<{ board_uuid: string; prompt: string; type: string }, SidekickPlan>({
      apiEndpoint: BoardsPost.PlanBoardDiagram,
      payload: { board_uuid: boardId, prompt: trimmed, type },
    })
      .then((res) => {
        if (res) setPlan(res)
        else setError("The Sidekick couldn't plan that. Try rephrasing.")
      })
      .catch(() => setError("Planning failed. Please try again in a moment."))
      .finally(() => setPlanLoading(false))
  }, [prompt, type, planLoading, isStreaming, isSubmitting, boardId, makeRequest])

  // Approve the proposed plan and build it. The approved steps are appended to
  // the prompt so the generated diagram follows the outline the user OK'd.
  const approvePlan = React.useCallback(() => {
    if (!plan || !plan.ready) return
    const augmented =
      plan.steps.length > 0
        ? `${prompt.trim()}\n\nFollow this approved outline:\n${plan.steps.map((s) => `- ${s}`).join("\n")}`
        : prompt.trim()
    setPlan(null)
    handleGenerate(augmented)
  }, [plan, prompt, handleGenerate])

  // What Cluster, Ask about this and What's missing read (components/board/boardAIAsk).
  const scope = useBoardScope(api, open)
  // Keep: drafted steps go on the board by the one way in (insertElements), in one undo step: each a note in the
  // diagrams' look beside the steps it joins, bound to them by arrows (lib/board/aiDraw, lib/board/joinArrow).
  const keepSteps = React.useCallback(
    async (steps: DraftStep[]): Promise<boolean> => {
      if (!api || !steps.length) return false
      const [{ convertToExcalidrawElements }, { edgeBetween }] = await Promise.all([import("@excalidraw/excalidraw"), import("@/lib/board/mindMap")])
      let all = api.getSceneElementsIncludingDeleted() as readonly SceneEl[]
      let made: SceneEl[] = []
      for (const step of steps) {
        const ids = { node: newElementId("step"), into: newElementId("step-in"), out: newElementId("step-out") }
        const { skeletons, joins, frame } = stepSkeletons(step, [...all, ...made], ids, edgeBetween)
        let out = convertToExcalidrawElements(skeletons as never, { regenerateIds: false }) as unknown as SceneEl[]
        // A frame's step (V-1527): its note and words in the frame, and that frame alone grown to hold them.
        if (frame) {
          out = out.map((el) => (el.id === ids.node || el.containerId === ids.node ? { ...el, frameId: frame.id } : el))
          const grown = frame.grown
          if (grown) all = all.map((el) => (el.id === frame.id ? bumped(el, grown) : el))
        }
        for (const j of joins) ({ all, made: out } = joinExisting(all, out, j.arrow, j.end, j.target))
        made = [...made, ...out]
      }
      if (!insertElements(all, made, setError, steps.length > 1 ? "the steps" : "the step")) return false
      toast({ title: steps.length > 1 ? `Kept ${steps.length} steps` : "Kept the step", description: "Added to the board." })
      return true
    },
    [api, insertElements, toast],
  )
  const ask = useAskBoard({ api: api as unknown as AskSource | null, boardId, makeRequest, scope, keep: keepSteps, open })
  // Write this up (claude-boards-09 1, miro-30 2): the scope as a doc. The panel is an editor's (disabled draws nothing).
  const writeUp = useBoardWriteUp({
    api: api as unknown as AskSource | null,
    boardId,
    makeRequest,
    scope,
    refusal: hands.refusal,
    open,
    draftTasks: hands.draftTasks,
    done: (said) => {
      if (said) toast({ title: said })
      setOpen(false)
    },
  })

  // Cluster & synthesize the notes already on the board: their words go to the server as they may leave this tab
  // (lib/board/sceneOut, on demand), and the summary mind map it returns goes in by a generation's path.
  const handleCluster = React.useCallback(() => {
    if (!api || clustering || isStreaming || isSubmitting) return
    setError(null)
    setSynthesis(null)
    setClustering(true)
    import("@/lib/board/sceneOut")
      .then((m) => m.outwardTexts(api, 120, scope.ids))
      .then((items) => {
        if (items.length < 3) return setError(scope.kind === "board" ? "Add a few notes or text to the board first, then cluster them." : "Clustering needs three or more notes in scope. Select more, or choose Whole board.")
        clusteredRef.current = new Set(items.map((i) => i.id))
        return makeRequest<{ board_uuid: string; items: { id: string; text: string }[] }, BoardClusterResult>({
          apiEndpoint: BoardsPost.ClusterBoardContent,
          payload: { board_uuid: boardId, items },
        }).then(async (res) => {
          if (!res) return setError("Couldn't cluster the board. Try again in a moment.")
          // The themes, the scope they read and their map are the result, in the panel (no toast of its own).
          const graph = res.graph
          const mapped = !!graph && Array.isArray(graph.nodes) && graph.nodes.length > 0 && (await renderGraph(graph, { keepView: true }))
          setSynthesis({ ...res, from: scope.kind, read: items.length, mapped })
        })
      })
      .catch(() => setError("Clustering failed. Please try again in a moment."))
      .finally(() => setClustering(false))
  }, [api, clustering, isStreaming, isSubmitting, boardId, makeRequest, renderGraph, scope])

  // Draft tasks (claude-boards-02 1-2): the themes' notes, read again as they may leave this tab (a note held since
  // stays out), go to the shared approve list the page opens; nothing is written until its Make tasks.
  const draftTasks = hands.draftTasks
  const handleDraftTasks = React.useCallback(() => {
    if (!api || !synthesis || !draftTasks) return
    setError(null)
    themeDraft(api as unknown as AskSource, synthesis.clusters, clusteredRef.current)
      .then((text) => {
        if (!text) return setError("The notes these themes came from aren't on the board any more.")
        draftTasks(text)
        setOpen(false)
      })
      .catch(() => setError("Couldn't read the board's notes. Try again in a moment."))
  }, [api, synthesis, draftTasks, setOpen])

  // Apply a natural-language change to the last generated diagram, replacing it
  // in place. The current graph is sent so the model edits rather than starts
  // over; the response replaces the previous AI elements on the canvas.
  const runRefine = React.useCallback(
    (instruction: string) => {
      const lg = lastGenRef.current
      const trimmed = instruction.trim()
      if (!lg || !api || !trimmed || isSubmitting) return
      setRefineError(null)
      makeRequest<
        {
          board_uuid: string
          instruction: string
          type: string
          title: string
          nodes: { id: string; label: string; shape: string }[]
          edges: { from: string; to: string; label: string }[]
        },
        BoardGenerateResult
      >({
        apiEndpoint: BoardsPost.RefineBoardDiagram,
        payload: {
          board_uuid: boardId,
          instruction: trimmed,
          type: lg.graph.type,
          title: lg.graph.title,
          nodes: lg.graph.nodes.map((n) => ({ id: n.id, label: n.label, shape: n.shape })),
          edges: lg.graph.edges.map((e) => ({ from: e.from, to: e.to, label: e.label || "" })),
        },
      })
        .then((res) => {
          if (res && Array.isArray(res.nodes) && res.nodes.length > 0) {
            void renderGraph(res, { replaceGenId: lg.genId, offsetX: lg.offsetX })
          } else {
            setRefineError("The AI could not apply that change. Try rephrasing.")
          }
        })
        .catch(() => setRefineError("Refine failed. Please try again in a moment."))
    },
    [api, boardId, makeRequest, renderGraph, isSubmitting],
  )

  const handleRefine = React.useCallback(() => {
    const trimmed = refinePrompt.trim()
    if (!trimmed) {
      setRefineError("Describe the change you want.")
      return
    }
    runRefine(trimmed)
  }, [refinePrompt, runRefine])

  // One-click "go deeper": expand every node into concrete sub-steps and add
  // missing decisions / edge cases. This is the step-by-step depth-building loop.
  const handleDeepen = React.useCallback(() => {
    runRefine(
      "Expand this diagram with more depth: break each step into concrete sub-steps and add any missing decision points, edge cases, error handling, and edge labels. Keep the existing structure and ids.",
    )
  }, [runRefine])

  const startNewDiagram = React.useCallback(() => {
    lastGenRef.current = null
    setMode("compose")
    setRefinePrompt("")
    setRefineError(null)
    setPrompt("")
    setError(null)
    setPlan(null)
    setSynthesis(null)
  }, [])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault()
      handleGenerate()
    }
    if (e.key === "Escape") {
      setOpen(false)
    }
  }

  const sheet = useSheetMode()
  if (disabled) return null

  // On a phone (useSheetMode alone decides) the composer is the app's sheet: its fields in one scroller, its
  // actions (Plan first and Generate, or Apply change) pinned at its foot, over the keyboard (miro-40 H1).
  // A computer keeps the card over the board's foot.
  const title = writeUp.on ? "Write this up" : mode === "refine" ? "Refine diagram" : "Generate with AI"
  const writeUpPart = (part: "body" | "actions") => (
    <React.Suspense fallback={null}>
      <WriteUp w={writeUp} show={ask.show} part={part} />
    </React.Suspense>
  )
  // A ready plan's row (Dismiss, Approve & build): in the plan's box on the card, pinned at the sheet's foot.
  const planRow = plan?.ready ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-2xs text-muted-foreground">
                      Type: {DIAGRAM_TYPES.find((t) => t.value === plan.suggested_type)?.label || "Auto"}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => setPlan(null)} className="h-7 text-xs">
                        Dismiss
                      </Button>
                      <Button size="sm" onClick={approvePlan} disabled={isStreaming || !api} className="h-7 gap-1.5 text-xs">
                        <Sparkles className="h-3.5 w-3.5" /> Approve &amp; build
                      </Button>
                    </div>
                  </div>
  ) : null
  const composeBody = (planActions: React.ReactNode) => (
    <>
          <div className="mb-2">
            <button
              type="button"
              onClick={() => setShowTypes((s) => !s)}
              className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 pointer-coarse:py-3.5 text-meta font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink"
              aria-expanded={showTypes}
            >
              <Sparkles className="size-3 text-agent" />
              {type === "auto"
                ? "Auto · AI picks the best type"
                : `Type: ${DIAGRAM_TYPES.find((t) => t.value === type)?.label ?? "Auto"}`}
              <ChevronDown className={cn("h-3 w-3 transition-transform", showTypes && "rotate-180")} />
            </button>

            {showTypes && (
              <div data-touch-group="24" className="mt-[var(--touch-gap,6px)] mb-[var(--touch-gap,0px)] flex flex-wrap gap-1.5">
                {DIAGRAM_TYPES.map((t) => {
                  const selected = type === t.value
                  return (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => setType(t.value)}
                      data-touch-target=""
                      aria-pressed={selected}
                      className={cn(
                        "inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-meta font-medium transition-colors",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
                        // The chosen kind is the agent's colour, not the
                        // brand: brand is for actions.
                        selected
                          ? "bg-agent-muted text-agent-ink"
                          : "bg-hover text-ink-2 ring-1 ring-inset ring-line hover:text-ink",
                      )}
                    >
                      <t.Icon className="h-3.5 w-3.5 shrink-0" />
                      {t.label}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Depth: Quick is one pass; Detailed runs a plan -> expand pipeline
              for a deeper, real-world diagram (slower). */}
          <div className="mb-3 flex items-center gap-2">
            <div className="inline-flex rounded-lg bg-hover p-0.5" role="group" aria-label="Depth">
            {([
              { v: false, label: "Quick" },
              { v: true, label: "Detailed" },
            ] as const).map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setDetailed(opt.v)}
                data-touch-target=""
                aria-pressed={detailed === opt.v}
                className={cn(
                  "h-6 rounded-md px-2.5 text-meta font-medium transition-colors",
                  detailed === opt.v ? "bg-raised text-ink shadow-sel" : "text-ink-2 hover:text-ink",
                )}
              >
                {opt.label}
              </button>
            ))}
            </div>
            <span className="text-meta text-ink-3">
              {detailed ? "Plans, then expands for depth" : "Fast single pass"}
            </span>
          </div>

          {/* What the board's own words go to the AI from: the selection, its
              frame or the whole board (Cluster, Ask about this, What's missing). */}
          <ScopeChips
            scope={scope}
            action={
              <Button size="sm" variant="outline" onClick={writeUp.start} disabled={!api || isStreaming} data-touch-target="" data-board-writeup-open="" className="h-7 gap-1.5 text-xs">
                <FileText className="h-3.5 w-3.5" />
                Write this up
              </Button>
            }
          />

          {/* Cluster existing notes: acts on the canvas, not the prompt. Turns a
              divergent brainstorm into themes + a synthesis mind map. */}
          <div className="mb-3 flex items-center gap-2 rounded-lg bg-sunken px-2.5 py-1.5">
            <Network className="size-3.5 shrink-0 text-agent" />
            <span className="min-w-0 flex-1 truncate text-meta text-ink-2">
              Notes on the board already? Group them into themes.
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={handleCluster}
              disabled={clustering || isStreaming || isSubmitting || !api}
              className="h-7 shrink-0 gap-1.5 text-xs"
              title="Cluster and summarise the notes already on this board"
            >
              {clustering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {clustering ? "Clustering…" : "Cluster"}
            </Button>
          </div>

          {synthesis && (
            <div data-board-ai-themes="" className="mb-2 relative rounded-lg bg-agent-muted/50 p-2.5 pl-3.5 before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:rounded-l-lg before:bg-agent before:content-['']">
              <div className="mb-1.5 flex items-center gap-1.5 text-meta font-medium text-agent-ink">
                <Network className="h-3.5 w-3.5" />
                {plural(synthesis.clusters.length, "theme")}
              </div>
              <ScopeRead kind={synthesis.from} read={synthesis.read} />
              {synthesis.synthesis && (
                <p className="mb-1.5 text-xs leading-relaxed text-foreground/80">{synthesis.synthesis}</p>
              )}
              <ul className="ml-4 list-disc space-y-0.5 text-xs text-foreground/80">
                {synthesis.clusters.map((c, i) => (
                  <li key={i}>
                    <span className="font-medium">{c.theme}</span>
                    {c.summary ? <span className="text-muted-foreground"> — {c.summary}</span> : null}
                  </li>
                ))}
              </ul>
              {/* Refine diagram over Draft tasks: one touch group, so under a finger the two stand a reach apart. */}
              <div data-touch-group="" className="mt-1.5 flex flex-col gap-2 empty:hidden">
                {synthesis.mapped && (
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 text-2xs text-muted-foreground">A summary mind map was added to the board.</p>
                    <Button size="sm" variant="outline" onClick={() => setMode("refine")} className="h-7 shrink-0 gap-1.5 text-xs">
                      <Sparkles className="h-3.5 w-3.5" /> Refine diagram
                    </Button>
                  </div>
                )}
                {draftTasks && synthesis.clusters.length > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 text-2xs text-muted-foreground">Turn the themes into tasks, each with an owner and a date.</span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleDraftTasks}
                      disabled={!api}
                      data-touch-target=""
                      className="h-7 shrink-0 gap-1.5 text-xs"
                    >
                      <CheckSquare className="h-3.5 w-3.5" />
                      Draft tasks
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}

          <AskBody board={ask} sheet={sheet} disabled={!api || isStreaming} close={() => setOpen(false)} />

          <Textarea
            ref={textareaRef}
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value)
              if (error) setError(null)
              if (plan) setPlan(null)
            }}
            data-escape-own=""
            onKeyDown={handleKeyDown}
            placeholder={PROMPT_PLACEHOLDERS[type] || "Describe what you want to draw…"}
            className="min-h-[72px] resize-none text-body"
            maxLength={2000}
            disabled={isStreaming}
          />

          {error && (
            <p className="mt-1.5 text-xs text-danger-ink" role="alert">
              {error}
            </p>
          )}

          {/* Sidekick plan card: clarifying questions to refine the goal, or an
              ordered build plan to approve. Building happens only on approval. */}
          {plan && (
            <div className="mt-2 relative rounded-lg bg-agent-muted/50 p-2.5 pl-3.5 before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:rounded-l-lg before:bg-agent before:content-['']">
              {plan.ready ? (
                <>
                  <div className="mb-1.5 flex items-center gap-1.5 text-meta font-medium text-agent-ink">
                    <Milestone className="h-3.5 w-3.5" />
                    Here&apos;s my plan{plan.title ? `: ${plan.title}` : ""}
                  </div>
                  <ol className="mb-2 ml-4 list-decimal space-y-0.5 text-xs text-foreground/80">
                    {plan.steps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                  {planActions}
                </>
              ) : (
                <>
                  <div className="mb-1.5 flex items-center gap-1.5 text-2xs font-medium text-warning-ink">
                    <Sparkles className="h-3.5 w-3.5" />
                    A few details first
                  </div>
                  <ul className="mb-1 ml-4 list-disc space-y-0.5 text-xs text-foreground/80">
                    {plan.questions.map((q, i) => (
                      <li key={i}>{q}</li>
                    ))}
                  </ul>
                  <p className="text-2xs text-muted-foreground">
                    Add these to your description above, then Plan or Generate again.
                  </p>
                </>
              )}
            </div>
          )}

    </>
  )
  const composeActions = (
          <div className={cn("flex items-center justify-between gap-2", !sheet && "mt-2")}>
            <div className="flex min-w-0 items-center gap-1.5">
              <AiModelPicker client={hands.models} />
              <span className="hidden truncate text-2xs text-muted-foreground sm:inline">
                {isStreaming
                  ? `${STAGE_LABELS[stage || ""] || "Working"}…`
                  : api
                    ? detailed
                      ? "Detailed takes longer"
                      : "Cmd/Ctrl + Enter"
                    : "Connecting…"}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                size="sm"
                variant="outline"
                onClick={handlePlan}
                disabled={planLoading || isStreaming || !api}
                className="gap-1.5"
                title="Ask the Sidekick to clarify or plan before building"
              >
                {planLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Milestone className="h-3.5 w-3.5" />}
                Plan first
              </Button>
              <Button size="sm" onClick={() => handleGenerate()} disabled={isStreaming || !api} className="gap-1.5">
                {isStreaming ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {STAGE_LABELS[stage || ""] || "Generating"}
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    Generate
                  </>
                )}
              </Button>
            </div>
          </div>
  )
  const refineBody = (
    <>
              <p className="text-2xs text-muted-foreground">
                Tell AI how to change the diagram, or go deeper. Each change updates it in place.
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={handleDeepen}
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-background/50 px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-border hover:text-foreground disabled:opacity-50"
                >
                  <Network className="h-3.5 w-3.5" /> Go deeper
                </button>
              </div>
              <Textarea
                ref={textareaRef}
                value={refinePrompt}
                onChange={(e) => {
                  setRefinePrompt(e.target.value)
                  if (refineError) setRefineError(null)
                }}
                data-escape-own=""
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault()
                    handleRefine()
                  }
                  if (e.key === "Escape") setOpen(false)
                }}
                placeholder="e.g. add a payment-failed branch, or rename the first step"
                className="min-h-[64px] resize-none text-sm"
                maxLength={2000}
                disabled={isSubmitting}
              />
              {refineError && (
                <p className="text-xs text-danger-ink" role="alert">
                  {refineError}
                </p>
              )}
    </>
  )
  const refineActions = (
              <div className="flex items-center justify-between gap-2">
                <Button variant="ghost" size="sm" onClick={startNewDiagram} disabled={isSubmitting} className="gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" /> New diagram
                </Button>
                <Button size="sm" onClick={handleRefine} disabled={!api} busy={isSubmitting} className="shrink-0 gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" />
                  {isSubmitting ? "Applying" : "Apply change"}
                </Button>
              </div>
  )

  return (
    <>
      <div className="pointer-events-none absolute bottom-[124px] left-1/2 top-[4.5rem] z-30 flex -translate-x-1/2 flex-col items-center justify-end max-sm:bottom-[11.5rem]">
        {open ? (
        sheet ? (
          <Drawer open onOpenChange={(o) => !o && setOpen(false)} detent="medium">
            <DrawerContent
              data-board-ai=""
              header={<DrawerTitle asChild><p className="text-heading text-ink">{title}</p></DrawerTitle>}
              footer={writeUp.on ? writeUpPart("actions") : mode === "compose" ? (ask.drafts.length ? <DraftsActions board={ask} /> : (planRow ?? composeActions)) : refineActions}
            >
              <div className={cn("px-4 pb-2", mode === "refine" && "space-y-2")}>{writeUp.on ? writeUpPart("body") : mode === "compose" ? composeBody(null) : refineBody}</div>
            </DrawerContent>
          </Drawer>
        ) : (
        <div data-board-ai="" className="content-float float-below pointer-events-auto flex max-h-full w-[min(92vw,32.5rem)] flex-col rounded-[16px] bg-pop p-4 text-ink shadow-e3">
          {/* V-1526: the header and Close stay put under the board's top bar; the rest scrolls. */}
          <div className="mb-2 flex shrink-0 items-center justify-between">
            <div className="flex items-center gap-1.5 text-heading text-ink">
              <Sparkles className="size-4 text-agent" />
              <span>{title}</span>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              onClick={() => setOpen(false)}
              aria-label="Close"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>

          <div data-board-ai-body="" className="-mx-1 min-h-0 overflow-y-auto overscroll-contain px-1">
          {/* AI decides the diagram type by default; the picker is optional and
              collapsed so the common path is just "describe it and generate". */}
          {writeUp.on && (
            <>
              {writeUpPart("body")}
              {writeUpPart("actions")}
            </>
          )}
          {!writeUp.on && mode === "compose" && (
            <>
              {composeBody(planRow)}
              {composeActions}
            </>
          )}

          {!writeUp.on && mode === "refine" && (
            <div className="space-y-2">
              {refineBody}
              {refineActions}
            </div>
          )}
          </div>
        </div>
        )
      ) : controlled ? null : (
        <Button
          onClick={() => setOpen(true)}
          className="pointer-events-auto gap-1.5 rounded-full shadow-e3"
          size="sm"
        >
          <Sparkles className="h-4 w-4" />
          Ask AI
        </Button>
      )}
      </div>

      <BoardUIStudio
        boardId={boardId}
        hands={hands}
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        initialPrompt={studioPrompt}
        initialDevice={studioDevice}
      />
    </>
  )
}

export default BoardAIPanel
