import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test"
import { USERS, collabFor, fakeApp } from "../scripts/fluidity/fakeApp.mjs"
import { boardDoc, boardDocName, boardFixtures, frame, note, ordered } from "../scripts/fluidity/fakeBoard.mjs"
import { settled } from "./sheetLayout"

// Fit keys and Back to where you were (miro-01 items 2 and 3). On a computer, Fit board, Fit selection and Back sit
// in Excalidraw's zoom cluster beside the board map; Shift+1 fits the board from the canvas. Every jump of the camera
// (the map, a fit, Shift+1) remembers where it was, and Back goes there exactly; a person's own pan remembers nothing,
// so there is no Back. On a phone, with no zoom cluster, the same three are items in Board options' sheet, and a
// share link's guest on a phone has them in a Board view sheet from its own chrome at the board's bottom right.
// The board, its opening and its camera are boardMap.spec's: the camera is the one the board saves for the page.

const BOARD = "b0a4d000-0000-4000-8000-0000000000fb"
const NAME = boardDocName(BOARD)
const LEVELS = { sam: "edit", ann: "edit" }
const VIEWPORT = `onecamp:board:viewport:${BOARD}`
const COMPUTER = { viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false } satisfies BrowserContextOptions
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } satisfies BrowserContextOptions

/** A note near the origin and one a long way off, so the drawing is far wider and taller than a screen. */
const NOTES = [...note("plan", 40, 120, "Launch plan"), ...note("far", 2400, 1600, "Far corner")]
type Box = { id: string; x: number; y: number; width: number; height: number }
/** Every element on the scene as seeded: each note and its label (inside it). */
const SCENE: Box[] = NOTES.map(({ id, x, y, width, height }: Box) => ({ id, x, y, width, height }))
const PLAN = SCENE.find((b) => b.id === "plan")!
/**
 * The same two notes with the far one 3,500 board px below the plan's top: at 1280 the room a fit has (~400 to ~650 px
 * tall, with or without the sidebar and the facilitation bar) fits this between 10% and 20%, which Excalidraw's own
 * fit rounds down to 10%: drawn at 54% to 88% of the size the room has (CODE-REVIEWER-833, FIX 1).
 */
const TALL_NOTES = [...note("plan", 40, 120, "Launch plan"), ...note("far", 2400, 3440, "Far corner")]
const TALL: Box[] = TALL_NOTES.map(({ id, x, y, width, height }: Box) => ({ id, x, y, width, height }))

function farBoard(notes = NOTES) {
  const board = { uuid: BOARD, title: "Launch map", levels: LEVELS, update: boardDoc(ordered(notes)) }
  const collab = collabFor([{ id: NAME, update: board.update, levels: LEVELS }])
  return { board, collab }
}

type Camera = { scrollX: number; scrollY: number; zoom: number }
type Size = { width: number; height: number }
const HOME: Camera = { scrollX: 0, scrollY: 0, zoom: 1 }

/** Sam on the board (`notes` on it), its camera put where `camera` says before the page opens (the board restores it exactly). */
async function open(browser: Browser, camera: Camera, device: BrowserContextOptions, notes = NOTES) {
  const b = farBoard(notes)
  const context = await browser.newContext(device)
  await context.addInitScript(
    ([key, cam]) => {
      try {
        localStorage.setItem("oc_keys_tip_seen", "1")
        localStorage.setItem(key, cam)
      } catch {
        /* the camera is then the drawing's, and the test says so */
      }
    },
    [VIEWPORT, JSON.stringify(camera)] as const,
  )
  await fakeApp(context, { app: String(test.info().project.use.baseURL), user: USERS.sam, docs: [], collab: b.collab, fixtures: [...boardFixtures([b.board], USERS.sam, USERS.sam)] })
  const page = await context.newPage()
  await page.goto(`/app/board/${BOARD}`)
  await expect(page.locator('[data-board-canvas][data-board-synced="true"]')).toBeAttached({ timeout: 30_000 })
  const canvas = await page.locator(".excalidraw").first().boundingBox()
  if (!canvas) throw new Error("the canvas isn't on the page")
  return { context, page, canvas }
}

/** The camera the board keeps for this page (it saves each move, 400 ms after the camera comes to rest). */
const cameraOf = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null") as Camera | null, VIEWPORT)

