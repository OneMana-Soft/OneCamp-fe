import { writeFileSync } from "node:fs"
import { expect, test, type Page, type TestInfo } from "@playwright/test"
import * as Y from "yjs"
import { collabStub } from "./collabStub"
import { fakeCallServer, type FakePerson } from "./fakeCallServer"
import { SAM, stubBackend } from "./stubbedApp"

// A recording keeps the board on the stage (UXA6-2, item 26a), drawn as the call draws it, and never an empty frame
// (DESIGN-REVIEWER-8's two items; its spec, design-review-8/run/fe/e2e/dr8-recboard.spec.ts, is where this began).
// The recording's stage with a board that has a drawing on it, beside the live call's stage with the same board, at
// the recording's two sizes (720p, 1080p): the same zoom, so a note's words are as large as the call drew them. A
// board the collaboration service refuses, or never answers, gives the people back; so does a board the stage marks
// kept from recordings (its label keeps its exports in), with no socket opened for it. The call server is the fake
// one (fakeCallServer); the collaboration service is a stub that signs the socket in read-only and answers the sync
// with a few notes, a title, an arrow and a frame. Nothing leaves the machine: every request off localhost is aborted.
test.use({
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
  permissions: ["camera", "microphone"],
})
test.describe.configure({ mode: "serial" })

const DIR = process.env.SHOTS_DIR ?? "."
const BOARD = "b0a4d000-0000-4000-8000-0000000000d8"
const CH = "c0ffee00-0000-4000-8000-0000000000cc"
const SID = "5e550000-0000-4000-8000-0000000000ac"
const PRIYA: FakePerson = { identity: "9a1c0000-0000-4000-8000-0000000000a1", name: "Priya Shah" }
const DAN: FakePerson = { identity: "9a1c0000-0000-4000-8000-0000000000a2", name: "Dan Okafor" }
const MEI: FakePerson = { identity: "9a1c0000-0000-4000-8000-0000000000a3", name: "Mei Lin" }
const RECORDER: FakePerson = { identity: "EG_recboard", name: "Recording" }
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJ2aWRlbyI6e319.c2lnbmF0dXJl"

// ---- the board's drawing ----
let seq = 0
const base = (id: string, type: string, x: number, y: number, width: number, height: number, more: Record<string, unknown> = {}) => ({
  id, type, x, y, width, height, angle: 0, strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2,
  strokeStyle: "solid", roughness: 0, opacity: 100, groupIds: [], frameId: null, index: `a${(seq++).toString(36)}`, roundness: null,
  seed: 1000 + seq, version: 1, versionNonce: 2000 + seq, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false, ...more,
})
const textEl = (id: string, x: number, y: number, text: string, fontSize: number, more: Record<string, unknown> = {}) => {
  const lines = text.split("\n")
  const width = Math.max(...lines.map((l) => l.length)) * fontSize * 0.55
  return base(id, "text", x, y, width, lines.length * fontSize * 1.25, {
    text, originalText: text, fontSize, fontFamily: 5, textAlign: "left", verticalAlign: "top", containerId: null, autoResize: true, lineHeight: 1.25, ...more,
  })
}
const FILLS = { yellow: ["#FFF6D6", "#B98200", "#7A5200"], green: ["#E6F6EC", "#2F9E5B", "#1D6A3C"], red: ["#FCE8EF", "#D9467C", "#962556"], blue: ["#E7EFFC", "#3B7DDD", "#1E4E9A"] } as const
function note(id: string, x: number, y: number, text: string, colour: keyof typeof FILLS, frameId: string | null) {
  const [fill, edge, ink] = FILLS[colour]
  const rect = base(id, "rectangle", x, y, 180, 180, { backgroundColor: fill, strokeColor: edge, strokeWidth: 1, roundness: { type: 3 }, frameId, boundElements: [{ type: "text", id: `${id}-t` }], customData: { kind: "note" } })
  const t = textEl(`${id}-t`, x + 12, y + 12, text, 20, { strokeColor: ink, containerId: id, frameId, textAlign: "center", verticalAlign: "middle" })
  return [rect, { ...t, x: x + 12, width: 156 }]
}
function drawing(): Record<string, unknown>[] {
  seq = 0
  const els: Record<string, unknown>[] = []
  els.push(base("frame-1", "frame", -40, -120, 940, 620, { name: "Launch retro", strokeColor: "#bbb", backgroundColor: "transparent" }))
  els.push(textEl("title", 0, -90, "Launch retro: what we learnt", 36, { frameId: "frame-1" }))
  const cols: [string, keyof typeof FILLS][] = [["Went well", "green"], ["To improve", "red"], ["Ideas", "blue"], ["Actions", "yellow"]]
  const notes: string[][] = [
    ["Demo day landed on time", "Docs were ready early"],
    ["Too many late reviews", "Flaky e2e on Fridays"],
    ["A weekly design read", "Record every demo"],
    ["Priya: review rota", "Dan: fix the e2e"],
  ]
  cols.forEach(([head, colour], i) => {
    const x = i * 220
    els.push(textEl(`h${i}`, x, -20, head, 24, { frameId: "frame-1" }))
    notes[i].forEach((t, j) => els.push(...note(`n${i}${j}`, x, 30 + j * 200, t, colour, "frame-1")))
  })
  els.push(base("arrow-1", "arrow", 190, 120, 30, 0, { points: [[0, 0], [30, 0]], lastCommittedPoint: null, startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: "arrow", elbowed: false, frameId: "frame-1" }))
  els.push(base("frame-2", "frame", 1000, -120, 600, 400, { name: "Next steps", strokeColor: "#bbb" }))
  els.push(textEl("ns", 1040, -60, "Ship v2.82 on Friday", 28, { frameId: "frame-2" }))
  return els
}
function boardDoc(): Y.Doc {
  const doc = new Y.Doc()
  const m = doc.getMap<Record<string, unknown>>("elements")
  doc.transact(() => {
    for (const el of drawing()) m.set(el.id as string, el)
  })
  return doc
}

