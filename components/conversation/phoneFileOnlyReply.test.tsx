import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"
import { readFileSync } from "fs"
import { pinTestClock } from "@/lib/testing/testClock"

// A PHONE THREAD REPLY OF ONLY FILES IS SENT (UX review 7 Dec, A3). A
// thread's phone page sent a reply only when it had words: a photo on its own
// turned Send orange and then nothing went, with no word said. The computer's
// box sent it. Both now send through one hook (components/conversation/
// useThreadReply): words, or files on their own.

const { makeRequest } = vi.hoisted(() => ({ makeRequest: vi.fn<(req: { apiEndpoint: string; payload: Record<string, unknown> }) => Promise<unknown>>(async () => ({ comment_id: "r1", comment_created_at: "2026-12-08T09:00:00Z" })) }))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest, isSubmitting: false }) }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: () => ({ data: undefined, isLoading: false, mutate: vi.fn() }),
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "me", user_name: "me" } } }),
}))
vi.mock("@/hooks/useUploadFile", () => ({ useUploadFile: () => ({}) }))
// The composer without an editor: Send is its own button, pressed with the
// words the box was given (the draft's), or none.
vi.mock("@/components/textInput/textInput", () => ({
  default: ({ buttonOnclick, content }: { buttonOnclick: (latest?: string) => void; content?: string | null }) => (
    <button type="button" onClick={() => buttonOnclick(content ?? "<p></p>")}>Send</button>
  ),
}))
vi.mock("@/components/textInput/phoneComposerDrawer", () => ({ PhoneComposerDrawer: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
vi.mock("@/components/command/ThreadCommandSurface", () => ({ ThreadCommandSurface: () => null }))
vi.mock("@/components/fileUpload/channelCommentFileUpload", () => ({ ChannelCommentFileUpload: () => null }))
vi.mock("@/components/fileUpload/chatCommentFileUpload", () => ({ ChatCommentFileUpload: () => null }))
vi.mock("@/components/fileUpload/groupChatCommentFileUpload", () => ({ GroupChatCommentFileUpload: () => null }))
vi.mock("@/lib/conversation/threadFollow", () => ({ followsOnReply: () => {} }))

const { default: store, RESET_STORE_ACTION } = await import("@/store/store")
const { addChannelCommentMsgPreviewFiles, addChannelCommentMsgUploadedFiles, createOrUpdateChannelCommentMsg, setChannelCommentAlsoSend } = await import("@/store/slice/channelCommentSlice")
const { addChatCommentPreviewFiles, addChatCommentUploadedFiles, createOrUpdateChatCommentBody } = await import("@/store/slice/chatCommentSlice")
const { MobileChannelPostTextInput } = await import("@/components/textInput/mobileChannelPostTextInput")
const { MobileChatMessageTextInput } = await import("@/components/textInput/mobileChatMessageTextInput")
const { MobileGroupChatMessageTextInput } = await import("@/components/textInput/mobileGroupChatMessageTextInput")

const fileOf = (key: string, name: string) => ({ attachment_obj_key: key, attachment_file_name: name, attachment_type: "image" }) as never
const previewOf = (key: string, name: string) => ({ key, fileName: name, progress: 100, cancelSource: {} as never, attachmentType: "image" as never })
const PHOTO = fileOf("k1", "launch.png")
const SECOND = fileOf("k2", "later.png")
const ANSWER = { comment_id: "r1", comment_created_at: "2026-12-08T09:00:00Z" }

beforeEach(() => {
  store.dispatch({ type: RESET_STORE_ACTION })
  makeRequest.mockClear()
})
afterEach(cleanup)
// Its rows carry dates: the clock is the tests' own.
pinTestClock()

/** A thread's draft as the store holds it: its words, its files and the keys of their previews. */
type Draft = { body: string; files: unknown[]; previews: string[] }
const chatDraft = (): Draft => {
  const d = store.getState().chatComments.chatCommentInputState.p1
  return { body: d?.commentBody ?? "", files: d?.filesUploaded ?? [], previews: (d?.filesPreview ?? []).map((p) => p.key) }
}
const chatAttach = (key: string, name: string) => {
  store.dispatch(addChatCommentPreviewFiles({ threadId: "p1", fileUploaded: previewOf(key, name) } as never))
  store.dispatch(addChatCommentUploadedFiles({ threadId: "p1", filesUploaded: fileOf(key, name) } as never))
}
const chatType = (body: string) => store.dispatch(createOrUpdateChatCommentBody({ threadId: "p1", body }))

describe.each([
  {
    kind: "a channel's",
    attach: (key: string, name: string) => {
      store.dispatch(addChannelCommentMsgPreviewFiles({ threadId: "p1", filesUploaded: previewOf(key, name) } as never))
      store.dispatch(addChannelCommentMsgUploadedFiles({ threadId: "p1", filesUploaded: fileOf(key, name) } as never))
    },
    type: (body: string) => store.dispatch(createOrUpdateChannelCommentMsg({ threadId: "p1", body })),
    draft: (): Draft => {
      const d = store.getState().channelComment.commentInputState.p1
      return { body: d?.commentMsgBody ?? "", files: d?.filesUploaded ?? [], previews: (d?.filesPreview ?? []).map((p) => p.key) }
    },
    box: () => <MobileChannelPostTextInput channelId="c1" postUUID="p1" />,
    ids: { post_id: "p1" },
    // A channel reply says whether it goes to the channel too; a DM's or a group's has no such choice.
    alsoSend: false as boolean | undefined,
  },
  { kind: "a DM's", attach: chatAttach, type: chatType, draft: chatDraft, box: () => <MobileChatMessageTextInput chatId="maya" chatMessageUUID="p1" />, ids: { chat_id: "p1" }, alsoSend: undefined },
  { kind: "a group's", attach: chatAttach, type: chatType, draft: chatDraft, box: () => <MobileGroupChatMessageTextInput grpId="g1" chatMessageUUID="p1" />, ids: { chat_id: "p1" }, alsoSend: undefined },
].map((k) => [k.kind, k] as const))("%s thread on a phone", (_, { attach, type, draft, box, ids, alsoSend }) => {
  const send = () => act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Send" }))
  })

  it("sends a reply of only a photo, once", async () => {
    attach("k1", "launch.png")
    render(<Provider store={store}>{box()}</Provider>)
    await send()
    expect(makeRequest).toHaveBeenCalledTimes(1)
    expect(makeRequest.mock.calls[0][0].payload).toEqual(expect.objectContaining({ ...ids, comment_attachments: [PHOTO], comment_text_html: "" }))
  })

  it("sends nothing with no words and no files", async () => {
    render(<Provider store={store}>{box()}</Provider>)
    await send()
    expect(makeRequest).not.toHaveBeenCalled()
  })

  // A failed reply loses nothing: the words and the photo stay in the box, and
  // Send again is the same reply (one id, so the server writes it once).
  it("keeps the words and the photo after a failed send, and Send again goes with the same id", async () => {
    attach("k1", "launch.png")
    type("<p>for the launch</p>")
    makeRequest.mockRejectedValueOnce(new Error("Request failed with status code 500"))
    render(<Provider store={store}>{box()}</Provider>)
    await send()
    expect(makeRequest).toHaveBeenCalledTimes(1)
    expect(draft()).toEqual({ body: "<p>for the launch</p>", files: [PHOTO], previews: ["k1"] })

    await send()
    expect(makeRequest).toHaveBeenCalledTimes(2)
    const [failed, again] = makeRequest.mock.calls.map((c) => c[0].payload)
    expect(again).toEqual(expect.objectContaining({ ...ids, comment_text_html: "<p>for the launch</p>", comment_attachments: [PHOTO] }))
    expect(again.client_msg_id).toEqual(expect.any(String))
    expect(again.client_msg_id).toBe(failed.client_msg_id)
    // Sent: the box is empty.
    expect(draft()).toEqual({ body: "", files: [], previews: [] })
  })

  // A photo that finished uploading while the reply was on its way wasn't in
  // it: the answer empties the box of what was sent, and the new photo stays.
  it("keeps a photo that lands while the reply is on its way, for the next reply", async () => {
    attach("k1", "launch.png")
    let answer: (a: unknown) => void = () => {}
    makeRequest.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve }))
    render(<Provider store={store}>{box()}</Provider>)
    await send()
    expect(makeRequest).toHaveBeenCalledTimes(1)
    act(() => attach("k2", "later.png"))
    expect(draft().files).toEqual([PHOTO, SECOND])

    await act(async () => answer(ANSWER))
    expect(draft()).toEqual({ body: "", files: [SECOND], previews: ["k2"] })
  })

  // The phone box shows no "Also send to #channel", so it never sends it, even
  // when the same thread's draft has it ticked from the computer's panel (a
  // tablet, or a window narrowed past the phone width).
  it("never sends to the channel too: the phone box doesn't show the choice", async () => {
    store.dispatch(setChannelCommentAlsoSend({ threadId: "p1", on: true }))
    attach("k1", "launch.png")
    render(<Provider store={store}>{box()}</Provider>)
    await send()
    expect(makeRequest).toHaveBeenCalledTimes(1)
    expect(makeRequest.mock.calls[0][0].payload.also_send_to_channel).toBe(alsoSend)
  })
})

describe("a phone thread's composers", () => {
  it("send through the thread reply hook, never a copy of their own", () => {
    for (const f of ["mobileChannelPostTextInput", "mobileChatMessageTextInput", "mobileGroupChatMessageTextInput"]) {
      const src = readFileSync(`components/textInput/${f}.tsx`, "utf8")
      expect(src, f).not.toMatch(/\busePost\b|\bmakeRequest\b/)
    }
  })
})
