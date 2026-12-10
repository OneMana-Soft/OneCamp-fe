import { describe, expect, it, vi } from "vitest"
import {
  ADMIN_SYNC,
  BREAK_UNFINISHED,
  LINK_GONE,
  breakLink,
  breakWarning,
  deadSendsWords,
  ledgerUrl,
  listSyncLedger,
  rowWords,
  type LedgerRow,
} from "@/lib/calendar/syncLedger"
import { readErrorWords, syncWords } from "@/lib/calendar/syncWords"
import { staleWords as staleFromSync, syncWords as syncFromSync } from "@/lib/calendar/calendarSync"
import { pinTestClock } from "@/lib/testing/testClock"

// gcal-8 H1w: the admin's sync ledger, one row per person's Google or Outlook
// link, said in the person's own words (lib/calendar/syncWords), and broken
// through POST /admin/calendar/sync/break. It takes the page's client.

const NOW = Date.parse("2026-11-19T15:00:00Z")
pinTestClock(new Date(NOW))
const SAM = { user_uuid: "u-sam", user_name: "Sam Rivera", user_full_name: "Sam Rivera" }

const row = (over: Partial<LedgerRow> = {}): LedgerRow => ({
  id: "l-1",
  person: SAM,
  provider: "google",
  account: "sam@gmail.com",
  state: "synced",
  last_synced_at: "2026-11-19T14:58:00Z",
  stale_since: null,
  refusals: 0,
  dead_sends: 0,
  ...over,
})

const refused = (status: number, code?: string) =>
  Object.assign(new Error("no"), { isAxiosError: true, response: { status, data: { msg: status === 404 ? LINK_GONE : "x", ...(code ? { code } : {}) } } })

describe("the ledger's requests", () => {
  it("reads the first page with no filters, quietly, through the page's client", async () => {
    const get = vi.fn(async () => ({ data: { data: { links: [row()], next: "c2" } } }))
    const page = await listSyncLedger({ get, post: vi.fn() } as never, {})
    expect(get).toHaveBeenCalledWith(ADMIN_SYNC, expect.objectContaining({ suppressErrorToast: true }))
    expect(page.links.map((l) => l.id)).toEqual(["l-1"])
    expect(page.next).toBe("c2")
  })

  it("asks the API's own filters and the next cursor", () => {
    expect(ledgerUrl({ state: "failed", provider: "outlook", cursor: "c 2" })).toBe(`${ADMIN_SYNC}?state=failed&provider=outlook&cursor=c+2`)
    expect(ledgerUrl({ provider: "google" })).toBe(`${ADMIN_SYNC}?provider=google`)
    expect(ledgerUrl({})).toBe(ADMIN_SYNC)
  })

  it("has no next on the last page", async () => {
    const get = vi.fn(async (_url: string) => ({ data: { data: { links: [] } } }))
    const page = await listSyncLedger({ get, post: vi.fn() } as never, { state: "broken" })
    expect(get.mock.calls[0][0]).toBe(`${ADMIN_SYNC}?state=broken`)
    expect(page).toEqual({ links: [], next: undefined })
  })

  it("breaks a link by its id in the body: 204 broken, 404 gone, 500 or a codeless 503 unfinished, anything else thrown", async () => {
    const post = vi.fn(async () => ({ status: 204, data: "" }))
    expect(await breakLink({ get: vi.fn(), post } as never, "l-1")).toBe("broken")
    expect(post).toHaveBeenCalledWith(`${ADMIN_SYNC}/break`, { link_id: "l-1" }, expect.objectContaining({ suppressErrorToast: true }))
    post.mockRejectedValueOnce(refused(404))
    expect(await breakLink({ get: vi.fn(), post } as never, "l-1")).toBe("gone")
    post.mockRejectedValueOnce(refused(500))
    expect(await breakLink({ get: vi.fn(), post } as never, "l-1")).toBe("unfinished")
    // CR-460 F1: the server answers 503 with no code when clearing the tokens fails.
    post.mockRejectedValueOnce(refused(503))
    expect(await breakLink({ get: vi.fn(), post } as never, "l-1")).toBe("unfinished")
    post.mockRejectedValueOnce(refused(403))
    await expect(breakLink({ get: vi.fn(), post } as never, "l-1")).rejects.toThrow()
  })

  it.each(["calendar_off", "calendar_moving"])("a 503 with the calendar's code %s throws, so the confirm says its own sentence", async (code) => {
    const post = vi.fn(async () => Promise.reject(refused(503, code)))
    await expect(breakLink({ get: vi.fn(), post } as never, "l-1")).rejects.toThrow()
  })

  it("says the 404 and the 500 in the contract's words", () => {
    expect(LINK_GONE).toBe("That sync link isn't there any more.")
    expect(BREAK_UNFINISHED).toBe("Couldn't finish disconnecting. Try again.")
  })
})