/** Every request off this machine is refused, and counted. */
async function stayLocal(page: Page) {
  const off: string[] = []
  await page.route(
    (u) => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname),
    (route) => {
      off.push(route.request().url().replace(/\?.*/, ""))
      return route.abort()
    },
  )
  return off
}

// ---- measuring ----
/** The board's frame, the stage's focus and strip, what shows that can be pressed, and the drawing's zoom (a note's fill measured on the canvas). */
async function measure(page: Page) {
  return page.evaluate(() => {
    const rect = (sel: string) => {
      const e = document.querySelector(sel)
      if (!e) return null
      const r = e.getBoundingClientRect()
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }
    }
    const visible = (e: Element) => {
      const r = e.getBoundingClientRect()
      const s = getComputedStyle(e)
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0
    }
    const board = document.querySelector("[data-call-board]")
    const pressable = board ? [...board.querySelectorAll("button, [role=toolbar], [role=button], input, select, a[href]")].filter(visible).map((e) => `${e.tagName.toLowerCase()}:${(e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40)}`) : []
    const pills = board ? [...board.querySelectorAll("[data-board-bar] > *")].filter(visible).map((e) => (e.textContent || "").trim().slice(0, 40)) : []
    // A yellow note's fill (#FFF6D6) on the static canvas: its width in pixels over 180 is the zoom.
    let zoom: number | null = null
    let noteBox: number[] | null = null
    const canvas = board?.querySelector("canvas.excalidraw__canvas.static") as HTMLCanvasElement | null
    if (canvas) {
      const ctx = canvas.getContext("2d")
      if (ctx) {
        const { width, height } = canvas
        const d = ctx.getImageData(0, 0, width, height).data
        let minX = 1e9, maxX = -1, minY = 1e9, maxY = -1
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4
            if (Math.abs(d[i] - 0xff) < 3 && Math.abs(d[i + 1] - 0xf6) < 3 && Math.abs(d[i + 2] - 0xd6) < 3) {
              if (x < minX) minX = x
              if (x > maxX) maxX = x
              if (y < minY) minY = y
              if (y > maxY) maxY = y
            }
          }
        const dpr = canvas.width / canvas.getBoundingClientRect().width
        if (maxX > 0) {
          // Two yellow notes stack in one column: the width is one note's.
          zoom = Math.round(((maxX - minX + 1) / dpr / 180) * 100) / 100
          noteBox = [minX, minY, maxX, maxY].map((v) => Math.round(v / dpr))
        }
      }
    }
    const strip = rect("[data-stage-strip]")
    const frame = rect("[data-call-board]")
    const overlap = strip && frame ? Math.max(0, Math.min(strip.x + strip.w, frame.x + frame.w) - Math.max(strip.x, frame.x)) * Math.max(0, Math.min(strip.y + strip.h, frame.y + frame.h) - Math.max(strip.y, frame.y)) : 0
    return {
      viewport: [innerWidth, innerHeight],
      frame,
      focus: rect("[data-stage-focus]"),
      strip,
      stripOverBoard: overlap,
      tiles: document.querySelectorAll("[data-stage-tile]").length,
      elements: document.querySelector("[data-board-elements]")?.getAttribute("data-board-elements") ?? null,
      pending: document.querySelectorAll("[data-canvas-pending]").length,
      pills,
      pressable,
      zoom,
      noteBox,
      noteText: zoom ? Math.round(20 * zoom * 10) / 10 : null,
      dark: document.documentElement.classList.contains("dark"),
    }
  })
}
async function shoot(page: Page, name: string) {
  const out: Record<string, unknown> = {}
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await page.waitForTimeout(700)
    await page.screenshot({ path: `${DIR}/${name}-${theme}.png` })
    out[theme] = await measure(page)
  }
  await page.emulateMedia({ colorScheme: "light" })
  writeFileSync(`${DIR}/${name}.json`, JSON.stringify(out, null, 1))
  return out
}

