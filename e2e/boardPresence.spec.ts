import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test"
import { USERS, bytes, collabFor, fakeApp } from "../scripts/fluidity/fakeApp.mjs"
import { boardDoc, boardDocName, boardFixtures, note, ordered } from "../scripts/fluidity/fakeBoard.mjs"
import { AI_FIXTURES } from "./boardOpen"
import { computerOnly } from "./devices"

// A board's presence beyond the cursors (miro-20), between two people on one board: Sam, who edits, and Vic, who
// views. Vic sees Sam's cursor chat ("/", a few words, Enter) beside Sam's cursor, and an outline in Sam's colour
// round what Sam has selected; Vic hides everyone's cursors (Alt+P, or Hide cursors in the board's menu) and Sam's goes;
// when Sam's Ask AI puts a diagram down, both see the "OneCamp AI" cursor. At 1280, light and dark; on a phone (390,
// touch) Vic hides cursors from Board options. Shots in SHOTS_DIR.

const BOARD = "b0a4d000-0000-4000-8000-0000000000fa"
const NAME = boardDocName(BOARD)
const DEVICES = {
  computer: { viewport: { width: 1280, height: 860 }, hasTouch: false, isMobile: false },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
} satisfies Record<string, BrowserContextOptions>
// The name a member's cursor carries on the board: their user name.
const SAM = USERS.sam.user_name

function shareBoard() {
  const levels: Record<string, string> = { sam: "edit", vic: "view" }
  const els = [...note("n-plan", 120, 120, "Ship it"), ...note("n-copy", 360, 120, "Write the copy")]
  const board = { uuid: BOARD, title: "Launch plan", levels, update: boardDoc(ordered(els)) }
  return { board, collab: collabFor([{ id: NAME, update: board.update, levels }]) }
}

/** Ask AI's answer: a two-box diagram, as the generation stream sends it. */
const GRAPH = {
  type: "flowchart",
  nodes: ["Draft", "Review"].map((label, i) => ({ id: `n${i}`, label, shape: "rectangle", x: i * 200, y: 0, w: 140, h: 60, bgColor: "#FFFFFF" })),
  edges: [{ from: "n0", to: "n1" }],
}
const STREAM = bytes("text/event-stream", `data: ${JSON.stringify({ stage: "layout" })}\n\ndata: ${JSON.stringify({ result: GRAPH })}\n\n`)

async function open(browser: Browser, device: keyof typeof DEVICES, on: ReturnType<typeof shareBoard>, user: typeof USERS.sam, theme: string, extra: [RegExp, unknown][] = []) {
  const context = await browser.newContext({ ...DEVICES[device], colorScheme: theme as "light" | "dark" })
  await context.addInitScript(
    (key: string) => {
      try {
        localStorage.setItem("oc_keys_tip_seen", "1")
        localStorage.setItem(key, JSON.stringify({ scrollX: 0, scrollY: 0, zoom: 1 }))
      } catch {
        /* the camera starts elsewhere: presence is drawn where it is */
      }
    },
    `onecamp:board:viewport:${BOARD}`,
  )
  await fakeApp(context, { app: String(test.info().project.use.baseURL), user, docs: [], collab: on.collab, fixtures: [...extra, ...boardFixtures([on.board], user, USERS.sam)] })
  const page = await context.newPage()
  await page.goto(`/app/board/${BOARD}`)
  await expect(page.locator('[data-board-canvas][data-board-synced="true"]')).toBeAttached({ timeout: 30_000 })
  return { context, page }
}

