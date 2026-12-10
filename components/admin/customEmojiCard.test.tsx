import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { dynamicImportRe, importRe, resolve, sourceOf } from "../../scripts/fluidity/reach.mjs"
import { sourceFiles } from "@/lib/testing/sourceFiles"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// The workspace's custom emoji (chat B25b), in their one home, Settings ›
// Custom emoji: Add emoji only for a reader who may add one (GET /emoji's
// may_add; the admin page's switch keeps it to admins, components/admin/
// readReceiptsPolicyCard.test), a dialog that says the server's refusal in
// its words, and the list with Delete on the reader's own emoji (any, for an
// admin), which asks first. Every other surface's catalogue is read again
// after an add or a delete.
// The app's confirm (UnifiedUIManager draws it): what is asked, kept to answer.
const asked = vi.hoisted(() => [] as { title: string; description: string; confirmText?: string; destructive?: boolean; onConfirm: () => unknown }[])
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (o: (typeof asked)[number]) => void asked.push(o) }))

// jsdom has no object URLs: the chosen picture's preview gets a stand-in.
URL.createObjectURL = vi.fn(() => "blob:preview")
URL.revokeObjectURL = vi.fn()

const { default: Card } = await import("./CustomEmojiCard")

const parrot = { id: "e1", name: "partyparrot", aliases: ["birb"], created_by: "u1", created_at: "2026-12-07T00:00:00Z", mine: true }

const shipit = { id: "e2", name: "shipit", aliases: [], created_by: "u2", created_at: "2026-12-07T00:00:00Z", mine: false }

function setup(list: (typeof parrot)[][], { firstFails = false, mayAdd = true, admin = true } = {}) {
  let read = 0
  const http = {
    get: vi.fn(async () => {
      if (firstFails && read++ === 0) throw new Error("503")
      return { data: { data: list[Math.min(read++, list.length - 1)], may_add: mayAdd } }
    }),
    post: vi.fn(async () => ({})),
    delete: vi.fn(async () => ({})),
  }
  render(<Card http={http} admin={admin} />)
  return http
}

/** Opens the add dialog from the section's Add emoji. */
async function openAdd() {
  fireEvent.click(await screen.findByRole("button", { name: "Add emoji" }))
  return screen.findByRole("dialog", { name: "Add a custom emoji" })
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.resetModules()
  asked.length = 0
})

