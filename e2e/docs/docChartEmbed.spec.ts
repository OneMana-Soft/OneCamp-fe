import { expect, test, type Locator, type Page } from "@playwright/test"
import * as Y from "yjs"

import { SAM, stubBackend } from "../stubbedApp"
import { CollabRelay } from "./collabRelay"
import { openDocWith } from "./docWith"

// V-1320 (FAIL fix, 21 Nov 2026): a doc's chart block (chart-embed.ts) is a
// tiptap extension, in every editor's core chunk, so it never imports the
// chart's code or its fetch: the block's view comes with its own import(), and
// the block hands the view over once the view's ready() has the chart's code
// in (lib/lazy/svgChartGuard). A doc that shows a chart for the first time
// still draws it at once, with no chart room first, at 1280 and on a phone.
// So does a guest's doc (guest/d), whose page re-cut the chart's group: its
// chart block comes with the doc, and draws at once too (CR-533 F1).

const DOC = "0b13200b-1320-4132-8132-b1320b1320b1"
const GUEST_DOC = "0b13200b-1320-4132-8132-b1320b1320b2"
const GUEST_LINK = "ChartEmbedGuest1320abcd"
const SPEC = JSON.stringify({ type: "bar", title: "Signups by week", labels: ["W1", "W2", "W3"], series: [{ name: "Signups", values: [12, 30, 21] }] })

async function pasteHtml(body: Locator, html: string) {
  await body.evaluate((el, h) => {
    const data = new DataTransfer()
    data.setData("text/html", h)
    data.setData("text/plain", "")
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
  }, html)
}

/** Notes in the page once a chart room ([data-chart-room], components/charts/chartRoom) shows in a chart block. Run in the page. */
function watchRooms() {
  const w = window as unknown as { __roomSeen?: boolean }
  w.__roomSeen = false
  const seen = () => {
    if (document.querySelector(".chart-embed [data-chart-room]")) w.__roomSeen = true
  }
  new MutationObserver(seen).observe(document, { childList: true, subtree: true })
}

const roomSeen = (page: Page) => page.evaluate(() => Boolean((window as unknown as { __roomSeen?: boolean }).__roomSeen))

/** Whether a chart room has shown in a chart block since this was called. */
async function watchForRoom(page: Page): Promise<() => Promise<boolean>> {
  await page.evaluate(watchRooms)
  return () => roomSeen(page)
}

const SCREENS = [
  ["computer", { width: 1280, height: 900 }],
  ["phone", { width: 390, height: 844, isMobile: true, hasTouch: true }],
] as const

for (const [form, screen] of SCREENS) {
  test(`a doc's first chart block draws its chart at once, with no chart room first (${form})`, async ({ browser }, testInfo) => {
    test.setTimeout(150_000)
    const relay = new CollabRelay()
    const tab = await openDocWith(browser, testInfo, relay, SAM, { id: DOC, title: "Launch plan", body: "<p>Signups so far.</p>" }, {}, screen)
    const { page, body } = tab
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {})

    const roomSeen = await watchForRoom(page)
    const line = body.locator("p").first()
    if (form === "phone") await line.tap()
    else await line.click()
    await page.keyboard.press("End")
    await pasteHtml(body, `<div data-type="chart" data-spec='${SPEC}'></div>`)

    const block = body.locator(".chart-embed")
    await expect(block.locator("[data-svg-chart]"), "the chart is drawn in its block").toBeVisible({ timeout: 30_000 })
    expect(await roomSeen(), "no chart room showed before the chart").toBe(false)
    await expect(block.locator("[data-chart-failed]")).toHaveCount(0)
    const box = await block.boundingBox()
    expect(box && box.width <= screen.width, "the block fits the screen").toBe(true)
    await tab.close()
  })
}

for (const [form, screen] of SCREENS) {
  test(`a guest's doc draws its chart block at once, with no chart room first (${form})`, async ({ browser }, testInfo) => {
    test.setTimeout(150_000)
    const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL || "http://localhost:3001"), viewport: { width: screen.width, height: screen.height }, isMobile: "isMobile" in screen, hasTouch: "hasTouch" in screen })
    const page = await context.newPage()
    // The doc as the server keeps it: a line, then the chart block (the chart div's node, its spec as written).
    const relay = new CollabRelay()
    const line = new Y.XmlElement("paragraph")
    line.insert(0, [new Y.XmlText("Signups so far.")])
    const chart = new Y.XmlElement("chartEmbed")
    chart.setAttribute("spec", SPEC)
    relay.doc(GUEST_DOC).getXmlFragment("default").insert(0, [line, chart])
    await stubBackend(page, testInfo, {
      [`/guest/collab/${GUEST_LINK}`]: {
        msg: "ok",
        data: { collab_token: "guest", document_name: GUEST_DOC, resource_type: "doc", resource_id: GUEST_DOC, capability: "view", title: "Launch plan", workspace_name: "Acme Studio" },
      },
      [`/guest/doc-comments/${GUEST_LINK}`]: { msg: "ok", data: { capability: "view", workspace_name: "Acme Studio", comments: [] } },
    })
    await relay.attach(page, "guest")
    // Watched from the page's start: the guest's doc arrives with its chart block already in it.
    await page.addInitScript(watchRooms)
    const crashes: string[] = []
    page.on("pageerror", (e) => crashes.push(e.message))
    await page.goto(`/guest/d/${GUEST_LINK}`, { waitUntil: "domcontentloaded", timeout: 120_000 })

    await expect(page.getByText("Signups so far."), "the guest's doc is open").toBeVisible({ timeout: 60_000 })
    const block = page.locator(".chart-embed")
    await expect(block.locator("[data-svg-chart]"), "the chart is drawn in its block").toBeVisible({ timeout: 30_000 })
    expect(await roomSeen(page), "no chart room showed before the chart").toBe(false)
    await expect(block.locator("[data-chart-failed]")).toHaveCount(0)
    const box = await block.boundingBox()
    expect(box && box.width <= screen.width, "the block fits the screen").toBe(true)
    expect(crashes, "the guest page threw").toEqual([])
    await context.close()
  })
}