describe("a row in the person's own words", () => {
  it("an in-step link reads as the person's Calendars panel does", () => {
    const w = rowWords(row(), NOW)
    expect(w.state).toBe("synced")
    expect(w.words).toBe("In step with Google · 2m ago")
    expect(w.provider).toBe("Google")
    expect(w.error).toBe("")
    expect(w.lastSynced).toBe("")
  })

  it("Outlook is the person's Outlook", () => {
    expect(rowWords(row({ provider: "outlook", state: "broken" }), NOW).words).toBe("Outlook stopped answering")
    expect(rowWords(row({ provider: "outlook" }), NOW).provider).toBe("Outlook")
  })

  it("a stale link says since when, with its class, once", () => {
    const w = rowWords(row({ stale_since: "2026-11-19T14:05:00Z", error_class: "rate_limited" }), NOW)
    expect(w.state).toBe("stale")
    expect(w.words).toContain("Google asked us to slow down · last in step ")
    expect(w.error).toBe("")
    // CR-460 NB3: the stale words already give the time.
    expect(w.lastSynced).toBe("")
  })

  // CR-460 F2: the ledger's error_class tells an admin's break from the
  // provider's (syncErrorClass, business/Calendar/syncLedger.go).
  it.each([
    ["admin_disconnected", "broken", "An admin disconnected it"],
    ["disconnected", "broken", "Google stopped answering"],
    ["move_failed", "failed", "The move from Google didn't finish."],
  ] as const)("the class %s says so in its own words", (error_class, state, words) => {
    const w = rowWords(row({ state, error_class }), NOW)
    expect(w.words).toBe(words)
    expect(w.error).toBe("")
    expect(w.lastSynced).toMatch(/^Last synced /)
  })

  it("an error class not yet stale is still said, in the person-side sentence", () => {
    expect(rowWords(row({ error_class: "unreachable" }), NOW).error).toBe("Google hasn't answered")
    expect(rowWords(row({ error_class: "provider_error", provider: "outlook" }), NOW).error).toBe("Outlook had a problem on its side")
    expect(rowWords(row({ error_class: "token_secret_xyz" }), NOW).error).toBe("")
  })

  it("a broken or failed link still says when it last synced", () => {
    expect(rowWords(row({ state: "broken" }), NOW).lastSynced).toMatch(/^Last synced /)
    expect(rowWords(row({ state: "failed" }), NOW).words).toBe("The move from Google didn't finish.")
    expect(rowWords(row({ state: "moving" }), NOW).words).toBe("Moving from Google")
  })

  it("dead sends are the person's, not the link's (CR-448 NB3)", () => {
    expect(deadSendsWords(3, "Sam")).toBe("3 changes didn't send (all of Sam's)")
    expect(deadSendsWords(1, "Sam")).toBe("1 change didn't send (all of Sam's)")
    expect(deadSendsWords(0, "Sam")).toBe("")
    expect(rowWords(row({ dead_sends: 2 }), NOW).deadSends).toBe("2 changes didn't send (all of Sam's)")
  })

  it("refusals are counted by the provider that refused", () => {
    expect(rowWords(row({ refusals: 2 }), NOW).refusals).toBe("2 changes Google refused")
    expect(rowWords(row({ refusals: 1, provider: "outlook" }), NOW).refusals).toBe("1 change Outlook refused")
    expect(rowWords(row(), NOW).refusals).toBe("")
  })
})

describe("the break's warning (CR-448 NB2)", () => {
  it("a Google break ends the whole Google Calendar connection, and says so", () => {
    expect(breakWarning("google", "Sam")).toBe(
      "This ends Sam's whole Google Calendar connection. Their calendar overlay, briefing and task sync stop too until they reconnect. They'll see that an admin disconnected it.",
    )
  })
  it("an Outlook break asks them to reconnect Outlook", () => {
    expect(breakWarning("outlook", "Sam")).toBe("Sam will need to reconnect Outlook to sync again. They'll see that an admin disconnected it.")
  })
})

describe("one source for the words", () => {
  it("calendarSync still answers the words it always did, from the one module", () => {
    expect(syncFromSync).toBe(syncWords)
    expect(staleFromSync("google", { state: "synced", stale_since: "2026-11-19T14:05:00Z", read_error: "unreachable" } as never, NOW)).toMatch(/^Google hasn't answered since /)
    expect(readErrorWords("google", "rate_limited")).toBe("Google asked us to slow down")
  })
  it("a sync still moving says its progress when it has one", () => {
    expect(syncWords("google", { state: "moving", progress: 45 }, NOW)).toBe("Moving from Google · 45%")
  })
})