/** How far `cam` is from `want`: the larger scroll gap in px, a hundredth of zoom counting as one. */
const off = (cam: Camera | null, want: Camera) =>
  cam ? Math.max(Math.abs(cam.scrollX - want.scrollX), Math.abs(cam.scrollY - want.scrollY), Math.abs(cam.zoom - want.zoom) * 100) : Infinity

/** Where `b` is drawn under `cam`, from the canvas's top left: ((x + scrollX) * zoom, (y + scrollY) * zoom), as Excalidraw draws. */
const onScreen = (b: Box, cam: Camera) => ({
  left: (b.x + cam.scrollX) * cam.zoom,
  top: (b.y + cam.scrollY) * cam.zoom,
  right: (b.x + b.width + cam.scrollX) * cam.zoom,
  bottom: (b.y + b.height + cam.scrollY) * cam.zoom,
})

/** The ids of `boxes` not wholly inside the canvas under `cam` (to half a pixel); all of them with no camera. */
const outOfView = (cam: Camera | null, canvas: Size, boxes: Box[] = SCENE) =>
  boxes
    .filter((b) => {
      if (!cam) return true
      const s = onScreen(b, cam)
      return s.left < -0.5 || s.top < -0.5 || s.right > canvas.width + 0.5 || s.bottom > canvas.height + 0.5
    })
    .map((b) => b.id)

/** Excalidraw's zoom and undo cluster, where the board map's button sits. */
const CLUSTER = ".layer-ui__wrapper__footer-left > .Stack > section"
/** One of the camera keys in the zoom cluster. */
const key = (page: Page, kind: "fit" | "fit-selection" | "back") => page.locator(`${CLUSTER} button[data-board-camera="${kind}"]`)
/** Back anywhere on the page. */
const BACK = '[data-board-camera="back"]'

/** The sheet a phone's `button` opens (Board options, a guest's Board view), tapped open and at rest. */
async function sheetMenu(page: Page, button: string) {
  await page.getByRole("button", { name: button, exact: true }).tap()
  const menu = page.getByRole("menu")
  await expect(menu).toBeVisible()
  await settled(menu)
}
const item = (page: Page, name: string) => page.getByRole("menuitem", { name, exact: true })
const ITEMS = ["Fit board", "Fit selection", "Back to where you were"]
/** A share link's guest only views the board (Excalidraw's view mode selects nothing): no Fit selection for them. */
const GUEST_ITEMS = ["Fit board", "Back to where you were"]

/** Room a fit keeps round what it shows, inside the room the board's parts leave (lib/board/cameraFit's FIT_MARGIN). */
const FIT_MARGIN = 16
/** The room the board's parts leave on the canvas, as a fit measures it: insets under the top row and over the highest
 *  of the tool row, the facilitation bar and the zoom cluster at its foot, measured here from the page. */
const partsRoom = (page: Page) =>
  page.evaluate((parts) => {
    const c = document.querySelector(".excalidraw")!.getBoundingClientRect()
    const insets = { top: 0, bottom: 0 }
    for (const r of Array.from(document.querySelectorAll(parts), (part) => part.getBoundingClientRect())) {
      if (r.width === 0 || r.height === 0) continue
      if (r.top + r.height / 2 < c.top + c.height / 2) insets.top = Math.max(insets.top, r.bottom - c.top)
      else insets.bottom = Math.max(insets.bottom, c.bottom - r.top)
    }
    return insets
  }, `[data-board-top], [data-facilitation], .App-toolbar, ${CLUSTER}`)

test.describe.configure({ timeout: 120_000 })

