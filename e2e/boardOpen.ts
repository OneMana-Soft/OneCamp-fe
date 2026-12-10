import { expect, test, type Page } from "@playwright/test"
// The app's server side, faked: fixtures for the API, and one in-memory
// collaboration server. Nothing leaves the machine.
import { USERS, collabFor, fakeApp } from "../scripts/fluidity/fakeApp.mjs"
import { boardDoc, boardDocName, boardFixtures, note, ordered, shape } from "../scripts/fluidity/fakeBoard.mjs"
import type { Box } from "./boxes"

/** The board Sam, an editor, opens in the phone and touch-target specs. */
export const BOARD = "b0a4d000-0000-4000-8000-0000000000f2"
const NAME = boardDocName(BOARD)

/** Two notes and a box, the board the phone specs draw on. */
export const NOTES_AND_BOX = () =>
  ordered([...note("venue", 40, 140, "Book the venue"), ...note("recap", 200, 140, "Send the recap"), shape("box", "rectangle", 60, 420, 160, 100)])

export type OpenBoard = {
  theme?: "light" | "dark"
  /** A round of dot voting under way (three votes each, started by Lee). */
  voting?: boolean
  /** What the board holds; [] is an empty board, which offers "Start with a template". */
  elements?: unknown[]
  /** Comment threads on the board, by id (the collaboration doc's "comments" map). */
  comments?: Record<string, unknown>[]
  /** AI switched on with a model to choose, as the demo's server answers (the AI panel's "AI model" select is drawn). */
  ai?: boolean
  /** Sam's level: an editor of his own board by default, or one who may only comment on Ann's (no Ask AI, no tools). */
  level?: "edit" | "comment"
  /** Boards made from this one (a version restored into a copy), served beside it with its drawing and levels, by the names the server gives them. */
  copies?: { uuid: string; title: string }[]
}

/** An element as the collaboration server holds it. */
export type SyncedElement = { id: string; type: string; isDeleted?: boolean; text?: string; x?: number; y?: number; width?: number; height?: number }

/** The camera the board keeps for itself (lib/board/camera.ts writes it 400 ms after the view settles); openBoard starts it at the origin. */
export const cameraOf = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null") as { scrollX: number; scrollY: number; zoom: number } | null, `onecamp:board:viewport:${BOARD}`)

/** Where the board draws `el` now, as a box on the page: its scene box through the kept camera, from the canvas's corner (openBoard's box). */
export async function drawnBox(page: Page, canvas: Box, el: SyncedElement): Promise<Box | null> {
  const camera = await cameraOf(page)
  if (!camera) return null
  const { x = 0, y = 0, width = 0, height = 0 } = el
  return { x: canvas.x + (x + camera.scrollX) * camera.zoom, y: canvas.y + (y + camera.scrollY) * camera.zoom, width: width * camera.zoom, height: height * camera.zoom }
}
/** The client config with AI on, and GET /ai/models as the server sends it: one model an admin authorised, none picked. */
export const AI_FIXTURES: [RegExp, unknown][] = [
  [/\/config\/client$/, { msg: "ok", data: { features: { ai: true } } }],
  [/\/ai\/models$/, { msg: "ok", data: { models: [{ id: "m-qwen", model: "qwen3:4b-instruct", label: "qwen3 4B", provider_label: "Ollama", provider_kind: "ollama" }], selected_model_id: "" } }],
]

/**
 * Sam, an editor (or a commenter: level), opens the board, its camera at the origin, with three saved versions and no viewers yet. Resolves
 * to the canvas's box once the board has synced and its chrome is drawn, with `synced`: every element the collaboration server holds
 * now, a deleted one too (what reached everyone else).
 */
export async function openBoard(page: Page, { theme = "light", voting = false, elements = NOTES_AND_BOX(), comments = [], ai = false, level = "edit", copies = [] }: OpenBoard = {}): Promise<Box & { synced: () => SyncedElement[] }> {
  await page.emulateMedia({ colorScheme: theme })
  const LEVELS = { sam: level }
  const board = { uuid: BOARD, title: "Phone bar", levels: LEVELS, update: boardDoc(elements) }
  const made = copies.map((c) => ({ ...c, levels: LEVELS, update: board.update }))
  const collab = collabFor([{ id: NAME, update: board.update, levels: LEVELS }, ...made.map((c) => ({ id: boardDocName(c.uuid), update: c.update, levels: LEVELS }))])
  if (voting) collab.doc(NAME).getMap("facilitation").set("voting", { id: "r1", perPerson: 3, byId: "lee", byName: "Lee" })
  for (const c of comments) collab.doc(NAME).getMap("comments").set(String(c.id), c)
  await page.context().addInitScript((key: string) => {
    try {
      localStorage.setItem("oc_keys_tip_seen", "1")
      localStorage.setItem("onecamp:demo-lead-dismissed", "1")
      localStorage.setItem(key, JSON.stringify({ scrollX: 0, scrollY: 0, zoom: 1 }))
    } catch {
      /* the notes are then elsewhere, and the taps say so */
    }
  }, `onecamp:board:viewport:${BOARD}`)
  const snapshot = (id: string, minutes: number) => ({ id, element_count: 3, state_bytes: 900, reason: "interval", created_at: new Date(Date.now() - minutes * 60_000).toISOString() })
  await fakeApp(page.context(), {
    app: String(test.info().project.use.baseURL),
    user: USERS.sam,
    docs: [],
    collab,
    fixtures: [[/\/board\/getBoardSnapshots/, { msg: "ok", data: [snapshot("s1", 5), snapshot("s2", 90), snapshot("s3", 600)] }], [/\/board\/getViewers/, { msg: "ok", data: [], count: 0 }], ...boardFixtures([board, ...made], USERS.sam, level === "edit" ? USERS.sam : USERS.ann), ...(ai ? AI_FIXTURES : [])],
  })
  await page.goto(`/app/board/${BOARD}`)
  await expect(page.locator('[data-board-canvas][data-board-synced="true"]')).toBeAttached({ timeout: 30_000 })
  await expect(page.locator("[data-board-phone-actions], [data-board-chrome]").first()).toBeVisible()
  const canvas = await page.locator(".excalidraw").first().boundingBox()
  if (!canvas) throw new Error("the canvas isn't on the page")
  return Object.assign(canvas, { synced: () => [...(collab.doc(NAME).getMap("elements").values() as Iterable<SyncedElement>)] })
}
