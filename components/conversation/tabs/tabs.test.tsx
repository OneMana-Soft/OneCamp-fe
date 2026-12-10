import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import type { ConversationTabs } from "@/lib/conversation/tabs"

// A conversation's tab strip and open tab (chat B16): Messages first, each
// tab by its title or, when the reader can't open it, by its kind alone; a
// link opens in a new window; "+" only for who may add; a locked tab asks for
// access and draws no view. useFetch is stood in for, so SWR never runs here.

let answer: { data: ConversationTabs } | undefined
const keys: string[] = []
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (key: string) => {
    keys.push(key)
    return { data: key ? answer : undefined, isError: undefined, mutate: vi.fn() }
  },
}))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }))
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))
// A doc's view that fails when asked, as one whose code didn't come does (next/dynamic throws it).
const docView = vi.hoisted(() => ({ fails: false }))
vi.mock("@/components/views/DocView", () => ({
  DocView: ({ docId }: { docId: string }) => {
    if (docView.fails) throw new Error("the doc view's code didn't come")
    return <div data-testid="doc-view">{docId}</div>
  },
}))
// The embeds draw their own head (a name and a link to the item's page): stood in for by a mark.
vi.mock("@/components/minimal-tiptap/blocks/docOnly", () => ({ TableEmbedCard: ({ tableId }: { tableId: string }) => <div data-testid="table-embed">{tableId}</div> }))
vi.mock("@/components/minimal-tiptap/extensions/whiteboard-embed/WhiteboardEmbed", () => ({ WhiteboardEmbed: ({ boardId }: { boardId: string }) => <div data-testid="board-embed">{boardId}</div> }))

const { TabStrip } = await import("./TabStrip")
const { TabPanel } = await import("./TabPanel")

const channel = { kind: "channel", id: "c1" } as const
const tabs = (canAdd: boolean): ConversationTabs => ({
  can_add: canAdd,
  max: 20,
  tabs: [
    { id: "t-doc", kind: "doc", item_id: "d1", title: "Launch plan", can_change: true },
    { id: "t-pay", kind: "doc", item_id: "d2", locked: true, can_change: false },
    { id: "t-link", kind: "link", url: "https://figma.com/f", title: "figma.com", can_change: false },
  ],
})

afterEach(() => {
  cleanup()
  answer = undefined
  keys.length = 0
  docView.fails = false
  vi.restoreAllMocks()
})

describe("the tab strip", () => {
  it("shows nothing until there's a tab, or the reader may add one", () => {
    answer = { data: { tabs: [], can_add: false, max: 20 } }
    const { container } = render(<TabStrip conversation={channel} open={null} onOpen={vi.fn()} phone={false} />)
    expect(container.firstChild).toBeNull()
    expect(keys).toContain("/conversations/channel/c1/tabs")
  })

  it("holds its room until its answer, and gives it back for an answer with no tab list", () => {
    // Pending: the strip's 40 px, so the messages under it never move when it lands.
    const { container, rerender } = render(<TabStrip conversation={channel} open={null} onOpen={vi.fn()} phone={false} />)
    const room = container.firstChild as HTMLElement
    expect(room.getAttribute("aria-hidden")).toBe("true")
    expect(room.className).toContain("h-10")
    expect(screen.queryByRole("tab")).toBeNull()
    // A server older than the tabs answers this path with something else (a
    // conversation's pins): nothing is drawn, and nothing breaks.
    answer = { data: { pins: [] } } as unknown as { data: ConversationTabs }
    rerender(<TabStrip conversation={channel} open={null} onOpen={vi.fn()} phone={false} />)
    expect(container.firstChild).toBeNull()
  })

  it("puts Messages first, names a locked tab by its kind alone, and opens a link in a new window", () => {
    answer = { data: tabs(false) }
    const onOpen = vi.fn()
    render(<TabStrip conversation={channel} open={null} onOpen={onOpen} phone={false} />)
    const names = screen.getAllByRole("tab").map((t) => t.textContent)
    expect(names[0]).toContain("Messages")
    expect(names).toContain("Private doc")
    expect(screen.queryByText(/Pay/)).toBeNull()
    const link = screen.getByRole("tab", { name: /figma\.com/ })
    expect(link.getAttribute("target")).toBe("_blank")
    expect(link.getAttribute("rel")).toContain("noopener")
    expect(screen.queryByRole("button", { name: "Add a tab" })).toBeNull()
    fireEvent.click(screen.getByRole("tab", { name: /Launch plan/ }))
    expect(onOpen).toHaveBeenCalledWith("t-doc")
  })

  it("offers + to whoever may add, and the open tab's menu", () => {
    answer = { data: tabs(true) }
    render(<TabStrip conversation={channel} open="t-doc" onOpen={vi.fn()} phone={false} />)
    expect(screen.getByRole("button", { name: "Add a tab" })).toBeTruthy()
    expect(screen.getByRole("tab", { name: /Launch plan/ }).getAttribute("aria-selected")).toBe("true")
    expect(screen.getByRole("button", { name: "Launch plan tab options" })).toBeTruthy()
  })

  it("walks the tabs with the arrow keys", () => {
    answer = { data: tabs(false) }
    render(<TabStrip conversation={channel} open={null} onOpen={vi.fn()} phone />)
    const [messages, plan] = screen.getAllByRole("tab")
    messages.focus()
    fireEvent.keyDown(messages, { key: "ArrowRight" })
    expect(document.activeElement).toBe(plan)
  })
})

