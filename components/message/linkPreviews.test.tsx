import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import LinkPreviewsBody, { type PreviewApi } from "@/components/message/linkPreviewsBody"
import { REMOVE_PREVIEWS_EVENT } from "@/lib/links/externalLinks"
import { configureStore } from "@reduxjs/toolkit"
import chatSlice, { updateChatByChatId, updateChats } from "@/store/slice/chatSlice"

// chat P4: a message's links to other sites as cards (C26), read by the
// workspace's server. What a card shows is text; its pictures come through
// the server; a link with no card stays a plain link; its sender or an admin
// takes a card off at once, and a refusal puts it back.

const cardFor = (url: string) => {
  if (url.includes("off.example")) return { url, fetched: false, reason: "off" }
  if (url.includes("down.example")) return { url, fetched: false, reason: "unreachable" }
  return {
    url,
    fetched: true,
    title: `<img src=x onerror="alert(1)"> Launch of ${new URL(url).hostname}`,
    description: "<b>Bold</b> plans for the quarter",
    site_name: "",
    image_url: "https://cdn.example.com/launch.png",
    icon_url: "https://cdn.example.com/favicon.ico",
  }
}

// The app's own client, for the first-load part (components/message/LinkPreviews), which passes it in.
const appApi = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: appApi }))

function fakeApi(post: () => Promise<unknown> = async () => ({})) {
  return {
    get: vi.fn(async (_path: string, config: Record<string, unknown>) => ({ data: { data: cardFor((config.params as { url: string }).url) } })),
    post: vi.fn(post),
  } satisfies PreviewApi
}

afterEach(cleanup)

/** A message's HTML with these links, as the composer writes them. */
const html = (...urls: string[]) => urls.map((u) => `<p><a target="_blank" rel="noopener noreferrer nofollow" href="${u}">${u}</a></p>`).join("")

describe("link previews in messages", () => {
  it("draws a card's words as text, never the page's HTML, and asks for it as a message's card", async () => {
    const api = fakeApi()
    render(<LinkPreviewsBody text={html("https://news1.example/a")} kind="post" id="p-0" api={api} />)
    expect(screen.getByRole("status", { name: "Loading the link's preview" })).toBeTruthy()
    const link = await screen.findByRole("link", { name: /Launch of news1\.example/ })
    expect(link.textContent).toContain('<img src=x onerror="alert(1)">')
    expect(link.textContent).toContain("<b>Bold</b> plans")
    expect(link.querySelector("b")).toBeNull()
    expect(link.querySelectorAll("img[onerror]")).toHaveLength(0)
    expect(link.getAttribute("rel")).toBe("noopener noreferrer nofollow")
    expect(api.get).toHaveBeenCalledWith("/unfurl", expect.objectContaining({ params: { url: "https://news1.example/a", in: "message" }, silent: true }))
  })

  it("loads pictures from this server's picture route, never from the site", async () => {
    render(<LinkPreviewsBody text={html("https://news2.example/a")} kind="post" id="p-0" api={fakeApi()} />)
    const link = await screen.findByRole("link", { name: /Launch of news2\.example/ })
    const srcs = [...link.querySelectorAll("img")].map((i) => i.getAttribute("src") ?? "")
    expect(srcs).toHaveLength(2)
    for (const src of srcs) {
      expect(src).toMatch(/\/unfurl\/picture\?kind=(thumb|icon)&url=https%3A%2F%2Fnews2\.example%2Fa$/)
      expect(src).not.toContain("cdn.example.com")
    }
    // A picture that won't load leaves the card, without its picture.
    fireEvent.error(link.querySelector('img[width="72"]')!)
    expect(link.querySelector('img[width="72"]')).toBeNull()
    expect(link.textContent).toContain("news2.example")
  })

  it("shows nothing for a link the server didn't read, or while previews are off", async () => {
    const api = fakeApi()
    const { container } = render(<LinkPreviewsBody text={html("https://off.example/", "https://down.example/")} kind="chat" id="m-0" api={api} />)
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(container.textContent).toBe(""))
    expect(screen.queryByRole("link")).toBeNull()
  })

  // GET /unfurl answers 429 once a person's minute of cards is spent (a
  // link-heavy channel scrolled by), and a 5xx or going offline fails too: the
  // card isn't lost for the page's life, the link's next draw asks again.
  it("asks again for a card whose request failed, and draws it", async () => {
    const api = fakeApi()
    api.get.mockRejectedValueOnce(Object.assign(new Error("Request failed with status code 429"), { response: { status: 429 } }))
    const first = render(<LinkPreviewsBody text={html("https://retry.example/a")} kind="post" id="p-r1" api={api} />)
    await waitFor(() => expect(screen.queryByRole("status", { name: "Loading the link's preview" })).toBeNull())
    expect(screen.queryByRole("link")).toBeNull()
    expect(api.get).toHaveBeenCalledTimes(1)
    first.unmount()
    render(<LinkPreviewsBody text={html("https://retry.example/a")} kind="post" id="p-r2" api={api} />)
    expect(await screen.findByRole("link", { name: /Launch of retry\.example/ })).toBeTruthy()
    expect(api.get).toHaveBeenCalledTimes(2)
  })

  it("offers no remove to someone who may not, and a keyboard-reachable one to the sender", async () => {
    render(<LinkPreviewsBody text={html("https://news3.example/a")} kind="post" id="p-1" mayRemove={false} api={fakeApi()} />)
    await screen.findByRole("link", { name: /news3/ })
    expect(screen.queryByRole("button", { name: /Remove the preview/ })).toBeNull()
    cleanup()
    render(<LinkPreviewsBody text={html("https://news3.example/a")} kind="post" id="p-1" mayRemove api={fakeApi()} />)
    const remove = await screen.findByRole("button", { name: "Remove the preview of news3.example" })
    remove.focus()
    expect(document.activeElement).toBe(remove)
  })

  it("takes the card off at once, and puts it back when the server refuses", async () => {
    let refuse!: (e: unknown) => void
    const api = fakeApi(() => new Promise((_, reject) => (refuse = reject)))
    render(<LinkPreviewsBody text={html("https://news4.example/a")} kind="comment" id="c-1" mayRemove api={api} />)
    fireEvent.click(await screen.findByRole("button", { name: /Remove the preview/ }))
    expect(screen.queryByRole("link", { name: /news4/ })).toBeNull()
    expect(api.post).toHaveBeenCalledWith("/unfurl/hide", { kind: "comment", id: "c-1", url: "https://news4.example/a" })
    await act(async () => refuse(new Error("403")))
    expect(await screen.findByRole("link", { name: /news4/ })).toBeTruthy()
  })

  it("asks nothing for a link to this workspace, or one its sender took the card off", async () => {
    const api = fakeApi()
    const text = `<p><a href="${window.location.origin}/app/task/1">ours</a> <a data-preview="off" href="https://news7.example/a">off</a></p>`
    const { container } = render(<LinkPreviewsBody text={text} kind="post" id="p-2" mayRemove api={api} />)
    expect(container.innerHTML).toBe("")
    expect(api.get).not.toHaveBeenCalled()
  })

  it("brings the cards' code only for a message with a web link, and gives it the app's client", async () => {
    const { LinkPreviews } = await import("@/components/message/LinkPreviews")
    appApi.get.mockImplementation(fakeApi().get)
    const { container } = render(<LinkPreviews text="<p>No link here, though https is a word.</p>" kind="post" id="p-3" />)
    expect(container.innerHTML).toBe("")
    cleanup()
    render(<LinkPreviews text={html("https://news8.example/a")} kind="post" id="p-3" />)
    expect(await screen.findByRole("link", { name: /Launch of news8\.example/ })).toBeTruthy()
    expect(appApi.get).toHaveBeenCalledWith("/unfurl", expect.objectContaining({ params: { url: "https://news8.example/a", in: "message" } }))
  })

  it("takes every card of the message off when its phone sheet asks", async () => {
    const api = fakeApi()
    render(<LinkPreviewsBody text={html("https://news5.example/a", "https://news6.example/b")} kind="chat" id="m-1" api={api} />)
    await screen.findByRole("link", { name: /news6/ })
    act(() => void window.dispatchEvent(new CustomEvent(REMOVE_PREVIEWS_EVENT, { detail: "another-message" })))
    expect(api.post).not.toHaveBeenCalled()
    act(() => void window.dispatchEvent(new CustomEvent(REMOVE_PREVIEWS_EVENT, { detail: "m-1" })))
    expect(api.post).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole("link")).toBeNull()
  })
})

