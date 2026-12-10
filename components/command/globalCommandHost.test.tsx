import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

// MC-BUG-8: every answer that came later over MQTT was toasted "Reminder",
// an installed app's answer to its command too. The server says what each
// is, and only a reminder is titled "Reminder".
//
// UX-REVIEW 7 Dec A18: the corner drew an app's late answer with every button
// dead (no press reached anything), and every answer showed twice, a toast
// and a card with the same words in the same corner. A late answer now shows
// once, as its card, said to a screen reader as it lands; a button presses
// through the server's check with the card's sealed token (POST /cards/act),
// and a card the server sealed nothing on draws its buttons disabled.

const toast = vi.fn()
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("@/components/invite/MemberInviteDialog", () => ({ MemberInviteDialog: () => null }))
vi.mock("@/components/ai/MarkdownMessage", () => ({ default: ({ content }: { content: string }) => <p>{content}</p> }))
vi.mock("@/components/ui/CornerStack", () => ({ CornerCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
const posted = vi.fn<(url: string, body: unknown) => Promise<{ data: unknown }>>()
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: { post: (url: string, body: unknown) => posted(url, body), get: vi.fn() },
}))
const announce = vi.fn()
vi.mock("@/lib/ui/announce", () => ({ announce: (text: string) => announce(text) }))

const { default: GlobalCommandHost } = await import("./GlobalCommandHost")
// The card and its press are the host's lazy part: in before the tests, as they are once a card has come.
await import("./HostedCard")

function arrive(detail: Record<string, unknown>) {
  act(() => void window.dispatchEvent(new CustomEvent("command-ephemeral", { detail })))
}

const approveCard = (trigger: string, token?: string, said = "Deploy 42 is waiting") => ({
  response_type: "ephemeral",
  kind: "app",
  trigger_id: trigger,
  ...(token ? { card_token: token } : {}),
  blocks: [
    { type: "section", text: { type: "plain_text", text: said } },
    { type: "actions", elements: [{ type: "button", text: { type: "plain_text", text: "Approve" }, action_id: "approve", value: "42" }] },
  ],
})

/** A card with two buttons and a select, as an app may send one. */
const choiceCard = (trigger: string, token?: string) => ({
  ...approveCard(trigger, token),
  blocks: [
    { type: "section", text: { type: "plain_text", text: "Deploy 44 is waiting" } },
    {
      type: "actions",
      elements: [
        { type: "button", text: { type: "plain_text", text: "Approve" }, action_id: "approve", value: "44" },
        { type: "button", text: { type: "plain_text", text: "Reject" }, action_id: "reject", value: "44" },
        { type: "select", text: { type: "plain_text", text: "Hold for" }, action_id: "hold", options: [{ text: "An hour", value: "1h" }] },
      ],
    },
  ],
})
const unusable = (el: Element) => el.matches(":disabled, [aria-disabled='true'], [aria-busy='true']")

afterEach(() => {
  cleanup()
  toast.mockClear()
  posted.mockReset()
  announce.mockClear()
})