test.describe("at 1280 with a mouse", () => {
  test.use(COMPUTER)

  test("a press on the board map moves the camera, and Back puts it exactly where it was", async ({ browser }) => {
    const { context, page } = await open(browser, HOME, COMPUTER)
    await expect(key(page, "fit")).toBeVisible()
    await expect(page.locator(BACK)).toHaveCount(0)
    await page.getByRole("button", { name: "Board map", exact: true }).click()
    const map = page.getByRole("application", { name: "Board map: press or drag to go there, or use the arrow keys" })
    await expect(map).toBeVisible()
    // A press at the map's far corner: the far note's part of the board comes to the middle.
    const box = (await map.boundingBox())!
    await page.mouse.click(box.x + box.width - 8, box.y + box.height - 8)
    await expect.poll(async () => (await cameraOf(page))?.scrollX ?? 0, { timeout: 10_000 }).toBeLessThan(-1500)
    const back = key(page, "back")
    await expect(back).toBeVisible()
    await expect(back).toHaveAccessibleName("Back to where you were")
    await back.click()
    await expect.poll(async () => off(await cameraOf(page), HOME), { timeout: 10_000, message: "Back puts the camera where the map press found it" }).toBeLessThanOrEqual(1)
    await expect(page.locator(BACK)).toHaveCount(0)
    await context.close()
  })

  test("Fit board brings every element on the board into view, at 100% or less, as big as the room lets it be", async ({ browser }) => {
    // A long way off the drawing: nothing of it on the screen.
    const { context, page, canvas } = await open(browser, { scrollX: -6000, scrollY: -4000, zoom: 1 }, COMPUTER, TALL_NOTES)
    expect(outOfView(await cameraOf(page), canvas, TALL)).toEqual(TALL.map((b) => b.id))
    const fit = key(page, "fit")
    await expect(fit).toHaveAccessibleName("Fit board")
    await expect(fit).toHaveAttribute("title", /Shift\+1/)
    const room = await partsRoom(page)
    await fit.click()
    await expect.poll(async () => outOfView(await cameraOf(page), canvas, TALL), { timeout: 10_000, message: "every element inside the canvas" }).toEqual([])
    const cam = (await cameraOf(page))!
    expect(cam.zoom).toBeLessThanOrEqual(1)
    // As big as the room lets it be: the side that binds fills at least 95% of the room the board's parts leave, less
    // the fit's margin (Excalidraw's own fit, rounding down to 10%, filled 54% to 88% of it: TALL_NOTES).
    const left = Math.min(...TALL.map((b) => b.x))
    const top = Math.min(...TALL.map((b) => b.y))
    const drawn = { width: (Math.max(...TALL.map((b) => b.x + b.width)) - left) * cam.zoom, height: (Math.max(...TALL.map((b) => b.y + b.height)) - top) * cam.zoom }
    const free = { width: canvas.width - 2 * FIT_MARGIN, height: canvas.height - room.top - room.bottom - 2 * FIT_MARGIN }
    const fills = Math.max(drawn.width / free.width, drawn.height / free.height)
    expect(fills, `the binding side's share of the free room (${JSON.stringify({ zoom: cam.zoom, drawn, free })})`).toBeGreaterThanOrEqual(0.95)
    expect(fills, "and never past it").toBeLessThanOrEqual(1.01)
    await expect(key(page, "back")).toBeVisible()
    await context.close()
  })

  test("Fit selection waits for a selection, then centres the selected element whole", async ({ browser }) => {
    // The plan note whole on the screen, left of the middle: (240, 270) to (420, 450) on the canvas.
    const { context, page, canvas } = await open(browser, { scrollX: 200, scrollY: 150, zoom: 1 }, COMPUTER)
    const fitSelection = key(page, "fit-selection")
    await expect(fitSelection).toHaveAccessibleName("Fit selection")
    await expect(fitSelection).toBeDisabled()
    // A click on the note's fill, clear of its label, selects it.
    await page.mouse.click(canvas.x + 270, canvas.y + 300)
    await expect(fitSelection).toBeEnabled()
    // A fit centres in the room the board's parts leave on the canvas: under the top row, over the highest of the tool
    // row, the facilitation bar and the zoom cluster, measured here from the page. With the bar the risen cluster stands
    // over the bar's band (MAIN's Option A, 3 Dec), so that room's middle sits above the canvas's.
    const room = await partsRoom(page)
    expect(room.top, "the top row takes room at the canvas's top").toBeGreaterThan(0)
    expect(room.bottom, "the bottom row takes room at the canvas's foot").toBeGreaterThan(0)
    const middle = { x: canvas.width / 2, y: (room.top + canvas.height - room.bottom) / 2 }
    await fitSelection.click()
    const fromMiddle = (cam: Camera | null) => {
      if (!cam) return Infinity
      const s = onScreen(PLAN, cam)
      return Math.hypot((s.left + s.right) / 2 - middle.x, (s.top + s.bottom) / 2 - middle.y)
    }
    await expect.poll(async () => fromMiddle(await cameraOf(page)), { timeout: 10_000, message: "the note's centre at the middle of the room the board's parts leave" }).toBeLessThanOrEqual(8)
    expect(outOfView(await cameraOf(page), canvas, [PLAN])).toEqual([])
    await expect(key(page, "back")).toBeVisible()
    await context.close()
  })

  test("Shift+1 on the canvas fits the board, and Back undoes it", async ({ browser }) => {
    const { context, page, canvas } = await open(browser, HOME, COMPUTER)
    await expect(key(page, "fit")).toBeVisible()
    // A click on bare canvas gives it the keys.
    await page.mouse.click(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2)
    await page.keyboard.press("Shift+Digit1")
    await expect.poll(async () => outOfView(await cameraOf(page), canvas), { timeout: 10_000, message: "every element inside the canvas" }).toEqual([])
    const back = key(page, "back")
    await expect(back).toBeVisible()
    await back.click()
    await expect.poll(async () => off(await cameraOf(page), HOME), { timeout: 10_000, message: "Back puts the camera where Shift+1 found it" }).toBeLessThanOrEqual(1)
    await expect(page.locator(BACK)).toHaveCount(0)
    await context.close()
  })

  test("a pan of one's own remembers nothing: no Back, and the camera stays where the pan left it", async ({ browser }) => {
    const { context, page, canvas } = await open(browser, HOME, COMPUTER)
    await expect(key(page, "fit")).toBeVisible()
    await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2)
    await page.mouse.wheel(0, 240)
    // A wheel moves the camera by delta / zoom.
    const panned = { scrollX: 0, scrollY: -240, zoom: 1 }
    await expect.poll(async () => off(await cameraOf(page), panned), { timeout: 10_000, message: "the wheel pans the board" }).toBeLessThanOrEqual(1)
    await expect(page.locator(BACK)).toHaveCount(0)
    const held = await cameraOf(page)
    await page.waitForTimeout(1_000)
    expect(await cameraOf(page)).toEqual(held)
    await expect(page.locator(BACK)).toHaveCount(0)
    await context.close()
  })

  test("End slides from a slide puts the camera back where the slides began, and leaves no Back with nowhere to go", async ({ browser }) => {
    // Two frames, each a slide. The presentation remembers the camera as it starts (its one jump) and End slides puts
    // it back there: that step is used up, so Back doesn't stay shown with nothing to go to (CODE-REVIEWER-833, FIX 2).
    const SLIDES = "b0a4d000-0000-4000-8000-0000000000f8"
    const SLIDES_VIEW = `onecamp:board:viewport:${SLIDES}`
    const els: unknown[] = []
    ;[["f-intro", "Intro", "Welcome"], ["f-q4", "Q4 numbers", "Revenue up 12%"]].forEach(([id, name, text], i) => {
      const [card, label] = note(`n-${id}`, 100 + i * 600, 100, text)
      els.push(frame(id, name, [card, label]), card, label)
    })
    const update = boardDoc(ordered(els))
    const board = { uuid: SLIDES, title: "Q4 review", levels: LEVELS, update }
    const context = await browser.newContext(COMPUTER)
    await context.addInitScript((k: string) => {
      localStorage.setItem("oc_keys_tip_seen", "1")
      localStorage.setItem(k, JSON.stringify({ scrollX: 0, scrollY: 0, zoom: 1 }))
    }, SLIDES_VIEW)
    const collab = collabFor([{ id: boardDocName(SLIDES), update, levels: LEVELS }])
    await fakeApp(context, { app: String(test.info().project.use.baseURL), user: USERS.sam, docs: [], collab, fixtures: [...boardFixtures([board], USERS.sam, USERS.sam)] })
    const page = await context.newPage()
    await page.goto(`/app/board/${SLIDES}`)
    await expect(page.locator('[data-board-canvas][data-board-synced="true"]')).toBeAttached({ timeout: 30_000 })
    const slidesCamera = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null") as Camera | null, SLIDES_VIEW)
    await expect(key(page, "fit")).toBeVisible()
    await expect(page.locator(BACK)).toHaveCount(0)

    await page.getByRole("toolbar", { name: "Facilitation" }).getByRole("button", { name: "Present", exact: true }).click()
    const bar = page.locator("[data-board-slides]")
    await expect(bar.getByRole("group", { name: "Slides" }).getByRole("button", { name: /^1 of 2 · Intro/ })).toBeVisible()
    await bar.getByRole("button", { name: "Next slide" }).click()
    await expect.poll(async () => off(await slidesCamera(), HOME), { timeout: 10_000, message: "the slide moves the camera" }).toBeGreaterThan(1)
    await bar.getByRole("button", { name: "End slides" }).click()
    await expect(bar).toHaveCount(0)
    await expect.poll(async () => off(await slidesCamera(), HOME), { timeout: 10_000, message: "End slides puts the camera where the slides began" }).toBeLessThanOrEqual(1)
    await expect(page.locator(BACK), "Back has nowhere to go: the presentation's step is used up").toHaveCount(0)
    await context.close()
  })
})

