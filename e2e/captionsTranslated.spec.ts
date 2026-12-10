import { expect, test, type Locator, type Page, type Request, type TestInfo } from "@playwright/test"
import { fakeCallServer, type FakePerson } from "./fakeCallServer"
import { AI_READS, reviewShot, SAM, SHOT_THEMES, stubBackend } from "./stubbedApp"

// Translated live captions (meet-06, zoom-05 C2a): a member with AI picks "Captions in <language>" in
// the captions details (a drawer on a phone); FINAL lines go to POST /ai/translate as texts[], at most
// one request every 3 s; the overlay shows the translation, a tap or hover shows what was said, and the
// details say "Translated by <model>" (the server's own word). The API is stubbed (C1 3bdef483d).

const CH = "c0ffee00-0000-4000-8000-0000000000c2"
const SID = "5e550000-0000-4000-8000-0000000000c2"
const YOU: FakePerson = { identity: SAM.user_uuid, name: SAM.user_full_name }
const MAYA: FakePerson = { identity: "9a1c0000-0000-4000-8000-0000000000e1", name: "Maya Chen" }
const TOKEN = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: SAM.user_uuid, name: SAM.user_full_name, video: {} })).toString("base64url")}.c2lnbmF0dXJl`
const MODEL = "qwen3:4b-instruct"

async function inCall(page: Page, testInfo: TestInfo, press: (l: Locator) => Promise<void>) {
  const asked: { texts: string[]; target_language: string; at: number }[] = []
  await stubBackend(page, testInfo, {
    ...AI_READS,
    "/config/client": { msg: "ok", data: { features: { calls: true, ai: true }, transcription_mode: "backend", transcription_where: "server" } },
    "/ch/getCallToken": { msg: "ok", data: { token: TOKEN } },
    "/ch/channelBasicInfo": { msg: "ok", channel_info: { ch_uuid: CH, ch_name: "launch", ch_is_admin: false, ch_call_active: true } },
    "/calls/current": { msg: "ok", data: { live: true, session: { id: SID, people: [] }, you: { role: "participant", can: [] } } },
    "/ai/status": { msg: "ok", data: { enabled: true, provider: "ollama", model: MODEL } },
    "/ai/translate": (_url: URL, request: Request) => {
      const body = request.postDataJSON() as { texts: string[]; target_language: string }
      asked.push({ ...body, at: Date.now() })
      return { status: "success", data: { translations: body.texts.map((t) => `EN: ${t}`), model: MODEL } }
    },
  })
  const server = await fakeCallServer(page, {
    you: YOU,
    others: [MAYA],
    metadata: { transcription: { on: true, by: MAYA.name, byId: MAYA.identity, since: Date.now(), where: "server", kept: false } },
    room: CH,
  })
  await page.goto(`/app/meet/ch/${CH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await press(page.getByRole("button", { name: "Join now" }))
  await expect.poll(server.connected, { message: "the room connected to the fake call server", timeout: 30_000 }).toBe(true)
  const gotIt = page.locator("[data-captions-notice]").getByRole("button", { name: "Got it" })
  await expect(gotIt).toBeVisible({ timeout: 30_000 })
  await press(gotIt)
  const says = (id: string, text: string, isFinal = true) => server.sendData("lk.transcription", { id, text, isFinal }, MAYA.identity)
  return { asked, says }
}

