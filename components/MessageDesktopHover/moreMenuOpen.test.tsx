import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { installPointerEvent } from "@/lib/testing/pointerEvent"

// The More menu's open body comes in its own chunk (moreMenuChunk.test.ts).
// Opening it is the same whether that chunk is already here or not: the first
// tap or key opens the menu with every row, and no empty menu is drawn while
// the chunk comes. The trigger fetches it as a pointer comes near, as it takes
// focus, as it is pressed, and once the page is idle. When it can't come, the
// menu says so in the words a lazy overlay says, and the next press asks again.

const chunk = vi.hoisted(() => ({ calls: 0, fail: false, gate: null as Promise<void> | null }))
const toast = vi.hoisted(() => vi.fn())

// The chunk as the network serves it: every fetch counted, held while a case
// holds it, failing while a case says so. Registered afresh for each fresh page
// (vi.doMock): vitest keeps a vi.mock factory's answer across vi.resetModules,
// and this setup has already fetched the menu (vitest.setup.ts), as a user who
// reached More has.
const serveChunk = async (importOriginal: () => Promise<unknown>) => {
  chunk.calls++
  if (chunk.gate) await chunk.gate
  if (chunk.fail) throw new Error("Failed to fetch dynamically imported module")
  return importOriginal()
}
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/hooks/useLater", () => ({ useSavedEntry: () => undefined, useLaterActions: () => ({ save: vi.fn(async () => {}), remind: vi.fn(async () => {}) }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }), toast }))

// jsdom has no PointerEvent: without the stand-in a tap carries no button, and Radix opens on button 0 only.
beforeAll(installPointerEvent)
// The trigger's module is loaded once here, while no test's clock runs (V-61, inTestImportsGuard): each fresh
// page (freshMenu) imports it again after vi.resetModules, so that import only runs it again.
beforeAll(async () => {
  await import("@/components/MessageDesktopHover/MessageDesktopDropdown")
})

afterEach(() => {
  cleanup()
  toast.mockClear()
})

const later = { itemType: "post" as const, itemId: "p1", link: "/app/channel/c1/p1", title: "Launch", context: "#launch" }
const ROWS = ["quote", "forward", "copy-link", "task", "remind", "copy-text", "edit", "delete"]

/** A fresh page: the menu's module and its chunk as a first visit finds them. `hidden`: the rows' idle build (primeActions) draws the toolbar hidden. */
async function freshMenu({ hidden = false } = {}) {
  vi.resetModules()
  vi.doMock("@/components/MessageDesktopHover/messageMoreMenu", serveChunk)
  chunk.calls = 0
  const { default: MessageDesktopDropdown } = await import("@/components/MessageDesktopHover/MessageDesktopDropdown")
  render(
    <div hidden={hidden}>
      <MessageDesktopDropdown
        setIsDropdownOpen={() => {}}
        isOwner
        editMessage={() => {}}
        deleteMessage={() => {}}
        onReply={() => {}}
        onForward={() => {}}
        onMakeTask={() => {}}
        link="/app/channel/c1/p1"
        laterTarget={later}
        messageText="<p>Launch at nine</p>"
      />
    </div>,
  )
  return screen.getByRole("button", { name: "More actions", hidden })
}

const tap = (el: HTMLElement) => fireEvent.pointerDown(el, { button: 0, ctrlKey: false, pointerType: "touch" })
const rows = (menu: HTMLElement) => [...menu.querySelectorAll("[data-action]")].map((el) => el.getAttribute("data-action"))
// Every wait for the chunk is Testing Library's (waitFor, findBy), which knows code is still coming (lib/testing/lazyCode,
// V-138): vitest's own vi.waitFor and a count of ticks don't, and on a loaded machine the chunk came after either had
// given up (C36). settle is only for what must NOT happen yet.
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)) })
/** Every menu the page draws from now on, as the rows it had in the first frame it was seen in; called again, stops and answers them. */
function watchMenus() {
  const firsts: (string | null)[][] = []
  let last: Element | null = null
  const look = () => {
    const menu = document.querySelector('[role="menu"]')
    if (menu && menu !== last) firsts.push(rows(menu as HTMLElement))
    last = menu
  }
  const observer = new MutationObserver(look)
  observer.observe(document.body, { childList: true, subtree: true })
  return () => (observer.disconnect(), firsts)
}

