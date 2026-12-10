import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"

// UX review A13: one tap on a slot moved a meeting for every participant, or
// created one and sent everyone an invitation, and wrote to Google. A slot
// asks first, naming who is told; nothing is sent until yes.

type Opts = { title: string; description: string; confirmText?: string; onConfirm: () => unknown }
const { post, toast, asked } = vi.hoisted(() => ({ post: vi.fn(), toast: vi.fn(), asked: [] as Opts[] }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { post } }))
vi.mock("@/lib/utils/timeZone", () => ({ browserTZ: () => "Europe/London" }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("@/components/common/withFeature", () => ({ withAI: <P extends object>(C: React.ComponentType<P>) => C }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (o: Opts) => void asked.push(o) }))

import AiScheduleDialog from "./AiScheduleDialog"
import RescheduleDialog from "./RescheduleDialog"

pinTestClock()

const slot = { start: "2026-10-14T14:00:00Z", end: "2026-10-14T14:30:00Z", all_free: true, free_count: 3, total: 3 }
const people = [{ uuid: "m", name: "Maya" }, { uuid: "j", name: "Jonas" }, { uuid: "s", name: "Sam" }]

afterEach(() => {
  cleanup()
  post.mockReset()
  asked.length = 0
})

describe("a better time", () => {
  it("moves the meeting only after a yes that says how many see the new time", async () => {
    post
      .mockResolvedValueOnce({ data: { data: { enabled: true, event_uuid: "e1", title: "Standup", current_start: slot.start, current_end: slot.end, duration_mins: 30, participants: people, conflict_count: 0, conflicts: [], candidates: [slot] } } })
      .mockResolvedValueOnce({ data: { data: { event_uuid: "e1", title: "Standup", start: slot.start, end: slot.end } } })
    const onRescheduled = vi.fn()
    await act(async () => void render(<RescheduleDialog open onOpenChange={vi.fn()} eventUUID="e1" onRescheduled={onRescheduled} />))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /All free/ })))
    expect(post).toHaveBeenCalledTimes(1)
    expect(asked[0]).toMatchObject({ title: "Move this meeting for everyone?", confirmText: "Move meeting" })
    expect(asked[0].description).toMatch(/all 3 people on it see the new time/)
    expect(asked[0].description).toMatch(/Google Calendar/)
    await act(async () => void (await asked[0].onConfirm()))
    expect(post.mock.calls[1][1]).toMatchObject({ event_uuid: "e1", start: slot.start, end: slot.end })
    expect(onRescheduled).toHaveBeenCalled()
  })
})