/** The middle of the board's canvas on screen. */
async function middle(page: Page) {
  const box = (await page.locator(".excalidraw").first().boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function shot(page: Page, name: string, theme: string) {
  const dir = process.env.SHOTS_DIR
  if (dir) await page.screenshot({ path: `${dir}/presence-${name}-${page.viewportSize()?.width}-${theme}.png` })
}

for (const theme of ["light", "dark"] as const) {
  test(`two people on a board see each other's chat and selection, hide cursors and see the AI's cursor (computer, ${theme})`, async ({ browser }) => {
    computerOnly()
    test.setTimeout(240_000)
    const on = shareBoard()
    const vic = await open(browser, "computer", on, USERS.vic, theme)
    const sam = await open(browser, "computer", on, USERS.sam, theme, [...AI_FIXTURES, [/\/board\/aiGenerateStream$/, () => STREAM]])
    const { x, y } = await middle(sam.page)

    // Sam points at the board: Vic sees his cursor.
    await sam.page.mouse.move(x, y + 200)
    const cursor = vic.page.locator(`[data-cursor="${SAM}"]`)
    await expect(cursor).toHaveCount(1)
    const colour = await cursor.locator("path").getAttribute("fill")

    // Sam selects everything: Vic sees an outline round each note, in Sam's colour; none on Sam's own board.
    await sam.page.mouse.click(x, y + 200)
    await sam.page.keyboard.press("Control+a")
    const outlines = vic.page.locator(`[data-outline="${SAM}"]`)
    await expect(outlines).toHaveCount(2)
    expect(await outlines.first().getAttribute("stroke")).toBe(colour)
    await expect(sam.page.locator("[data-outline]")).toHaveCount(0)
    await shot(vic.page, "outline", theme)

    // Sam says a few words beside his cursor: "/", the words, Enter. Vic sees them as text, and they go.
    await sam.page.mouse.move(x + 40, y + 220)
    await sam.page.keyboard.press("/")
    const field = sam.page.getByRole("textbox", { name: /Cursor chat/ })
    await expect(field).toBeFocused()
    await field.fill("<b>On my way</b>")
    await field.press("Enter")
    const said = vic.page.locator("[data-cursor-chat]")
    await expect(said).toHaveText("<b>On my way</b>")
    await expect(said.locator("b")).toHaveCount(0)
    await shot(vic.page, "chat", theme)
    await expect(said).toHaveCount(0, { timeout: 10_000 })

    // Esc sends nothing.
    await sam.page.keyboard.press("/")
    await field.fill("never mind")
    await field.press("Escape")
    await expect(field).toHaveCount(0)

    // 40 px from the board's right edge the field opens left of the pointer, inside the board: focusing it scrolls
    // nothing (a scrolled layer moves every outline, chat and AI cursor drawn in it), and neither does sending.
    const live = sam.page.locator("[data-board-live]")
    const edge = (await sam.page.locator(".excalidraw").first().boundingBox())!
    await sam.page.mouse.click(edge.x + edge.width - 40, y + 120)
    await sam.page.mouse.move(edge.x + edge.width - 40, y + 140)
    await sam.page.keyboard.press("/")
    await expect(field).toBeFocused()
    const [f, b] = [(await field.boundingBox())!, (await live.boundingBox())!]
    expect([f.x >= b.x, f.x + f.width <= b.x + b.width, f.y >= b.y, f.y + f.height <= b.y + b.height]).toEqual([true, true, true, true])
    expect(await live.evaluate((el) => [el.scrollLeft, el.scrollTop])).toEqual([0, 0])
    await field.fill("Over here")
    await field.press("Enter")
    await expect(sam.page.locator("[data-cursor-chat='own']")).toHaveText("Over here")
    expect(await live.evaluate((el) => [el.scrollLeft, el.scrollTop])).toEqual([0, 0])

    // Vic hides everyone's cursors with Alt+P: Sam's goes, and comes back from the board's menu.
    await vic.page.mouse.click((await middle(vic.page)).x, (await middle(vic.page)).y + 250)
    await vic.page.keyboard.press("Alt+p")
    await expect(cursor).toHaveCount(0)
    await sam.page.mouse.move(x + 10, y + 230)
    await expect(cursor).toHaveCount(0)
    // On a computer the board's menu is More in the title's toolbar (a phone's is Board options).
    await vic.page.getByRole("toolbar", { name: "Board", exact: true }).getByRole("button", { name: "More", exact: true }).click()
    const hide = vic.page.getByRole("menuitemcheckbox", { name: "Hide cursors" })
    await expect(hide).toHaveAttribute("aria-checked", "true")
    await hide.click()
    await sam.page.mouse.move(x + 20, y + 240)
    await expect(cursor).toHaveCount(1)

    // Sam's Ask AI puts a diagram down: both see the OneCamp AI cursor go to it.
    await sam.page.getByRole("button", { name: "Ask AI" }).click()
    const panel = sam.page.locator("[data-board-ai]")
    await panel.locator("textarea").fill("Plan the review")
    await panel.getByRole("button", { name: "Generate", exact: true }).click()
    await expect(vic.page.locator("[data-ai-cursor]")).toHaveText("OneCamp AI")
    await expect(sam.page.locator("[data-ai-cursor]")).toHaveText("OneCamp AI")
    await shot(vic.page, "ai", theme)
    await expect(vic.page.locator("[data-ai-cursor]")).toHaveCount(0, { timeout: 10_000 })
    await sam.context.close()
    await vic.context.close()
  })
}

test("on a phone, Hide cursors in Board options hides everyone's cursors (390, touch)", async ({ browser }) => {
  test.setTimeout(180_000)
  const on = shareBoard()
  const vic = await open(browser, "phone", on, USERS.vic, "light")
  const sam = await open(browser, "computer", on, USERS.sam, "light")
  const { x, y } = await middle(sam.page)
  await sam.page.mouse.move(x - 400, y - 200)
  const cursor = vic.page.locator(`[data-cursor="${SAM}"]`)
  await expect(cursor).toHaveCount(1)
  await vic.page.getByRole("button", { name: "Board options" }).first().tap()
  const hide = vic.page.getByRole("menuitemcheckbox", { name: "Hide cursors" })
  await expect(hide).toHaveAttribute("aria-checked", "false")
  await shot(vic.page, "phone-menu", "light")
  await hide.tap()
  await expect(cursor).toHaveCount(0)
  await sam.page.mouse.move(x - 380, y - 190)
  await expect(cursor).toHaveCount(0)
  // No cursor chat on a phone: no key to open it.
  await expect(vic.page.locator("[data-cursor-chat-field]")).toHaveCount(0)
  await sam.context.close()
  await vic.context.close()
})
