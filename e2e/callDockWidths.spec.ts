import { expect, test, type Page, type TestInfo } from "@playwright/test"
import { fakeCallServer, type FakePerson } from "./fakeCallServer"
import { SAM, stubBackend } from "./stubbedApp"

// The dock between a tablet and a laptop (UX review A26d, 8 Dec 2026): from
// 768 px the stage is wide (@3xl) and the dock draws every control a host has,
// about fifteen, near 870 px across. Between 768 and 860 px wide it may run
// past the window's edge, and Leave, its last control, with it. A host's dock
// with AI, captions, polls, rooms, a hand and picture-in-picture, in light and
// in dark: every control in the window, Leave within reach.
test.use({
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
  permissions: ["camera", "microphone"],
})

const CH = "c0ffee00-0000-4000-8000-0000000000e6"
const SID = "5e550000-0000-4000-8000-0000000000e6"
const HOST: FakePerson = { identity: SAM.user_uuid, name: SAM.user_full_name, attributes: { "oc.role": "host", "oc.can": "mute,mute_all,breakouts" } }
const PRIYA: FakePerson = { identity: "9a1c0000-0000-4000-8000-0000000000a1", name: "Priya Shah" }
const TOKEN = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: SAM.user_uuid, name: SAM.user_full_name, video: {} })).toString("base64url")}.c2lnbmF0dXJl`
// 768 to 860: the floating dock with More (components/livekit/VideoControls WIDE); 900 to 1024: the whole dock.
const WIDTHS = [768, 800, 860, 900, 960, 1024]

async function hostInCall(page: Page, testInfo: TestInfo) {
  await stubBackend(page, testInfo, {
    "/config/client": { msg: "ok", data: { features: { calls: true, ai: true } } },
    "/ch/getCallToken": { msg: "ok", data: { token: TOKEN } },
    "/ch/channelBasicInfo": { msg: "ok", channel_info: { ch_uuid: CH, ch_name: "launch", ch_is_admin: true, ch_call_active: true } },
    "/calls/current": { msg: "ok", data: { live: true, session: { id: SID, people: [] }, you: { role: "host", can: ["breakouts"] } } },
  })
  const server = await fakeCallServer(page, { you: HOST, others: [PRIYA] })
  await page.goto(`/app/meet/ch/${CH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await page.getByRole("button", { name: "Join now" }).click({ timeout: 60_000 })
  await expect.poll(server.connected, { message: "the room connected to the fake call server", timeout: 30_000 }).toBe(true)
  await expect(page.locator("[data-call-dock]")).toBeVisible({ timeout: 30_000 })
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`a host's dock keeps every control and Leave in the window from 768 to 1024 px, ${colorScheme}`, async ({ page }, testInfo) => {
    test.setTimeout(150_000)
    await page.emulateMedia({ colorScheme })
    await page.setViewportSize({ width: 1280, height: 800 })
    await hostInCall(page, testInfo)
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 })
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      const leave = page.locator("[data-call-dock]").getByRole("button", { name: "Leave call" })
      await expect(leave, `Leave at ${width}`).toBeVisible()
      await expect(leave, `Leave at ${width} is in the window`).toBeInViewport({ ratio: 1 })
      // Every control the dock draws, none past either edge.
      const out = await page.locator("[data-call-dock]").evaluate((dock) => {
        const vw = document.documentElement.clientWidth
        return Array.from(dock.querySelectorAll("button"))
          .filter((b) => b.getClientRects().length > 0 && getComputedStyle(b).visibility !== "hidden")
          .map((b) => ({ name: b.getAttribute("aria-label") ?? b.textContent ?? "", r: b.getBoundingClientRect() }))
          .filter(({ r }) => r.width > 0 && (r.left < 0 || r.right > vw + 0.5))
          .map(({ name, r }) => `${name} ${Math.round(r.left)}-${Math.round(r.right)} of ${vw}`)
      })
      expect(out, `controls past the window at ${width}`).toEqual([])
      // Nothing scrolls sideways to reach them.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `no sideways scroll at ${width}`).toBe(true)
    }
  })
}
