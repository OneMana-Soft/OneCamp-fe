import { expect, test, type Locator, type Page, type Route } from "@playwright/test"
import { arrow, frame, note, ordered } from "../scripts/fluidity/fakeBoard.mjs"
import { cameraOf, drawnBox, openBoard } from "./boardOpen"
import { boardRoom, boxOf, overlap } from "./boxes"
import { missed } from "./touchTarget"

// ASK AI ON A SELECTION OR A FRAME (claude-boards-03, claude-boards-02 3), and its openers' AI gate (V-1341).
// In Ask AI's panel a scope chip says what the AI reads: the selection, the frame it sits in, or the whole board.
// "Ask about this" answers from the notes in scope and names them (a press selects one); "What's missing?" on a flow
// suggests steps as drafts that stay in the panel, nothing on the board, until Keep. On a workspace with AI off the
// board offers no Ask AI at all. /board/aiAsk is stubbed here; until the server has it, a 404 is one calm line.

const PHONE = { hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 390, height: 844 } }
const DESKTOP = { viewport: { width: 1280, height: 800 } }
const PANEL = "[data-board-ai]"

// A flow of two notes in a frame, joined by an arrow, and a loose note beside it.
const FLOW = () => {
  const [signUp, signUpWords] = note("signup", 40, 140, "Sign up")
  const [pay, payWords] = note("pay", 300, 140, "Pay")
  const loose = note("ship", 40, 420, "Ship by Friday")
  return ordered([frame("f1", "Checkout", [signUp, signUpWords, pay, payWords]), signUp, signUpWords, pay, payWords, arrow("a1", signUp, pay), ...loose])
}

// Three notes grouped in a frame (a press on one selects all three) and two loose notes: Selection and This frame
// read three, Whole board five.
const LAUNCH = () => {
  const grouped = [note("site", 40, 140, "Site copy"), note("press", 240, 140, "Press list"), note("price", 440, 140, "Pricing page")].flat()
  for (const e of grouped) e.groupIds = ["g1"]
  return ordered([frame("f1", "Launch", grouped), ...grouped, ...note("hire", 40, 420, "Hire a designer"), ...note("ship", 240, 420, "Ship by Friday")])
}

type Sent = { mode: string; question?: string; items: { id: string; text: string }[]; links?: { from: string; to: string }[] }
type Step = { text: string; after_id?: string; before_id?: string }
const STEPS: Step[] = [{ text: "Verify email", after_id: "signup-label", before_id: "pay-label" }, { text: "Send a receipt", after_id: "pay-label" }]
/**
 * /board/aiAsk: an answer citing Pay and Sign up, or the steps a flow misses (the status given instead, or another answer
 * or other steps). Like a model that reads the flow it is sent, it never offers a step whose words the flow holds.
 */
async function stubAsk(page: Page, status = 200, reply: { answer?: string; steps?: Step[]; decline?: boolean } = {}): Promise<Sent[]> {
  const sent: Sent[] = []
  await page.route(/\/board\/aiAsk$/, async (route: Route) => {
    const body = route.request().postDataJSON() as Sent
    sent.push(body)
    if (status !== 200) return route.fulfill({ status, contentType: "text/plain", body: "404 page not found" })
    const held = new Set(body.items.map((i) => i.text))
    // A decline (V-1687) cites nothing and names what it read: every id sent, in the order sent, as the server does.
    const data =
      body.mode !== "ask"
        ? { steps: (reply.steps ?? STEPS).filter((s) => !held.has(s.text)) }
        : reply.decline
          ? { answer: reply.answer, cites: [], checked: body.items.map((i) => i.id) }
          : { answer: reply.answer ?? "Paying comes right after signing up.", cites: ["pay-label", "signup-label"], checked: [] }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ msg: "ok", data }) })
  })
  return sent
}

/** /board/aiCluster: two themes over what was sent, and a summary mind map of them (or the status given). */
async function stubCluster(page: Page, status = 200): Promise<{ items: { id: string; text: string }[] }[]> {
  const sent: { items: { id: string; text: string }[] }[] = []
  await page.route(/\/board\/aiCluster$/, async (route: Route) => {
    const body = route.request().postDataJSON() as { items: { id: string; text: string }[] }
    sent.push(body)
    if (status !== 200) return route.fulfill({ status, contentType: "application/json", body: JSON.stringify({ msg: "The AI could not group these notes." }) })
    const ids = body.items.map((i) => i.id)
    const nodes = ["Launch", "Words on the page", "People"].map((label, i) => ({ id: `n${i}`, label, shape: "rectangle", x: 0, y: 0, w: 140, h: 50, bgColor: "#FFFFFF" }))
    const data = {
      title: "Launch",
      synthesis: "The launch needs its words and its people.",
      clusters: [
        { theme: "Words on the page", summary: "Copy and pricing", item_ids: ids.slice(0, 2) },
        { theme: "People", summary: "Who does it", item_ids: ids.slice(2) },
      ],
      graph: { type: "mindmap", nodes, edges: [{ from: "n0", to: "n1" }, { from: "n0", to: "n2" }] },
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ msg: "ok", data }) })
  })
  return sent
}

