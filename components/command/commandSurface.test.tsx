import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { Provider } from "react-redux"

// FE-BUG-11: a slash command ran in every conversation on screen. The composer
// fired one window-wide event with no target, and every mounted command runner
// ran it with its own conversation: with #launch and #finance side by side,
// /poll in #launch posted the poll in both and /remind set two reminders. And
// one provider fed every composer's "/", so closing a pane took the commands
// of the conversation beside it away. A command now runs once, in the
// conversation whose composer sent it.

type Ran = { command: string; channel_id?: string; dm_group_id?: string }
const ran = vi.fn<(req: Ran) => Promise<object>>(async () => ({}))
const pressed = vi.fn<(token: string, action: string, value?: string) => Promise<object | null>>(async () => null)
vi.mock("@/services/commandService", () => ({
  executeCommand: (req: Ran) => ran(req),
  fetchCommandCatalog: async () => ({ commands: [] }),
  newTriggerID: () => "trigger-1",
}))
vi.mock("@/services/cardPressService", () => ({
  pressCard: (token: string, action: string, value?: string) => pressed(token, action, value),
}))
const CATALOG = [
  { command: "poll", description: "Ask a question", usage_hint: '"question" "option"', is_builtin: true },
  { command: "shortcuts", description: "Keyboard shortcuts", usage_hint: "", is_builtin: true },
]
vi.mock("swr", () => ({ default: () => ({ data: { commands: CATALOG } }) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }))
const toast = vi.fn()
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
// The corner host, for an app's later answer to a press made here.
vi.mock("@/components/ui/CornerStack", () => ({ CornerCard: ({ children }: { children: React.ReactNode }) => <div data-corner="">{children}</div> }))
vi.mock("@/lib/ui/announce", () => ({ announce: () => {} }))

const { default: store } = await import("@/store/store")
const { default: CommandSurface } = await import("@/components/command/CommandSurface")
const { upsertCard, dismissCard } = await import("@/store/slice/commandSlice")
const { default: GlobalCommandHost } = await import("@/components/command/GlobalCommandHost")
const { maybeDispatchSlashCommand, commandSurfaceOf, slashCommandSuggestion, CHAT_COMMANDS } = await import(
  "@/components/minimal-tiptap/extensions/slash-command/slashCommand"
)

const LAUNCH = "c0ffee00-0000-4000-8000-00000000001a"
const FINANCE = "c0ffee00-0000-4000-8000-00000000002b"

/** A conversation view as the app lays one out: its CommandSurface, then its composer beside it. */
function Conversation({ id }: { id: string }) {
  return (
    <section>
      <CommandSurface surfaceKey={id} channelId={id} />
      <div className="composer">
        <div className="ProseMirror" data-editor={id} contentEditable />
      </div>
    </section>
  )
}

const editorIn = (id: string) => ({ view: { dom: document.querySelector(`[data-editor="${id}"]`) } })
/** What the "/" menu's item does when picked in a composer: the editor it was picked in. */
const pick = (title: string, id: string) => {
  const editor = { ...editorIn(id), chain: () => ({ focus: () => ({ deleteRange: () => ({ run: () => true, insertContent: () => ({ run: () => true }) }) }) }) }
  const item = slashCommandSuggestion.items({ query: title.slice(1), commands: CHAT_COMMANDS, editor }).find((i) => i.title === title)
  if (!item) throw new Error(`${title} isn't offered in ${id}`)
  act(() => item.command({ editor, range: { from: 0, to: 0 } }))
}

beforeEach(() => {
  ran.mockClear()
  pressed.mockReset()
  pressed.mockImplementation(async () => null)
  toast.mockClear()
})
afterEach(cleanup)

