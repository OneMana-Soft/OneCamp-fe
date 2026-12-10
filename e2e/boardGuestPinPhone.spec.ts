import { expect, test } from "@playwright/test"
// The app's server side, faked: fixtures for the API, and one in-memory
// collaboration server. Nothing leaves the machine.
import { USERS, collabFor, fakeApp } from "../scripts/fluidity/fakeApp.mjs"
import { boardDoc, boardDocName, note } from "../scripts/fluidity/fakeBoard.mjs"

// V-1626 (claude-boards-08, miro-33): at 390 px a comment link's guest on a
// board where a guest's pin sits past the screen's right edge. The page never
// scrolls sideways, and the comment they place is the phone's bottom sheet,
// its Comment button whole on the screen in the sheet's pinned foot, wherever
// the pins sit.

const BOARD = "b0a4d000-0000-4000-8000-0000000000fa"
const NAME = boardDocName(BOARD)
const TOKEN = "guest-link-phone"
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url")
const LIVE = `${b64({ alg: "HS256" })}.${b64({ sub: "guest-g7", name: "Guest: Priya", guest: true })}.sig`
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const SESSION = { collab_token: LIVE, document_name: NAME, resource_type: "board", resource_id: BOARD, capability: "comment", title: "Kickoff", workspace_name: "Acme", unlock: "" }

test("a comment link's guest at 390 with a pin off the screen: no sideways scroll, and the new comment's sheet keeps Comment on the screen", async ({ browser }) => {
  test.setTimeout(90_000)
  const update = boardDoc([...note("n1", 0, 0, "Ship the pricing page")])
  const collab = collabFor([{ id: NAME, update, levels: { [LIVE]: "view" } }])
  // Another guest's pin, placed on a computer far right of the note: off a phone's screen.
  const message = { id: "m1", authorId: "guest-g8", authorName: "Guest: Ola", body: "Is this the final price?", createdAt: Date.now() }
  collab.edit(NAME, (doc: { getMap: (n: string) => { set: (k: string, v: unknown) => void } }) =>
    doc.getMap("comments").set("p1", { id: "p1", x: 1400, y: 60, resolved: false, createdAt: Date.now(), authorId: "guest-g8", authorName: "Guest: Ola", messages: [message] }))
  const context = await browser.newContext(PHONE)
  await fakeApp(context, {
    app: String(test.info().project.use.baseURL),
    user: USERS.vic,
    docs: [],
    collab,
    fixtures: [
      [new RegExp(`/guest/collab/${TOKEN}$`), { msg: "ok", data: SESSION }],
      [/\/guest\/board-comment$/, { msg: "Success", data: { comment: { id: "c-1" } } }],
    ],
  })
  const page = await context.newPage()
  const scrollWidth = () => page.evaluate(() => document.documentElement.scrollWidth)
  await page.goto(`/guest/b/${TOKEN}`)
  const name = page.getByLabel("Your name, as the team will see it")
  await expect(name).toBeVisible()
  await name.fill("Priya")
  await page.getByRole("button", { name: "Continue" }).tap()
  await expect(page.locator("[data-link-role=comment]")).toBeVisible()
  await expect(page.locator("[data-guest-board]")).toBeVisible()
  // The far pin is on the board, and the page is still the screen's width.
  await expect(page.locator("[data-board-pin]")).toHaveCount(1, { timeout: 15_000 })
  expect(await scrollWidth()).toBeLessThanOrEqual(390)
  // The guest places a comment of their own: a bottom sheet, Comment whole in its foot.
  await page.getByRole("button", { name: "Comment", exact: true }).tap()
  const canvas = page.locator("[data-guest-board] canvas").last()
  const box = (await canvas.boundingBox())!
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 3)
  const sheet = page.getByRole("dialog", { name: "New comment" })
  await expect(sheet.getByRole("textbox")).toBeVisible()
  await sheet.getByRole("textbox").fill("Looks good from a phone")
  expect(await scrollWidth()).toBeLessThanOrEqual(390)
  // The sheet slides up as it opens, so one read can land mid-slide (y + height 994 of 844 in gw3-e2e390):
  // read Comment's box until the sheet comes to rest, whole on the 390 x 844 screen.
  const post = sheet.getByRole("button", { name: "Comment", exact: true })
  await expect
    .poll(
      async () => {
        const b = await post.boundingBox()
        return b && { left: b.x >= 0, right: b.x + b.width <= 390, bottom: b.y + b.height <= 844 }
      },
      { message: "the sheet's Comment whole on a 390 x 844 screen" },
    )
    .toEqual({ left: true, right: true, bottom: true })
  await context.close()
})
