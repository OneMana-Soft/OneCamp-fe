import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"

let status: { reason?: string; until?: string; back?: string } | undefined
let calendar: { kind?: string; until?: string; words?: string } | undefined
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => {
    const answer = !url ? undefined : url.startsWith("/event/status/") ? calendar : status
    return { data: answer ? { data: answer } : undefined }
  },
}))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest: vi.fn(), isSubmitting: false }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))

const { HeldNotificationsBar } = await import("@/components/messages/heldNotificationsBar")

afterEach(() => {
  cleanup()
  status = undefined
  calendar = undefined
})

// Time off on the DM bar (calendar basecamp-37 W): the server says
// {"reason":"away","back":"YYYY-MM-DD"} (no "until"); the bar says it as the
// sentence it says a hold in, from the day back. The server holds their pushes
// for the whole time off and takes Notify anyway then (one a day per pair), so
// the bar offers it as for every other hold.
const sentence = () => within(screen.getByRole("status")).getByText(/away/).textContent
const notifyAnyway = () => screen.queryByRole("button", { name: "Notify anyway" })

describe("the DM bar for someone away", () => {
  pinTestClock()
  it("says they're away until the day they're back, with Notify anyway", () => {
    status = { reason: "away", back: "2026-12-01" }
    render(<HeldNotificationsBar userUUID="maya" name="Maya Chen" />)
    expect(sentence()).toBe("Maya is away until Tuesday 1 December.")
    expect(notifyAnyway()).toBeInTheDocument()
  })

  it("says it once, over what their calendar says", () => {
    status = { reason: "away", back: "2026-12-01" }
    calendar = { kind: "away", words: "Out of office until Friday", until: new Date(Date.now() + 86_400_000).toISOString() }
    render(<HeldNotificationsBar userUUID="maya" name="Maya Chen" />)
    expect(screen.getAllByRole("status")).toHaveLength(1)
    expect(sentence()).toBe("Maya is away until Tuesday 1 December.")
    expect(notifyAnyway()).toBeInTheDocument()
  })

  it("says nothing of away without a day back it can read", () => {
    status = { reason: "away", back: "soon" }
    const { container } = render(<HeldNotificationsBar userUUID="maya" name="Maya Chen" />)
    expect(container.textContent).toBe("")
  })

  it("shows no away to a reader the server told nothing (a guest, a token)", () => {
    status = undefined
    const { container } = render(<HeldNotificationsBar userUUID="maya" name="Maya Chen" />)
    expect(container.textContent).not.toMatch(/away/i)
  })
})