describe("a slash command with two conversations side by side", () => {
  const sideBySide = () =>
    render(
      <Provider store={store}>
        <Conversation id={LAUNCH} />
        <Conversation id={FINANCE} />
      </Provider>,
    )

  it("finds the conversation its composer is in", () => {
    sideBySide()
    expect(commandSurfaceOf(editorIn(LAUNCH))).toBe(LAUNCH)
    expect(commandSurfaceOf(editorIn(FINANCE))).toBe(FINANCE)
  })

  it("runs a typed command once, in the conversation it was typed in", async () => {
    sideBySide()
    await act(async () => void maybeDispatchSlashCommand('/poll "Lunch?" "Yes" "No"', {}, commandSurfaceOf(editorIn(LAUNCH))))
    expect(ran).toHaveBeenCalledTimes(1)
    expect(ran.mock.calls[0][0]).toMatchObject({ command: "poll", channel_id: LAUNCH })
  })

  it("runs a command picked from the menu once, in the conversation it was picked in", () => {
    sideBySide()
    pick("/shortcuts", FINANCE)
    expect(ran).toHaveBeenCalledTimes(1)
    expect(ran.mock.calls[0][0]).toMatchObject({ command: "shortcuts", channel_id: FINANCE })
  })

  it("keeps a conversation's commands when the one beside it closes", () => {
    const view = render(
      <Provider store={store}>
        <Conversation id={LAUNCH} />
      </Provider>,
    )
    const pane = render(
      <Provider store={store}>
        <Conversation id={FINANCE} />
      </Provider>,
    )
    pane.unmount()
    pick("/shortcuts", LAUNCH)
    expect(ran.mock.calls[0][0]).toMatchObject({ channel_id: LAUNCH })
    view.unmount()
  })

  it("runs a command once when the same conversation is open twice", async () => {
    render(
      <Provider store={store}>
        <Conversation id={LAUNCH} />
        <Conversation id={LAUNCH} />
      </Provider>,
    )
    await act(async () => void maybeDispatchSlashCommand("/shortcuts", {}, LAUNCH))
    expect(ran).toHaveBeenCalledTimes(1)
  })

  it("leaves a command typed outside every conversation to be sent as text", () => {
    sideBySide()
    expect(maybeDispatchSlashCommand("/shortcuts", {}, null)).toBe(false)
    expect(ran).not.toHaveBeenCalled()
  })
})

