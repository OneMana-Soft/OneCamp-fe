import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { boardScene, type TestElement } from "@/lib/testing/boardScene"
import { installPointerEvent } from "@/lib/testing/pointerEvent"
import { pageGroups } from "@/lib/shortcuts/pageGroups"
import { CLUSTER_ROOM } from "@/lib/board/bottomRow"
import BoardCamera, { CAMERA_KEYS, type CameraApi } from "./boardCamera"

// Fit board, Fit selection and Back to where you were (miro-01 items 2 and 3): three keys at the start (the end until
// MAIN's Option A, 3 Dec) of Excalidraw's
// zoom cluster on a computer, Shift+1 and Shift+2 while the board has the key and nobody is typing, the two keys on
// the ? sheet, and a share link's guest's "Board view" menu on a phone, where Excalidraw draws no cluster. What a
// fit and Back do to the camera is lib/board/cameraJump's (cameraJump.test.ts); here, that the board's screen asks.

installPointerEvent()

const el = (id: string, x: number, y: number): TestElement => ({ id, type: "rectangle", x, y, width: 100, height: 80 }) as TestElement

/** A board's Excalidraw as the keys look for it: the canvas, and on a computer its zoom and undo cluster. On a member's
 *  page, or in a share link's guest's board (a guest's page, its embed, a doc's whiteboard embed: `screen`). */
function excalidraw({ phone = false, chrome = false, screen = "data-board-page" } = {}) {
  const host = document.createElement("div")
  host.setAttribute(screen, "")
  const cluster = phone ? "" : '<div class="layer-ui__wrapper__footer-left"><div class="Stack"><section><button type="button">Zoom in</button></section></div></div>'
  const react = chrome ? '<div data-board-chrome="" aria-label="React"><button type="button">React</button></div>' : ""
  host.innerHTML = `<div class="excalidraw${phone ? " excalidraw--mobile" : ""}" tabindex="0"><canvas></canvas>${cluster}</div>${react}`
  document.body.append(host)
  return host
}

/** A board with `els` on it; its scrollToContent moves the camera to `to`, as Excalidraw's fit would. `view`: in
 *  Excalidraw's view mode, as a board that can only be viewed runs (a share link's guest, a doc's embed, a viewer). */
function board(els: TestElement[], to = { scrollX: -400, scrollY: -300, zoom: { value: 0.5 } }, view = false) {
  const scene = boardScene(els, view ? { viewModeEnabled: true } : {})
  const api = scene.api as unknown as CameraApi & { scrollToContent: ReturnType<typeof vi.fn> }
  api.scrollToContent = vi.fn(() => (scene.api as unknown as { updateScene(s: unknown): void }).updateScene({ appState: to }))
  return { scene, api }
}

function mount(els: TestElement[], opts: { phone?: boolean; chrome?: boolean; guest?: boolean; view?: boolean; screen?: string } = {}) {
  const host = excalidraw(opts)
  const b = board(els, undefined, opts.view)
  const view = render(<BoardCamera api={b.api} host={host} guest={opts.guest} />)
  return { ...b, host, view, canvas: host.querySelector(".excalidraw") as HTMLElement }
}

const shift = (target: Element, digit: 1 | 2, more: KeyboardEventInit = {}) => fireEvent.keyDown(target, { key: digit === 1 ? "!" : "@", code: `Digit${digit}`, shiftKey: true, ...more })
const fitted = (api: { scrollToContent: ReturnType<typeof vi.fn> }) => api.scrollToContent.mock.calls.map((c) => (c[0] as { id: string }[]).map((e) => e.id))
/** The lucide glyph a key or a row draws (its svg's lucide-<name> class). */
const glyph = (e: Element) => [...(e.querySelector("svg")?.classList ?? [])].find((c) => c.startsWith("lucide-"))

afterEach(() => {
  cleanup()
  document.body.innerHTML = ""
})

