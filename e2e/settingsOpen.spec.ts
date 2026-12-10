import { expect, test, type Page, type TestInfo } from "@playwright/test"

import { computerOnly } from "./devices"
import { expectHomeSettled, stubBackend } from "./stubbedApp"

// Opening Settings (fluid-14), as a person sees it:
//   - Settings, More colours and the keyboard's Enter in the profile menu open Your profile, and the menu closes
//     (its places' routes are fetched as it opens: lib/navigation/warmRoutes);
//   - Your profile draws its header, identity band and Details first, and the sections below them once that has
//     painted (components/profile/ProfilePage): nothing drawn first moves, and a jump to a section below lands;
//   - the settings nav's chip sits on the current row (SettingsNav places it from its ResizeObserver).

const answers = {
  "/activity/unified": { msg: "ok", data: null },
  "/user/assignedTaskList": { msg: "ok", data: null },
  "/event/getEvents": { msg: "ok", data: null },
  "/project/overview": { msg: "ok", data: { projects: [] } },
  "/ch/suggested": { msg: "ok", data: [] },
  // The profile page's own reads, so no "Not found" toast stands over the page.
  "/auth/2fa": { msg: "ok", data: { enrolled: false } },
  "/auth/has-password": { has_password: true },
  "/auth/passkeys": { msg: "ok", data: [] },
  "/integration/google-calendar/status": { msg: "ok", data: { isConnected: false, taskSyncEnabled: false } },
}

const top = (page: Page, sel: string) => page.locator(sel).evaluate((el) => Math.round(el.getBoundingClientRect().top))

/** Details' top once the phone's frame is home. The account sheet pushes the whole frame back as a card
 *  ([data-vaul-drawer-wrapper], components/navigationBar/mobile/mobileNavigationBar.tsx) and, as it closes, vaul's
 *  transform + border-radius transition scales the frame home over ~300 ms, carrying everything on it 3-4px down
 *  (Details 423 -> 427). No such frame (a computer), or no sheet opened: read at once, in the same call. */
async function detailsTopAtHome(page: Page) {
  const read = await page.waitForFunction(() => {
    const frame = document.querySelector("[data-vaul-drawer-wrapper]")
    if (frame && (frame.getAnimations().length > 0 || getComputedStyle(frame).transform !== "none")) return false
    return { top: Math.round(document.getElementById("profile-details")!.getBoundingClientRect().top) }
  }, undefined, { timeout: 10_000 })
  return ((await read.jsonValue()) as { top: number }).top
}

/** Your profile came whole, and Details (drawn first) stayed where it was drawn while the rest came below it. The
 *  first read is taken on the frame at home, so the frame's own ease is not taken for Details moving. */
async function drawnWhole(page: Page) {
  await expect(page.locator("#profile-details")).toBeVisible()
  const first = await detailsTopAtHome(page)
  for (const id of ["profile-presence", "profile-who-knows", "profile-appearance", "profile-calendar", "profile-security"]) {
    await expect(page.locator(`#${id}`), id).toBeAttached({ timeout: 15_000 })
  }
  expect(await top(page, "#profile-details"), "Details moved when the sections below it came").toBe(first)
}

async function home(page: Page, testInfo: TestInfo) {
  await stubBackend(page, testInfo, answers)
  await page.goto("/app/home", { waitUntil: "domcontentloaded", timeout: 180_000 })
  await expectHomeSettled(page)
}

async function openMenu(page: Page) {
  await page.getByRole("button", { name: "Profile and settings" }).click()
  const menu = page.getByRole("menu", { name: "Profile and settings" })
  await expect(menu).toBeVisible()
  return menu
}

