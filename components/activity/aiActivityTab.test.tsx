import { describe, expect, it, afterEach, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"

let aiOn = true
vi.mock("@/hooks/useClientConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useClientConfig")>()),
  useAIAvailable: () => aiOn,
  useFeature: () => aiOn,
}))
vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({ data: { data: [] }, isLoading: false, mutate: async () => {} }) }))
// The drill button shows only where the workspace has the drill set up; here it hasn't.
vi.mock("@/services/governanceDrillService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/governanceDrillService")>()),
  getMyDrillStatus: vi.fn(async () => undefined),
}))
let search = ""
vi.mock("next/navigation", () => ({
  usePathname: () => "/app/activity",
  useRouter: () => ({ replace: () => {} }),
  useSearchParams: () => new URLSearchParams(search),
}))
// The Inbox reads the right panel (the reading pane): closed here.
vi.mock("react-redux", () => ({ useDispatch: () => () => {}, useSelector: () => undefined }))
vi.mock("@/lib/activity/inboxRecount", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/activity/inboxRecount")>()), recountInbox: () => {} }))
vi.mock("@/services/activityService", () => ({ markActivitySeen: async () => 0 }))
// The From OneCamp AI group sits atop All too (V-577); its own test is components/ai/inboxNudges.
vi.mock("@/components/ai/InboxNudges", () => ({ default: () => null }))
vi.mock("@/components/activity/activityFeedList", () => ({
  ActivityFeedList: () => <div>other activity</div>,
}))

import { ActivityListTabs } from "@/components/activity/activityListTabs"

afterEach(() => {
  cleanup()
  aiOn = true
  search = ""
})

describe("the AI filter in Activity", () => {
  // The critique asked for governance in "lived chrome (badge / Activity filter)"
  // and, separately, found the sidebar to be a hotel lobby of equal doors. A tab
  // answers the first without worsening the second.
  it("is a tab in Activity rather than another item in the sidebar", () => {
    render(<ActivityListTabs />)
    // Labelled for what it records (design v3, hub.md A2); the URL keeps ?tab=ai.
    expect(screen.getByRole("tab", { name: "Agents" })).toBeTruthy()
    // The filters people open Activity for are untouched.
    for (const t of ["Priority", "All", "Mentions"]) {
      expect(screen.getByText(t), `${t} tab disappeared`).toBeTruthy()
    }
  })

  // Comments and Reactions were folded into All: four tabs, not six.
  it("keeps Activity to a few tabs", () => {
    render(<ActivityListTabs />)
    expect(screen.queryByText("Comments")).toBeNull()
    expect(screen.queryByText("Reactions")).toBeNull()
  })

  it("opens All for an old link to a tab that was folded in", () => {
    search = "tab=comments"
    render(<ActivityListTabs />)
    const all = screen.getByRole("tab", { name: "All" })
    expect(all.getAttribute("aria-selected")).toBe("true")
  })

  // On the AI-free edition an "AI" tab leading nowhere would advertise a
  // subsystem this server deliberately does not have.
  it("is absent when the server has no AI", () => {
    aiOn = false
    render(<ActivityListTabs />)
    expect(screen.queryByRole("tab", { name: "Agents" })).toBeNull()
    expect(screen.getByText("Priority")).toBeTruthy()
  })

  it("comes last, so it does not displace what people open Activity for", () => {
    const { container } = render(<ActivityListTabs />)
    const labels = Array.from(container.querySelectorAll("button, [role='tab']"))
      .map((n) => (n.textContent || "").trim())
      .filter((t) => ["Priority", "All", "Mentions", "Agents"].includes(t))
    expect(labels[labels.length - 1]).toBe("Agents")
  })
})

describe("a link to the AI filter on a server without AI", () => {
  // ?tab=ai outlives the edition it was copied from: a bookmark, a shared URL,
  // a mobile menu from before AI was switched off. The tab is correctly absent,
  // so without a fallback the page selects nothing and renders a card that
  // gates itself away, and Activity looks broken rather than AI-free.
  it("falls back to the list everyone has", () => {
    aiOn = false
    search = "tab=ai"
    render(<ActivityListTabs />)
    expect(screen.getByText("other activity")).toBeTruthy()
    expect(screen.queryByRole("tab", { name: "Agents" })).toBeNull()
  })

  it("still opens the AI filter where there is AI", () => {
    search = "tab=ai"
    render(<ActivityListTabs />)
    expect(screen.queryByText("other activity")).toBeNull()
  })

  // What reaches you is decided in settings, which Activity didn't link to.
  it("links to the notification settings", () => {
    render(<ActivityListTabs />)
    expect(screen.getByRole("link", { name: "Notification settings" }).getAttribute("href")).toBe("/app/settings/notifications")
  })
})

describe("the Activity header (hub.md A1, A2)", () => {
  it("slides one ink indicator between the tabs, never the accent", () => {
    const { container } = render(<ActivityListTabs />)
    const bars = container.querySelectorAll("[data-tab-indicator]")
    expect(bars).toHaveLength(1)
    expect(bars[0].className).toContain("bg-ink")
    expect(bars[0].className).not.toMatch(/bg-(brand|primary)/)
    expect(container.querySelector("[data-hub-header]")?.className).toContain("h-[52px]")
  })

  it("offers Unread only beside the tabs", () => {
    render(<ActivityListTabs />)
    expect(screen.getByRole("switch", { name: "Unread only" })).toBeTruthy()
  })
})