describe("the camera keys in the zoom cluster", () => {
  it("shows Fit board and Fit selection, each naming its key, and Back only after a jump", async () => {
    const { api } = mount([el("a", 0, 0), el("b", 900, 700)])
    const fit = await screen.findByRole("button", { name: "Fit board" })
    expect(fit.closest(".layer-ui__wrapper__footer-left"), "in Excalidraw's zoom cluster").not.toBeNull()
    // First in it, before Excalidraw's own keys, with Back's room unseen until Back comes there: its coming moves
    // nothing else in the cluster (miro-01 condition 1).
    const section = fit.closest("section")!
    expect(section.firstElementChild!.contains(fit), "at the cluster's start").toBe(true)
    expect(section.querySelector(`[${CLUSTER_ROOM}]`), "Back's room, before Back comes").not.toBeNull()
    expect(fit).toHaveAttribute("aria-keyshortcuts", "Shift+1")
    expect(screen.getByRole("button", { name: "Fit selection" })).toHaveAttribute("aria-keyshortcuts", "Shift+2")
    expect(screen.queryByRole("button", { name: "Back to where you were" }), "nowhere to go back to yet").toBeNull()

    fireEvent.click(fit)
    expect(fitted(api)).toEqual([["a", "b"]])
    expect(api.scrollToContent.mock.calls[0][1]).toMatchObject({ fitToContent: true, animate: false })
    expect(api.getAppState()).toMatchObject({ scrollX: -400, zoom: { value: 0.5 } })

    const backKey = await screen.findByRole("button", { name: "Back to where you were" })
    expect(section.querySelector(`[${CLUSTER_ROOM}]`), "Back stands in its room").toBeNull()
    expect(section.firstElementChild!.firstElementChild, "at the cluster's start").toBe(backKey)
    fireEvent.click(backKey)
    expect(api.getAppState(), "Back puts the camera where it was before the fit").toMatchObject({ scrollX: 0, scrollY: 0, zoom: { value: 1 } })
    expect(screen.queryByRole("button", { name: "Back to where you were" }), "and has nowhere left to go").toBeNull()
  })

  it("draws Fit board and Fit selection as two glyphs: the whole view's corners, and a dashed selection with a pointer", async () => {
    mount([el("a", 0, 0)])
    const fit = await screen.findByRole("button", { name: "Fit board" })
    expect(glyph(fit)).toBe("lucide-maximize")
    expect(glyph(screen.getByRole("button", { name: "Fit selection" }))).toBe("lucide-square-dashed-mouse-pointer")
  })

  it("leaves Fit selection out where the board can only be viewed (view mode selects nothing), and Shift+2 fits the board", async () => {
    const { api, scene, canvas } = mount([el("a", 0, 0), el("b", 900, 700)], { view: true })
    expect(await screen.findByRole("button", { name: "Fit board" })).toBeEnabled()
    expect(screen.queryByRole("button", { name: "Fit selection" }), "never a key that can't be pressed").toBeNull()
    shift(canvas, 2)
    expect(fitted(api)).toEqual([["a", "b"]])
    // A guest who may draw turns drawing on (Excalidraw leaves view mode): there is a selection to fit again.
    act(() => void (scene.api as unknown as { updateScene(s: unknown): void }).updateScene({ appState: { viewModeEnabled: false } }))
    expect(screen.getByRole("button", { name: "Fit selection" })).toBeDisabled()
  })

  it("turns Fit board off on an empty board and Fit selection off with nothing selected", async () => {
    const { scene } = mount([])
    expect(await screen.findByRole("button", { name: "Fit board" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Fit selection" })).toBeDisabled()

    act(() => void (scene.api as unknown as { updateScene(s: unknown): void }).updateScene({ elements: [el("a", 0, 0)] }))
    expect(screen.getByRole("button", { name: "Fit board" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Fit selection" }), "drawn, but nothing selected").toBeDisabled()

    act(() => scene.select(["a"]))
    expect(screen.getByRole("button", { name: "Fit selection" })).toBeEnabled()
  })
})

describe("Shift+1 and Shift+2", () => {
  it("fit the board and the selection while the board has the key", async () => {
    const { api, scene, canvas } = mount([el("a", 0, 0), el("b", 900, 700)])
    await screen.findByRole("button", { name: "Fit board" })
    const first = shift(canvas, 1)
    expect(first, "taken from Excalidraw's own Shift+1").toBe(false)
    act(() => scene.select(["b"]))
    shift(canvas, 2)
    expect(fitted(api)).toEqual([["a", "b"], ["b"]])
  })

  it("fit the whole board on Shift+2 with nothing selected, as Excalidraw's own", async () => {
    const { api, canvas } = mount([el("a", 0, 0)])
    await screen.findByRole("button", { name: "Fit board" })
    shift(canvas, 2)
    expect(fitted(api)).toEqual([["a"]])
  })

  it("never fire while someone types: a field, the board's text editor, a dialog, or with another modifier", async () => {
    const { api, host, canvas } = mount([el("a", 0, 0)])
    await screen.findByRole("button", { name: "Fit board" })
    const field = document.createElement("input")
    const editor = document.createElement("textarea")
    editor.className = "excalidraw-wysiwyg"
    const dialog = document.createElement("div")
    dialog.setAttribute("role", "dialog")
    dialog.innerHTML = "<button type='button'>OK</button>"
    canvas.append(editor)
    host.append(field, dialog)
    for (const target of [field, editor, dialog.querySelector("button")!]) {
      expect(shift(target, 1), "left to the field").toBe(true)
      shift(target, 2)
    }
    shift(canvas, 1, { ctrlKey: true })
    shift(canvas, 1, { altKey: true })
    shift(canvas, 1, { metaKey: true })
    expect(api.scrollToContent).not.toHaveBeenCalled()
  })

  it("leave the rest of the app alone: a key outside the board", async () => {
    const { api } = mount([el("a", 0, 0)])
    await screen.findByRole("button", { name: "Fit board" })
    const outside = document.createElement("button")
    document.body.append(outside)
    expect(shift(outside, 1)).toBe(true)
    expect(api.scrollToContent).not.toHaveBeenCalled()
  })
})

describe("the ? sheet", () => {
  it("lists Shift+1 and Shift+2 under Whiteboard while a board is open", async () => {
    const { view } = mount([el("a", 0, 0)])
    await screen.findByRole("button", { name: "Fit board" })
    const group = pageGroups().find((g) => g.title === "Whiteboard")
    expect(group?.rows).toEqual(CAMERA_KEYS.rows)
    expect(group?.rows).toEqual([
      { keys: "Shift + 1", does: "Fit the whole board" },
      { keys: "Shift + 2", does: "Fit what's selected" },
    ])
    view.unmount()
    expect(pageGroups().some((g) => g.title === "Whiteboard"), "gone with the board").toBe(false)
  })
})

describe("on a phone", () => {
  const open = (trigger: HTMLElement) => fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" })

  it("a share link's guest has Board view in their phone chrome, with Fit board and Back as rows (a guest views: nothing to select)", async () => {
    const { api, host } = mount([el("a", 0, 0), el("b", 900, 700)], { phone: true, chrome: true, guest: true, view: true })
    const trigger = await screen.findByRole("button", { name: "Board view" })
    expect(within(host.querySelector("[data-board-chrome]") as HTMLElement).getByRole("button", { name: "Board view" })).toBe(trigger)
    open(trigger)
    const rows = await screen.findAllByRole("menuitem")
    expect(rows.map((r) => r.textContent)).toEqual(["Fit board", "Back to where you were"])
    expect(screen.getByRole("menuitem", { name: "Back to where you were" })).toHaveAttribute("aria-disabled", "true")
    fireEvent.click(screen.getByRole("menuitem", { name: "Fit board" }))
    expect(fitted(api)).toEqual([["a", "b"]])

    open(await screen.findByRole("button", { name: "Board view" }))
    const back = await screen.findByRole("menuitem", { name: "Back to where you were" })
    expect(back).not.toHaveAttribute("aria-disabled")
    fireEvent.click(back)
    expect(api.getAppState()).toMatchObject({ scrollX: 0, scrollY: 0, zoom: { value: 1 } })
  })

  it("a phone that can select has Fit selection as a row, in its own glyph", async () => {
    mount([el("a", 0, 0)], { phone: true, chrome: true, guest: true })
    open(await screen.findByRole("button", { name: "Board view" }))
    const rows = await screen.findAllByRole("menuitem")
    expect(rows.map((r) => r.textContent)).toEqual(["Fit board", "Fit selection", "Back to where you were"])
    expect(screen.getByRole("menuitem", { name: "Fit selection" })).toHaveAttribute("aria-disabled", "true")
    expect(rows.map(glyph)).toEqual(["lucide-maximize", "lucide-square-dashed-mouse-pointer", "lucide-arrow-left"])
  })

  it("a guest without the chrome gets a corner cluster of its own; a member's phone has them in Board options", async () => {
    mount([el("a", 0, 0)], { phone: true, guest: true })
    expect(await screen.findByRole("button", { name: "Board view" })).toBeInTheDocument()
    cleanup()
    document.body.innerHTML = ""
    mount([el("a", 0, 0)], { phone: true })
    await act(async () => {})
    expect(screen.queryByRole("button", { name: "Board view" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Fit board" })).toBeNull()
  })
})

describe("in a doc with two whiteboard embeds", () => {
  // Each embed is a share link's board of its own (components/guest/GuestBoardViewer, [data-guest-board]): a fit keeps
  // clear of the bars of the board its camera belongs to, never of the page's first board (CODE-REVIEWER-833, N2).
  /** `el` laid out at `top` on the page, `height` tall and 800 wide (jsdom lays nothing out). */
  const at = (e: Element, top: number, height: number) =>
    Object.defineProperty(e, "getBoundingClientRect", { value: () => ({ top, bottom: top + height, left: 0, right: 800, width: 800, height, x: 0, y: top }) })
  /** An embed at `top` whose own bar over its canvas's top is `bar` px tall. */
  function embed(top: number, bar: number, opts: { phone?: boolean; chrome?: boolean } = {}) {
    const host = excalidraw({ ...opts, screen: "data-guest-board" })
    const row = document.createElement("div")
    row.setAttribute("data-board-top", "")
    host.prepend(row)
    at(host.querySelector(".excalidraw")!, top, 400)
    at(row, top, bar)
    const b = board([el("a", 0, 0), el("b", 900, 700)], undefined, true)
    render(<BoardCamera api={b.api} host={host} guest />)
    return { ...b, host }
  }
  const offsets = (api: { scrollToContent: ReturnType<typeof vi.fn> }) => (api.scrollToContent.mock.calls[0][1] as { canvasOffsets?: unknown }).canvasOffsets

  it("each embed's Fit board measures its own board", async () => {
    const first = embed(0, 120)
    const second = embed(1000, 48)
    fireEvent.click(await within(second.host).findByRole("button", { name: "Fit board" }))
    expect(offsets(second.api), "the second embed's bar, 48 px, and the 16 px margin").toEqual({ top: 64, right: 16, bottom: 16, left: 16 })
    fireEvent.click(within(first.host).getByRole("button", { name: "Fit board" }))
    expect(offsets(first.api)).toEqual({ top: 136, right: 16, bottom: 16, left: 16 })
  })

  it("on a phone, each embed's Board view fits in its own board too", async () => {
    embed(0, 120, { phone: true, chrome: true })
    const second = embed(1000, 48, { phone: true, chrome: true })
    const open = (trigger: HTMLElement) => fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" })
    open(await within(second.host.querySelector("[data-board-chrome]") as HTMLElement).findByRole("button", { name: "Board view" }))
    fireEvent.click(await screen.findByRole("menuitem", { name: "Fit board" }))
    expect(offsets(second.api)).toEqual({ top: 64, right: 16, bottom: 16, left: 16 })
  })
})
