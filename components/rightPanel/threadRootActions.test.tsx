import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"
import type { ThreadRef } from "@/lib/conversation/types"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// FWD-1: ON A COMPUTER, A THREAD PANEL'S ROOT NAMES ITS MESSAGE AS ITS LIST DOES.
// The root of a DM's or a group's thread offered no Forward (a phone's thread
// page does), and no Save for later, Copy link, Pin or Mark unread: the panel
// handed the toolbar the message's own id where a list hands the other person
// (chatUUID), and no message id (chatMessageID) or group. A channel's root
// opened from the channel had no channel: a post in the channel's list carries
// none (only the thread's own answer does). Each root now names its message by
// the thread it heads, as the list's row does, so Forward carries the message's
// real kind (lib/chat/forwardSource) and Save for later keeps a link that
// opens that message (lib/conversation/route), in channels, DMs and groups.

const answers: Record<string, unknown> = {}
const { ME, save, writeText, keywordsFor, captured } = vi.hoisted(() => ({
    ME: "5e1f0000-0000-4000-8000-000000000001",
    save: vi.fn(async () => ({})),
    writeText: vi.fn(async () => {}),
    // Whose messages mark the reader's keywords (hooks/useMyKeywords): asked with (a channel's post?, author, reader).
    keywordsFor: vi.fn<(channelPost: boolean, author?: string, reader?: string) => undefined>(() => undefined),
    // What Save to memory sends (services/memoryService).
    captured: vi.fn(async (input: unknown) => input),
}))
vi.mock("@/hooks/useMyKeywords", async (original) => ({ ...(await original<object>()), useKeywordsFor: keywordsFor }))
vi.mock("@/services/memoryService", async (original) => ({ ...(await original<object>()), captureMemory: (input: unknown) => captured(input) }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isDesktop: true, isTablet: false }) }))
// The box reads its conversation's command catalog as it draws (LazyCommandSurface).
vi.mock("@/services/commandService", () => ({ fetchCommandCatalog: async () => ({ commands: [] }) }))
vi.mock("@/hooks/useFetch", async (original) => ({
    ...(await original<object>()),
    useFetch: (url: string) => ({ isLoading: false, isError: undefined, mutate: () => {}, lastRequestStartedAt: 1, ...(answers[(url || "").split("/").pop() || ""] as object) }),
    useFetchOnlyOnce: () => ({ data: { data: { user_uuid: ME, user_name: "Sam Rivera" } } }),
}))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ isSubmitting: false, makeRequest: () => new Promise(() => {}) }) }))
vi.mock("@/hooks/useUploadFile", () => ({ useUploadFile: () => ({}) }))
vi.mock("@/hooks/useClientConfig", async (original) => ({ ...(await original<object>()), useFeature: () => true, useAIAvailable: () => true }))
vi.mock("@/hooks/useLater", () => ({
    useSavedEntry: () => undefined,
    useLaterActions: () => ({ save, remind: vi.fn(), done: vi.fn(), remove: vi.fn() }),
}))
vi.mock("@/components/conversation/pins/usePins", () => ({
    usePins: () => ({ canPin: true, pins: [], byMessage: new Map(), status: "ready", retry: vi.fn(), setPin: vi.fn() }),
}))
vi.mock("@/components/conversation/useThreadFollow", () => ({
    useThreadFollow: () => ({ following: false, loading: false, label: "Follow thread", toggle: vi.fn() }),
}))
vi.mock("@/components/textInput/textInput", () => ({ default: ({ content }: { content?: string }) => <div data-testid="editor">{content}</div> }))
// The thread's reply box (its editor and commands) is not what's under test.
vi.mock("@/components/conversation/ThreadReplyBox", () => ({ ThreadReplyBox: () => null }))
vi.mock("@/components/rightPanel/rightPanelHeader", () => ({ RightPanelHeader: () => <header>Thread</header> }))
vi.mock("@/components/ai/ThreadSummaryButton", () => ({ ThreadSummaryButton: () => null }))
vi.mock("@/components/ai/AgentWorkStrip", () => ({ AgentWorkStrip: () => null }))
vi.mock("@/components/message/LinkPreviews", () => ({ LinkPreviews: () => null }))