/** The document itself never scrolls (the shell's page scroller does), and Your profile sits at its top, its heading focused. */
async function atTopOnHeading(page: Page) {
  await expect(page.locator("[data-page-header] h1")).toBeFocused({ timeout: 15_000 })
  const at = await page.evaluate(() => {
    const doc = document.scrollingElement!
    window.scrollTo(0, 400)
    return { doc: doc.scrollTop, fits: doc.scrollHeight <= doc.clientHeight, page: document.querySelector("[data-page-scroller]")?.scrollTop ?? -1 }
  })
  expect(at).toEqual({ doc: 0, fits: true, page: 0 })
}

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1280, height: 860 } })
  test.beforeEach(() => computerOnly())

  test("Settings in the profile menu opens Your profile whole, with the chip on its row", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    await home(page, testInfo)
    const menu = await openMenu(page)
    await menu.getByRole("menuitem", { name: /^Settings/ }).click()
    await expect(page).toHaveURL(/\/app\/settings\/profile$/)
    await expect(page.getByRole("menu", { name: "Profile and settings" })).toHaveCount(0)
    await drawnWhole(page)
    const nav = page.getByRole("navigation", { name: "Settings" })
    await expect(nav).toHaveAttribute("data-chip", "")
    const chip = await nav.evaluate((n) => {
      const c = n.querySelector<HTMLElement>(".snav-chip")!
      const row = n.querySelector<HTMLElement>(".snav-row[aria-current='page']")!
      return { at: Math.round(c.getBoundingClientRect().top), row: Math.round(row.getBoundingClientRect().top), shown: getComputedStyle(c).opacity }
    })
    expect(chip.at, "the chip is off its row").toBe(chip.row)
    expect(chip.shown).toBe("1")
  })

  test("More colours lands on Appearance, and Enter on Settings opens it from the keyboard", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    await home(page, testInfo)
    let menu = await openMenu(page)
    await menu.getByRole("menuitem", { name: "More colours" }).click()
    await expect(page).toHaveURL(/\/app\/settings\/profile#profile-appearance$/)
    await expect(page.locator("#profile-appearance")).toBeInViewport({ timeout: 15_000 })
    await page.goto("/app/home", { waitUntil: "domcontentloaded", timeout: 180_000 })
    await expectHomeSettled(page)
    menu = await openMenu(page)
    await menu.getByRole("menuitem", { name: /^Settings/ }).focus()
    await page.keyboard.press("Enter")
    await expect(page).toHaveURL(/\/app\/settings\/profile$/)
    await expect(page.getByRole("menu", { name: "Profile and settings" })).toHaveCount(0)
    await drawnWhole(page)
  })

  // A row's page opens with no scroll of the router's (lib/ui/leaveForPage): from a page at its top the page scroller
  // stays at 0, and from a page scrolled down it goes to 0 as the new page comes in (the router's scroll put Your
  // profile's first card at its top, 46px down). Either way Your profile opens at its top, on its heading.
  test("Settings opens Your profile at its top, on its heading, from a page at its top or scrolled down", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    await home(page, testInfo)
    for (const scrolled of [false, true]) {
      if (scrolled) {
        await page.goto("/app/home", { waitUntil: "domcontentloaded", timeout: 180_000 })
        await expectHomeSettled(page)
        // Home may fit the window: room below it, outside React's tree, so the page scroller can be scrolled down.
        await page.locator("[data-page-scroller]").evaluate((el) => {
          el.appendChild(Object.assign(document.createElement("div"), { style: "height: 3000px" }))
          el.scrollTop = 1200
        })
      }
      const menu = await openMenu(page)
      await menu.getByRole("menuitem", { name: /^Settings/ }).click()
      await expect(page).toHaveURL(/\/app\/settings\/profile$/)
      await atTopOnHeading(page)
    }
  })

  // On a busy computer (the CPU at a quarter): Details sits still in every frame from the first that draws it, while
  // the sections below it come and for a second after. The page frame's fade-up (app/styles/admin/core.css, .set-page)
  // rose 6px under it, and its start waited for the sections' render: Details was drawn 6px low and rose after they
  // had come, so drawnWhole's two reads straddled the rise ("Details moved when the sections below it came", 340 ->
  // 338, 1 run in 3 at load 11). A page drawn in passes fades in where it stands.
  test("Settings opens Your profile with Details still in every frame on a busy computer", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    await home(page, testInfo)
    const menu = await openMenu(page)
    // Details' top in each frame it is drawn in, from the first.
    await page.evaluate(() => {
      const w = window as unknown as { __detailsTops: number[]; __detailsWatch: boolean }
      w.__detailsTops = []
      w.__detailsWatch = true
      const frame = () => {
        const el = document.getElementById("profile-details")
        if (el && location.pathname === "/app/settings/profile") w.__detailsTops.push(Math.round(el.getBoundingClientRect().top))
        if (w.__detailsWatch) requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 })
    try {
      await menu.getByRole("menuitem", { name: /^Settings/ }).click()
      await expect(page).toHaveURL(/\/app\/settings\/profile$/)
      for (const id of ["profile-details", "profile-presence", "profile-who-knows", "profile-appearance", "profile-calendar", "profile-security"]) {
        await expect(page.locator(`#${id}`), id).toBeAttached({ timeout: 30_000 })
      }
      await page.waitForTimeout(1000)
    } finally {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 })
    }
    const tops = await page.evaluate(() => {
      const w = window as unknown as { __detailsTops: number[]; __detailsWatch: boolean }
      w.__detailsWatch = false
      return w.__detailsTops
    })
    expect(tops.length, "frames that drew Details").toBeGreaterThan(1)
    expect([...new Set(tops)], `Details' top in each frame: ${tops.join(" ")}`).toEqual([tops[0]])
  })
})

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test("Your profile comes whole without moving, and a link to Presence in Settings lands on it", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    await stubBackend(page, testInfo, answers)
    await page.goto("/app/profile", { waitUntil: "domcontentloaded", timeout: 180_000 })
    await drawnWhole(page)
    const doc = await page.evaluate(() => (window.scrollTo(0, 400), { at: document.scrollingElement!.scrollTop, fits: document.scrollingElement!.scrollHeight <= innerHeight }))
    expect(doc, "the document itself scrolled").toEqual({ at: 0, fits: true })
    await page.goto("/app/settings/profile#profile-presence", { waitUntil: "domcontentloaded", timeout: 180_000 })
    await expect(page.locator("#profile-presence")).toBeInViewport({ timeout: 15_000 })
  })

  // The account sheet's rows open their page at its top from a page scrolled down, as the profile menu's do on a
  // computer: a page pushed on starts at the top of the phone's scroller (components/navigationBar/mobile/phoneTransition).
  test("Your profile from the account sheet opens at its top from a page scrolled down", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    await home(page, testInfo)
    const scroller = page.locator("[data-app-scroller]")
    // Home runs past a phone's screen: down as far as it goes. Nothing is added for room: padding on the scroller grows
    // it past the screen (the page left then shrinks it back to the top by itself), and a node appended inside it sits
    // above the next page, which React puts in after it.
    const at = await scroller.evaluate((el: HTMLElement) => ((el.scrollTop = el.scrollHeight), { top: el.scrollTop, height: el.clientHeight }))
    expect(at.height, "the scroller is the screen's height").toBeLessThanOrEqual(844)
    expect(at.top, "Home scrolled down").toBeGreaterThan(400)
    await page.getByRole("button", { name: "Open menu" }).tap()
    await page.getByRole("button", { name: /^Your profile:/ }).tap()
    await expect(page).toHaveURL(/\/app\/profile$/)
    await drawnWhole(page)
    const top = await page.evaluate(() => ({ doc: document.scrollingElement!.scrollTop, page: document.querySelector("[data-app-scroller]")!.scrollTop }))
    expect(top, "Your profile opened scrolled down").toEqual({ doc: 0, page: 0 })
  })

  // V-1829, on a busy phone (the CPU at a sixth): Details sits still in every frame from the first that draws it,
  // while the sections below it come and for a second after. The page frame's own fade-up played on top of the
  // phone's push, so Details went on rising 6px after it was drawn, and on a busy phone the fade began only once
  // the sections below had come; a test that read Details twice caught it 2-3 times in 3 at load 10-17.
  test("Your profile from the account sheet holds Details still in every frame on a busy phone", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    await home(page, testInfo)
    await page.locator("[data-app-scroller]").evaluate((el: HTMLElement) => void (el.scrollTop = el.scrollHeight))
    await page.getByRole("button", { name: "Open menu" }).tap()
    const row = page.getByRole("button", { name: /^Your profile:/ })
    await expect(row).toBeVisible()
    // Details' top in each frame it is drawn in, from the first.
    await page.evaluate(() => {
      const w = window as unknown as { __detailsTops: number[]; __detailsWatch: boolean }
      w.__detailsTops = []
      w.__detailsWatch = true
      const frame = () => {
        const el = document.getElementById("profile-details")
        if (el && location.pathname === "/app/profile") w.__detailsTops.push(Math.round(el.getBoundingClientRect().top))
        if (w.__detailsWatch) requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 })
    try {
      await row.tap()
      await expect(page).toHaveURL(/\/app\/profile$/)
      for (const id of ["profile-details", "profile-presence", "profile-who-knows", "profile-appearance", "profile-calendar", "profile-security"]) {
        await expect(page.locator(`#${id}`), id).toBeAttached({ timeout: 30_000 })
      }
      await page.waitForTimeout(1000)
    } finally {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 })
    }
    const tops = await page.evaluate(() => {
      const w = window as unknown as { __detailsTops: number[]; __detailsWatch: boolean }
      w.__detailsWatch = false
      return w.__detailsTops
    })
    expect(tops.length, "frames that drew Details").toBeGreaterThan(1)
    expect([...new Set(tops)], `Details' top in each frame: ${tops.join(" ")}`).toEqual([tops[0]])
  })

  // The tab bar's links leave the router's window scroll out (fluid-02: it laid the new page out inside the route's
  // commit), so the phone's scroller is the only thing that puts the page a tab opens at its top.
  test("a tab opens its page at its top from a page scrolled down", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    await home(page, testInfo)
    const scroller = page.locator("[data-app-scroller]")
    const at = await scroller.evaluate((el: HTMLElement) => ((el.scrollTop = el.scrollHeight), el.scrollTop))
    expect(at, "Home scrolled down").toBeGreaterThan(400)
    await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Inbox", exact: true }).tap()
    await expect(page).toHaveURL(/\/app\/inbox(\?|$)/)
    const top = await page.evaluate(() => ({ doc: document.scrollingElement!.scrollTop, page: document.querySelector("[data-app-scroller]")!.scrollTop }))
    expect(top, "the Inbox opened scrolled down").toEqual({ doc: 0, page: 0 })
  })

  // Back lands where the page was left (phoneTransition keeps each page's scroll): the hook knows a Back by its navigate
  // event, which comes before the pop commits; popstate comes after the route's effects have run. Your profile is kept
  // past a second and scrolled, so neither a fresh push nor its place carries over. Home may grow a few px after.
  test("Back from Your profile brings Home back where it was left", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    await home(page, testInfo)
    const scroller = page.locator("[data-app-scroller]")
    const left = await scroller.evaluate((el: HTMLElement) => ((el.scrollTop = el.scrollHeight), el.scrollTop))
    expect(left, "Home scrolled down").toBeGreaterThan(400)
    await page.getByRole("button", { name: "Open menu" }).tap()
    await page.getByRole("button", { name: /^Your profile:/ }).tap()
    await expect(page).toHaveURL(/\/app\/profile$/)
    await expect(page.locator("#profile-details")).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(1500)
    await scroller.evaluate((el: HTMLElement) => void (el.scrollTop = 300))
    await page.waitForTimeout(300)
    await page.goBack()
    await expect(page).toHaveURL(/\/app\/home$/)
    await expectHomeSettled(page)
    const place = () => scroller.evaluate((el: HTMLElement, l: number) => ({ top: el.scrollTop, room: Math.min(l, el.scrollHeight - el.clientHeight) }), left)
    await expect.poll(async () => { const p = await place(); return Math.abs(p.top - p.room) }, { message: "Home came back where it was left", timeout: 5_000 }).toBeLessThanOrEqual(12)
    const at = await place()
    expect(at.room, "Home has room to be scrolled down").toBeGreaterThan(400)
    expect(Math.abs(at.top - at.room), `Home back at ${at.top}, left at ${left}`).toBeLessThanOrEqual(12)
  })
})