// By its label, not its role: on a phone the open panel is a modal drawer, which hides the board's chrome from roles.
const opener = (page: Page, phone: boolean) => page.locator(`${phone ? "[data-board-phone-actions]" : "[data-board-chrome]"} button[aria-label="Ask AI"]`).first()
const press = (target: Locator, phone: boolean) => (phone ? target.tap() : target.click())
const shot = (page: Page, name: string, phone: boolean) => page.screenshot({ path: test.info().outputPath(`${name}-${phone ? 390 : 1280}.png`) })

/**
 * V-1525: where the board now draws element `id` against the room the open panel leaves: "in the room" when it is whole
 * on the canvas, under the board's top bars and tool row (boardRoom), and clear of the panel (the floating card at 1280,
 * the sheet at 390); else what is wrong.
 */
async function inOpenRoom(page: Page, canvas: Awaited<ReturnType<typeof openBoard>>, id: string): Promise<string> {
  const el = canvas.synced().find((e) => e.id === id)
  const box = el && (await drawnBox(page, canvas, el))
  if (!box) return "not drawn"
  const room = await boardRoom(page)
  const panel = await page.locator(PANEL).boundingBox()
  if (box.y < room.top - 1) return `its top ${box.y} is over the bars' foot ${room.top}`
  if (box.y + box.height > room.bottom + 1) return `its foot ${box.y + box.height} is under the room's ${room.bottom}`
  if (box.x < canvas.x - 1 || box.x + box.width > canvas.x + canvas.width + 1) return `it is off the canvas (${box.x} to ${box.x + box.width})`
  if (panel && overlap(box, panel)) return `it is under the panel (${JSON.stringify(panel)})`
  return "in the room"
}

