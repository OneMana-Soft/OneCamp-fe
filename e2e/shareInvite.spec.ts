import { expect, test, type Browser, type Locator, type Page, type Route, type TestInfo } from "@playwright/test"

import { USERS, collabFor, fakeApp } from "../scripts/fluidity/fakeApp.mjs"
import { boardDoc, boardDocName, boardFixtures, note } from "../scripts/fluidity/fakeBoard.mjs"
import { SAM, reviewShotInThemes } from "./stubbedApp"
import { CollabRelay } from "./docs/collabRelay"
import { openDocWith } from "./docs/docWith"
import { TableServer } from "./tables/tableServer"
import { computerOnly } from "./devices"
import { animationsSettled } from "./settled"

// The share dialogs' one invite input (V-1461), on a board's, a doc's and a
// table's Share, on a phone with touch and on a computer, light and dark: a
// search that finds no one says so; a whole address no one in the workspace
// has is offered, to whoever may invite, as the workspace's own invitation
// (POST /invitations), and the row says how it went: refused in the server's
// words, unreached, then made, never as a toast; made on a server that
// couldn't email it, the row says so and hands over the link. Someone who may
// not invite is told to ask an admin, or share a link, and is taken to the
// link card. With
// SHOTS_DIR=<dir> each state is saved at both widths in both themes.

const ADDRESS = "priya@outside.test"
const INVITE = `Invite ${ADDRESS} to the workspace`
const REFUSED = "Only admins can invite people to this workspace."
const UNREACHED = "The server could not be reached. Check your connection and try again in a moment."
const LINK = "http://localhost/signup?token=v1461-not-emailed"
const NOT_EMAILED = "Invitation created. Couldn't email it: email isn't set up on this server. Copy the link instead."
const SCREENS = [
  { on: "a computer", width: 1280, height: 900, isMobile: false, hasTouch: false, theme: "light" },
  { on: "a phone", width: 390, height: 844, isMobile: true, hasTouch: true, theme: "dark" },
] as const
type Screen = (typeof SCREENS)[number]

const tap = (screen: Screen, el: Locator) => (screen.hasTouch ? el.tap() : el.click())

/** An API call answered here, ahead of the harness's own stubs (CORS as the API answers it). */
async function answer(page: Page, path: string, reply: (body: Record<string, unknown>) => { status: number; json: unknown } | "unreached") {
  await page.route(
    (url) => url.pathname.endsWith(path),
    (route) => {
      const req = route.request()
      const headers = { "access-control-allow-origin": req.headers()["origin"] || "*", "access-control-allow-credentials": "true", "access-control-allow-headers": "*" }
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers })
      const out = reply((req.postDataJSON() as Record<string, unknown> | null) ?? {})
      return out === "unreached" ? route.abort("internetdisconnected") : route.fulfill({ status: out.status, headers, json: out.json })
    },
  )
}

/** POST /invitations, each try answered in turn (made once the list runs out); the addresses asked for. */
async function invitations(page: Page, tries: Array<"refused" | "unreached" | "not emailed">) {
  const asked: unknown[] = []
  await answer(page, "/invitations", (body) => {
    asked.push(body.email)
    const next = tries.shift()
    if (next === "unreached") return "unreached"
    if (next === "refused") return { status: 403, json: { msg: REFUSED } }
    if (next === "not emailed") return { status: 200, json: { msg: "ok", email_sent: false, email_error: "email isn't set up on this server", invite_link: LINK } }
    return { status: 200, json: { msg: "ok", email_sent: true } }
  })
  return asked
}

/** Types into the invite input as a person does. */
async function type(field: Locator, text: string) {
  await field.fill("")
  await field.pressSequentially(text, { delay: 10 })
}

async function rowIsAFingerTall(screen: Screen, row: Locator) {
  if (!screen.hasTouch) return
  // Read once the list's entrance has ended: its scale's tail reads 43.99.
  await animationsSettled(row)
  expect((await row.boundingBox())?.height ?? 0, "the invite row's height at 390 with touch").toBeGreaterThanOrEqual(44)
}

/**
 * The Invite row's own chunk (V-1515: a lazy part, the file that carries its option's mark), held until released, or
 * dropped as a weak network drops a file (its retries too) until the drop stops. The rest of the page's code comes.
 */