describe("the custom emoji card", () => {
  it("lists the emoji with their other names, and no switch (the admin page holds it)", async () => {
    setup([[parrot]])
    const list = await screen.findByRole("list", { name: "Custom emoji" })
    expect(within(list).getByText(":partyparrot:")).toBeTruthy()
    expect(within(list).getByText("also :birb:", { exact: false })).toBeTruthy()
    expect(screen.queryByRole("switch")).toBeNull()
  })

  it("adds one from a picture, a name and other names, then reads the list again", async () => {
    const http = setup([[], [parrot]], { admin: false })
    await screen.findByText("No custom emoji yet. Add the first one.")
    const dialog = await openAdd()
    const picture = new File([new Uint8Array([71, 73, 70])], "Party Parrot.gif", { type: "image/gif" })
    fireEvent.change(within(dialog).getByLabelText("Choose a picture"), { target: { files: [picture] } })
    expect((within(dialog).getByLabelText("Name") as HTMLInputElement).value).toBe("party_parrot")
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "partyparrot" } })
    fireEvent.change(within(dialog).getByLabelText("Other names"), { target: { value: "birb" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Add emoji" }))
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1))
    const [url, body] = http.post.mock.calls[0] as unknown as [string, FormData]
    expect(url).toBe("/emoji")
    expect([body.get("name"), body.get("aliases"), (body.get("file") as File).name]).toEqual(["partyparrot", "birb", "Party Parrot.gif"])
    expect(await screen.findByText(":partyparrot:")).toBeTruthy()
    expect(http.get).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("offers no way to add one to a reader who may not (admins keep it), and Delete only on their own", async () => {
    setup([[parrot, shipit]], { mayAdd: false, admin: false })
    await screen.findByRole("list", { name: "Custom emoji" })
    expect(screen.queryByRole("button", { name: "Add emoji" })).toBeNull()
    expect(screen.getByRole("button", { name: "Delete :partyparrot:" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Delete :shipit:" })).toBeNull()
  })

  it("gives an admin Delete on every emoji", async () => {
    setup([[parrot, shipit]], { mayAdd: true, admin: true })
    expect(await screen.findByRole("button", { name: "Delete :shipit:" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Add emoji" })).toBeTruthy()
  })

  it("says a refusal in the server's words, and a picture over 256 KB before sending it", async () => {
    const http = setup([[]])
    const dialog = await openAdd()
    fireEvent.change(within(dialog).getByLabelText("Choose a picture"), { target: { files: [new File([new Uint8Array(300 * 1024)], "big.png")] } })
    expect((await within(dialog).findByRole("alert")).textContent).toBe("The picture has to be under 256 KB.")
    http.post.mockRejectedValueOnce({ response: { status: 409, data: { msg: ":smile: is a standard emoji already. Choose another name." } } })
    fireEvent.change(within(dialog).getByLabelText("Choose a picture"), { target: { files: [new File([new Uint8Array(3)], "s.png")] } })
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "smile" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Add emoji" }))
    expect((await within(dialog).findByRole("alert")).textContent).toBe(":smile: is a standard emoji already. Choose another name.")
  })

  it("says a list it couldn't read in place, never as no emoji, and Try again reads it again", async () => {
    const http = setup([[parrot]], { firstFails: true })
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }))
    expect(await screen.findByText(":partyparrot:")).toBeTruthy()
    expect(screen.queryByText(/No custom emoji yet/)).toBeNull()
    expect(http.get).toHaveBeenLastCalledWith("/emoji", { suppressErrorToast: true })
  })

  it("asks before it deletes one, in what the reader loses, then deletes it and reads the list again", async () => {
    const http = setup([[parrot], []])
    fireEvent.click(await screen.findByRole("button", { name: "Delete :partyparrot:" }))
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ title: "Delete the :partyparrot: emoji?", destructive: true, confirmText: "Delete emoji" })
    expect(asked[0].description).toBe(":partyparrot: turns back into text in every message and reaction that uses it.")
    expect(http.delete).not.toHaveBeenCalled()

    await asked[0].onConfirm()
    expect(http.delete).toHaveBeenCalledWith("/emoji/e1")
    expect(await screen.findByText("No custom emoji yet. Add the first one.")).toBeTruthy()
  })

  it("says a refused delete in the confirm, in the server's words", async () => {
    const http = setup([[parrot]])
    fireEvent.click(await screen.findByRole("button", { name: "Delete :partyparrot:" }))
    http.delete.mockRejectedValueOnce({ response: { status: 403, data: { msg: "Only the person who added this emoji, or an admin, can delete it." } } })
    await expect(asked[0].onConfirm()).rejects.toBe("Only the person who added this emoji, or an admin, can delete it.")
  })
})

// One home: Turbopack cuts a lazy chunk per importer, so the admin page's own
// import of this card was a second copy of it, with its dialog and confirm
// parts (23 KB gz, logs/slack01/emoji/tmp/wholebuild-363.txt). The admin page
// keeps the admins-only switch and links to Settings › Custom emoji instead.
describe("the card's one home", () => {
  it("is imported by Settings › Custom emoji alone, never by the admin page", () => {
    const CARD = "components/admin/CustomEmojiCard.tsx"
    const importers = sourceFiles(["app", "components", "hooks", "lib"], /\.(t|j)sx?$/).filter((f) => [...sourceOf(f).matchAll(importRe), ...sourceOf(f).matchAll(dynamicImportRe)].some(([, spec]) => resolve(spec, f) === CARD))
    expect(importers).toEqual(["app/app/settings/emoji/page.tsx"])
  })
})