describe("the open tab", () => {
  it("draws the item's own view, with Open in full", async () => {
    answer = { data: tabs(false) }
    render(<TabPanel conversation={channel} tabId="t-doc" onClose={vi.fn()} phone={false} />)
    expect((await screen.findByTestId("doc-view")).textContent).toBe("d1")
    expect(screen.getByRole("link", { name: /Open in full/ }).getAttribute("href")).toBe("/app/doc/d1")
  })

  it("draws one head on a table or a whiteboard: the embed's own", async () => {
    answer = {
      data: {
        can_add: false,
        max: 20,
        tabs: [
          { id: "t-table", kind: "table", item_id: "tb1", title: "Budget", can_change: false },
          { id: "t-board", kind: "board", item_id: "wb1", title: "Flows", can_change: false },
        ],
      },
    }
    for (const [id, embed] of [["t-table", "table-embed"], ["t-board", "board-embed"]] as const) {
      render(<TabPanel conversation={channel} tabId={id} onClose={vi.fn()} phone={false} />)
      // A table's embed comes through the doc's own blocks (blocks/docOnly), TableEmbed's one way in.
      expect(await screen.findByTestId(embed)).toBeTruthy()
      expect(screen.queryByRole("link", { name: /Open in full/ })).toBeNull()
      cleanup()
    }
  })

  it("says so in the tab's place when its view fails, with Try again and Close this tab", async () => {
    answer = { data: tabs(false) }
    docView.fails = true
    vi.spyOn(console, "error").mockImplementation(() => {})
    const onClose = vi.fn()
    render(<TabPanel conversation={channel} tabId="t-doc" onClose={onClose} phone={false} />)
    const alert = await within(screen.getByRole("region", { name: "Launch plan tab" })).findByRole("alert")
    expect(within(alert).getByRole("button", { name: /Try again/ })).toBeTruthy()
    expect(screen.queryByTestId("doc-view")).toBeNull()
    fireEvent.click(within(alert).getByRole("button", { name: /Close this tab/ }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("asks for access to a locked one, drawing no view and no title", () => {
    answer = { data: tabs(false) }
    render(<TabPanel conversation={channel} tabId="t-pay" onClose={vi.fn()} phone />)
    expect(screen.getByText("You can't open this doc")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Ask for access" }).getAttribute("href")).toBe("/app/doc/d2")
    expect(screen.queryByTestId("doc-view")).toBeNull()
    expect(screen.queryByRole("link", { name: /Open in full/ })).toBeNull()
  })
})

// A link tab had no menu (wZ40r walk, 7 Dec): no one could rename, move or remove one in the app. It has the
// other tabs' menu now, beside it (a link never opens here), on the server's word for this reader.
describe("a link tab's menu", () => {
  const LINK = { id: "t-link", kind: "link", url: "https://figma.com/f", title: "figma.com" } as const
  const withLink = (link: { can_change: boolean }, canAdd: boolean): ConversationTabs => ({
    can_add: canAdd,
    max: 20,
    tabs: [{ id: "t-doc", kind: "doc", item_id: "d1", title: "Launch plan", can_change: true }, { ...LINK, ...link }],
  })
  const strip = (onOpen = vi.fn()) => render(<TabStrip conversation={channel} open="t-doc" onOpen={onOpen} phone={false} />)
  /** Opens a tab's menu from the keys, as from a focused trigger (Radix opens on Enter). */
  const openMenu = (name: string) => {
    const trigger = screen.getByRole("button", { name: `${name} tab options` })
    trigger.focus()
    fireEvent.keyDown(trigger, { key: "Enter" })
    return screen.getByRole("menu")
  }

  it("is offered only to whoever the server lets change the tab or arrange the tabs; nothing while the tabs load", () => {
    answer = { data: withLink({ can_change: false }, false) }
    const { unmount } = strip()
    expect(screen.queryByRole("button", { name: "figma.com tab options" })).toBeNull()
    unmount()
    for (const [canChange, canAdd] of [
      [true, false],
      [false, true],
    ] as const) {
      answer = { data: withLink({ can_change: canChange }, canAdd) }
      const { unmount: off } = strip()
      expect(screen.getByRole("button", { name: "figma.com tab options" }), `change ${canChange}, add ${canAdd}`).toBeTruthy()
      off()
    }
    answer = undefined
    strip()
    expect(screen.queryByRole("button", { name: /tab options/ })).toBeNull()
  })

  it("stands beside the link, the next stop after it from the keys, and the link still opens in a new window", () => {
    answer = { data: withLink({ can_change: true }, true) }
    strip()
    const link = screen.getByRole("tab", { name: /figma\.com/ })
    expect([link.getAttribute("href"), link.getAttribute("target"), link.getAttribute("rel")]).toEqual(["https://figma.com/f", "_blank", "noopener noreferrer"])
    const options = screen.getByRole("button", { name: "figma.com tab options" })
    expect(link.nextElementSibling).toBe(options)
    expect(options.tabIndex).toBe(0)
    const menu = openMenu("figma.com")
    const open = within(menu).getByRole("menuitem", { name: /Open link/ })
    expect([open.getAttribute("href"), open.getAttribute("target"), open.getAttribute("rel")]).toEqual(["https://figma.com/f", "_blank", "noopener noreferrer"])
    expect(within(menu).queryByRole("menuitem", { name: /Open in full/ })).toBeNull()
  })

  it("gives a link that is not http(s) no address, on the tab or in its menu", () => {
    const data = withLink({ can_change: true }, true)
    answer = { data: { ...data, tabs: [data.tabs[0], { ...data.tabs[1], url: "javascript:alert(1)" }] } }
    strip()
    expect(screen.getByRole("tab", { name: /figma\.com/ }).hasAttribute("href")).toBe(false)
    const menu = openMenu("figma.com")
    expect(within(menu).queryByRole("menuitem", { name: /Open link/ })).toBeNull()
    expect(within(menu).getByRole("menuitem", { name: /Rename/ })).toBeTruthy()
  })

  it("renames, moves and removes it through the tab calls, and leaves the open tab open", async () => {
    const { tabCalls } = await import("@/lib/conversation/tabs")
    const data = withLink({ can_change: true }, true)
    const rename = vi.spyOn(tabCalls, "rename").mockResolvedValue(data)
    const order = vi.spyOn(tabCalls, "order").mockResolvedValue(data)
    const remove = vi.spyOn(tabCalls, "remove").mockResolvedValue({ ...data, tabs: data.tabs.slice(0, 1) })
    answer = { data }
    const onOpen = vi.fn()
    strip(onOpen)

    let menu = openMenu("figma.com")
    expect(within(menu).getByRole("menuitem", { name: /Move right/ }).getAttribute("aria-disabled")).toBe("true")
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Move left/ }))
    expect(order).toHaveBeenCalledWith(channel, ["t-link", "t-doc"])

    menu = openMenu("figma.com")
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Rename/ }))
    const dialog = await screen.findByRole("dialog", { name: "Rename tab" })
    expect(dialog.textContent).toContain("Leave it empty to use the link's site.")
    const field = within(dialog).getByRole("textbox", { name: "Tab name" }) as HTMLInputElement
    expect(field.value).toBe("figma.com")
    fireEvent.change(field, { target: { value: "  Design   file " } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }))
    await vi.waitFor(() => expect(rename).toHaveBeenCalledWith(channel, "t-link", "Design file"))
    await vi.waitFor(() => expect(screen.queryByRole("dialog", { name: "Rename tab" })).toBeNull())

    menu = openMenu("figma.com")
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Remove tab/ }))
    await vi.waitFor(() => expect(remove).toHaveBeenCalledWith(channel, "t-link"))
    await new Promise((r) => setTimeout(r, 0))
    // The doc's tab was open, and stays open: removing a link never sends the reader back to Messages.
    expect(onOpen).not.toHaveBeenCalled()
  })

  it("offers a reader who may only arrange the tabs the moves, and no rename or remove", () => {
    answer = { data: withLink({ can_change: false }, true) }
    strip()
    const menu = openMenu("figma.com")
    expect(within(menu).getByRole("menuitem", { name: /Move left/ })).toBeTruthy()
    expect(within(menu).queryByRole("menuitem", { name: /Rename/ })).toBeNull()
    expect(within(menu).queryByRole("menuitem", { name: /Remove tab/ })).toBeNull()
  })
})