// An edit of a message whose card was taken off: the server carries the
// link's data-preview="off" across the edit, and the message, as a live
// update or a refetch leaves it in the store, draws no card.
describe("a message edited after its card was taken off", () => {
  const before = html("https://news9.example/a")
  const after = '<p>fixed: <a data-preview="off" target="_blank" rel="noopener noreferrer nofollow" href="https://news9.example/a">https://news9.example/a</a></p>'

  it("draws no card after the edit's live update, nor after a refetch", async () => {
    const { LinkPreviews } = await import("@/components/message/LinkPreviews")
    appApi.get.mockImplementation(fakeApi().get)
    const store = configureStore({ reducer: { chat: chatSlice.reducer } })
    const body = () => store.getState().chat.chatMessages["maya"].find((c) => c.chat_uuid === "m-9")!.chat_body_text
    store.dispatch(updateChats({ chatId: "maya", chats: [{ chat_uuid: "m-9", chat_body_text: before }] as never }))
    const row = render(<LinkPreviews text={body()} kind="chat" id="m-9" />)
    expect(await screen.findByRole("link", { name: /Launch of news9\.example/ })).toBeTruthy()
    // The server's live update of the edit, as the chat handler hands it on (no edit time is needed here).
    store.dispatch(updateChatByChatId({ chatId: "maya", messageId: "m-9", htmlText: after }))
    row.rerender(<LinkPreviews text={body()} kind="chat" id="m-9" />)
    await act(async () => {})
    expect(screen.queryByRole("link", { name: /news9/ })).toBeNull()
    cleanup()
    // A refetch: the server's stored HTML, read again into the store.
    store.dispatch(updateChats({ chatId: "maya", chats: [{ chat_uuid: "m-9", chat_body_text: after }] as never }))
    const { container } = render(<LinkPreviews text={body()} kind="chat" id="m-9" />)
    await act(async () => {})
    expect(body()).toContain('data-preview="off"')
    expect(container.innerHTML).toBe("")
  })
})