const { TooltipProvider } = await import("@/components/ui/tooltip")
const { default: store, RESET_STORE_ACTION } = await import("@/store/store")
const { openRightPanel } = await import("@/store/slice/desktopRightPanelSlice")
const { updateChannelPosts } = await import("@/store/slice/channelSlice")
const { ThreadPanel } = await import("@/components/conversation/ThreadPanel")
const { ComposerHost } = await import("@/components/conversation/ComposerHost")
const { MessageContent } = await import("@/components/rightPanel/messageContent")
const { parse } = await import("@/lib/conversation/route")
const { forwardPath } = await import("@/lib/chat/forwardSource")
const { loadMenuOnDemand } = await import("@/components/ui/menuOnDemandLazy")
// The Save for later menu's code is in before the first press (components/ui/menuOnDemandLazy.test).
await loadMenuOnDemand()

const MAYA = "a11ce000-0000-4000-8000-00000000000a"
const CH = "c0ffee00-0000-4000-8000-000000000001"
const GRP = "9a0b0000-0000-4000-8000-0000000000aa"
const ROOT = "r00t0000-0000-4000-8000-00000000000a"
const by = { user_uuid: MAYA, user_name: "Maya Chen" }
const TEXT = "The launch notes are in."
const REPLY = "5e91e000-0000-4000-8000-00000000000b"
const REPLY_TEXT = "We ship on Friday."
const post = { post_uuid: ROOT, post_text: `<p>${TEXT}</p>`, post_by: by, post_created_at: "2026-10-06T09:00:00Z", post_comments: [] }
const chat = { chat_uuid: ROOT, chat_body_text: `<p>${TEXT}</p>`, chat_from: by, chat_created_at: "2026-10-06T09:00:00Z", chat_comments: [] }

beforeEach(() => {
    store.dispatch({ type: RESET_STORE_ACTION })
    save.mockClear()
    writeText.mockClear()
    keywordsFor.mockClear()
    captured.mockClear()
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    for (const key of Object.keys(answers)) delete answers[key]
})
afterEach(cleanup)

/** The open thread as the right panel hands it to ThreadPanel (components/rightPanel/rightPanel). */
type Case = {
    name: string
    panel: Parameters<typeof openRightPanel>[0]
    thread: ThreadRef
    /** The conversation's list holds the root (a post in a channel's list has no channel). */
    listed?: boolean
    root: object
    /** What Forward hands the dialog: the message by its real kind, as a phone's sheet does. */
    forward: object
    /** Later's entry for the message. */
    item: { item_type: "post" | "chat"; item_id: string }
}

const cases: Case[] = [
    {
        name: "a DM's thread",
        panel: { chatUUID: MAYA, chatMessageUUID: ROOT },
        thread: { in: { kind: "dm", id: [ME, MAYA].sort().join(" "), other: MAYA }, root: ROOT },
        root: chat,
        forward: { kind: "dm", messageId: ROOT },
        item: { item_type: "chat", item_id: ROOT },
    },
    {
        name: "a group's thread",
        panel: { groupUUID: GRP, chatMessageUUID: ROOT },
        thread: { in: { kind: "group", id: GRP }, root: ROOT },
        root: chat,
        forward: { kind: "group", messageId: ROOT },
        item: { item_type: "chat", item_id: ROOT },
    },
    {
        name: "a channel's thread, opened from the channel",
        panel: { channelUUID: CH, postUUID: ROOT },
        thread: { in: { kind: "channel", id: CH }, root: ROOT },
        listed: true,
        root: post,
        forward: { kind: "channel", channelUUID: CH, postUUID: ROOT },
        item: { item_type: "post", item_id: ROOT },
    },
    {
        name: "a channel's thread, opened from a link",
        panel: { channelUUID: CH, postUUID: ROOT },
        thread: { in: { kind: "channel", id: CH }, root: ROOT },
        root: { ...post, post_channel: { ch_uuid: CH } },
        forward: { kind: "channel", channelUUID: CH, postUUID: ROOT },
        item: { item_type: "post", item_id: ROOT },
    },
]