/** The bottom row's sizes on the board page: the pill's and the tool row's widths, and the cluster's start from the board's left. */
const rowSizes = (page: Page) =>
  page.evaluate((cluster) => {
    const board = document.querySelector("[data-board-page]")!.getBoundingClientRect()
    return {
      pill: (document.querySelector("[data-board-create]") as HTMLElement).offsetWidth,
      tools: document.querySelector(".App-toolbar")!.getBoundingClientRect().width,
      clusterLeft: document.querySelector(cluster)!.getBoundingClientRect().left - board.left,
    }
  }, CLUSTER)

// miro-01 condition (1): Back comes after a jump, and its coming moves nothing: the facilitation bar and the open board
// map keep their boxes. At 1280 with the sidebar, where the fit keys put the cluster over the row's end, and at 1320,
// where the pill, the tool row and the cluster share one row without Back but not with it: the bottom row counts
// Back's room before it comes (lib/board/bottomRow), so its coming never moves the row to two.
test.describe("Back's coming moves nothing", () => {
  for (const width of [1280, 1320]) {
    test(`at ${width} with the sidebar, the facilitation bar and the open board map keep their boxes when Back comes`, async ({ browser }) => {
      const device = { ...COMPUTER, viewport: { width, height: 800 } }
      const { context, page } = await open(browser, HOME, device)
      const bar = page.getByRole("toolbar", { name: "Facilitation" })
      await expect(bar).toBeVisible()
      await expect(page.locator(BACK)).toHaveCount(0)
      await page.getByRole("button", { name: "Board map", exact: true }).click()
      const map = page.getByRole("application", { name: "Board map: press or drag to go there, or use the arrow keys" })
      const card = page.locator("[data-board-map]")
      await expect(map).toBeVisible()
      const boxes = async () => {
        await settled(bar)
        await settled(card)
        return { bar: (await bar.boundingBox())!, map: (await card.boundingBox())! }
      }
      const before = await boxes()
      const row = await rowSizes(page)
      // A press at the map's far corner: a jump, so Back comes.
      const press = (await map.boundingBox())!
      await page.mouse.click(press.x + press.width - 8, press.y + press.height - 8)
      await expect.poll(async () => (await cameraOf(page))?.scrollX ?? 0, { timeout: 10_000 }).toBeLessThan(-1500)
      await expect(key(page, "back")).toBeVisible()
      await expect(map).toBeVisible()
      const after = await boxes()
      console.log(`at ${width}: row ${JSON.stringify(row)}; bar ${JSON.stringify(before.bar)} -> ${JSON.stringify(after.bar)}; map ${JSON.stringify(before.map)} -> ${JSON.stringify(after.map)}`)
      for (const part of ["bar", "map"] as const) {
        for (const side of ["x", "y", "width", "height"] as const) {
          expect(Math.abs(after[part][side] - before[part][side]), `the ${part}'s ${side}: Back's coming moves nothing`).toBeLessThanOrEqual(0.5)
        }
      }
      if (width === 1320) {
        // The width's premise: the pill, the tool row and the cluster share one row without Back, and not with it.
        const back = (await key(page, "back").boundingBox())!.width
        const need = 12 + row.pill + 8 + row.tools + 8
        expect(need, "one row fits without Back").toBeLessThanOrEqual(row.clusterLeft)
        expect(need, "one row doesn't fit with Back").toBeGreaterThan(row.clusterLeft - back)
      }
      await context.close()
    })
  }
})