describe("the More menu opens on the first press, its chunk here or not", () => {
  it("cold, by touch with no hover: no empty menu while the chunk comes, then every row", async () => {
    let land!: () => void
    chunk.gate = new Promise<void>((r) => (land = r))
    const trigger = await freshMenu()
    const drawn = watchMenus()
    await settle()
    expect(chunk.calls, "nothing fetched before the press").toBe(0)
    tap(trigger)
    await waitFor(() => expect(chunk.calls, "the press fetches the chunk").toBe(1))
    expect(screen.queryByRole("menu"), "no empty menu while the chunk comes").toBeNull()
    chunk.gate = null
    await act(async () => land())
    const menu = await screen.findByRole("menu")
    expect(rows(menu)).toEqual(ROWS)
    expect(drawn(), "one menu, every row in its first frame").toEqual([ROWS])
  })

  it("cold, by the keyboard with no focus before: Enter opens it with every row", async () => {
    const trigger = await freshMenu()
    const drawn = watchMenus()
    await settle()
    expect(chunk.calls, "nothing fetched before the key").toBe(0)
    fireEvent.keyDown(trigger, { key: "Enter" })
    expect(rows(await screen.findByRole("menu"))).toEqual(ROWS)
    expect(chunk.calls, "the key fetched the chunk, once").toBe(1)
    expect(drawn(), "one menu, every row in its first frame").toEqual([ROWS])
  })

  it("cold, its rows say the registry's words, which come with the open menu's chunk (lib/conversation/messageWords), not the page", async () => {
    const trigger = await freshMenu()
    fireEvent.keyDown(trigger, { key: "Enter" })
    const menu = await screen.findByRole("menu")
    const { MESSAGE_WORDS } = await import("@/lib/conversation/messageWords")
    const said = [...menu.querySelectorAll("[data-action]")].map((el) => [el.getAttribute("data-action"), el.textContent?.replace(/\s+/g, " ").trim()])
    expect(said).toEqual(ROWS.map((id) => [id, MESSAGE_WORDS[id as keyof typeof MESSAGE_WORDS]]))
  })

  it("warm: once the chunk is here the press opens the menu at once, the same rows", async () => {
    const trigger = await freshMenu()
    fireEvent.pointerEnter(trigger)
    // "Here" is the trigger's own loader holding the body (moreMenuLoad, this fresh page's copy), not a count of ticks.
    const { loadedMenu } = await import("@/components/MessageDesktopHover/moreMenuLoad")
    await waitFor(() => expect(loadedMenu(), "the hover's fetch landed").toBeDefined())
    tap(trigger)
    expect(rows(screen.getByRole("menu"))).toEqual(ROWS)
  })

  it("the trigger fetches the chunk before any press: on hover, on focus, and once the page is idle", async () => {
    let trigger = await freshMenu()
    fireEvent.pointerEnter(trigger)
    await waitFor(() => expect(chunk.calls, "hover").toBe(1))
    cleanup()
    trigger = await freshMenu()
    fireEvent.focus(trigger)
    await waitFor(() => expect(chunk.calls, "focus").toBe(1))
    cleanup()
    await freshMenu()
    await settle()
    expect(chunk.calls, "nothing fetched before idle").toBe(0)
    cleanup()
    // The page's idle moment: the rows build the toolbar once, hidden (components/message/primeActions).
    await freshMenu({ hidden: true })
    await waitFor(() => expect(chunk.calls, "idle").toBe(1))
  })

  it("a press fetches the chunk as the pointer goes down, even a press that doesn't open the menu", async () => {
    const trigger = await freshMenu()
    fireEvent.pointerDown(trigger, { button: 2, ctrlKey: false, pointerType: "mouse" })
    await waitFor(() => expect(chunk.calls, "pointerdown").toBe(1))
    expect(screen.queryByRole("menu")).toBeNull()
  })

  it("when the chunk can't come: the offline words, no menu, and the next press asks again and opens it", async () => {
    chunk.fail = true
    const trigger = await freshMenu()
    tap(trigger)
    await waitFor(() => expect(toast).toHaveBeenCalled())
    expect(screen.queryByRole("menu")).toBeNull()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Check your connection, then try again.", variant: "destructive" }))
    chunk.fail = false
    tap(trigger)
    expect(rows(await screen.findByRole("menu"))).toEqual(ROWS)
    expect(chunk.calls, "the next press asked again").toBe(2)
  })
})