async function rowCode(page: Page, how: "held" | "dropped") {
  let release = () => {}
  const released = new Promise<void>((r) => (release = r))
  const dead = new Set<string>()
  const handle = async (route: Route) => {
    const path = route.request().url().split("?")[0]
    if (dead.has(path)) return route.abort("internetdisconnected")
    const response = await route.fetch()
    if (!(await response.text()).includes("data-share-invite-email")) return route.fulfill({ response })
    if (how === "dropped") {
      dead.add(path)
      return route.abort("internetdisconnected")
    }
    await released
    return route.fulfill({ response })
  }
  await page.route("**/_next/static/**", handle)
  return { release, stop: () => page.unroute("**/_next/static/**", handle) }
}

const DOC = "6c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e61"
const BOARD = "b0a4d000-0000-4000-8000-0000000014a1"

/** A doc's Share, opened by its owner (who may invite), its search finding no one; POST /invitations answered with `tries`. */
async function openDocShare(browser: Browser, testInfo: TestInfo, screen: Screen, tries: Parameters<typeof invitations>[1]) {
  const access = {
    data: { doc_uuid: DOC, level: "full", owner: true, lock: "", locked: false, can_share: true, can_lock_soft: true, can_lock_hard: true, sharing: { owner: SAM, people: [], teams: [], general: { private: true, level: "view" }, everyone: "none" } },
  }
  const tab = await openDocWith(browser, testInfo, new CollabRelay(), SAM, { id: DOC, title: "Launch notes", body: "<p>The plan.</p>" }, {
    [`/doc/access/${DOC}`]: access,
    "/doc/searchUsers": { msg: "ok", data: [] },
    "/me/capabilities": { msg: "ok", data: { "invitation.create": true } },
    "/guest/links": { msg: "ok", data: [], publish_allowed: true, max_days: 0 },
  }, screen)
  const { page } = tab
  await page.emulateMedia({ colorScheme: screen.theme })
  const asked = await invitations(page, tries)
  if (screen.width < 640) {
    await page.getByRole("button", { name: "Document options" }).click()
    await page.getByText("Share", { exact: true }).click()
  } else {
    await page.locator("[data-doc-share]").click()
  }
  const dialog = page.locator("[data-share-dialog]")
  const field = dialog.getByRole("combobox", { name: "Add people or teams" })
  await expect(field).toBeVisible({ timeout: 60_000 })
  return { tab, page, dialog, field, asked }
}