// ---- the recording ----
async function recording(page: Page, metadata: Record<string, unknown>, { delay = 0, mode = "ok" as "ok" | "deny" | "silent" } = {}) {
  const off = await stayLocal(page)
  await page.routeWebSocket(/.*/, () => {})
  const collab = await collabStub(page, boardDoc(), { delay, mode })
  const server = await fakeCallServer(page, { you: RECORDER, others: [PRIYA, DAN, MEI], metadata })
  await page.goto(`/call-recording-layout#lk=${encodeURIComponent("ws://127.0.0.1:7991")}&t=${encodeURIComponent(JWT)}&b=${encodeURIComponent("recboard-recorder-board-token")}`)
  return { off, collab, server }
}

/** The live call's stage with the same board, as a member who doesn't present sees it. */
async function liveCall(page: Page, testInfo: TestInfo) {
  await stayLocal(page)
  await stubBackend(page, testInfo, {
    "/config/client": { msg: "ok", data: { features: { calls: true } } },
    "/ch/getCallToken": { msg: "ok", data: { token: JWT } },
    "/ch/channelBasicInfo": { msg: "ok", channel_info: { ch_uuid: CH, ch_name: "launch", ch_is_admin: false, ch_call_active: true } },
    "/calls/current": { msg: "ok", data: { live: true, session: { id: SID, people: [] }, you: { role: "participant", can: [] } } },
    "/board/getBoardList": { msg: "Success", pageCount: 1, data: { boards: [], count: 0 } },
    "/auth/token": { data: { token: "e2e-sam" } },
  })
  await collabStub(page, boardDoc())
  const server = await fakeCallServer(page, { you: { identity: SAM.user_uuid, name: SAM.user_full_name }, others: [PRIYA, DAN, MEI], metadata: { board: { uuid: BOARD, by: PRIYA.identity, draw: "presenter", guests: false } } })
  await page.goto(`/app/meet/ch/${CH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await page.getByRole("button", { name: "Join now" }).click({ timeout: 60_000 })
  await expect.poll(server.connected, { timeout: 30_000 }).toBe(true)
  await expect(page.locator("[data-board-elements]")).not.toHaveAttribute("data-board-elements", "0", { timeout: 60_000 })
}

const WHOLE = { board: { uuid: BOARD, by: PRIYA.identity, draw: "everyone", guests: true } }

for (const [w, h] of [[1280, 720], [1920, 1080]] as const) {
  test(`at ${w}x${h}, the recording frames the board as the call does, in light and dark`, async ({ page, browser }, testInfo) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: w, height: h })
    const { off } = await recording(page, WHOLE)
    await expect(page.locator(`[data-call-board="${BOARD}"]`)).toBeVisible({ timeout: 60_000 })
    await expect(page.locator("[data-board-elements]")).not.toHaveAttribute("data-board-elements", "0", { timeout: 60_000 })
    await page.waitForTimeout(1500)
    const rec = (await shoot(page, `rec-whole-${w}`)) as Record<"light" | "dark", Awaited<ReturnType<typeof measure>>>

    // The call, in a window as wide as the recording's and as tall as the call's top bar and dock need.
    const call = await browser.newContext({ viewport: { width: w, height: h + 140 }, permissions: ["camera", "microphone"] })
    const live = await call.newPage()
    await liveCall(live, testInfo)
    await live.waitForTimeout(3000)
    const seen = (await shoot(live, `live-whole-${w}`)) as Record<"light" | "dark", Awaited<ReturnType<typeof measure>>>
    await call.close()

    for (const theme of ["light", "dark"] as const) {
      const [r, c] = [rec[theme], seen[theme]]
      expect(r.zoom, `${theme}: the recording's zoom (the call's ${c.zoom})`).not.toBeNull()
      expect(r.zoom, `${theme}: the recording draws the board at the call's zoom`).toBe(c.zoom)
      expect(r.noteText, `${theme}: a note's 20 px words`).toBe(c.noteText)
      expect(r.frame?.w, `${theme}: the board's frame is as wide as the call's`).toBe(c.frame?.w)
      expect(r.pressable, `${theme}: nothing to press in the recording`).toEqual([])
      expect(r.stripOverBoard, `${theme}: the people beside the board, never over it`).toBe(0)
    }
    expect(off, "requests off this machine").toEqual([])
  })
}

