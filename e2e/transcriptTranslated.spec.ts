import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test"
import { AI_READS, SAM, reviewShot, reviewShotInThemes, stubBackend, translatedRead } from "./stubbedApp"

// zoom-05 C2b: a recording's transcript in a language the member picks, by the
// workspace's own model. Translate sits beside Export (a drawer at 390, 44 px
// rows); the panel's own read asks ?lang=; each read translates at most 50
// lines and the rest wait, so the panel says "Translating… N to go" and reads
// again, one at a time and 3 s apart, until none wait; then it names the
// server's model. A translated line shows the original on a tap. Export asks
// in that language once none wait; a 409 says the server's sentence with Try
// again. A member without AI sees no Translate. The API is stubbed (C1,
// 3bdef483d, isn't on the demo yet).

const CH = { ch_uuid: "0c4a0000-0000-4000-8000-0000000000e7", ch_name: "launch" }
const EG = "EG_translate01"
const STARTED = Math.floor(Date.now() / 1000) - 2 * 86_400
const MAYA = { user_uuid: "5e1f0000-0000-4000-8000-0000000000a2", user_name: "maya", user_full_name: "Maya Chen" }
const MODEL = "qwen3:4b-instruct"
const WAIT = "Some lines are still being translated. Try again in a moment."
const line = (uid: string, who: typeof MAYA, text: string, seconds: number) => ({
  uid,
  transcript_from: { ...who, user_profile_object_key: "" },
  transcript_text: text,
  transcript_timestamp: 0,
  transcript_offset_ms: seconds * 1000,
})
const LINES = [line("0x1", SAM, "Morning, everyone.", 1), line("0x2", MAYA, "Let's ship it on Friday.", 6), line("0x3", MAYA, "The beta notes go out Monday.", 10)]
const WORDS = { msg: "ok", data: { recording_transcript: LINES, transcript_count: 3, recording_stared_at: new Date(STARTED * 1000).toISOString() }, pageCount: 1 }
// A long call: 120 lines, which Export in a language takes three batches to finish (MAIN 05:49).
const LONG = Array.from({ length: 120 }, (_, i) => line(`0x${(i + 1).toString(16)}`, i % 2 ? MAYA : SAM, i ? `Point ${i + 1} of the launch plan.` : "Morning, everyone.", i * 4 + 1))
const LONG_WORDS = { msg: "ok", data: { recording_transcript: LONG.slice(0, 20), transcript_count: 120, recording_stared_at: new Date(STARTED * 1000).toISOString() }, pageCount: 6 }
const SPANISH: Record<string, string> = { "0x1": "Buenos días a todos.", "0x2": "Enviémoslo el viernes.", "0x3": "Las notas de la beta salen el lunes." }

type Asked = { reads: { at: number; lang: string | null }[]; exports: URL[]; exportedAt: number[]; release: () => void }

// waits: what each export in a language answers before the file: lines still to go (a 409 with the server's count).
async function open(page: Page, testInfo: TestInfo, { ai = true, words = WORDS, waits = [2] }: { ai?: boolean; words?: typeof WORDS; waits?: number[] } = {}): Promise<Asked> {
  let released = false
  const asked: Asked = { reads: [], exports: [], exportedAt: [], release: () => (released = true) }
  await page.addInitScript(() => {
    if (localStorage.getItem("ui-theme") === null) localStorage.setItem("ui-theme", "system")
  })
  await stubBackend(page, testInfo, {
    ...(ai ? AI_READS : {}),
    "/config/client": { msg: "ok", data: { features: { calls: true, ai } } },
    "/user/sidebarNav": { msg: "ok", data: { ...SAM, user_channels: [], user_dms: [], user_projects: [] } },
    "/ch/channelBasicInfo/": { msg: "ok", channel_info: { ch_uuid: CH.ch_uuid, ch_name: CH.ch_name, ch_is_admin: 0 } },
    "/ch/getRecordingList/": { msg: "ok", channel_info: { recordings: [], has_more: false, is_member: 1 } },
    // The read in a language: the first translates one line and leaves two waiting; they wait until the test releases them.
    "/getRecordingTranscript/": (url: URL) => {
      const lang = url.searchParams.get("lang")
      asked.reads.push({ at: Date.now(), lang })
      if (!lang) return words
      const first = asked.reads.filter((r) => r.lang).length === 1
      return translatedRead(words, lang, MODEL, first || !released ? { "0x1": SPANISH["0x1"] } : SPANISH)
    },
  })
  // The file is a file: a language's exports find lines waiting (409, the server's count) as `waits` says, then the file.
  await page.route(
    (url) => url.pathname.includes("/getRecordingTranscript/") && url.searchParams.has("format"),
    async (route) => {
      if (route.request().method() === "OPTIONS") return route.fallback()
      const url = new URL(route.request().url())
      asked.exports.push(url)
      asked.exportedAt.push(Date.now())
      const cors = { "access-control-allow-origin": route.request().headers()["origin"] ?? "", "access-control-allow-credentials": "true", "access-control-expose-headers": "Content-Disposition" }
      const nth = asked.exports.filter((u) => u.searchParams.get("lang")).length
      if (url.searchParams.get("lang") && nth <= waits.length) {
        await route.fulfill({ status: 409, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ msg: WAIT, pending: waits[nth - 1] }) })
        return
      }
      await route.fulfill({
        status: 200,
        headers: { ...cors, "content-type": "application/x-subrip; charset=utf-8", "content-disposition": `attachment; filename="launch call (Spanish).srt"` },
        body: "1\n00:00:01,000 --> 00:00:03,000\nBuenos días a todos.\n",
      })
    },
  )
  await page.goto(`/app/channel/${CH.ch_uuid}/recording?play=${EG}&at=0&media=0`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(page.getByRole("dialog").locator("[data-transcript]")).toContainText("Morning, everyone.", { timeout: 60_000 })
  return asked
}