/** The panel open on its thread, its root's toolbar shown as the pointer comes over it. */
async function openRoot(c: Case) {
    await openThread(c)
    const row = document.querySelector<HTMLElement>("[data-thread-root]")!
    fireEvent.pointerEnter(row)
    return screen.getByRole("toolbar", { name: "Message actions" })
}

/** The panel open on its thread, with these replies under the root (as the thread's answer holds them). */
async function openThread(c: Case, replies: object[] = []) {
    const root = { ...c.root, ...("post_uuid" in c.root ? { post_comments: replies } : { chat_comments: replies }) }
    if (c.listed) store.dispatch(updateChannelPosts({ channelId: CH, posts: [root] } as never))
    answers[ROOT] = { data: { data: root } }
    store.dispatch(openRightPanel(c.panel))
    render(
        <Provider store={store}>
            <TooltipProvider>
                <ThreadPanel thread={c.thread} />
            </TooltipProvider>
        </Provider>,
    )
    // The body as the editor (mocked) is handed it.
    await screen.findByText(TEXT, { exact: false })
}

const more = () => screen.getByRole("button", { name: "More actions" })
const offered = () => more().dataset.actions?.split(" ") ?? []
async function pick(action: string) {
    fireEvent.keyDown(more(), { key: "Enter" })
    const menu = await screen.findByRole("menu")
    await act(async () => void fireEvent.click(menu.querySelector<HTMLElement>(`[data-action="${action}"]`)!))
}

describe.each(cases)("$name, on a computer: the root's own actions", (c) => {
    it("offers what its row in the list offers: Forward, Copy link, Make a task, Remind me, Pin, Mark unread, Follow, Save to memory", async () => {
        await openRoot(c)
        expect(offered()).toEqual(expect.arrayContaining(["forward", "copy-link", "task", "request", "remind", "pin", "unread", "follow"]))
        // And what it doesn't: the reader (Sam) neither wrote the root (Maya did) nor runs the place, so no
        // Edit or Delete, as on Maya's row in the list (CR-899).
        expect(offered()).not.toContain("edit")
        expect(offered()).not.toContain("delete")
        expect(screen.getByRole("button", { name: "Save for later" })).toBeInTheDocument()
        // Save to memory, by the message's conversation (a DM's by the pair's grouping id), as in the list.
        fireEvent.keyDown(more(), { key: "Enter" })
        expect(await screen.findByRole("menuitem", { name: /Save to memory/ })).toBeInTheDocument()
    })

    it("forwards the message by its real kind, as a phone's sheet does", async () => {
        await openRoot(c)
        await pick("forward")
        const { isOpen, data } = store.getState().ui.forwardMessage
        expect(isOpen).toBe(true)
        expect(data).toEqual(c.forward)
        // The phone's forward page for the same message names the same kind.
        expect(forwardPath(data!)).toBe(forwardPath(c.forward as never))
    })

    it("saves the message for later with a link that opens that message, in its conversation", async () => {
        await openRoot(c)
        fireEvent.keyDown(screen.getByRole("button", { name: "Save for later" }), { key: "Enter" })
        await act(async () => void fireEvent.click(await screen.findByRole("menuitem", { name: "Save, no reminder" })))
        expect(save).toHaveBeenCalledTimes(1)
        const entry = (save.mock.calls[0] as unknown as [{ item_type: string; item_id: string; link: string }])[0]
        expect(entry).toEqual(expect.objectContaining(c.item))
        // Later opens the link through the one link router: the thread's conversation, at its root.
        expect(parse(entry.link, ME)).toEqual({ conversation: c.thread.in, message: ROOT })
    })

    it("copies a link to the message that opens it in its conversation", async () => {
        await openRoot(c)
        await pick("copy-link")
        expect(writeText).toHaveBeenCalledTimes(1)
        const url = new URL((writeText.mock.calls[0] as unknown as [string])[0])
        expect(url.origin).toBe(window.location.origin)
        expect(parse(url.pathname, ME)).toEqual({ conversation: c.thread.in, message: ROOT })
    })

    it("makes a task from the message that links back to it, in its conversation", async () => {
        await openRoot(c)
        await pick("task")
        const { isOpen, data } = store.getState().ui.createTask
        expect(isOpen).toBe(true)
        const source = data?.source
        expect(source?.postUUID ?? source?.chatMessageID).toBe(ROOT)
        // The task's link opens the root in its conversation, through the one link router (a DM's by the other person).
        expect(parse(new URL(source!.link).pathname, ME)).toEqual({ conversation: c.thread.in, message: ROOT })
    })

    it("marks the reader's keywords as its row in the list does: in a channel's post, not in a DM's or a group's", async () => {
        await openRoot(c)
        // The root asks for its author's message; a listed post carries no channel of its own (CR-899).
        const asked = keywordsFor.mock.calls.filter((call) => call[1] === MAYA)
        expect(asked.length).toBeGreaterThan(0)
        expect(asked.at(-1)![0]).toBe(c.thread.in.kind === "channel")
    })
})

