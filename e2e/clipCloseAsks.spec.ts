import { expect, test, type Locator, type Page } from "@playwright/test"

import { VIEWS, openChannel } from "./channelPage"
import { SHOT_THEMES, reviewShot } from "./stubbedApp"

// UX review A19: a clip being recorded, or recorded and not attached, was
// dropped by an outside click, Escape or a swipe. The recorder asks first
// (components/ui/unsavedClose): Keep editing keeps it recording, under a
// confirm whose tap closes nothing; Discard closes it. The
// microphone is a tone, an oscillator's stream, which the browser's own
// MediaRecorder records.

function tone() {
  const make = async () => {
    const ctx = new AudioContext()
    const osc = ctx.createOscillator()
    const out = ctx.createMediaStreamDestination()
    osc.connect(out)
    osc.start()
    return out.stream
  }
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: make, enumerateDevices: async () => [] }, configurable: true })
}

for (const scheme of SHOT_THEMES) {
  for (const view of VIEWS) {
    test(`a clip being recorded asks before a close drops it, at ${view.name}, ${scheme}`, async ({ browser }, testInfo) => {
      test.setTimeout(240_000)
      const tab = await openChannel(browser, testInfo, view, scheme, () => ({}), (t: Page) => t.addInitScript(tone))
      const press = (l: Locator) => (view.phone ? l.tap() : l.click())
      // The computer's composer has Record (a menu, or held to dictate); the phone's, Add to the message.
      const record = tab.getByRole("button", { name: "Record", exact: true })
      await press((await record.isVisible()) ? record : tab.getByRole("button", { name: "Add to the message" }))
      await press(tab.getByRole("menuitem", { name: /Record a clip/ }))
      const dialog = tab.locator("[data-clip-dialog]")
      await press(dialog.getByRole("button", { name: "Start recording" }))
      await expect(dialog.getByRole("button", { name: "Stop" })).toBeVisible({ timeout: 30_000 })

      // Outside it: a click or a tap on the scrim, and Escape on a computer.
      const closes: [string, () => Promise<unknown>][] = [
        ["the scrim", () => (view.phone ? tab.touchscreen.tap(195, 12) : tab.mouse.click(12, 12))],
        ...(view.phone ? [] : ([["Escape", () => tab.keyboard.press("Escape")]] as [string, () => Promise<unknown>][])),
      ]
      const ask = tab.getByRole("alertdialog", { name: "Discard your unsaved clip?" })
      for (const [how, close] of closes) {
        await close()
        await expect(ask, how).toContainText("There's no other copy.")
        if (how === "the scrim") {
          // The clip's room bar (data-clip-progress) eases to each new length for as long as it records, so the page
          // never rests: for the shot its ease is off, and it steps instead.
          await dialog.locator("[data-clip-progress]").evaluate((el) => void ((el as HTMLElement).style.transition = "none"))
          await reviewShot(tab, "clip-close-ask", scheme)
        }
        await press(ask.getByRole("button", { name: "Keep editing" }))
        await expect(ask).toHaveCount(0)
        await expect(dialog.getByRole("button", { name: "Stop" }), how).toBeVisible()
      }
      await closes[0][1]()
      await press(ask.getByRole("button", { name: "Discard", exact: true }))
      await expect(dialog).toHaveCount(0)
      await tab.context().close()
    })
  }
}