test.describe("at 390x844 with touch", () => {
  test.use(PHONE)
  const boardOptions = (page: Page) => sheetMenu(page, "Board options")

  test("Board options' Fit board brings every element into view, and Back to where you were undoes it", async ({ browser }) => {
    const { context, page, canvas } = await open(browser, HOME, PHONE)
    await boardOptions(page)
    await item(page, "Fit board").tap()
    await expect(page.getByRole("menu")).toHaveCount(0)
    await expect.poll(async () => outOfView(await cameraOf(page), canvas), { timeout: 10_000, message: "every element inside the canvas" }).toEqual([])
    expect((await cameraOf(page))!.zoom).toBeLessThanOrEqual(1)
    await boardOptions(page)
    const back = item(page, "Back to where you were")
    await expect(back).toBeEnabled()
    await back.tap()
    await expect.poll(async () => off(await cameraOf(page), HOME), { timeout: 10_000, message: "Back puts the camera where Fit board found it" }).toBeLessThanOrEqual(1)
    await context.close()
  })

  test("with no jump and nothing selected, Back and Fit selection are disabled; each item is a finger's 44 px", async ({ browser }) => {
    const { context, page } = await open(browser, HOME, PHONE)
    await boardOptions(page)
    await expect(item(page, "Fit board")).toBeEnabled()
    await expect(item(page, "Fit selection")).toBeDisabled()
    await expect(item(page, "Back to where you were")).toBeDisabled()
    for (const name of ITEMS) {
      const box = (await item(page, name).boundingBox())!
      expect(box.height, `${name}'s height`).toBeGreaterThanOrEqual(44)
    }
    await context.close()
  })
})

