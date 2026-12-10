import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

// UX review 7 Dec, A14 (MAIN 17:0x): push is asked for only from a press. The Inbox offers it once, at its
// top, while this device has neither allowed nor blocked it; Not now hides it on this device for good, and
// Settings > Notifications keeps a row for it.
// Push set up on the server, unless a test says otherwise (read at each use, so a test can turn it off).
const server = vi.hoisted(() => ({ push: true }))
vi.mock("@/lib/push/firebaseConfig", async (real) => ({
  ...(await real<typeof import("@/lib/push/firebaseConfig")>()),
  get isFirebaseConfigured() { return server.push },
}))
const toast = vi.fn()
vi.mock("@/hooks/use-toast", () => ({ toast: (t: unknown) => toast(t) }))

const allowed = { now: "default" as NotificationPermission, answer: "granted" as NotificationPermission }
const asked = vi.fn(async () => (allowed.now = allowed.answer))

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { PushDeviceRow } from "./PushOnThisDevice"
import { PushInboxCard, PUSH_CARD_DISMISSED } from "./PushInboxCard"
import { PUSH_GRANTED_EVENT } from "@/lib/push/firebaseConfig"

beforeEach(() => {
  server.push = true
  allowed.now = "default"
  allowed.answer = "granted"
  vi.stubGlobal("Notification", { get permission() { return allowed.now }, requestPermission: asked })
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {} })
  localStorage.clear()
})
afterEach(() => {
  cleanup()
  asked.mockClear()
  toast.mockClear()
  vi.unstubAllGlobals()
})

describe("the Inbox's push card", () => {
  it("offers push while this device hasn't answered, and asks only when Turn on is pressed", async () => {
    const granted = vi.fn()
    window.addEventListener(PUSH_GRANTED_EVENT, granted)
    render(<PushInboxCard />)
    // Its body is a chunk of its own, fetched only where it shows.
    expect(await screen.findByRole("region", { name: "Get notified on this device" })).toBeTruthy()
    expect(asked).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Turn on notifications on this device" })))
    expect(asked).toHaveBeenCalledTimes(1)
    expect(granted).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("region", { name: "Get notified on this device" })).toBeNull()
    window.removeEventListener(PUSH_GRANTED_EVENT, granted)
  })

  it("says a block in place of a silent nothing", async () => {
    allowed.answer = "denied"
    render(<PushInboxCard />)
    await act(async () => fireEvent.click(await screen.findByRole("button", { name: "Turn on notifications on this device" })))
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Notifications are blocked here" }))
  })

  it("hides for good on this device after Not now, and asks nothing", async () => {
    const { unmount } = render(<PushInboxCard />)
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }))
    expect(screen.queryByRole("region", { name: "Get notified on this device" })).toBeNull()
    expect(localStorage.getItem(PUSH_CARD_DISMISSED)).toBe("1")
    unmount()
    render(<PushInboxCard />)
    await act(async () => {})
    expect(screen.queryByRole("region", { name: "Get notified on this device" })).toBeNull()
    expect(asked).not.toHaveBeenCalled()
  })

  // DESIGN-REVIEWER-1 (9 Dec, uxa3 #2): at 1280 the card spanned the whole pane, 8px left of the feed's
  // gutter and 270px past its right edge, a banner glued over the column. It takes the feed's column
  // (components/activity/activityFeedFrame: 760px at most, 24px gutters from md), and keeps the list's
  // 16px gutter on a phone.
  it("sits in the feed's column: its gutter and width from md, the list's 16px gutter on a phone", async () => {
    render(<PushInboxCard />)
    const card = await screen.findByRole("region", { name: "Get notified on this device" })
    const frame = readFileSync(join(__dirname, "../activity/activityFeedFrame.tsx"), "utf8")
    expect(frame).toMatch(/data-feed-toolbar=""[^>]*\bpx-4 md:px-6\b/)
    expect(frame).toMatch(/data-feed-frame=""[^>]*\bmax-w-\[760px\]/)
    expect(card.className.split(/\s+/)).toEqual(expect.arrayContaining(["mx-4", "md:mx-6", "md:max-w-[712px]"]))
  })

  it("isn't there once push is allowed or blocked, or where there's no push", async () => {
    for (const now of ["granted", "denied"] as const) {
      allowed.now = now
      const { unmount } = render(<PushInboxCard />)
      await act(async () => {})
      expect(screen.queryByRole("region", { name: "Get notified on this device" })).toBeNull()
      unmount()
    }
    vi.stubGlobal("Notification", undefined)
    render(<PushInboxCard />)
    await act(async () => {})
    expect(screen.queryByRole("region", { name: "Get notified on this device" })).toBeNull()
  })
})

describe("Settings' push row", () => {
  it("offers Turn on, then says On", async () => {
    render(<PushDeviceRow />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Turn on push on this device" })))
    expect(asked).toHaveBeenCalledTimes(1)
    expect(screen.getByText("On")).toBeTruthy()
  })

  // DESIGN-REVIEWER-1 (9 Dec, uxa3 note): the row said "Blocked" twice, its words starting "Blocked in this
  // browser." over its status "Blocked" (stacked on a phone). The status says it; the words say what to do,
  // as Turn on's toast does.
  it("says how to unblock it when blocked, and says Blocked once", async () => {
    allowed.now = "denied"
    render(<PushDeviceRow />)
    await act(async () => {})
    expect(screen.getByText("Allow notifications for this site in your browser's settings, then come back.")).toBeTruthy()
    expect(screen.getAllByText(/Blocked/)).toHaveLength(1)
    expect(screen.queryByRole("button", { name: "Turn on push on this device" })).toBeNull()
  })

  // Allowed in the browser's own settings, the person comes back to the tab: the row says so then, not after a reload.
  it("reads the answer again when the page comes back into view", async () => {
    allowed.now = "denied"
    render(<PushDeviceRow />)
    await act(async () => {})
    expect(screen.getByText("Blocked")).toBeTruthy()
    allowed.now = "granted"
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")))
    expect(screen.getByText("On")).toBeTruthy()
  })
})

describe("Settings' push row on an iPhone outside a Home Screen app (no Notification there)", () => {
  const ua = Object.getOwnPropertyDescriptor(navigator, "userAgent")
  beforeEach(() => {
    Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" })
    vi.stubGlobal("Notification", undefined)
  })
  afterEach(() => {
    if (ua) Object.defineProperty(navigator, "userAgent", ua)
    else delete (navigator as { userAgent?: string }).userAgent
  })

  it("says to add OneCamp to the Home Screen, where push comes", async () => {
    render(<PushDeviceRow />)
    await act(async () => {})
    expect(screen.getByText(/add OneCamp to your Home Screen first/)).toBeTruthy()
  })

  // CR-887: a server with no push set up (self-hosted without Firebase) can never send it, Home Screen or not.
  it("isn't there when the server has no push", async () => {
    server.push = false
    render(<PushDeviceRow />)
    await act(async () => {})
    expect(screen.queryByText("Push on this device")).toBeNull()
    expect(screen.queryByText(/Home Screen/)).toBeNull()
  })
})