for (const phone of [false, true]) {
  const at = phone ? "390 touch" : "1280"
  test.describe(at, () => {
    test.use(phone ? PHONE : DESKTOP)

    test("V-1341: with AI off the board offers no Ask AI, and never fetches the panel", async ({ page }) => {
      await openBoard(page, { ai: false, elements: FLOW() })
      await expect(page.locator(phone ? "[data-board-phone-actions]" : "[data-board-chrome]").first()).toBeVisible()
      await expect(page.locator('button[aria-label="Ask AI"]')).toHaveCount(0)
      await expect(page.locator(PANEL)).toHaveCount(0)
    })

    for (const theme of ["light", "dark"] as const) {
      test(`Ask about this reads the selection alone, answers with the notes it used, and a press on one centres it beside the panel (${theme})`, async ({ page }) => {
        test.setTimeout(90_000)
        const sent = await stubAsk(page)
        // The demo's note on its shared account, dismissed as a visitor does once: up, on a phone, it leaves next to no
        // room between the board's bars and the sheet for any note to show in.
        await page.addInitScript(() => localStorage.setItem("onecamp:demo-shared-note-seen", "1"))
        const canvas = await openBoard(page, { ai: true, theme, elements: FLOW() })
        // Select the loose note, then open Ask AI: the chip reads Selection.
        if (phone) await page.touchscreen.tap(canvas.x + 130, canvas.y + 510)
        else await page.mouse.click(canvas.x + 130, canvas.y + 510)
        await press(opener(page, phone), phone)
        const panel = page.locator(PANEL)
        await expect(panel).toBeVisible()
        const chips = panel.getByRole("radiogroup", { name: "What the AI reads" })
        await expect(chips.getByRole("radio", { name: "Selection" })).toHaveAttribute("aria-checked", "true")
        for (const r of await chips.getByRole("radio").all()) expect((await r.boundingBox())?.height ?? 0).toBeGreaterThan(0)

        const question = panel.getByRole("textbox", { name: "Ask about this" })
        await press(question, phone)
        await question.fill("When do we ship?")
        await press(panel.getByRole("button", { name: "Ask", exact: true }), phone)
        await expect(panel.locator("[data-board-ai-answer]")).toContainText("Paying comes right after signing up.")
        expect(sent[0]).toMatchObject({ mode: "ask", question: "When do we ship?", items: [{ id: "ship-label", text: "Ship by Friday" }] })

        // Whole board: every note's words; the cited notes come back as chips.
        await press(chips.getByRole("radio", { name: "Whole board" }), phone)
        await press(panel.getByRole("button", { name: "Ask", exact: true }), phone)
        await expect.poll(() => sent.length).toBe(2)
        expect(sent[1].items.map((i) => i.id).sort()).toEqual(["pay-label", "ship-label", "signup-label"])
        const cite = panel.locator("[data-board-ai-answer]").getByRole("button", { name: "Pay" })
        await expect(cite).toBeVisible()
        await page.waitForTimeout(400)
        await shot(page, `ask-answer-cites-${theme}`, phone)
        // A press on a cited note selects it on the board; the panel stays with its answer. V-1525: the note comes to
        // the middle of what the open panel leaves in view, not to the canvas's, which the panel covers at both widths.
        await press(cite, phone)
        await expect(panel.locator("[data-board-ai-answer]")).toBeVisible()
        await expect.poll(async () => { const c = await cameraOf(page); return !!c && (c.scrollX !== 0 || c.scrollY !== 0) }, { timeout: 10_000 }).toBe(true)
        await expect.poll(() => inOpenRoom(page, canvas, "pay"), { timeout: 10_000 }).toBe("in the room")
        await shot(page, `cite-centred-${theme}`, phone)
      })
    }

    for (const theme of ["light", "dark"] as const) {
      test(`V-1687: a decline names the notes it checked as chips; a press on one selects it, and nothing scrolls sideways (${theme})`, async ({ page }) => {
        test.setTimeout(90_000)
        const decline = "The notes don't say what the print vendor costs."
        const sent = await stubAsk(page, 200, { answer: decline, decline: true })
        await page.addInitScript(() => localStorage.setItem("onecamp:demo-shared-note-seen", "1"))
        await openBoard(page, { ai: true, theme, elements: FLOW() })
        // Nothing selected: the scope is the whole board.
        await press(opener(page, phone), phone)
        const panel = page.locator(PANEL)
        await expect(panel).toBeVisible()
        const chips = panel.getByRole("radiogroup", { name: "What the AI reads" })
        await expect(chips.getByRole("radio", { name: "Whole board" })).toHaveAttribute("aria-checked", "true")
        const question = panel.getByRole("textbox", { name: "Ask about this" })
        await press(question, phone)
        await question.fill("How much is the print vendor?")
        await press(panel.getByRole("button", { name: "Ask", exact: true }), phone)
        const answer = panel.locator("[data-board-ai-answer]")
        await expect(answer).toContainText(decline)

        // The Checked row names every note it read, in the order they were sent, and no From row.
        const row = answer.locator('[data-board-ai-notes="Checked"]')
        await expect(row).toBeVisible()
        await expect(row.getByRole("button")).toHaveText(sent[0].items.map((i) => i.text))
        expect(sent[0].items.map((i) => i.id).sort()).toEqual(["pay-label", "ship-label", "signup-label"])
        await expect(answer.locator('[data-board-ai-notes="From"]')).toHaveCount(0)
        // The chips wrap inside the panel (a drawer at 390): the page never scrolls sideways.
        const box = await panel.boundingBox()
        for (const c of await row.getByRole("button").all()) {
          const b = await c.boundingBox()
          expect(b && box && b.x >= box.x - 1 && b.x + b.width <= box.x + box.width + 1).toBe(true)
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
        if (phone) expect(await missed(row, "button", { scroll: true })).toEqual([])
        await page.waitForTimeout(400)
        await shot(page, `ask-decline-checked-${theme}`, phone)

        // A press on one selects that note on the board: the scope chip now offers, and reads, the selection.
        await press(row.getByRole("button", { name: "Pay" }), phone)
        await expect(chips.getByRole("radio", { name: "Selection" })).toHaveAttribute("aria-checked", "true")
        await expect(row).toBeVisible()
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
      })
    }

    for (const theme of ["light", "dark"] as const) {
      test(`What's missing? on a frame's flow lists drafts; Keep puts one in the frame, Drop forgets one (${theme})`, async ({ page }) => {
        test.setTimeout(90_000)
        const sent = await stubAsk(page)
        const canvas = await openBoard(page, { ai: true, theme, elements: FLOW() })
        if (phone) await page.touchscreen.tap(canvas.x + 130, canvas.y + 230)
        else await page.mouse.click(canvas.x + 130, canvas.y + 230)
        await press(opener(page, phone), phone)
        const panel = page.locator(PANEL)
        const chips = panel.getByRole("radiogroup", { name: "What the AI reads" })
        await press(chips.getByRole("radio", { name: "This frame" }), phone)
        await expect(chips.getByRole("radio", { name: "This frame" })).toHaveAttribute("aria-checked", "true")
        await shot(page, `scope-chip-${theme}`, phone)

        const missing = panel.getByRole("button", { name: "What's missing?" })
        await expect(missing).toBeEnabled()
        // What the collaboration server holds, element by element (a deleted one too): what reached everyone else.
        const held = () => canvas.synced().map((e) => `${e.id} ${e.type}${e.isDeleted ? " deleted" : ""}`).sort()
        const before = held()
        // Where each element sits and which frame holds it, before Keep (V-1207: Keep moves none of them).
        type Placed = { id: string; type: string; x: number; y: number; width: number; height: number; frameId?: string | null }
        const placed = () => canvas.synced() as unknown as Placed[]
        const where = (e: Placed) => `${e.x},${e.y} ${e.width}x${e.height} in ${e.frameId ?? "-"}`
        const was = new Map(placed().map((e) => [e.id, where(e)]))
        const f1Was = placed().find((e) => e.id === "f1")!
        await press(missing, phone)
        const drafts = panel.locator("[data-board-ai-drafts]")
        await expect(drafts.getByText("Verify email")).toBeVisible()
        await expect(drafts.getByText("Send a receipt")).toBeVisible()
        expect(sent[0]).toMatchObject({ mode: "missing", items: [{ id: "signup-label" }, { id: "pay-label" }], links: [{ from: "signup-label", to: "pay-label" }] })
        // Drafts only: the board holds what it held, the same elements of the same kinds, and no draft's words.
        await page.waitForTimeout(1500)
        expect(held()).toEqual(before)
        expect(canvas.synced().filter((e) => e.text === "Verify email" || e.text === "Send a receipt")).toEqual([])
        await shot(page, `drafts-keep-drop-${theme}`, phone)
        // Every draft control takes a finger: its 44px reach meets nothing else.
        if (phone) expect(await missed(drafts, "button", { scroll: true })).toEqual([])

        await press(drafts.getByRole("button", { name: 'Drop "Send a receipt"' }), phone)
        await expect(drafts.getByText("Send a receipt")).toHaveCount(0)
        await press(drafts.getByRole("button", { name: 'Keep "Verify email"' }), phone)
        await expect(panel.locator("[data-board-ai-drafts]")).toHaveCount(0)
        await expect(page.locator(".toast-root").getByText("Kept the step")).toBeVisible()
        // Keep writes exactly the kept step: its note (a box and its words) and its two arrows, Sign up to it and it
        // to Pay. The dropped one never arrives, and nothing is deleted.
        await expect.poll(() => held().length).toBe(before.length + 4)
        const added = canvas.synced().filter((e) => !before.some((h) => h.startsWith(`${e.id} `)))
        expect(added.map((e) => `${e.type}${e.isDeleted ? " deleted" : ""}`).sort()).toEqual(["arrow", "arrow", "rectangle", "text"])
        expect(added.find((e) => e.type === "text")?.text).toBe("Verify email")
        expect(held().filter((h) => !added.some((e) => h.startsWith(`${e.id} `)))).toEqual(before)
        // CR-551 F5: each new arrow starts and ends on the border of the note its binding names, not over its words.
        if (!phone) {
          type Geo = { id: string; type: string; x: number; y: number; width: number; height: number; points?: [number, number][]; startBinding?: { elementId: string } | null; endBinding?: { elementId: string } | null }
          const geo = canvas.synced() as unknown as Geo[]
          const onBorder = (x: number, y: number, id?: string) => {
            const b = geo.find((e) => e.id === id)
            return !!b && x >= b.x - 1 && x <= b.x + b.width + 1 && y >= b.y - 1 && y <= b.y + b.height + 1 && [x - b.x, x - b.x - b.width, y - b.y, y - b.y - b.height].some((d) => Math.abs(d) <= 1)
          }
          const arrows = geo.filter((e) => e.type === "arrow" && added.some((n) => n.id === e.id))
          expect(arrows).toHaveLength(2)
          for (const a of arrows) {
            const pts = a.points ?? [[0, 0]]
            const [first, last] = [pts[0], pts[pts.length - 1]]
            expect(onBorder(a.x + first[0], a.y + first[1], a.startBinding?.elementId), `${a.id} starts on its note's border`).toBe(true)
            expect(onBorder(a.x + last[0], a.y + last[1], a.endBinding?.elementId), `${a.id} ends on its note's border`).toBe(true)
          }
        }
        // V-1527: a step kept from This frame is the frame's. Its note and words carry the frame's id and sit inside it,
        // the frame grown to hold them if need be; nothing else moves or changes frame, and the frame only grows (V-1207).
        const f1 = placed().find((e) => e.id === "f1")!
        for (const e of placed().filter((p) => added.some((a) => a.id === p.id) && p.type !== "arrow")) {
          expect(e.frameId, `the kept ${e.type} is the frame's`).toBe("f1")
          const inside = e.x >= f1.x && e.y >= f1.y && e.x + e.width <= f1.x + f1.width && e.y + e.height <= f1.y + f1.height
          expect(inside, `the kept ${e.type} (${where(e)}) lies inside the frame (${where(f1)})`).toBe(true)
        }
        expect(f1.x <= f1Was.x && f1.y <= f1Was.y && f1.x + f1.width >= f1Was.x + f1Was.width && f1.y + f1.height >= f1Was.y + f1Was.height, "the frame only grows").toBe(true)
        expect(placed().filter((e) => e.id !== "f1" && was.has(e.id) && was.get(e.id) !== where(e)).map(where)).toEqual([])
        // The next What's missing? on the frame reads the kept step in its flow, so it is not offered again.
        await expect(chips.getByRole("radio", { name: "This frame" })).toHaveAttribute("aria-checked", "true")
        await press(missing, phone)
        await expect(drafts.getByText("Send a receipt")).toBeVisible()
        expect(sent[1].items.map((i) => i.text)).toContain("Verify email")
        await expect(drafts.getByText("Verify email")).toHaveCount(0)
        // CR-640 N5: the shot shows the kept step inside its frame, so what lies over it goes first: the panel (the card at
        // 1280, the sheet at 390: Close, or on a phone a tap on the scrim above the sheet), the Kept toast and, on a phone,
        // the selected note's toolbar (a tap on the board between Sign up and Pay, under them, drops the selection).
        if (phone) await page.touchscreen.tap(195, Math.max(8, ((await panel.boundingBox())?.y ?? 16) / 2))
        else await panel.getByRole("button", { name: "Close", exact: true }).click()
        await expect(panel).toHaveCount(0)
        await expect(page.getByText("Kept the step", { exact: true })).toHaveCount(0, { timeout: 15_000 })
        if (phone) {
          const [a, b] = await Promise.all(["signup", "pay"].map((id) => drawnBox(page, canvas, canvas.synced().find((e) => e.id === id)!)))
          await page.touchscreen.tap((a!.x + a!.width + b!.x) / 2, a!.y + a!.height + 24)
          await expect(page.getByRole("button", { name: "Make a task" })).toHaveCount(0)
        }
        await page.waitForTimeout(400)
        await shot(page, `kept-in-frame-${theme}`, phone)
      })
    }

    // V-1526: with a long answer and six drafts the computer's card stops under the board's top bar and Excalidraw's
    // tool row (CR-620 N3), its header and Close stay put and take a press, and the rest scrolls. A phone's sheet is as
    // it was: its header in view, its body scrolling, a tap on the scrim closing it.
    test.describe("full", () => {
      test.use(phone ? PHONE : { viewport: { width: 1280, height: 860 } })
      for (const theme of ["light", "dark"] as const) {
        test(`with an answer and drafts the panel's head stays under the bars and Close presses; the rest scrolls (${theme})`, async ({ page }) => {
          test.setTimeout(90_000)
          const answer = Array.from({ length: 5 }, () => "Paying comes right after signing up, then a receipt, then a welcome.").join(" ")
          const steps = ["Verify email", "Pick a plan", "Enter a card", "Send a receipt", "Say welcome", "Book a call"].map((text) => ({ text }))
          await stubAsk(page, 200, { answer, steps })
          await openBoard(page, { ai: true, theme, elements: FLOW() })
          await press(opener(page, phone), phone)
          const panel = page.locator(PANEL)
          await panel.getByRole("textbox", { name: "Ask about this" }).fill("What comes after paying?")
          await press(panel.getByRole("button", { name: "Ask", exact: true }), phone)
          await expect(panel.locator("[data-board-ai-answer]")).toContainText("then a welcome")
          if (phone) {
            // UX-REVIEW 7 Dec A15, gone already: every field in the panel is 16px on a touch screen (globals.css NO ZOOM
            // raises its text-body, text-sm and text-meta), so none zooms the page as it takes the focus.
            const sizes = await panel
              .locator('textarea, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])')
              .evaluateAll((els) => els.map((el) => `${el.getAttribute("aria-label") ?? el.getAttribute("placeholder")}: ${getComputedStyle(el).fontSize}`))
            expect(sizes.length).toBeGreaterThan(0)
            for (const size of sizes) expect(size).toMatch(/: 16px$/)
          }
          await press(panel.getByRole("button", { name: "What's missing?" }), phone)
          await expect(panel.locator("[data-board-ai-drafts]").getByText("Book a call")).toBeAttached()
          await expect(panel.locator("[data-board-ai-answer]")).toBeAttached()
          await page.waitForTimeout(400)
          const room = await boardRoom(page)
          const head = phone ? panel.locator("[data-sheet-header]") : panel.getByRole("button", { name: "Close", exact: true }).locator("..")
          const body = panel.locator(phone ? "[data-sheet-body]" : "[data-board-ai-body]")
          const top = await boxOf(head)
          const bars = await page.evaluate(() => {
            const foot = (s: string) => Math.max(0, ...Array.from(document.querySelectorAll(s), (e) => e.getBoundingClientRect()).filter((r) => r.width && r.height && r.top < innerHeight / 2).map((r) => r.bottom))
            return { topBar: foot("[data-board-top]"), toolRow: foot(".App-toolbar") }
          })
          console.log(`N3 ${phone ? 390 : 1280} ${theme}: head top ${top.y}, top bar foot ${bars.topBar}, tool row foot ${bars.toolRow}, room top ${room.top}`)
          if (!phone) {
            expect(top.y, "the head sits under the board's top bar").toBeGreaterThanOrEqual(bars.topBar)
            expect(top.y, "the head sits under Excalidraw's tool row").toBeGreaterThanOrEqual(bars.toolRow)
            expect(top.y, "the head sits under every bar on the board's top").toBeGreaterThanOrEqual(room.top)
          }
          // A phone's sheet is modal: grown tall, it rises over the bars and their scrim as it always has; its head stays on the screen.
          expect(top.y).toBeGreaterThanOrEqual(0)
          expect(top.y + top.height).toBeLessThanOrEqual(page.viewportSize()!.height)
          // Nothing is drawn over the head: what the page hits at its middle is the head (at 1280, Close at its own).
          const hits = (b: { x: number; y: number; width: number; height: number }, within: string) =>
            page.evaluate(([x, y, s]) => !!document.elementFromPoint(x as number, y as number)?.closest(s as string), [b.x + b.width / 2, b.y + b.height / 2, within] as const)
          expect(await hits(top, phone ? "[data-sheet-header]" : `${PANEL}`)).toBe(true)
          // The rest scrolls under the head, which stays where it is.
          expect(await body.evaluate((e) => e.scrollHeight > e.clientHeight + 1)).toBe(true)
          await body.evaluate((e) => e.scrollTo(0, e.scrollHeight))
          await expect.poll(() => body.evaluate((e) => e.scrollTop)).toBeGreaterThan(0)
          expect(await boxOf(head)).toEqual(top)
          await shot(page, `full-panel-${theme}`, phone)
          if (phone) {
            // The scrim over the board, above the sheet, closes it.
            await page.touchscreen.tap(195, Math.max(8, top.y / 2))
          } else {
            const close = await boxOf(panel.getByRole("button", { name: "Close", exact: true }))
            expect(await hits(close, `${PANEL} button[aria-label="Close"]`)).toBe(true)
            await page.mouse.click(close.x + close.width / 2, close.y + close.height / 2)
          }
          await expect(panel).toHaveCount(0)
        })
      }
    })

    test("with no flow in scope, What's missing? is off and its whole reason reads, wrapped, beside it", async ({ page }) => {
      await stubAsk(page)
      const [a, aWords] = note("idea", 40, 140, "Cheaper plan")
      const [b, bWords] = note("other", 300, 140, "Dark mode")
      await openBoard(page, { ai: true, elements: ordered([a, aWords, b, bWords]) })
      await press(opener(page, phone), phone)
      const panel = page.locator(PANEL)
      await expect(panel.getByRole("button", { name: "What's missing?" })).toBeDisabled()
      const reason = panel.getByText("Join two or more notes with an arrow to make a flow first.", { exact: true })
      await expect(reason).toBeVisible()
      expect(await reason.evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight + 1)).toBe(true)
    })

    test("until the server has /board/aiAsk, a 404 is one calm line in the panel and no toast", async ({ page }) => {
      await stubAsk(page, 404)
      await openBoard(page, { ai: true, elements: FLOW() })
      await press(opener(page, phone), phone)
      const panel = page.locator(PANEL)
      const question = panel.getByRole("textbox", { name: "Ask about this" })
      await question.fill("Anything?")
      await press(panel.getByRole("button", { name: "Ask", exact: true }), phone)
      await expect(panel.getByRole("status")).toHaveText("Ask about this isn't available on this server yet.")
      await expect(panel.getByRole("alert")).toHaveCount(0)
      await page.waitForTimeout(800)
      await expect(page.locator(".toast-root")).toHaveCount(0)
      // Escape in the question closes the panel, as it does in the prompt.
      await question.press("Escape")
      await expect(panel).toHaveCount(0)
    })

    // V-1498: each result names its scope, its themes are shown, and Refine diagram is the step after them, not
    // instead of them. One scope a run, in light or dark, so both themes meet every width.
    for (const [label, read, theme] of [["Selection", 3, "light"], ["This frame", 3, "dark"], ["Whole board", 5, "light"]] as const) {
      test(`Cluster on ${label} names what it read and shows the themes; Refine diagram comes after them (${theme})`, async ({ page }) => {
        test.setTimeout(90_000)
        const sent = await stubCluster(page)
        const canvas = await openBoard(page, { ai: true, theme, elements: LAUNCH() })
        if (phone) await page.touchscreen.tap(canvas.x + 130, canvas.y + 230)
        else await page.mouse.click(canvas.x + 130, canvas.y + 230)
        await press(opener(page, phone), phone)
        const panel = page.locator(PANEL)
        const chips = panel.getByRole("radiogroup", { name: "What the AI reads" })
        await expect(chips.getByRole("radio", { name: "Selection" })).toHaveAttribute("aria-checked", "true")
        await press(chips.getByRole("radio", { name: label }), phone)
        await expect(chips.getByRole("radio", { name: label })).toHaveAttribute("aria-checked", "true")
        await press(panel.getByRole("button", { name: "Cluster", exact: true }), phone)
        await expect.poll(() => sent.length).toBe(1)
        expect(sent[0].items).toHaveLength(read)

        // The themes stay on screen with the scope they read, and the panel is still the one Cluster was pressed in.
        await expect(panel.getByText("2 themes", { exact: true })).toBeVisible()
        await expect(panel.locator("[data-board-ai-read]")).toHaveText(`From ${label} · ${read} notes`)
        await expect(panel.getByText("Words on the page", { exact: true })).toBeVisible()
        await expect(panel.getByText("Generate with AI", { exact: true })).toBeVisible()
        await expect(panel.getByRole("button", { name: "Apply change" })).toHaveCount(0)
        await page.waitForTimeout(400)
        await shot(page, `cluster-${label.replace(" ", "-").toLowerCase()}-${theme}`, phone)

        // Refine diagram is the next step, from the themes.
        const refine = panel.getByRole("button", { name: "Refine diagram" })
        if (phone) expect(await missed(panel.locator("[data-board-ai-themes]"), "button", { scroll: true })).toEqual([])
        await press(refine, phone)
        await expect(panel.getByText("Refine diagram", { exact: true })).toBeVisible()
        await expect(panel.getByRole("button", { name: "Apply change" })).toBeVisible()
      })
    }

    test("Cluster on fewer than three notes says so and sends nothing; a refusal is the panel's one line, no themes", async ({ page }) => {
      const sent = await stubCluster(page, 400)
      const canvas = await openBoard(page, { ai: true, elements: LAUNCH() })
      if (phone) await page.touchscreen.tap(canvas.x + 130, canvas.y + 510)
      else await page.mouse.click(canvas.x + 130, canvas.y + 510)
      await press(opener(page, phone), phone)
      const panel = page.locator(PANEL)
      const cluster = panel.getByRole("button", { name: "Cluster", exact: true })
      await press(cluster, phone)
      await expect(panel.getByRole("alert")).toHaveText("Clustering needs three or more notes in scope. Select more, or choose Whole board.")
      expect(sent).toHaveLength(0)
      await press(panel.getByRole("radiogroup", { name: "What the AI reads" }).getByRole("radio", { name: "Whole board" }), phone)
      await press(cluster, phone)
      await expect.poll(() => sent.length).toBe(1)
      await expect(panel.getByRole("alert")).toBeVisible()
      await expect(panel.locator("[data-board-ai-read]")).toHaveCount(0)
      await expect(panel.getByText(/\d+ themes/)).toHaveCount(0)
    })
  })
}