// A share link's guest, let in as guestBoard.spec lets one in. The guest page keeps no camera (it opens fitted to the
// drawing and saves nothing), so the camera is read off what its canvas draws, as guestBoard.spec reads its blue
// square: two notes in fills of their own, each found by its colour on Excalidraw's static canvas. A note is 180 board
// px square, so its drawn width over 180 is the zoom, and its drawn top left over the zoom, less its place, the scroll.
const TOKEN = "guest-link-camera"
/** Two notes a phone's width apart, in a pink and a blue no other pixel is drawn in. */
const GUEST_NOTES = [...note("plan", 40, 120, "Launch plan", { fill: "#FFD6E8" }), ...note("next", 700, 520, "Next step", { fill: "#D6F0FF" })]
const GUEST_FILLS = ["#FFD6E8", "#D6F0FF"]
const NOTE_SIZE = 180
type Drawn = { left: number; top: number; right: number; bottom: number }

/** The share link's guest opens the board, on a phone unless `device` says otherwise: it may look, nothing more. */
async function openGuest(browser: Browser, device: BrowserContextOptions = PHONE) {
  const update = boardDoc(ordered(GUEST_NOTES))
  const collab = collabFor([{ id: NAME, update, levels: { guest: "view" } }])
  const context = await browser.newContext(device)
  const session = { collab_token: "guest", document_name: NAME, resource_type: "board", resource_id: BOARD, capability: "view", title: "Launch map", workspace_name: "Acme" }
  await fakeApp(context, { app: String(test.info().project.use.baseURL), user: USERS.vic, docs: [], collab, fixtures: [[new RegExp(`/guest/collab/${TOKEN}$`), { msg: "ok", data: session }]] })
  const page = await context.newPage()
  await page.goto(`/guest/b/${TOKEN}`)
  await expect(page.locator(`[data-guest-board][data-board-elements="${GUEST_NOTES.length}"]`)).toBeAttached({ timeout: 30_000 })
  return { context, page }
}

/** Each guest note's box as drawn on the guest's canvas, in CSS px from its top left, found by its fill; null where none of it shows. */
const drawnNotes = (page: Page) =>
  page.evaluate((fills) => {
    const c = document.querySelector<HTMLCanvasElement>("[data-guest-board] .excalidraw canvas.static")
    if (!c) return fills.map(() => null)
    const scale = c.width / c.getBoundingClientRect().width
    const { data, width, height } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height)
    const want = fills.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)))
    const found = want.map(() => ({ left: Infinity, top: Infinity, right: -1, bottom: -1 }))
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        for (let k = 0; k < want.length; k++) {
          const [r, g, b] = want[k]
          if (Math.abs(data[i] - r) > 5 || Math.abs(data[i + 1] - g) > 5 || Math.abs(data[i + 2] - b) > 5) continue
          const f = found[k]
          f.left = Math.min(f.left, x)
          f.top = Math.min(f.top, y)
          f.right = Math.max(f.right, x)
          f.bottom = Math.max(f.bottom, y)
        }
      }
    return found.map((f) => (f.right < 0 ? null : { left: f.left / scale, top: f.top / scale, right: (f.right + 1) / scale, bottom: (f.bottom + 1) / scale }))
  }, GUEST_FILLS)