// UX-REVIEW 7 Dec A18: since the server sealed its cards (18 Oct), a press on
// a card goes to POST /cards/act with the card's token; the app still posted
// every press to /command/interact, which runs nothing and answers "This card
// is out of date", so every card's buttons in every conversation were dead.
describe("a press on a command's card in a conversation", () => {
  const button = (text: string, value: string, action = "vote") => ({ type: "button" as const, text: { type: "plain_text" as const, text }, action_id: action, value })
  const card = (token?: string, buttons = [button("Yes", "0")]) => ({
    trigger_id: "poll-1",
    surface_key: LAUNCH,
    command: "poll",
    created_at: 0,
    response: {
      response_type: "ephemeral" as const,
      trigger_id: "poll-1",
      ...(token ? { card_token: token } : {}),
      blocks: [{ type: "actions" as const, elements: buttons }],
    },
  })
  const unusable = (el: Element) => el.matches(":disabled, [aria-disabled='true'], [aria-busy='true']")
  const answers = () => document.querySelector("[data-command-answers]")

  it("goes back with the card's own sealed token, and the answer takes the card's place", async () => {
    pressed.mockResolvedValueOnce({ response_type: "ephemeral", trigger_id: "poll-1", text: "Voted Yes" })
    render(
      <Provider store={store}>
        <Conversation id={LAUNCH} />
      </Provider>,
    )
    act(() => void store.dispatch(upsertCard(card("sealed-poll-1"))))
    fireEvent.click(screen.getByRole("button", { name: "Yes" }))
    await waitFor(() => expect(pressed).toHaveBeenCalledWith("sealed-poll-1", "vote", "0"))
    await screen.findByText("Voted Yes")
  })

  afterEach(() => {
    for (const c of store.getState().command.cards[LAUNCH] ?? []) store.dispatch(dismissCard({ surface_key: LAUNCH, trigger_id: c.trigger_id }))
  })

  it("can't be made on a card the server sealed nothing on: the button is disabled", () => {
    render(
      <Provider store={store}>
        <Conversation id={LAUNCH} />
      </Provider>,
    )
    act(() => void store.dispatch(upsertCard(card())))
    const yes = screen.getByRole("button", { name: "Yes" })
    expect(yes.matches(":disabled, [aria-disabled='true']")).toBe(true)
    fireEvent.click(yes)
    expect(pressed).not.toHaveBeenCalled()
  })

  // CR 4929 (3): only the pressed button was busy, and only until the request
  // came back; an app's press answers nothing at once, so a second press, on
  // the same button or another, posted again.
  it("while a press is on its way, none of the card's controls can be used, and the pressed one keeps its label", async () => {
    pressed.mockReturnValue(new Promise(() => {}))
    render(
      <Provider store={store}>
        <Conversation id={LAUNCH} />
      </Provider>,
    )
    act(() => void store.dispatch(upsertCard(card("sealed-poll-1", [button("Yes", "0", "yes"), button("No", "1", "no")]))))
    fireEvent.click(screen.getByRole("button", { name: "Yes" }))
    await waitFor(() => expect(pressed).toHaveBeenCalledTimes(1))
    const no = screen.getByRole("button", { name: "No" })
    expect(unusable(no)).toBe(true)
    fireEvent.click(no)
    // The pressed button keeps its label while busy, and says which was pressed (DESIGN-REVIEWER-1, 9 Dec).
    const yes = screen.getByRole("button", { name: "Yes" })
    expect(yes).toHaveAttribute("aria-busy", "true")
    fireEvent.click(yes)
    expect(pressed).toHaveBeenCalledTimes(1)
  })

  // CR 4929 (2) and (3): the app's answer came to the corner as a second card,
  // and the conversation's card stayed live with its token.
  it("a press the app answers later says Sent, and the app's answer takes the conversation's card's place", async () => {
    render(
      <Provider store={store}>
        <Conversation id={LAUNCH} />
        <GlobalCommandHost />
      </Provider>,
    )
    act(() => void store.dispatch(upsertCard(card("sealed-poll-1", [button("Yes", "0", "yes"), button("No", "1", "no")]))))
    fireEvent.click(screen.getByRole("button", { name: "Yes" }))
    const sent = await screen.findByRole("button", { name: "Sent" })
    expect(unusable(sent)).toBe(true)
    expect(unusable(screen.getByRole("button", { name: "No" }))).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "No" }))
    expect(pressed).toHaveBeenCalledTimes(1)
    // As the server sends an app's answer to a press: the card's own trigger, replacing it.
    act(() => void window.dispatchEvent(new CustomEvent("command-ephemeral", { detail: { response_type: "ephemeral", kind: "app", trigger_id: "poll-1", text: "Voted Yes", replace_original: true } })))
    await waitFor(() => expect(answers()?.textContent).toContain("Voted Yes"))
    expect(screen.queryByRole("button", { name: "No" })).toBeNull()
    expect(document.querySelector("[data-corner]")).toBeNull()
  })

  it("an app's later answer that doesn't replace the card joins it in the conversation", async () => {
    render(
      <Provider store={store}>
        <Conversation id={LAUNCH} />
        <GlobalCommandHost />
      </Provider>,
    )
    act(() => void store.dispatch(upsertCard(card("sealed-poll-1"))))
    act(() => void window.dispatchEvent(new CustomEvent("command-ephemeral", { detail: { response_type: "ephemeral", kind: "app", trigger_id: "poll-1", text: "Poll closes in an hour" } })))
    await waitFor(() => expect(answers()?.textContent).toContain("Poll closes in an hour"))
    expect(screen.getByRole("button", { name: "Yes" })).toBeTruthy()
    expect(document.querySelector("[data-corner]")).toBeNull()
  })

  it("an app's later answer that replaces the card with an action alone takes the card away", async () => {
    render(
      <Provider store={store}>
        <Conversation id={LAUNCH} />
        <GlobalCommandHost />
      </Provider>,
    )
    act(() => void store.dispatch(upsertCard(card("sealed-poll-1"))))
    act(() => void window.dispatchEvent(new CustomEvent("command-ephemeral", { detail: { response_type: "ephemeral", kind: "app", trigger_id: "poll-1", replace_original: true, client_action: { type: "open_search", payload: {} } } })))
    // Gone, not drawn blank: the conversation has no answers left to show.
    await waitFor(() => expect(answers()).toBeNull())
    expect(document.querySelector("[data-corner]")).toBeNull()
  })

  // CR 4929 (4): a refused or expired press said only "Action failed".
  it("a press on an expired card says why, in the server's words, and the card can be pressed again", async () => {
    const expired = "This card has expired. Run the command again for a fresh one."
    pressed.mockRejectedValue(Object.assign(new Error("410"), { isAxiosError: true, response: { status: 410, data: { msg: expired } } }))
    render(
      <Provider store={store}>
        <Conversation id={LAUNCH} />
      </Provider>,
    )
    act(() => void store.dispatch(upsertCard(card("sealed-poll-1"))))
    fireEvent.click(screen.getByRole("button", { name: "Yes" }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", title: "Action failed", description: expired })))
    expect(unusable(screen.getByRole("button", { name: "Yes" }))).toBe(false)
  })
})