test.describe("dark", () => {
  test.use(DESKTOP)
  test("the scope chip and the drafts read in dark", async ({ page }) => {
    await stubAsk(page)
    await openBoard(page, { ai: true, theme: "dark", elements: FLOW() })
    await page.locator('[data-board-chrome] button[aria-label="Ask AI"]').first().click()
    const panel = page.locator(PANEL)
    await panel.getByRole("button", { name: "What's missing?" }).click()
    await expect(panel.locator("[data-board-ai-drafts]").getByText("Verify email")).toBeVisible()
    await page.waitForTimeout(400)
    await page.screenshot({ path: test.info().outputPath("drafts-dark-1280.png") })
  })
})

test.describe("1280 by hand", () => {
  test.use(DESKTOP)

  // CR-565 F4: Excalidraw binds a hand-drawn arrow at pointer up in place (the same elements array), so the flow is read
  // again on the scene's version, not on a new array. The probe's steps, kept.
  test("an arrow drawn by hand between two notes, with the panel open, turns What's missing? on", async ({ page }) => {
    await stubAsk(page)
    // Small notes left of the panel (at 1280 it floats over x 500-1020), so the whole drag stays on the canvas.
    const [a, aWords] = note("idea", 790, 300, "Cheaper plan", { size: 100 })
    const [b, bWords] = note("other", 920, 300, "Dark mode", { size: 100 })
    const canvas = await openBoard(page, { ai: true, elements: ordered([a, aWords, b, bWords]) })
    await opener(page, false).click()
    const panel = page.locator(PANEL)
    const missing = panel.getByRole("button", { name: "What's missing?" })
    const noFlow = panel.getByText("Join two or more notes with an arrow to make a flow first.", { exact: true })
    await expect(missing).toBeDisabled()
    await expect(noFlow).toBeVisible()
    // The new arrow is selected once drawn, and the scope follows a selection unless the person chose: so a note is
    // selected first and Whole board chosen (a press on the only chip chooses nothing). The scope is then the same
    // before and after the arrow, and only the scene's version can turn the button on.
    await page.mouse.click(canvas.x + 820, canvas.y + 320)
    await expect(panel.getByRole("radio", { name: "Selection" })).toBeChecked()
    await panel.getByRole("radio", { name: "Whole board" }).click()
    await expect(panel.getByRole("radio", { name: "Whole board" })).toBeChecked()
    await page.locator('label:has([data-testid="toolbar-arrow"])').click()
    await page.mouse.move(canvas.x + 880, canvas.y + 350)
    await page.mouse.down()
    await page.mouse.move(canvas.x + 905, canvas.y + 350, { steps: 8 })
    await page.mouse.move(canvas.x + 930, canvas.y + 350, { steps: 8 })
    await page.mouse.up()
    type Bound = { type: string; startBinding?: { elementId: string } | null; endBinding?: { elementId: string } | null }
    const joined = () => (canvas.synced() as unknown as Bound[]).filter((e) => e.type === "arrow").map((e) => [e.startBinding?.elementId ?? null, e.endBinding?.elementId ?? null])
    await expect.poll(joined).toEqual([["idea", "other"]])
    await expect(panel).toBeVisible()
    await expect(missing).toBeEnabled()
    await expect(noFlow).toHaveCount(0)
  })

  // CR-640 F1: a cite press keeps a board zoomed past 100% at its zoom. Excalidraw's fitToContent caps a fit at 100%, so
  // the old call dropped the camera to 1; at 120% the 180 px note (216 px drawn) still fits the room the card leaves.
  test("on a board zoomed to 120%, a press on a cited note keeps the zoom and shows the note whole beside the panel", async ({ page }) => {
    test.setTimeout(90_000)
    await stubAsk(page)
    await page.addInitScript(() => localStorage.setItem("onecamp:demo-shared-note-seen", "1"))
    const canvas = await openBoard(page, { ai: true, elements: FLOW() })
    const zoomIn = page.getByRole("button", { name: "Zoom in" })
    await zoomIn.click()
    await zoomIn.click()
    await expect.poll(async () => (await cameraOf(page))?.zoom ?? 0, { timeout: 10_000 }).toBeCloseTo(1.2, 5)
    await opener(page, false).click()
    const panel = page.locator(PANEL)
    await expect(panel.getByRole("radio", { name: "Whole board" })).toHaveAttribute("aria-checked", "true")
    await panel.getByRole("textbox", { name: "Ask about this" }).fill("What order?")
    await panel.getByRole("button", { name: "Ask", exact: true }).click()
    const cite = panel.locator("[data-board-ai-answer]").getByRole("button", { name: "Pay" })
    await expect(cite).toBeVisible()
    const was = (await cameraOf(page))!
    await cite.click()
    await expect.poll(async () => { const c = await cameraOf(page); return !!c && (c.scrollX !== was.scrollX || c.scrollY !== was.scrollY || c.zoom !== was.zoom) }, { timeout: 10_000 }).toBe(true)
    expect((await cameraOf(page))!.zoom, "the board's zoom is kept").toBeCloseTo(1.2, 5)
    await expect.poll(() => inOpenRoom(page, canvas, "pay"), { timeout: 10_000 }).toBe("in the room")
    await page.waitForTimeout(400)
    await shot(page, "cite-zoomed-120-light", false)
  })
})