// A guest at a meeting's link (zoom-09): the workspace has AI on, and still a guest sees no Captions in.
const KAI: FakePerson = { identity: "guest-9a1c0000-00c2", name: "Kai Lin", attributes: { "oc.role": "guest", "oc.can": "" } }
const KAI_TOKEN = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: KAI.identity, name: KAI.name, video: {} })).toString("base64url")}.c2lnbmF0dXJl`
const LINK = "mt-captions-c2"
async function asGuest(page: Page, testInfo: TestInfo, press: (l: Locator) => Promise<void>) {
  const asked: unknown[] = []
  await stubBackend(page, testInfo, {
    "/config/client": { msg: "ok", data: { features: { calls: true, ai: true } } },
    [`/guest/meet/${LINK}/join`]: { msg: "ok", data: { token: KAI_TOKEN, room: CH } },
    [`/guest/meet/${LINK}`]: { msg: "ok", data: { state: "live", available: true, title: "Launch review", workspace_name: "Acme" } },
    "/guest/calls/consent": { msg: "ok", data: { recorded: true } },
    "/ai/translate": (_url: URL, request: Request) => (asked.push(request.postDataJSON()), { status: "success", data: { translations: [], model: MODEL } }),
  })
  const server = await fakeCallServer(page, {
    you: KAI,
    others: [MAYA],
    room: CH,
    metadata: { transcription: { on: true, by: MAYA.name, byId: MAYA.identity, since: Date.now(), where: "server", kept: false } },
  })
  await page.addInitScript(() => localStorage.setItem("onecamp.captionsLanguage", "English"))
  await page.goto(`/guest/m/${LINK}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await page.getByLabel("Your name").fill(KAI.name)
  await press(page.getByRole("button", { name: "Join now" }))
  await expect.poll(server.connected, { message: "the guest's call connected to the fake call server", timeout: 60_000 }).toBe(true)
  const notice = page.locator("[data-captions-notice]")
  await expect(notice).toBeVisible({ timeout: 30_000 })
  const ok = notice.getByRole("button", { name: "OK" }).or(notice.getByRole("button", { name: "Got it" }))
  await press(ok.first())
  return { asked, says: (id: string, text: string) => server.sendData("lk.transcription", { id, text, isFinal: true }, MAYA.identity) }
}

async function shots(page: Page, name: string) {
  if (!process.env.SHOTS_DIR) return
  for (const theme of SHOT_THEMES) {
    await page.emulateMedia({ colorScheme: theme })
    await reviewShot(page, name, theme)
  }
  await page.emulateMedia({ colorScheme: "light" })
}