const player = (page: Page) => page.getByRole("dialog").first()

async function noSideways(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }))
  expect(scroll).toBeLessThanOrEqual(client)
}

async function tall(l: Locator) {
  expect((await l.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
}

for (const [width, height, phone] of [
  [1280, 860, false],
  [390, 844, true],
] as const) {
  const press = (l: Locator) => (phone ? l.tap() : l.click())

  test.describe(`a call's transcript in another language, at ${width}`, () => {
    test.use({ viewport: { width, height }, isMobile: phone, hasTouch: phone, contextOptions: { reducedMotion: "reduce" } })

    test("Translate reads in the language picked, again 3 s apart while lines wait, then names the model; the original is a tap away; Export asks in it", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const asked = await open(page, testInfo)
      const translate = player(page).getByRole("button", { name: "Translate" })
      if (phone) await tall(translate)
      await press(translate)
      const menu = page.getByRole("menu")
      await expect(menu.getByRole("menuitemradio", { name: "Spanish" })).toBeVisible()
      await expect(menu.getByRole("menuitemradio").first()).toHaveText("Original")
      if (phone) {
        // A drawer: the screen's width, on its bottom edge, its rows a finger's size.
        const box = (await menu.boundingBox())!
        expect(box.width).toBeGreaterThanOrEqual(width - 2)
        expect(box.y + box.height).toBeGreaterThanOrEqual(height - 2)
        await tall(menu.getByRole("menuitemradio", { name: "Spanish" }))
        await noSideways(page)
        await reviewShotInThemes(page, "z05c2b-menu")
      } else await reviewShot(page, "z05c2b-menu", "light")
      await press(menu.getByRole("menuitemradio", { name: "Spanish" }))

      // The panel's own read, in Spanish: one line comes translated, two wait.
      const status = player(page).getByRole("status").filter({ hasText: /Translating…|Translated by/ })
      await expect(status).toHaveText("Translating… 2 to go")
      await expect(player(page).getByText("Buenos días a todos.")).toBeVisible()
      await expect(player(page).getByText("Let's ship it on Friday.")).toBeVisible()
      expect(asked.reads.find((r) => r.lang)?.lang).toBe("Spanish")
      await noSideways(page)
      await reviewShotInThemes(page, "z05c2b-pending")

      // It reads again while lines wait: 3 s apart at least.
      await expect.poll(() => asked.reads.filter((r) => r.lang).length, { timeout: 15_000 }).toBeGreaterThanOrEqual(3)
      const langReads = asked.reads.filter((r) => r.lang)
      for (let i = 1; i < langReads.length; i++) expect(langReads[i].at - langReads[i - 1].at).toBeGreaterThanOrEqual(2_900)

      // The rest come: the model's name, every line in Spanish, and no more reads.
      asked.release()
      await expect(status).toHaveText(`Translated by ${MODEL}`, { timeout: 15_000 })
      await expect(player(page).getByText("Enviémoslo el viernes.")).toBeVisible()
      const done = asked.reads.filter((r) => r.lang).length
      await page.waitForTimeout(7_000)
      expect(asked.reads.filter((r) => r.lang).length).toBe(done)
      await reviewShotInThemes(page, "z05c2b-translated")

      // What was said, a tap away.
      await press(player(page).getByRole("button", { name: "Show original" }).first())
      await expect(player(page).getByText("Morning, everyone.")).toBeVisible()
      if (phone) await tall(player(page).getByRole("button", { name: "Show translation" }).first())
      await reviewShotInThemes(page, "z05c2b-original")

      // Export in Spanish: the server still finishing (409) is said with its count, and asked again; then the file.
      await press(player(page).getByRole("button", { name: "Export" }))
      const saved = page.waitForEvent("download")
      await press(page.getByRole("menu").getByRole("menuitem", { name: "SubRip (.srt)" }))
      await expect(page.getByRole("menu").getByRole("status")).toHaveText("Translating… 2 lines to go")
      expect((await saved).suggestedFilename()).toBe("launch call (Spanish).srt")
      await expect(player(page).getByRole("alert")).toHaveCount(0)
      expect(asked.exports.at(-1)?.searchParams.get("format")).toBe("srt")
      expect(asked.exports.at(-1)?.searchParams.get("lang")).toBe("Spanish")
    })

    test("Export in a language: a 120-line transcript takes three batches; it asks again 3 s apart, says how many lines are to go, and saves the file", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const asked = await open(page, testInfo, { words: LONG_WORDS, waits: [70, 20] })
      await press(player(page).getByRole("button", { name: "Translate" }))
      await press(page.getByRole("menu").getByRole("menuitemradio", { name: "Spanish" }))
      await expect(player(page).getByRole("status")).toBeVisible()

      const exportButton = player(page).getByRole("button", { name: "Export" })
      if (phone) await tall(exportButton)
      await press(exportButton)
      const saved = page.waitForEvent("download", { timeout: 30_000 })
      await press(page.getByRole("menu").getByRole("menuitem", { name: "SubRip (.srt)" }))
      const menu = page.getByRole("menu")
      const said = menu.getByRole("status")
      await expect(said).toHaveText("Translating… 70 lines to go")
      if (phone) await tall(menu.getByRole("menuitem", { name: "Cancel" }))
      await noSideways(page)
      await reviewShotInThemes(page, "z05c2b-export-progress")
      await expect(said).toHaveText("Translating… 20 lines to go", { timeout: 10_000 })
      expect((await saved).suggestedFilename()).toBe("launch call (Spanish).srt")

      // Three asks in Spanish, at least 3 s after each answer; none after the file.
      const inSpanish = asked.exports.filter((u) => u.searchParams.get("lang") === "Spanish")
      expect(inSpanish.map((u) => u.searchParams.get("format"))).toEqual(["srt", "srt", "srt"])
      for (let i = 1; i < asked.exportedAt.length; i++) expect(asked.exportedAt[i] - asked.exportedAt[i - 1]).toBeGreaterThanOrEqual(2_900)
      await page.waitForTimeout(4_000)
      expect(asked.exports).toHaveLength(3)
      await expect(menu).toHaveCount(0)
    })

    test("Export in a language stops when it's cancelled: nothing is asked after", async ({ page }, testInfo) => {
      test.setTimeout(120_000)
      const asked = await open(page, testInfo, { words: LONG_WORDS, waits: [70, 70, 70, 70] })
      await press(player(page).getByRole("button", { name: "Translate" }))
      await press(page.getByRole("menu").getByRole("menuitemradio", { name: "Spanish" }))
      await press(player(page).getByRole("button", { name: "Export" }))
      await press(page.getByRole("menu").getByRole("menuitem", { name: "SubRip (.srt)" }))
      await expect(page.getByRole("menu").getByRole("status")).toHaveText("Translating… 70 lines to go")
      await press(page.getByRole("menu").getByRole("menuitem", { name: "Cancel" }))
      await expect(page.getByRole("menu")).toHaveCount(0)
      const n = asked.exports.length
      await page.waitForTimeout(7_000)
      expect(asked.exports).toHaveLength(n)
    })

    test("a member without AI sees no Translate, and the panel's reads ask for no language", async ({ page }, testInfo) => {
      const asked = await open(page, testInfo, { ai: false })
      await expect(player(page).getByRole("button", { name: "Export" })).toBeVisible()
      await expect(player(page).getByRole("button", { name: "Translate" })).toHaveCount(0)
      expect(asked.reads.every((r) => r.lang === null)).toBe(true)
      await noSideways(page)
      await reviewShotInThemes(page, "z05c2b-no-ai")
    })
  })
}