describe.each(cases.filter((c) => c.thread.in.kind === "channel"))("$name, on a computer: a reply", (c) => {
    it("saves to memory by the thread's channel, as Save to memory records a channel's reply", async () => {
        const reply = { comment_uuid: REPLY, comment_text: `<p>${REPLY_TEXT}</p>`, comment_by: by, comment_created_at: "2026-10-06T09:05:00Z" }
        await openThread(c, [reply])
        fireEvent.pointerEnter(document.querySelector<HTMLElement>("[data-message-row]:not([data-thread-root])")!)
        // A reply has no message of its own to forward or link (its root's thread is its place).
        expect(offered()).not.toContain("forward")
        expect(offered()).not.toContain("copy-link")
        fireEvent.keyDown(more(), { key: "Enter" })
        fireEvent.keyDown(await screen.findByRole("menuitem", { name: /Save to memory/ }), { key: "ArrowRight" })
        // The kinds draw once their piece is in (lib/lazy/lazyPiece): the first time, past findBy's one second here.
        const decision = await screen.findByRole("menuitem", { name: /Decision/ }, { timeout: 5000 })
        await act(async () => void fireEvent.click(decision))
        expect(captured).toHaveBeenCalledWith({ kind: "decision", content: REPLY_TEXT, source_type: "comment", source_uuid: REPLY, channel_uuid: CH })
    })
})

describe("a reply in a thread's panel", () => {
    it("still offers no Forward: a reply has no message of its own to forward", () => {
        const thread: ThreadRef = { in: { kind: "group", id: GRP }, root: ROOT }
        render(
            <Provider store={store}>
                <TooltipProvider>
                    <ComposerHost target={thread}>
                        <MessageContent
                            userInfo={by as never}
                            createdAt="2026-10-06T09:05:00Z"
                            content="<p>Agreed.</p>"
                            commentUUID="reply-1"
                            removeReaction={() => {}}
                            addReaction={() => {}}
                            updateMessage={() => {}}
                            deleteMessage={() => {}}
                            getMediaUrl=""
                        />
                    </ComposerHost>
                </TooltipProvider>
            </Provider>,
        )
        fireEvent.pointerEnter(document.querySelector<HTMLElement>("[data-message-row]")!)
        expect(offered()).not.toContain("forward")
        expect(offered()).not.toContain("copy-link")
        expect(screen.queryByRole("button", { name: "Save for later" })).toBeNull()
    })
})