describe("a late command answer", () => {
  it("is titled by what it is: only a reminder says Reminder", () => {
    render(<GlobalCommandHost />)
    arrive({ response_type: "ephemeral", kind: "reminder", text: "⏰ Reminder: stretch" })
    arrive({ response_type: "ephemeral", kind: "app", text: "Created JIRA-12" })
    arrive({ response_type: "ephemeral", text: "From a server that doesn't say" })
    expect([...document.querySelectorAll("[data-late-answer-title]")].map((t) => t.textContent)).toEqual(["Reminder", "Reply from an app"])
    // A reminder's card says its words once: the title is "Reminder", the words are what to do.
    expect(screen.getByText("stretch")).toBeTruthy()
    expect(announce.mock.calls.map(([t]) => t)).toEqual(["Reminder: stretch", "Reply from an app: Created JIRA-12", "From a server that doesn't say"])
    // Its card wears a bell only when it is a reminder.
    expect([...document.querySelectorAll("svg.lucide")].map((s) => (s.classList.contains("lucide-bell") ? "bell" : s.classList.contains("lucide-zap") ? "zap" : "other")).filter((k) => k !== "other")).toEqual(["bell", "zap", "zap"])
  })

  it("shows once: the card, never a toast beside it", () => {
    render(<GlobalCommandHost />)
    arrive({ response_type: "ephemeral", kind: "reminder", text: "⏰ Reminder: stretch" })
    arrive(approveCard("t-1", "sealed-1"))
    expect(toast).not.toHaveBeenCalled()
    expect(screen.getAllByText("stretch")).toHaveLength(1)
  })

  it("presses a button through the server's check with the card's own token, and shows the answer in its place", async () => {
    posted.mockResolvedValue({ data: { data: { response_type: "ephemeral", trigger_id: "t-1", text: "Approved by you" } } })
    render(<GlobalCommandHost />)
    arrive(approveCard("t-1", "sealed-1"))
    const approve = await screen.findByRole("button", { name: "Approve" })
    expect(approve.matches(":disabled, [aria-disabled='true']")).toBe(false)
    fireEvent.click(approve)
    await waitFor(() => expect(posted).toHaveBeenCalledWith("/cards/act", { token: "sealed-1", action_id: "approve", value: "42" }))
    await screen.findByText("Approved by you")
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull()
  })

  it("a card with no token can't be pressed: its button is disabled and nothing is sent", async () => {
    render(<GlobalCommandHost />)
    arrive(approveCard("t-2"))
    const approve = await screen.findByRole("button", { name: "Approve" })
    // Disabled with its reason (Button: aria-disabled, so the reason can still be read).
    expect(approve.matches(":disabled, [aria-disabled='true']")).toBe(true)
    fireEvent.click(approve)
    expect(posted).not.toHaveBeenCalled()
  })

  it("a press the server refuses (another person's card) changes nothing and says it failed", async () => {
    posted.mockRejectedValue(Object.assign(new Error("403"), { isAxiosError: true, response: { status: 403, data: { msg: "You can't act on this card." } } }))
    render(<GlobalCommandHost />)
    arrive(approveCard("t-3", "sealed-for-someone-else"))
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", title: "Action failed" })))
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy()
  })

  it("an app's later answer that replaces its card takes the card's place instead of stacking a copy", async () => {
    render(<GlobalCommandHost />)
    arrive(approveCard("t-4", "sealed-4", "Deploy 43 is waiting"))
    await screen.findByText("Deploy 43 is waiting")
    // As the server sends an app's answer to a press (business/Command/cardPresses.go sendPress).
    arrive({ response_type: "ephemeral", kind: "app", trigger_id: "t-4", text: "Deploy 43 approved", replace_original: true })
    await screen.findByText("Deploy 43 approved")
    expect(screen.queryByText("Deploy 43 is waiting")).toBeNull()
    expect(document.querySelectorAll("[data-late-answer-title]")).toHaveLength(1)
  })

  // CR 4929 (1): an app may answer up to five times at its response URL, each
  // with the invocation's trigger. An answer that doesn't say it replaces the
  // card joins the stack: "Deploy started" stayed only until "Deploy finished".
  it("keeps each answer an app sends that doesn't replace its card: Deploy started, then Deploy finished", async () => {
    render(<GlobalCommandHost />)
    arrive({ response_type: "ephemeral", kind: "app", trigger_id: "t-5", text: "Deploy started" })
    await screen.findByText("Deploy started")
    arrive({ response_type: "ephemeral", kind: "app", trigger_id: "t-5", text: "Deploy finished", replace_original: false })
    await screen.findByText("Deploy finished")
    expect(screen.getByText("Deploy started")).toBeTruthy()
    expect(document.querySelectorAll("[data-late-answer-title]")).toHaveLength(2)
  })

  // CR 4929 (3): an app's press answers nothing at once (its answer comes over
  // MQTT), and the card was live again the moment the request came back.
  it("a press an app answers later can't be sent twice: the card says Sent until the answer takes its place", async () => {
    posted.mockResolvedValue({ data: { data: null } })
    render(<GlobalCommandHost />)
    arrive(approveCard("t-6", "sealed-6"))
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }))
    const sent = await screen.findByRole("button", { name: "Sent" })
    expect(unusable(sent)).toBe(true)
    fireEvent.click(sent)
    await act(async () => {})
    expect(posted).toHaveBeenCalledTimes(1)
    arrive({ response_type: "ephemeral", kind: "app", trigger_id: "t-6", text: "Deploy 42 approved", replace_original: true })
    await screen.findByText("Deploy 42 approved")
    expect(screen.queryByRole("button", { name: "Sent" })).toBeNull()
  })

  it("while a press is on its way, none of the card's controls can be used, and the pressed one keeps its label", async () => {
    posted.mockReturnValue(new Promise(() => {}))
    render(<GlobalCommandHost />)
    arrive(choiceCard("t-7", "sealed-7"))
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }))
    await waitFor(() => expect(posted).toHaveBeenCalledTimes(1))
    const reject = screen.getByRole("button", { name: "Reject" })
    expect(unusable(reject)).toBe(true)
    expect(unusable(screen.getByRole("combobox"))).toBe(true)
    fireEvent.click(reject)
    // DESIGN-REVIEWER-1 (9 Dec, uxa5 #1): the pressed button keeps its label while busy (Button's busy spins
    // beside it, app/interaction.css), so it says which was pressed and nothing beside it moves; it read "…".
    const approve = screen.getByRole("button", { name: "Approve" })
    expect(approve).toHaveAttribute("aria-busy", "true")
    expect(screen.queryByRole("button", { name: "…" })).toBeNull()
    fireEvent.click(approve)
    expect(posted).toHaveBeenCalledTimes(1)
  })

  // CR 4929 (4): a refused or expired press said only "Action failed".
  it("a press on an expired card says why, in the server's words, and the card can be pressed again", async () => {
    const expired = "This card has expired. Run the command again for a fresh one."
    posted.mockRejectedValue(Object.assign(new Error("410"), { isAxiosError: true, response: { status: 410, data: { msg: expired } } }))
    render(<GlobalCommandHost />)
    arrive(approveCard("t-8", "sealed-8"))
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", title: "Action failed", description: expired })))
    expect(unusable(screen.getByRole("button", { name: "Approve" }))).toBe(false)
  })

  it("a card with no token can't be used: its select is disabled too, and says why", async () => {
    render(<GlobalCommandHost />)
    arrive(choiceCard("t-9"))
    const hold = await screen.findByRole("combobox")
    expect(hold.matches(":disabled")).toBe(true)
    expect(hold.getAttribute("title")).toMatch(/can't be used here/)
  })

  it("an answer at once with nothing to show (a client action alone) leaves the card as it was", async () => {
    posted.mockResolvedValue({ data: { data: { response_type: "ephemeral", trigger_id: "t-10", client_action: { type: "open_search", payload: {} } } } })
    render(<GlobalCommandHost />)
    arrive(approveCard("t-10", "sealed-10"))
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }))
    await waitFor(() => expect(posted).toHaveBeenCalledTimes(1))
    await act(async () => {})
    expect(screen.getByText("Deploy 42 is waiting")).toBeTruthy()
    expect(unusable(screen.getByRole("button", { name: "Approve" }))).toBe(false)
  })
})