describe("a new meeting's time", () => {
  it("sends the invitations only from Send invitations, which says whom it sends them to", async () => {
    const later = { start: "2026-10-14T16:00:00Z", end: "2026-10-14T16:30:00Z", all_free: false, free_count: 2, total: 3 }
    post
      .mockResolvedValueOnce({ data: { data: { enabled: true, duration_mins: 30, candidates: [slot, later], participants: people, unresolved: [] } } })
      .mockResolvedValueOnce({ data: { data: { title: "Launch sync" } } })
    render(<AiScheduleDialog open onOpenChange={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/Participants|With/i), { target: { value: "Maya, Jonas, Sam" } })
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Find times" })))
    // A tap picks the time; it sends nothing.
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /All free/ })))
    expect(post).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("button", { name: /All free/ }).getAttribute("aria-pressed")).toBe("true")
    expect(document.querySelector("[data-schedule-send]")?.textContent).toMatch(/to 3 people\./)
    // Pick another time puts it back; nothing is sent.
    fireEvent.click(screen.getByRole("button", { name: "Pick another time" }))
    expect(document.querySelector("[data-schedule-send]")).toBeNull()
    // Taps move the pick; still nothing is sent.
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /All free/ })))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /2 of 3 free/ })))
    expect(post).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("button", { name: /All free/ }).getAttribute("aria-pressed")).toBe("false")
    // Send invitations sends exactly the time picked, once.
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send invitations" })))
    expect(post).toHaveBeenCalledTimes(2)
    expect(post.mock.calls[1][1]).toMatchObject({ start: later.start, end: later.end, participant_uuids: ["m", "j", "s"] })
  })

  // DESIGN-REVIEWER-2 (1): after a pick, Send invitations sat in the body under
  // the times, below the dialog's fold at 1280 and the sheet's foot at 390, in
  // a box with an accent frame at rest, and its line said "3 people are
  // invited" before anything was sent. It is the house footer, pinned at the
  // dialog's foot (DialogFooter as the dialog's own child), only while a time
  // is picked, and its line says what Send does.
  it("puts Send invitations in the dialog's own footer while a time is picked, saying what it sends", async () => {
    post.mockResolvedValueOnce({ data: { data: { enabled: true, duration_mins: 30, candidates: [slot], participants: people, unresolved: [] } } })
    render(<AiScheduleDialog open onOpenChange={vi.fn()} />)
    fireEvent.change(screen.getByLabelText("Meeting title"), { target: { value: "Design review" } })
    fireEvent.change(screen.getByLabelText(/Participants|With/i), { target: { value: "Maya, Jonas, Sam" } })
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Find times" })))
    const dialog = screen.getByRole("dialog")
    expect(dialog.querySelector("[data-dialog-footer]")).toBeNull()
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /All free/ })))
    const footer = dialog.querySelector("[data-dialog-footer]") as HTMLElement
    expect(footer?.parentElement).toBe(dialog)
    expect(footer.contains(screen.getByRole("button", { name: "Send invitations" }))).toBe(true)
    expect(footer.contains(screen.getByRole("button", { name: "Pick another time" }))).toBe(true)
    expect(footer.textContent).toMatch(/^Sends “Design review”, .+ · .+, to 3 people\. A linked Google Calendar gets it too\./)
    // No accent frame at rest round what Send does.
    expect(dialog.querySelector('[class*="border-primary/40"]')).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Pick another time" }))
    expect(dialog.querySelector("[data-dialog-footer]")).toBeNull()
  })

  // DESIGN-REVIEWER-2 (2): a time under the pointer wore the picked look, the
  // primary border and the tick, so two times read as picked. Only the picked
  // one has them.
  it("marks only the picked time, never one under the pointer", async () => {
    const later = { start: "2026-10-14T16:00:00Z", end: "2026-10-14T16:30:00Z", all_free: false, free_count: 2, total: 3 }
    post.mockResolvedValueOnce({ data: { data: { enabled: true, duration_mins: 30, candidates: [slot, later], participants: people, unresolved: [] } } })
    render(<AiScheduleDialog open onOpenChange={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/Participants|With/i), { target: { value: "Maya, Jonas, Sam" } })
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Find times" })))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /All free/ })))
    const picked = screen.getByRole("button", { name: /All free/ })
    const other = screen.getByRole("button", { name: /2 of 3 free/ })
    expect(picked.querySelector("svg")).not.toBeNull()
    expect(picked.className).toMatch(/(^|\s)border-primary(\s|$)/)
    expect(other.querySelector("svg")).toBeNull()
    expect(other.className).not.toMatch(/border-primary/)
  })

  // CODE-REVIEWER-891 (1): the pick outlived a new search, and its Send
  // invitations sent that old time to the new search's people, even when the
  // new search found no time at all.
  it("drops the pick when Find times runs again, for other people", async () => {
    post
      .mockResolvedValueOnce({ data: { data: { enabled: true, duration_mins: 30, candidates: [slot], participants: people, unresolved: [] } } })
      .mockResolvedValueOnce({ data: { data: { enabled: true, duration_mins: 30, candidates: [], participants: [{ uuid: "c", name: "Carol" }], unresolved: [], note: "No open slots found." } } })
    render(<AiScheduleDialog open onOpenChange={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/Participants|With/i), { target: { value: "Maya, Jonas, Sam" } })
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Find times" })))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /All free/ })))
    expect(document.querySelector("[data-schedule-send]")).not.toBeNull()
    fireEvent.change(screen.getByLabelText(/Participants|With/i), { target: { value: "Carol" } })
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Find times" })))
    expect(screen.queryByRole("button", { name: /All free/ })).toBeNull()
    expect(document.querySelector("[data-schedule-send]")).toBeNull()
    expect(screen.queryByRole("button", { name: "Send invitations" })).toBeNull()
    expect(post).toHaveBeenCalledTimes(2)
  })

  // CODE-REVIEWER-891 (5): a second tap on Send invitations while the first is
  // on its way sends nothing more, even one that lands before the button
  // draws as disabled.
  it("sends once for two taps on Send invitations", async () => {
    let sent: (v: unknown) => void = () => {}
    post
      .mockResolvedValueOnce({ data: { data: { enabled: true, duration_mins: 30, candidates: [slot], participants: people, unresolved: [] } } })
      .mockReturnValueOnce(new Promise((done) => (sent = done)))
    const onOpenChange = vi.fn()
    render(<AiScheduleDialog open onOpenChange={onOpenChange} />)
    fireEvent.change(screen.getByLabelText(/Participants|With/i), { target: { value: "Maya, Jonas, Sam" } })
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Find times" })))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /All free/ })))
    const send = screen.getByRole("button", { name: "Send invitations" })
    await act(async () => {
      fireEvent.click(send)
      fireEvent.click(send)
    })
    expect(post).toHaveBeenCalledTimes(2)
    expect(send).toBeDisabled()
    fireEvent.click(send)
    expect(post).toHaveBeenCalledTimes(2)
    await act(async () => sent({ data: { data: { title: "Launch sync" } } }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(post).toHaveBeenCalledTimes(2)
  })
})
