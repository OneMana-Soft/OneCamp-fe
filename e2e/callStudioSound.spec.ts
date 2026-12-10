import { writeFileSync } from "node:fs"
import { expect, test, type BrowserContextOptions, type Locator, type Page } from "@playwright/test"
import { reviewShotInThemes, stubBackend } from "./stubbedApp"
import { fakeCallServer, type FakePerson } from "./fakeCallServer"

// Studio sound (meet-08): a cheap ear listens to the call's microphone, and
// only a narrowband one (a Bluetooth headset's, nothing above 8 kHz) opens
// the gate, fetches Opus's bandwidth extension and fills its voice out. A
// fullband microphone is left untouched and the model is never fetched.
// Chromium's fake capture plays a voice-like WAV made here: a gliding
// sawtooth in syllables, at 48 kHz with every harmonic (fullband), or at
// 16 kHz, so nothing above 8 kHz reaches the call (narrowband).

const DEVICES = {
  computer: { viewport: { width: 1280, height: 800 } },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
} satisfies Record<string, BrowserContextOptions>

const ROOM = "/public/r/maya"
const GUEST: FakePerson = { identity: "guest-9a1c0000-00b8", name: "Gia Russo", attributes: { "oc.role": "guest", "oc.can": "" } }
const GUEST_TOKEN = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: GUEST.identity, name: GUEST.name, video: {} })).toString("base64url")}.c2lnbmF0dXJl`
const ANSWERS = {
  [ROOM]: { data: { state: "live", available: true, title: "Maya Chen's room", workspace_name: "Acme" } },
  [`${ROOM}/join`]: { msg: "ok", data: { token: GUEST_TOKEN, room: "call-room" } },
}
const MODEL = /\/calls\/vendor\/opus-bwe@1\.6\.1\/bwe-(simd-)?[0-9a-f]{8}\.wasm$/

/** 12 s of a voice-like sound as 16-bit mono PCM: harmonics of a gliding 110-180 Hz up to just under `rate` / 2. */
function voiceWav(path: string, rate: number) {
  const n = rate * 12
  const pcm = Buffer.alloc(44 + n * 2)
  let phase = 0
  for (let i = 0; i < n; i++) {
    const t = i / rate
    const f0 = 145 + 35 * Math.sin(2 * Math.PI * 0.7 * t)
    phase += (2 * Math.PI * f0) / rate
    let s = 0
    for (let k = 1; k * f0 < rate / 2 - 300; k++) s += Math.sin(k * phase) / k
    // Syllables: 300 ms of voice, 150 ms of pause.
    const env = t % 0.45 < 0.3 ? Math.sin((Math.PI * (t % 0.45)) / 0.3) : 0
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, 0.18 * env * s)) * 32767), 44 + i * 2)
  }
  pcm.write("RIFF", 0)
  pcm.writeUInt32LE(36 + n * 2, 4)
  pcm.write("WAVEfmt ", 8)
  pcm.writeUInt32LE(16, 16)
  pcm.writeUInt16LE(1, 20)
  pcm.writeUInt16LE(1, 22)
  pcm.writeUInt32LE(rate, 24)
  pcm.writeUInt32LE(rate * 2, 28)
  pcm.writeUInt16LE(2, 32)
  pcm.writeUInt16LE(16, 34)
  pcm.write("data", 36)
  pcm.writeUInt32LE(n * 2, 40)
  writeFileSync(path, pcm)
}

const press = (device: string, target: Locator) => (device === "phone" ? target.tap() : target.click())

/** The in-call panel with the sound choices: the phone's drawer, or the camera menu's panel. */
async function openPanel(device: string, page: Page) {
  if (device === "phone") {
    await press(device, page.getByRole("button", { name: "More call options" }))
    await press(device, page.getByRole("menuitem", { name: "Backgrounds and sound" }))
  } else {
    await page.getByRole("button", { name: "Choose a camera" }).click()
    await page.getByRole("menuitem", { name: "Background and touch-up…" }).click()
  }
  const picker = page.locator("[data-effects-picker]")
  await expect(picker).toBeVisible()
  return picker
}

for (const [device, use] of Object.entries(DEVICES)) {
  for (const mic of ["narrowband", "fullband"] as const) {
    test(`studio sound ${mic === "narrowband" ? "fills out a narrowband microphone's voice, and turns off" : "leaves a fullband microphone alone and never fetches the model"}, on a ${device}`, async ({ playwright }, testInfo) => {
      test.setTimeout(180_000)
      const wav = testInfo.outputPath(`${mic}.wav`)
      voiceWav(wav, mic === "narrowband" ? 16000 : 48000)
      const browser = await playwright.chromium.launch({
        args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`, "--autoplay-policy=no-user-gesture-required"],
      })
      try {
        const context = await browser.newContext({ ...use, permissions: ["camera", "microphone"] })
        // No Compute Pressure here, as in callLook.spec.ts: a loaded test machine's CPU pressure would have the
        // strain watch make Studio sound lighter mid-test, which is the watch working, not what this test checks.
        await context.addInitScript(() => {
          delete (window as { PressureObserver?: unknown }).PressureObserver
        })
        const page = await context.newPage()
        const fetched: string[] = []
        page.on("request", (r) => MODEL.test(new URL(r.url()).pathname) && fetched.push(r.url()))
        await stubBackend(page, testInfo, ANSWERS)
        const server = await fakeCallServer(page, { you: GUEST })
        await page.goto("/r/maya", { waitUntil: "domcontentloaded", timeout: 120_000 })
        await page.getByLabel("Your name").fill(GUEST.name)
        await press(device, page.getByRole("button", { name: "Join now" }))
        await expect.poll(server.connected, { message: "the guest's call connected to the fake call server", timeout: 60_000 }).toBe(true)

        if (mic === "fullband") {
          // Long enough for the gate to have opened twice over on a narrowband one.
          await page.waitForTimeout(8_000)
          expect(fetched, "a fullband microphone never fetches the model").toEqual([])
          const picker = await openPanel(device, page)
          await expect(picker.getByRole("switch", { name: "Studio sound" }), "on by default").toBeChecked()
          await expect(picker.locator("[data-studio-acting]"), "nothing to fill out").toHaveCount(0)
          return
        }

        await expect.poll(() => fetched.length, { message: "the narrowband microphone opens the gate and fetches the model", timeout: 30_000 }).toBeGreaterThan(0)
        expect(fetched, "one build of the model, once").toHaveLength(1)
        const picker = await openPanel(device, page)
        const studio = picker.getByRole("switch", { name: "Studio sound" })
        await expect(studio).toBeChecked()
        await expect(picker.locator("[data-studio-acting]")).toHaveText("Filling out your headset's voice now", { timeout: 30_000 })
        // Longer than a whole judging of the microphone (STUDIO_OPEN_MS and a tick): Studio stays on, it doesn't flap.
        await page.waitForTimeout(3_500)
        expect(await picker.locator("[data-studio-acting]").isVisible(), "still acting 3.5 s on (read once, no retry)").toBe(true)
        await studio.scrollIntoViewIfNeeded()
        await reviewShotInThemes(page, `studio-sound-acting-${device}`)

        await press(device, studio)
        await expect(studio).not.toBeChecked()
        await expect(picker.locator("[data-studio-acting]")).toHaveCount(0)
        await reviewShotInThemes(page, `studio-sound-off-${device}`)
        expect(JSON.parse((await page.evaluate(() => localStorage.getItem("onecamp.call.effects"))) ?? "{}")).toMatchObject({ studio: false })
        // No error is said for any of it.
        await expect(page.locator(".toast-root")).toHaveCount(0)
      } finally {
        await browser.close()
      }
    })
  }
}
