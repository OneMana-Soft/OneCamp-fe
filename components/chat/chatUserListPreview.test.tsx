import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"
import { userDisplayName } from "@/lib/utils/userDisplayName"

pinTestClock()

// V-1700: a DM list row's preview names who wrote its last message. A system
// line (lib/conversation/systemLine: "Jonas is away until Friday 4
// December", "Maya added Priya") is the server's, never a person's words, so
// the preview names nobody for it, as the conversation draws it with no
// author (ConversationRows), whoever its stored chat_from is.

const ME = { user_uuid: "me", user_name: "maya", user_full_name: "Maya Chen" }
const JONAS = { user_uuid: "jonas", user_name: "jonas", user_full_name: "Jonas Berg" }
const away = {
    chat_uuid: "line-1",
    chat_created_at: "2026-12-01T10:00:00Z",
    chat_body_text: "Jonas is away until Friday 4 December",
    chat_kind: "system",
    chat_system: JSON.stringify({ kind: "person.away", actor: "jonas", back: "2026-12-04" }),
    chat_from: ME,
}
const mine = {
    chat_uuid: "msg-1",
    chat_created_at: "2026-12-01T09:59:00Z",
    chat_body_text: "Can you look at the walkthrough?",
    chat_from: ME,
}
const fakeState = { chat: { latestChatList: [] as unknown[], chatCallStatus: {} } }
const dmWith = (last: object) => ({
    dm_grouping_id: "jonas me",
    dm_participants: [ME, JONAS],
    dm_chats: [last],
})
vi.mock("react-redux", () => ({
    useSelector: (select: (s: unknown) => unknown) => select(fakeState),
    useDispatch: () => vi.fn(),
}))
vi.mock("@/hooks/useFetch", () => ({
    useFetch: () => ({ data: undefined, isLoading: false }),
    useFetchOnlyOnce: () => ({ data: { data: ME } }),
}))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest: vi.fn() }) }))
vi.mock("@/lib/swrMutate", () => ({ dataToSeed: () => undefined }))
vi.mock("@/components/search/searchField", () => ({ SearchField: () => <input aria-label="Search" /> }))
vi.mock("@/hooks/useUserInfoState", () => ({ useUserInfoState: () => ({}) }))
const rows: { lastUsername: string; lastUserMessage: string }[] = []
vi.mock("@/components/chat/chatUserListUser", () => ({
    default: (p: { lastUsername: string; lastUserMessage: string }) => {
        rows.push({ lastUsername: p.lastUsername, lastUserMessage: p.lastUserMessage })
        return <span>{p.lastUserMessage}</span>
    },
}))

const { ChatUserList } = await import("@/components/chat/chatUserList")

afterEach(() => {
    cleanup()
    rows.length = 0
})

const lastRow = (last: object) => {
    fakeState.chat.latestChatList = [dmWith(last)]
    render(<ChatUserList chatId="" />)
    return rows[rows.length - 1]
}

describe("the DM list's preview author", () => {
    it("names nobody for a system line, though the sender is stored as its author", () => {
        const row = lastRow(away)
        expect(row.lastUserMessage).toBe("Jonas is away until Friday 4 December")
        expect(row.lastUsername).toBe("")
    })

    it("still names the writer of a person's message", () => {
        expect(userDisplayName(ME)).not.toBe("")
        expect(lastRow(mine).lastUsername).toBe(userDisplayName(ME))
    })
})