for (const [label, viewport, touch] of [
  ["at 1280", { width: 1280, height: 860 }, false],
  ["at 390 with touch", { width: 390, height: 844 }, true],
] as const) {
  test.describe(label, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch })
    const press = (l: Locator) => (touch ? l.tap({ timeout: 60_000 }) : l.click({ timeout: 60_000 }))
    const tag = touch ? "390" : "1280"

    test("a member picks Captions in English; final lines come back translated, the original on a tap, one request at a time", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const { asked, says } = await inCall(page, testInfo, press)
      await expect(page.locator("[data-captions]")).toBeVisible({ timeout: 30_000 })
      await says("m1", "hola a todos")
      await expect(page.locator("[data-captions]")).toContainText("hola a todos", { timeout: 30_000 })
      expect(asked, "nothing is translated before a language is picked").toHaveLength(0)
      await shots(page, `captions-translate-original-${tag}`)

      // The captions details: a popover at a computer, its bottom sheet on a phone (app/overlay.css 8); Captions in is there.
      await press(page.locator("[data-captions-pill]"))
      const details = page.locator("[data-captions-details]")
      await expect(details).toBeVisible()
      if (touch) await expect(page.getByRole("dialog").filter({ has: details })).toBeVisible()
      if (touch) {
        // MAIN 18 Nov (1): every choice shows without scrolling, the choices row within a thumb's reach.
        const sheet = page.getByRole("dialog", { name: "Captions are on" })
        // The sheet slides up for 300 ms (app/overlay.css 8, overlay-sheet-in): its place is read once it rests (V-1334: read mid-slide, the row's foot sat up to 21 px low).
        await sheet.evaluate((node) => Promise.all(node.getAnimations().map((a) => a.finished)))
        // "Stop captioning me" shows only when this browser captions the member (VideoConference's toggleMe); here the call's captions are hosted.
        for (const name of ["Turn off for everyone", /Captions in/]) await expect(sheet.getByRole("button", { name })).toBeInViewport()
        for (const choice of await sheet.locator("[data-captions-choices] button").all()) await expect(choice).toBeInViewport()
        expect(await sheet.evaluate((el) => el.scrollHeight <= el.clientHeight), "the sheet doesn't scroll").toBe(true)
        const row = await sheet.locator("[data-captions-choices]").boundingBox()
        expect(row, "the choices row").not.toBeNull()
        expect(row!.y, "the choices sit in the screen's lower half").toBeGreaterThan(844 / 2)
        expect(row!.y + row!.height, "the choices row is on screen").toBeLessThanOrEqual(844)
        await shots(page, `captions-details-sheet-${tag}`)
      }
      const choose = details.getByRole("button", { name: /Captions in/ })
      await expect(choose).toHaveText(/Original/)
      await press(choose)
      await shots(page, `captions-translate-choose-${tag}`)
      await press(page.getByRole("menuitemradio", { name: "English" }))

      // The line on screen is asked for once, by its words, for English; the overlay shows the answer.
      await expect.poll(() => asked.length, { timeout: 15_000 }).toBe(1)
      expect(asked[0].texts).toEqual(["hola a todos"])
      expect(asked[0].target_language).toBe("English")
      await expect(details).toContainText(`Translated by ${MODEL}`)
      await shots(page, `captions-translate-details-${tag}`)
      await page.keyboard.press("Escape")
      await expect(details).toBeHidden()
      // Escape gives the focus back to the pill (Radix); an outside tap leaves it where tapped (Radix's default, kept).
      await expect(page.locator("[data-captions-pill]")).toBeFocused()
      await shots(page, `captions-details-closed-${tag}`)
      const box = page.locator("[data-captions]")
      await expect(box).toContainText("EN: hola a todos", { timeout: 15_000 })
      await expect(box).not.toContainText(/^hola a todos/)

      // An interim line is never sent; three finals in a burst ride at most one more request in 3 s.
      await says("i1", "empe", false)
      await says("m2", "empezamos")
      await says("m3", "con la demo")
      await says("m4", "y luego preguntas")
      await expect(box).toContainText("EN: y luego preguntas", { timeout: 15_000 })
      expect(asked.flatMap((a) => a.texts)).not.toContain("empe")
      expect(asked.flatMap((a) => a.texts).filter((t) => t === "hola a todos"), "no line is asked twice").toHaveLength(1)
      for (let i = 1; i < asked.length; i++) expect(asked[i].at - asked[i - 1].at, "one request every 3 s at most").toBeGreaterThanOrEqual(2900)
      await expect(box).toContainText(/EN: hola a todos.*EN: empezamos.*EN: con la demo.*EN: y luego preguntas/)
      await shots(page, `captions-translate-line-${tag}`)

      // A tap (or a click) on the line shows what was said, under the translation.
      await press(box.getByRole("button", { name: /Show what was said/ }))
      await expect(box).toContainText("hola a todos empezamos con la demo y luego preguntas")
      await shots(page, `captions-translate-original-open-${tag}`)

      // The walk reads caption lag from each translated line's first paint.
      const marks = await page.evaluate(() => performance.getEntriesByType("mark").map((m) => m.name).filter((n) => n.startsWith("captions:")))
      expect(marks).toContain("captions:translated:m1")
      if (touch) expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    })

    test("a guest sees the captions as said and no Captions in, even with a language kept on the device", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const { asked, says } = await asGuest(page, testInfo, press)
      await says("g1", "hola a todos")
      const box = page.locator("[data-captions]")
      await expect(box).toContainText("hola a todos", { timeout: 30_000 })
      await press(page.locator("[data-captions-pill]"))
      const details = page.locator("[data-captions-details]")
      await expect(details).toBeVisible()
      await expect(details.getByRole("button", { name: /Captions in/ })).toHaveCount(0)
      await shots(page, `captions-translate-guest-${tag}`)
      await page.waitForTimeout(3500) // a tick's worth: a guest asks nothing
      expect(asked).toEqual([])
      await expect(box.getByRole("button", { name: /what was said/ })).toHaveCount(0)
    })
  })
}
