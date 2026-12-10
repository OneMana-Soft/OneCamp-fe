import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test"
import { SAM, stubBackend } from "./stubbedApp"

// A hold on a task's check asks for the status picker (components/task/
// TaskCheck, hooks/useLongPress). A phone on its side (844x390, touch) gets
// the computer's list, which passes the picker, and the picker is a sheet
// rising from the bottom there; the finger was then over the sheet's
// "Cancelled", and lifting it pressed that row: POST /task/bulk cancelled the
// task (V-1826). In a real browser with no backend, light and dark: on its
// side the release changes nothing and the sheet stays for a choice; at 390
// the phone list's check, drawn at the screen's side, keeps its hold (the
// release completes nothing); at 1280 a mouse hold opens nothing and
// Alt-click asks for the picker. With SHOTS=<dir> each case is saved.

const P = "7b0c9a52-3d1e-4f6a-9b8c-2d3e4f5a6b7c"
const NONE = "0001-01-01T00:00:00Z"
const NAMES = [
  "Draft launch email", "Fix login redirect", "Review pricing copy", "Plan the webinar", "Update the roadmap", "Call the printer",
  "Book the venue", "Order the banners", "Write the FAQ", "Check the invoices", "Test the signup flow", "Ship the newsletter",
  "Prepare the demo", "Send the recap",
]

const views = [
  { name: "844x390", way: "with touch (a phone on its side)", viewport: { width: 844, height: 390 }, touch: true },
  { name: "390", way: "with touch", viewport: { width: 390, height: 844 }, touch: true },
  { name: "1280", way: "with a mouse", viewport: { width: 1280, height: 860 }, touch: false },
] as const
type View = (typeof views)[number]

const shoot = (tab: Page, name: string) => (process.env.SHOTS ? tab.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : Promise.resolve(Buffer.alloc(0)))

/** The project's list, opened; `writes` collects every task write the page sends. */
async function opened(browser: Browser, testInfo: TestInfo, view: View, scheme: "light" | "dark") {
  const context = await browser.newContext({
    baseURL: String(testInfo.project.use.baseURL), viewport: view.viewport, colorScheme: scheme,
    ...(view.touch ? { isMobile: true, hasTouch: true } : {}),
  })
  await context.addInitScript(() => {
    try {
      localStorage.setItem("oc_keys_tip_seen", "1")
      localStorage.setItem("onecamp:demo-lead-dismissed", "1")
    } catch {
      /* the tips then show, and the finger says what it met */
    }
  })
  const tab = await context.newPage()
  const writes: string[] = []
  tab.on("request", (r) => {
    const path = new URL(r.url()).pathname
    if (r.method() !== "GET" && r.method() !== "OPTIONS" && path.includes("/task")) writes.push(`${r.method()} ${path} ${String(r.postData() ?? "").slice(0, 100)}`)
  })
  const project = { project_uuid: P, project_name: "Website relaunch", project_is_admin: 1, project_is_member: 1, project_members: [SAM] }
  const task = (i: number) => ({
    task_uuid: `00000000-0000-4000-8000-9${String(i).padStart(11, "0")}`,
    task_name: NAMES[i], task_status: "todo", task_priority: "medium", task_label: "",
    task_due_date: NONE, task_start_date: NONE, task_created_at: "2026-10-01T09:00:00Z", task_deleted_at: NONE,
    task_sub_task_count: 0, task_comment_count: 0, task_assignee: SAM,
    task_project: { project_uuid: P, project_name: "Website relaunch" },
    task_access: { edit: true, delete: true, comment: true, log_time: true },
  })
  await stubBackend(tab, testInfo, {
    [`/project/taskList/${P}`]: { msg: "ok", data: { ...project, project_tasks: NAMES.map((_, i) => task(i)) } },
    [`/project/info/${P}`]: { msg: "ok", data: project },
    [`/project/${P}/statuses`]: { msg: "ok", data: null },
    [`/project/${P}/fields`]: { msg: "ok", data: { fields: [], can_edit: true } },
    [`/project/${P}/tags`]: { msg: "ok", data: [] },
    [`/project/${P}/updates`]: { msg: "ok", data: { updates: [], can_post: false } },
    [`/project/${P}/goals`]: { msg: "ok", data: { goals: [] } },
    [`/project/${P}/cycles`]: { msg: "ok", data: { cycles: [], can_edit: false } },
    [`/project/membersInfo/${P}`]: { msg: "ok", data: project },
    "/notices": { msg: "ok", data: { notices: [] } },
  })
  await tab.goto(`/app/project/${P}?tab=list`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(tab.getByRole("button", { name: `Mark ${NAMES[0]} complete` })).toBeVisible({ timeout: 60_000 })
  await tab.waitForTimeout(1_500)
  return { context, tab, writes }
}

/** What a finger at `at` meets: the element, and the row or button it sits in. */
const under = (tab: Page, at: { x: number; y: number }) =>
  tab.evaluate((p) => {
    const hit = document.elementFromPoint(p.x, p.y) as HTMLElement | null
    const row = hit?.closest("[role=menuitem],button,input") as HTMLElement | null
    return { role: row?.getAttribute("role") ?? row?.tagName.toLowerCase() ?? "nothing", label: (row?.getAttribute("aria-label") || row?.textContent || "").trim().slice(0, 40) }
  }, at)

/** A finger held at `at` for `ms`, then lifted, by real touch. */
async function hold(tab: Page, at: { x: number; y: number }, whileDown: () => Promise<void>) {
  const cdp = await tab.context().newCDPSession(tab)
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] })
  await whileDown()
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  await cdp.detach()
}

