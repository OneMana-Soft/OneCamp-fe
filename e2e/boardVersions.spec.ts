import { expect, test, type Locator, type Page } from "@playwright/test"
import { BOARD, NOTES_AND_BOX, openBoard } from "./boardOpen"
import type { Box } from "./boxes"
import { reviewShotInThemes } from "./stubbedApp"
import { missed, settle } from "./touchTarget"

// A BOARD'S VERSIONS BEFORE A RESTORE (miro-35 items 2-3). An editor opens Version history, previews a version
// (the board as it was, drawn read-only from the server's read of it, whole: a tall board keeps its foot), goes
// back by the Back in the footer, meets a version an older server can't preview yet (one calm line, nothing to try
// again), and restores one into a copy: the copy is asked for this board's version, "Copy made" says so and the
// copy opens under the name the server gives it. At 1280 with a mouse, and at 390x844 with touch, where the dialog
// is a sheet whose choices (Back, Restore into a copy, Restore this version) sit in a pinned footer, each taking a
// finger. Shots (SHOTS_DIR) in light and dark: the list, the older server's line, the preview, the copy opened.

const COPY = "c0a4d000-0000-4000-8000-0000000000c1"
const PHONE = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
// The version previewed (s2, kept 90 minutes ago), and its copy's name as the server gives it
// (business/Board/boardVersions.go: "<board> (version of 2 Jan 2006)").
const KEPT = new Date(Date.now() - 90 * 60_000)
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const COPY_TITLE = `Phone bar (version of ${KEPT.getDate()} ${MONTHS[KEPT.getMonth()]} ${KEPT.getFullYear()})`

/** Whether `inner` lies inside `outer`, to a pixel. */
const inside = (inner: Box, outer: Box) =>
  inner.x >= outer.x - 1 && inner.y >= outer.y - 1 && inner.x + inner.width <= outer.x + outer.width + 1 && inner.y + inner.height <= outer.y + outer.height + 1

async function versionsOf(page: Page, phone: boolean) {
  await openBoard(page, { copies: [{ uuid: COPY, title: COPY_TITLE }] })
  const copies: unknown[] = []
  // s3 is asked of a server without the preview's route yet: chi's own bare 404, no envelope.
  await page.route(/\/board\/getBoardSnapshot\?/, (r) =>
    r.request().url().includes("snapshot_id=s3")
      ? r.fulfill({ status: 404, contentType: "text/plain", body: "404 page not found" })
      : r.fulfill({ json: { msg: "Success", data: { elements: NOTES_AND_BOX(), files: [], created_at: KEPT.toISOString() } } }),
  )
  await page.route(/\/board\/copyBoardSnapshot/, (r) => {
    copies.push(r.request().postDataJSON())
    return r.fulfill({ json: { msg: "Success", data: { board_uuid: COPY } } })
  })
  const press = (l: Locator) => (phone ? l.tap() : l.click())
  // The board's menu: "Board options" in the phone's action bar; at 1280 "More" in the board's title toolbar.
  const options = phone
    ? page.locator("[data-board-phone-actions]").getByRole("button", { name: "Board options" })
    : page.getByRole("toolbar", { name: "Board", exact: true }).getByRole("button", { name: "More", exact: true })
  await press(options)
  await press(page.getByRole("menuitem", { name: /Version history/ }))
  const sheet = page.getByRole("dialog")
  await expect(sheet.getByRole("button", { name: "Preview" })).toHaveCount(3)
  return { sheet, press, copies }
}

async function previewThenCopy(page: Page, phone: boolean, shot: string) {
  const { sheet, press, copies } = await versionsOf(page, phone)
  await reviewShotInThemes(page, `${shot}-list`)
  const previews = sheet.getByRole("button", { name: "Preview" })
  const footer = sheet.locator("[data-dialog-footer]")
  const back = footer.getByRole("button", { name: /back/i })
  const frame = sheet.getByTestId("board-version-preview")
  const drawn = frame.getByLabel("The board as it was in this version")

  await press(previews.nth(1))
  await expect(drawn, "the version drawn read-only").toBeVisible()
  await expect(previews, "the list makes way for the preview").toHaveCount(0)
  // The whole version, both ways: its box under the two notes is drawn, not cut off at the frame's foot (CR-698 F1).
  expect.soft(inside((await drawn.boundingBox())!, (await frame.boundingBox())!), "the version drawn whole, inside its frame").toBe(true)
  await expect(back, "Back in the footer").toBeVisible()
  if (phone) expect(inside((await back.boundingBox())!, (await sheet.boundingBox())!), "Back inside the sheet").toBe(true)
  await press(back)
  await expect(previews).toHaveCount(3)

  // A version an older server can't preview yet: one calm line, nothing to try again, and the way back (CR-698 F3).
  await press(previews.nth(2))
  await expect(sheet.getByText("Previewing a version isn't available on this server yet."), "an older server, said calmly").toBeVisible()
  await expect(sheet.getByRole("button", { name: "Try again" })).toHaveCount(0)
  await reviewShotInThemes(page, `${shot}-not-here`)
  await press(back)
  await expect(previews).toHaveCount(3)

  await press(previews.nth(1))
  await expect(drawn).toBeVisible()
  const copy = footer.getByRole("button", { name: "Restore into a copy" })
  await expect(copy, "Restore into a copy in the footer").toBeVisible()
  await expect(footer.getByRole("button", { name: "Restore this version" }), "Restore this version in the footer").toBeVisible()
  await expect(back, "Back in the footer").toBeVisible()
  if (phone) {
    await settle(sheet)
    const at = (await sheet.boundingBox())!
    expect(Math.abs(at.y + at.height - 844), "a sheet on the screen's foot").toBeLessThanOrEqual(1)
    const foot = (await footer.boundingBox())!
    expect(Math.abs(foot.y + foot.height - (at.y + at.height)), "the footer pinned at the sheet's foot").toBeLessThanOrEqual(1)
    expect(await missed(sheet, "button"), "the preview's controls").toEqual([])
  }
  await reviewShotInThemes(page, `${shot}-preview`)
  await press(copy)
  // The toast by its title, as the board specs read toasts (.toast-root): the live region (role status) that
  // speaks it says "Copy made" too.
  await expect(page.locator(".toast-root .toast-title"), "the copy said").toHaveText("Copy made")
  expect(copies, "the copy asked of this board's version").toEqual([{ board_uuid: BOARD, snapshot_id: "s2" }])
  await expect(page).toHaveURL(new RegExp(`/app/board/${COPY}`))
  await expect(page.getByText(COPY_TITLE).first(), "the copy opened, under the server's name for it").toBeVisible()
  await reviewShotInThemes(page, `${shot}-copied`)
}

test.describe("at 1280 with a mouse", () => {
  test.use({ viewport: { width: 1280, height: 800 } })
  test("an editor previews a version, goes back, and restores it into a copy that opens", async ({ page }) => {
    test.setTimeout(120_000)
    await previewThenCopy(page, false, "board-versions-1280")
  })
})

test.describe("on a phone", () => {
  test.use(PHONE)
  test("the preview is a sheet with its choices in a pinned footer, each taking a finger, at 390x844 with touch", async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width: 390, height: 844 })
    await previewThenCopy(page, true, "board-versions-390")
  })
})
