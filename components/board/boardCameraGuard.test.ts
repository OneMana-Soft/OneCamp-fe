import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"
import { walk } from "../../scripts/fluidity/reach.mjs"

// Every move of a board's camera goes through lib/board/cameraJump (miro-01
// items 2 and 3): a jump (a map press, Find, Frames, Fit board, a follow's
// start...) remembers where the camera was, so "Back to where you were" can
// return there, and a move that isn't one (the camera put back as a board
// opens, a follow's next frame) says so by its name. A camera written
// anywhere else would be a jump Back never hears of. Walked as
// boardUndoGuard.test.ts walks the scene's writes.

const ROOT = join(__dirname, "..", "..")
const DIRS = ["app", "components", "hooks", "lib"]
const SHARED = "lib/board/cameraJump.ts"

/** Files that may call updateScene with an appState the scan can't read, each with why it isn't the camera. */
const ALLOW: Record<string, string> = {
  "components/board/drawingWatch.tsx": "the pen's and the highlighter's stroke (HIGHLIGHT, pen): the tool in hand, not the camera",
}

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) sources(p, out)
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

/** The text inside each `word(…)` call, parentheses balanced, with its line. */
function calls(src: string, word: string): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = []
  let at = src.indexOf(word)
  while (at >= 0) {
    let depth = 0
    let i = at + word.length - 1
    for (; i < src.length; i++) {
      if (src[i] === "(") depth++
      else if (src[i] === ")" && --depth === 0) break
    }
    out.push({ line: src.slice(0, at).split("\n").length, text: src.slice(at, i + 1).replace(/\s+/g, " ") })
    at = src.indexOf(word, i)
  }
  return out
}

/** Whether an updateScene call may move the camera: its appState names the camera, or is something the scan can't read. */
export function movesCamera(call: string): boolean {
  const m = call.match(/\bappState\s*:\s*(.)/)
  if (!m) return false
  if (m[1] !== "{") return true
  const state = call.slice(call.indexOf("appState") + "appState".length)
  return /\bscroll[XY]\b|\bzoom\b|\.\.\./.test(state)
}

describe("a board's camera", () => {
  it("moves only through lib/board/cameraJump", () => {
    const outside: string[] = []
    const allowedSeen = new Set<string>()
    for (const dir of DIRS) {
      for (const file of sources(join(ROOT, dir))) {
        const rel = relative(ROOT, file)
        if (rel === SHARED) continue
        const src = readFileSync(file, "utf8")
        const hits = [
          ...calls(src, ".scrollToContent(").map((c) => ({ ...c, why: "scrollToContent" })),
          ...calls(src, "updateScene(").filter((c) => movesCamera(c.text)).map((c) => ({ ...c, why: "updateScene" })),
        ]
        for (const h of hits) {
          if (ALLOW[rel] && h.why === "updateScene") allowedSeen.add(rel)
          else outside.push(`${rel}:${h.line} ${h.text.slice(0, 110)}`)
        }
      }
    }
    expect(outside).toEqual([])
    // An allowance nothing needs any more goes.
    expect([...allowedSeen].sort()).toEqual(Object.keys(ALLOW).sort())
  })

  it("is moved through the shared place by the board's jumps", () => {
    let uses = 0
    for (const dir of DIRS) {
      for (const file of sources(join(ROOT, dir))) {
        if (relative(ROOT, file) === SHARED) continue
        uses += (readFileSync(file, "utf8").match(/\b(jumpToContent|jumpToCamera|moveToContent|moveCamera|rememberCamera|returnToCamera|fitBoard|fitSelection|cameraBack)\(/g) ?? []).length
      }
    }
    // The ~20 jump sites of miro-01's list, and the moves that aren't jumps.
    expect(uses).toBeGreaterThanOrEqual(20)
    const shared = readFileSync(join(ROOT, SHARED), "utf8")
    expect(shared).toMatch(/\.scrollToContent\(/)
    expect(shared).toMatch(/updateScene\(/)
  })

  it("keeps the shared place a leaf, and the fit's geometry with the camera keys", () => {
    // cameraJump's ~20 importers sit in many chunk groups (the board page, its lazy panels, the slides, a guest's board,
    // a call's stage): every module it imports joins all of them, and Turbopack re-cuts their chunks (wZ40k, m01 kr4:
    // +93 KB gz of copies with the bars' geometry here). The fit reads that geometry (lib/board/canvasRoom) in
    // lib/board/cameraFit, which only the camera keys import.
    const imports = (rel: string) =>
      [...readFileSync(join(ROOT, rel), "utf8").matchAll(/^import\s+(?!type\b)[^"']*["']([^"']+)["']/gm)].map((m) => m[1])
    expect(imports(SHARED)).toEqual(["react", "@/lib/reducedMotion"])
    const fitUsers: string[] = []
    for (const dir of DIRS) {
      for (const file of sources(join(ROOT, dir))) {
        const rel = relative(ROOT, file)
        if (imports(rel).includes("@/lib/board/cameraFit")) fitUsers.push(rel)
      }
    }
    expect(fitUsers.sort()).toEqual(["components/board/boardCamera.tsx", "components/board/boardCameraItems.tsx"])
  })

  it("brings a guest's phone menu only where a guest's phone draws it", () => {
    // A share link's guest loads the camera keys lazily (components/guest/GuestBoardViewer). The Board view menu (a
    // Radix dropdown with the camera items) is drawn only on a guest's phone; imported with the keys, every guest visit
    // fetched it, a computer's too: about 8 KB gz of the page's +14 KB, and on the embed second copies of the dropdown's
    // scroll lock as well (m01 guest-visit cost, 5 Dec; MAIN's ruling B). It comes by import(), when it's drawn.
    const CAMERA = "components/board/boardCamera.tsx"
    const MENU = ["components/board/boardCameraItems.tsx", "components/ui/dropdown-menu.tsx"]
    const { files, packages } = walk([CAMERA])
    expect([...files.keys()].filter((f: string) => MENU.includes(f))).toEqual([])
    expect(packages.map(([spec]: string[]) => spec).filter((s: string) => s.startsWith("@radix-ui/react-dropdown-menu"))).toEqual([])
    expect([...walk([CAMERA], { dynamic: true }).files.keys()]).toEqual(expect.arrayContaining(MENU))
  })

  it("reads what moves the camera", () => {
    expect(movesCamera("updateScene({ appState: { selectedElementIds: { a: true } } })")).toBe(false)
    expect(movesCamera("updateScene({ elements: x, captureUpdate: CAPTURE.NEVER })")).toBe(false)
    expect(movesCamera("updateScene({ appState: { scrollX: 1, scrollY: 2 } })")).toBe(true)
    expect(movesCamera("updateScene({ appState: { zoom: { value: 2 } } })")).toBe(true)
    expect(movesCamera("updateScene({ appState: next })")).toBe(true)
    expect(movesCamera("updateScene({ appState: centreOn(view, at) })")).toBe(true)
    expect(movesCamera("updateScene({ appState: { ...state } })")).toBe(true)
  })
})