for (const screen of SCREENS) {
  test(`on ${screen.on} (${screen.theme}), a doc's Share says no one matches, then invites an address to the workspace, its refusal and no connection said in the row`, async ({ browser }, testInfo) => {
    test.setTimeout(180_000)
    const { tab, page, dialog, field, asked } = await openDocShare(browser, testInfo, screen, ["refused", "unreached"])

    await type(field, "zq")
    await expect(dialog.getByText("No one in your workspace matches", { exact: true })).toBeVisible()
    await reviewShotInThemes(page, "v1461-no-match")

    await type(field, ADDRESS)
    const row = dialog.getByRole("option", { name: INVITE })
    await expect(row).toBeVisible()
    await rowIsAFingerTall(screen, row)
    await reviewShotInThemes(page, "v1461-invite-row")

    await tap(screen, row)
    await expect(dialog.getByRole("alert")).toHaveText(REFUSED)
    await reviewShotInThemes(page, "v1461-refused")
    await tap(screen, row)
    await expect(dialog.getByRole("alert")).toHaveText(UNREACHED)
    await reviewShotInThemes(page, "v1461-unreached")
    await tap(screen, row)
    await expect(dialog.getByText(`Invited ${ADDRESS}. Share with them once they join.`, { exact: true })).toBeVisible()
    await reviewShotInThemes(page, "v1461-invited")

    expect(asked).toEqual([ADDRESS, ADDRESS, ADDRESS])
    await expect(page.locator(".toast-root")).toHaveCount(0)
    await tab.close()
  })

  test(`on ${screen.on} (${screen.theme}), a doc's Share invites an address on a server that couldn't email it, says so in the row and hands over its link`, async ({ browser }, testInfo) => {
    test.setTimeout(180_000)
    const { tab, page, dialog, field, asked } = await openDocShare(browser, testInfo, screen, ["not emailed"])
    // What the button hands the clipboard, read back here.
    await page.evaluate(() => {
      const copied: string[] = ((window as unknown as { copied: string[] }).copied = [])
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } })
    })

    await type(field, ADDRESS)
    await tap(screen, dialog.getByRole("option", { name: INVITE }))
    const row = dialog.locator("[data-share-invite-none]")
    await expect(row.getByRole("alert")).toHaveText(NOT_EMAILED)
    await expect(dialog.getByText(/^Invited /)).toHaveCount(0)
    const copy = row.getByRole("button", { name: "Copy invitation link" })
    await expect(copy).toBeVisible()
    if (screen.hasTouch) await expect(copy, "the shared button's 44 px target under a finger").toHaveAttribute("data-touch-target", "")
    await reviewShotInThemes(page, "v1461-not-emailed")

    await tap(screen, copy)
    await expect(row.getByRole("button", { name: "Copied" })).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { copied: string[] }).copied)).toEqual([LINK])
    expect(asked).toEqual([ADDRESS])
    await expect(page.locator(".toast-root")).toHaveCount(0)
    await tab.close()
  })

  // V-1515: the row is a part of its own. Its code comes only once a typed address finds no one; until it is in, the
  // box reads as it did before the row was there (nothing offered, no one told to ask an admin).
  test(`on ${screen.on} (${screen.theme}), a doc's Share says only that no one matches while the Invite row's code comes, then offers the row`, async ({ browser }, testInfo) => {
    // The computer's run is the computer project's to run: where the project is a phone, this loop's phone runs (BH1-P390).
    computerOnly(screen.on)
    test.setTimeout(180_000)
    const { tab, page, dialog, field, asked } = await openDocShare(browser, testInfo, screen, [])
    const code = await rowCode(page, "held")
    await type(field, ADDRESS)
    await expect(dialog.getByText("No one in your workspace matches", { exact: true })).toBeVisible()
    await expect(dialog.getByRole("option")).toHaveCount(0)
    await expect(dialog.getByText(/isn.t in your workspace/)).toHaveCount(0)
    await expect(field).toHaveAttribute("aria-expanded", "false")
    await reviewShotInThemes(page, "v1515-row-loading")

    code.release()
    const row = dialog.getByRole("option", { name: INVITE })
    await expect(row).toBeVisible()
    await expect(field).toHaveAttribute("aria-activedescendant", (await row.getAttribute("id")) ?? "")
    await rowIsAFingerTall(screen, row)
    await reviewShotInThemes(page, "v1515-row-loaded")
    await field.press("Enter")
    await expect(dialog.getByText(`Invited ${ADDRESS}. Share with them once they join.`, { exact: true })).toBeVisible()
    expect(asked).toEqual([ADDRESS])
    await code.stop()
    await tab.close()
  })

  test(`on ${screen.on} (${screen.theme}), a doc's Share whose Invite row's code can't come says so in the box, and tries again`, async ({ browser }, testInfo) => {
    // The computer's run is the computer project's to run: where the project is a phone, this loop's phone runs (BH1-P390).
    computerOnly(screen.on)
    test.setTimeout(180_000)
    const { tab, page, dialog, field, asked } = await openDocShare(browser, testInfo, screen, [])
    const code = await rowCode(page, "dropped")
    await type(field, ADDRESS)
    const unavailable = dialog.locator("[data-share-invite-unavailable]")
    await expect(unavailable).toHaveText("Couldn't load the invite. Check your connection, then try again")
    await expect(dialog.getByText("No one in your workspace matches", { exact: true })).toBeVisible()
    await expect(dialog.getByRole("option")).toHaveCount(0)
    await expect(page.getByText("Something broke on this page")).toHaveCount(0)
    await reviewShotInThemes(page, "v1515-row-unavailable")

    await code.stop()
    const again = unavailable.getByRole("button", { name: "try again" })
    if (screen.hasTouch) await expect(again, "the try again button's 44 px target under a finger").toHaveAttribute("data-touch-target", "")
    await tap(screen, again)
    await expect(dialog.getByRole("option", { name: INVITE })).toBeVisible()
    await expect(unavailable).toHaveCount(0)
    expect(asked).toEqual([])
    await tab.close()
  })

  test(`on ${screen.on} (${screen.theme}), a board's Share invites an address no one has to the workspace, once`, async ({ browser }) => {
    test.setTimeout(180_000)
    const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height }, isMobile: screen.isMobile, hasTouch: screen.hasTouch, colorScheme: screen.theme })
    await context.addInitScript(() => {
      try {
        localStorage.setItem("oc_keys_tip_seen", "1")
      } catch {
        /* the tip then sits over the canvas's corner */
      }
    })
    const board = { uuid: BOARD, title: "Launch plan", levels: { sam: "edit" }, update: boardDoc([...note("n1", 100, 150, "Ship it")]) }
    const collab = collabFor([{ id: boardDocName(BOARD), update: board.update, levels: board.levels }])
    const permissions = {
      msg: "Success",
      data: { board_uuid: BOARD, board_title: board.title, board_private: true, board_created_by: USERS.sam, board_owning_users: [], board_editing_users: [], board_commenting_users: [], board_reading_users: [] },
    }
    await fakeApp(context, {
      app: String(test.info().project.use.baseURL),
      user: USERS.sam,
      docs: [],
      collab,
      fixtures: [
        [/\/board\/getBoardPermissions$/, permissions],
        [/\/board\/searchUsers$/, { msg: "ok", data: [] }],
        [/\/guest\/links$/, { msg: "ok", data: [], max_days: 0 }],
        [/\/me\/capabilities$/, { msg: "ok", data: { "invitation.create": true } }],
        ...boardFixtures([board], USERS.sam, USERS.sam),
      ],
    })
    const page = await context.newPage()
    const asked = await invitations(page, [])
    await page.goto(`/app/board/${BOARD}`)
    await expect(page.locator('[data-board-canvas][data-board-synced="true"]')).toBeAttached({ timeout: 60_000 })
    const tools = page.getByRole("toolbar", { name: "Board tools" })
    await tap(screen, screen.hasTouch ? tools.getByRole("button", { name: "Share board" }) : tools.getByRole("button", { name: "Share", exact: true }))
    const dialog = page.getByRole("dialog", { name: /Share/ })
    const field = dialog.getByRole("combobox", { name: "Add people" })
    await expect(field).toBeVisible({ timeout: 60_000 })

    await type(field, "zq")
    await expect(dialog.getByText("No one in your workspace matches", { exact: true })).toBeVisible()
    await type(field, ADDRESS)
    const row = dialog.getByRole("option", { name: INVITE })
    await rowIsAFingerTall(screen, row)
    await tap(screen, row)
    await expect(dialog.getByText(`Invited ${ADDRESS}. Share with them once they join.`, { exact: true })).toBeVisible()
    await field.press("Enter")
    expect(asked).toEqual([ADDRESS])
    await expect(page.locator(".toast-root")).toHaveCount(0)
    await context.close()
  })

  test(`on ${screen.on} (${screen.theme}), a table's Share, opened by its manager with no one chosen, tells someone who may not invite to ask an admin, or share a link, and takes them to the link card`, async ({ browser }, testInfo) => {
    test.setTimeout(180_000)
    const s = new TableServer([{ id: "item", name: "Item", type: "text" }], [{ item: "Booth" }])
    // The manager's dialog over no one chosen, sent as people: null (Go's
    // empty slice, as the server does before V-1459's backend half).
    s.editing = { general: "comment", people: [] }
    s.peopleAsNull = true
    const { page, close } = await s.open(browser, testInfo, SAM, { viewport: { width: screen.width, height: screen.height }, isMobile: screen.isMobile, hasTouch: screen.hasTouch, colorScheme: screen.theme })
    try {
      await answer(page, "/guest/links", () => ({ status: 200, json: { data: [] } }))
      await answer(page, "/doc/searchUsers", () => ({ status: 200, json: { msg: "ok", data: [] } }))
      await page.getByRole("button", { name: "Share", exact: true }).click()
      const share = page.locator("[data-share-dialog='table']")
      // No one chosen reads as managers only: choosing people opens the input.
      const level = share.getByRole("button", { name: "Only managers" })
      await expect(level).toBeVisible({ timeout: 60_000 })
      await tap(screen, level)
      await tap(screen, page.getByRole("menuitem", { name: /^Only people I choose/ }))
      const field = share.getByRole("combobox", { name: "Add people" })
      await expect(field).toBeVisible()

      await type(field, "zq")
      await expect(share.getByText("No one in your workspace matches", { exact: true })).toBeVisible()
      await type(field, ADDRESS)
      await expect(share.getByText(`${ADDRESS} isn't in your workspace: ask an admin, or share a link`, { exact: true })).toBeVisible()
      await expect(share.getByRole("option", { name: INVITE })).toHaveCount(0)
      await reviewShotInThemes(page, "v1461-ask-admin")
      await tap(screen, share.getByRole("button", { name: "share a link" }))
      await expect(share.locator("[data-guest-link-card]").getByRole("switch", { name: "Anyone with the link" })).toBeFocused()
      await expect(page.locator(".toast-root")).toHaveCount(0)
    } finally {
      await close()
    }
  })
}