for (const scheme of ["light", "dark"] as const) {
  test(`at 844x390 with touch (a phone on its side), ${scheme}: a hold on a check opens the status sheet, and lifting the finger over it changes nothing`, async ({ browser }, testInfo) => {
    test.setTimeout(180_000)
    const { context, tab, writes } = await opened(browser, testInfo, views[0], scheme)
    const checks = tab.locator("button[data-task-check]")
    // The short screen draws the list below its header: bring its first rows up, and let the scroll settle.
    await checks.first().evaluate((el) => el.scrollIntoView({ block: "start" }))
    await tab.waitForTimeout(1_500)
    // The lowest check a finger there really meets, low enough for the sheet to rise over it.
    let at: { x: number; y: number } | null = null
    let name = ""
    for (let i = 0; i < (await checks.count()); i++) {
      const b = await checks.nth(i).boundingBox()
      if (!b) continue
      const p = { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) }
      const meets = await checks.nth(i).evaluate((el, q) => {
        const hit = document.elementFromPoint(q.x, q.y)
        return !!hit && (hit === el || el.contains(hit))
      }, p)
      if (meets && p.y > 390 * 0.45 && p.y < 390 - 30) {
        at = p
        name = String(await checks.nth(i).getAttribute("aria-label"))
      }
    }
    expect(at, "a check low on the screen, where the sheet rises").not.toBeNull()
    const point = at as { x: number; y: number }
    const picker = tab.getByRole("textbox", { name: "Change status" })
    let met = { role: "", label: "" }
    await hold(tab, point, async () => {
      await expect(picker, "the hold opened the status sheet").toBeVisible({ timeout: 5_000 })
      // The finger stays down while the sheet finishes rising, as a person's does.
      await tab.waitForTimeout(700)
      met = await under(tab, point)
    })
    console.log(`hold on "${name}" at ${point.x},${point.y}; under the finger at the release: ${met.role} "${met.label}"`)
    expect(met.role, "the sheet's row rose under the finger (else this case isn't met)").toBe("menuitem")
    await tab.waitForTimeout(1_500)
    await shoot(tab, `taskcheck-844x390-${scheme}-released`)
    expect(writes, "lifting the finger over the sheet changed the task's status").toEqual([])
    await expect(picker, "the sheet stays open for a choice").toBeVisible()
    await context.close()
  })

  test(`at 390 with touch, ${scheme}: a hold on the phone list's check, at the screen's side, completes nothing`, async ({ browser }, testInfo) => {
    test.setTimeout(180_000)
    const { context, tab, writes } = await opened(browser, testInfo, views[1], scheme)
    const check = tab.getByRole("button", { name: `Mark ${NAMES[0]} complete` })
    const b = await check.boundingBox()
    expect(b, "the first check is drawn").not.toBeNull()
    const point = { x: Math.round(b!.x + b!.width / 2), y: Math.round(b!.y + b!.height / 2) }
    // The phone list draws the check inside the band the back gesture keeps (useLongPress, 30 px).
    expect(point.x, "the check's middle is at the screen's side").toBeLessThan(30)
    await expect.poll(() => under(tab, point).then((m) => m.label), { message: "what a finger there meets", timeout: 10_000 }).toBe(`Mark ${NAMES[0]} complete`)
    await hold(tab, point, () => tab.waitForTimeout(800))
    await tab.waitForTimeout(1_500)
    await shoot(tab, `taskcheck-390-${scheme}-released`)
    expect(writes, "the hold's release completed the task").toEqual([])
    await expect(check).toHaveAttribute("aria-pressed", "false")
    await context.close()
  })

  test(`at 1280 with a mouse, ${scheme}: holding a check opens nothing, and Alt-click asks for the status picker`, async ({ browser }, testInfo) => {
    test.setTimeout(180_000)
    const { context, tab } = await opened(browser, testInfo, views[2], scheme)
    const picker = tab.getByRole("textbox", { name: "Change status" })
    const check = tab.getByRole("button", { name: `Mark ${NAMES[1]} complete` })
    const b = await check.boundingBox()
    expect(b, "the check is drawn").not.toBeNull()
    await tab.mouse.move(b!.x + b!.width / 2, b!.y + b!.height / 2)
    await tab.mouse.down()
    await tab.waitForTimeout(800)
    await expect(picker, "a mouse hold opened the status picker").toBeHidden()
    // Let go away from the check: the hold is not a click on it.
    await tab.mouse.move(b!.x + b!.width / 2 + 400, b!.y + b!.height / 2)
    await tab.mouse.up()
    await expect(picker).toBeHidden()
    await tab.getByRole("button", { name: `Mark ${NAMES[2]} complete` }).click({ modifiers: ["Alt"] })
    await expect(picker, "Alt-click asked for the status picker").toBeVisible()
    await shoot(tab, `taskcheck-1280-${scheme}-alt-click`)
    await context.close()
  })
}