/** Which notes show whole: found, square, and as big as the biggest found (one cut at an edge or a corner is not). */
function wholeNotes(notes: (Drawn | null)[]) {
  const size = Math.max(...notes.map((b) => (b ? b.right - b.left : 0)))
  return notes.map((b) => !!b && Math.abs(b.right - b.left - (b.bottom - b.top)) <= 2 && size - (b.right - b.left) <= 2)
}

/** The camera a whole drawn note gives, from where it is on the board. */
function cameraFrom(b: Drawn, at: { x: number; y: number }): Camera {
  const zoom = (b.right - b.left) / NOTE_SIZE
  return { scrollX: b.left / zoom - at.x, scrollY: b.top / zoom - at.y, zoom }
}
const GUEST_PLAN = { x: 40, y: 120 }

test.describe("a share link's guest at 390x844 with touch", () => {
  test.use(PHONE)

  test("Board view's Fit board brings every note into view, and Back to where you were undoes it", async ({ browser }) => {
    const { context, page } = await openGuest(browser)
    // Board view sits in the guest's own chrome at the board's bottom right, a finger's 44 px.
    const view = page.getByRole("button", { name: "Board view", exact: true })
    await expect(view).toBeVisible({ timeout: 30_000 })
    const board = (await page.locator("[data-guest-board]").boundingBox())!
    // Its cluster floats in (content-float, after 120 ms): measured once that has ended, never mid-way (43.4 px).
    await view.evaluate((e) => Promise.all((e.closest("[data-board-chrome]") ?? e).getAnimations().map((a) => a.finished.catch(() => undefined))))
    const at = (await view.boundingBox())!
    expect(at.height, "Board view's height").toBeGreaterThanOrEqual(44)
    expect(at.x + at.width / 2, "Board view on the board's right").toBeGreaterThan(board.x + board.width / 2)
    expect(at.y + at.height / 2, "Board view on the board's bottom").toBeGreaterThan(board.y + board.height / 2)

    // The guest opens on the whole drawing; a pan of its own takes the second note off the screen's right.
    await expect.poll(async () => wholeNotes(await drawnNotes(page)), { timeout: 10_000, message: "the guest opens on both notes" }).toEqual([true, true])
    const box = (await page.locator("[data-guest-board] .excalidraw canvas.interactive").boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(-200, 0)
    await expect.poll(async () => wholeNotes(await drawnNotes(page)), { timeout: 10_000, message: "the pan keeps the plan note and loses the other" }).toEqual([true, false])
    const panned = cameraFrom((await drawnNotes(page))[0]!, GUEST_PLAN)

    await sheetMenu(page, "Board view")
    // A guest only views: Fit board and Back, and no Fit selection row that could never be pressed.
    await expect(page.getByRole("menuitem")).toHaveText(GUEST_ITEMS)
    for (const name of GUEST_ITEMS) {
      const box = (await item(page, name).boundingBox())!
      expect(box.height, `${name}'s height`).toBeGreaterThanOrEqual(44)
    }
    await item(page, "Fit board").tap()
    await expect(page.getByRole("menu")).toHaveCount(0)
    await expect.poll(async () => wholeNotes(await drawnNotes(page)), { timeout: 10_000, message: "every note whole on the screen" }).toEqual([true, true])

    await sheetMenu(page, "Board view")
    const back = item(page, "Back to where you were")
    await expect(back).toBeEnabled()
    await back.tap()
    await expect
      .poll(async () => {
        const plan = (await drawnNotes(page))[0]
        return plan ? off(cameraFrom(plan, GUEST_PLAN), panned) : Infinity
      }, { timeout: 10_000, message: "Back puts the camera where Fit board found it" })
      .toBeLessThanOrEqual(1)
    await context.close()
  })
})

test.describe("a share link's guest at 1280 with a mouse", () => {
  test.use(COMPUTER)

  test("has Fit board in the zoom cluster and no Fit selection: a guest views, and view mode selects nothing", async ({ browser }) => {
    const { context, page } = await openGuest(browser, COMPUTER)
    await expect(key(page, "fit")).toBeVisible({ timeout: 30_000 })
    await expect(key(page, "fit")).toBeEnabled()
    await expect(page.locator('[data-board-camera="fit-selection"]')).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Board view", exact: true }), "a computer guest has the cluster, not the phone's menu").toHaveCount(0)
    await context.close()
  })
})