test("at a phone's width, the board takes the whole stage, in light and dark", async ({ page }) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await recording(page, WHOLE)
  await expect(page.locator("[data-board-elements]")).not.toHaveAttribute("data-board-elements", "0", { timeout: 60_000 })
  await page.waitForTimeout(1500)
  const m = (await shoot(page, "rec-whole-390")) as Record<"light" | "dark", Awaited<ReturnType<typeof measure>>>
  expect(m.light.tiles).toBe(0)
  expect(m.dark.tiles).toBe(0)
})

// A board that doesn't open never leaves an empty frame in a recording: the people come back for it.
for (const [mode, within] of [
  ["deny", 8_000],
  ["silent", 16_000],
] as const) {
  test(`a board the collaboration service ${mode === "deny" ? "refuses" : "never answers"} gives the people back`, async ({ page }) => {
    test.setTimeout(150_000)
    await page.setViewportSize({ width: 1280, height: 720 })
    const t0 = Date.now()
    const { collab } = await recording(page, WHOLE, { mode })
    // The board went up and asked the service: a refusal can take it down before a look at the page sees it, so the
    // sign-in it asked says so; one never answered stays up until it is given up.
    if (mode === "deny") await expect.poll(() => collab.auth, { timeout: 60_000 }).toBeGreaterThan(0)
    else await expect(page.locator(`[data-call-board="${BOARD}"]`)).toBeVisible({ timeout: 60_000 })
    // The people stand beside the board while it waits; once it is given up, they have the stage alone.
    await expect(page.locator("[data-call-board]")).toHaveCount(0, { timeout: within })
    await expect(page.locator("[data-stage-layout]")).toHaveAttribute("data-stage-layout", "grid")
    await expect(page.locator("[data-stage-tile]")).toHaveCount(3)
    await page.screenshot({ path: `${DIR}/rec-${mode}-1280-people.png` })
    writeFileSync(`${DIR}/rec-${mode}-1280.json`, JSON.stringify({ peopleAfterMs: Date.now() - t0, ...(await measure(page)) }, null, 1))
  })
}

test("a board the stage marks kept from recordings is never opened: the people are drawn", async ({ page }) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1280, height: 720 })
  const { collab } = await recording(page, { board: { ...WHOLE.board, kept_from_recordings: true } })
  await expect(page.locator("[data-stage-tile]")).toHaveCount(3, { timeout: 60_000 })
  await page.waitForTimeout(2000)
  await expect(page.locator("[data-call-board]")).toHaveCount(0)
  await expect(page.locator("[data-stage-layout]")).toHaveAttribute("data-stage-layout", "grid")
  expect(collab.auth, "sign-ins at the collaboration service").toBe(0)
  await page.screenshot({ path: `${DIR}/rec-kept-1280.png` })
})
