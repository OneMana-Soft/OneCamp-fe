import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

// The workspace's read receipts. A failed read used to show the switch on (its
// default) beside a toast that left: the card then claimed a setting it had
// never read. Now it says so, with Try again, and shows no switch. The switch
// saves as it is flipped, and says so; a refusal puts it back and says why
// under its label.
//
// Beside it, chat B28's join and leave lines in large channels: the
// workspace's chat.lines.joins_large, read and saved through the admin
// policies (GET /admin/policies, PUT /admin/policies/{key}) as the docs
// policies are, in the same states.

const toast = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }), toast }))
const api = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), policies: vi.fn(), put: vi.fn() }))
// The card reads the workspace's settings through the one shared SWR key
// (useWorkspaceSettings); the request it makes answers from api.get. The
// admin policies answer from api.policies, and a policy's save from api.put.
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: {
    get: async (url: string) => ({ data: { data: await (url === "/admin/policies" ? api.policies() : api.get()) } }),
    put: async (url: string, body: unknown) => ({ data: { data: await api.put(url, body) } }),
    post: vi.fn(),
  },
}))
vi.mock("@/services/settingsService", async (orig) => ({
  ...(await orig<typeof import("@/services/settingsService")>()),
  setReadReceiptsPolicy: api.set,
}))

const { SWRConfig } = await import("swr")
const { SWRMutateBridge } = await import("@/components/providers/SWRMutateBridge")
const { default: Card } = await import("./ReadReceiptsPolicyCard")
// The bridge binds the app's mutate to this cache, as the app's provider does:
// a saved policy goes into the list every card reads.
const ReadReceiptsPolicyCard = () => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
    <SWRMutateBridge />
    <Card />
  </SWRConfig>
)

// A server that doesn't offer the join lines policy lists none: no switch.
beforeEach(() => api.policies.mockResolvedValue([]))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  api.get.mockReset()
  api.set.mockReset()
  api.policies.mockReset()
  api.put.mockReset()
})

describe("the read receipts policy", () => {
  it("says it couldn't read the setting, with no switch to guess at, and tries again", async () => {
    api.get.mockRejectedValueOnce(new Error("503")).mockResolvedValueOnce({ read_receipts_enabled: false })
    render(<ReadReceiptsPolicyCard />)
    expect(await screen.findByText(/Couldn't load the read receipts setting/)).toBeTruthy()
    expect(screen.queryByRole("switch")).toBeNull()
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Try again" })))
    const sw = await screen.findByRole("switch", { name: "Allow read receipts" })
    expect(sw.getAttribute("aria-checked")).toBe("false")
  })

  it("says the switch saves as it is flipped", async () => {
    api.get.mockResolvedValue({ read_receipts_enabled: true })
    render(<ReadReceiptsPolicyCard />)
    await screen.findByRole("switch", { name: "Allow read receipts" })
    expect(screen.getByText(/Changes save as you make them\./)).toBeTruthy()
  })

  it("puts the switch back and says why when the server refuses", async () => {
    api.get.mockResolvedValue({ read_receipts_enabled: true })
    api.set.mockRejectedValue({ response: { data: { msg: "The demo is shared, so this stays on." } } })
    render(<ReadReceiptsPolicyCard />)
    const sw = await screen.findByRole("switch", { name: "Allow read receipts" })
    await act(async () => void fireEvent.click(sw))
    expect(sw.getAttribute("aria-checked")).toBe("true")
    // Design v3 (admin §1.3): the reason sits under the row's label and the
    // row shakes; a routine save is never a toast.
    expect(await screen.findByText("The demo is shared, so this stays on.")).toBeTruthy()
    expect(toast).not.toHaveBeenCalled()
  })
})

const JOINS = "Join and leave lines in large channels"
const joins = { key: "chat.lines.joins_large", kind: "bool", label: JOINS, help: "", value: false, default: false, is_set: false }
const joinsSwitch = () => screen.findByRole("switch", { name: JOINS })

describe("join and leave lines in large channels", () => {
  beforeEach(() => api.get.mockResolvedValue({ read_receipts_enabled: true }))

  it("shows the workspace's policy, off, and saves a flip through the admin policies", async () => {
    api.policies.mockResolvedValue([joins])
    api.put.mockImplementation(async (_url: string, body: { value: boolean }) => ({ ...joins, value: body.value, is_set: true }))
    render(<ReadReceiptsPolicyCard />)
    const sw = await joinsSwitch()
    expect(sw.getAttribute("aria-checked")).toBe("false")
    expect(screen.getByText(/smaller or private ones always show them\./)).toBeTruthy()
    await act(async () => void fireEvent.click(sw))
    expect(api.put).toHaveBeenCalledWith("/admin/policies/chat.lines.joins_large", { value: true })
    await waitFor(async () => expect((await joinsSwitch()).getAttribute("aria-checked")).toBe("true"))
    // "Saved" beside the label, said to a screen reader too.
    const row = (await joinsSwitch()).closest<HTMLElement>(".set-row")!
    await waitFor(() => expect(within(row).getByRole("status").textContent).toBe("Saved"))
    expect(row.querySelector("[data-saved-tick]")?.textContent).toContain("Saved")
    // design-14: the change is offered back on the toast, with Undo. Awaited
    // here, so it never lands in the next test.
    await waitFor(() => expect(toast.mock.calls.some(([t]) => t.title === "Join and leave lines in large channels: On" && t.action)).toBe(true))
  })

  it("puts the switch back and says why when the server refuses", async () => {
    api.policies.mockResolvedValue([joins])
    // The door's own words (middleware VerifyAdminAuthOnlyPostgres, authz.AdminOnlyMsg).
    api.put.mockRejectedValue({ response: { status: 403, data: { code: "admin_required", msg: "Only admins can do this. Ask an admin." } } })
    render(<ReadReceiptsPolicyCard />)
    await act(async () => void fireEvent.click(await joinsSwitch()))
    expect(await screen.findByText("Only admins can do this. Ask an admin.")).toBeTruthy()
    const row = (await joinsSwitch()).closest<HTMLElement>(".set-row")!
    expect(within(row).getByRole("status").textContent).toBe("Not saved. Only admins can do this. Ask an admin.")
    expect((await joinsSwitch()).getAttribute("aria-checked")).toBe("false")
    expect(toast).not.toHaveBeenCalled()
  })

  it("says it couldn't read the policy, with no switch to guess at, and tries again", async () => {
    api.policies.mockReset()
    api.policies.mockRejectedValueOnce(new Error("503")).mockResolvedValueOnce([{ ...joins, value: true, is_set: true }])
    render(<ReadReceiptsPolicyCard />)
    expect(await screen.findByText(/Couldn't load the join and leave lines setting/)).toBeTruthy()
    expect(screen.queryByRole("switch", { name: JOINS })).toBeNull()
    // The link previews and custom emoji sections read the same policies, so they say so too; any one tries again.
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(3)
    await act(async () => void fireEvent.click(screen.getAllByRole("button", { name: "Try again" })[0]))
    expect((await joinsSwitch()).getAttribute("aria-checked")).toBe("true")
  })

  it("shows no switch on a server that doesn't offer the policy", async () => {
    render(<ReadReceiptsPolicyCard />)
    await screen.findByRole("switch", { name: "Allow read receipts" })
    await waitFor(() => expect(api.policies).toHaveBeenCalled())
    await act(async () => undefined)
    expect(screen.queryByRole("switch", { name: JOINS })).toBeNull()
    expect(screen.queryByLabelText("Loading the join and leave lines setting")).toBeNull()
  })
})

const PREVIEWS = "Link previews in messages"
const previews = { key: "chat.link_previews", kind: "bool", label: PREVIEWS, help: "", value: true, default: true, is_set: false }

// chat P4: the admin's switch for link previews in messages, on by default.
describe("link previews in messages", () => {
  beforeEach(() => api.get.mockResolvedValue({ read_receipts_enabled: true }))

  it("shows the policy, on by default, beside joins and leaves, and saves a flip", async () => {
    api.policies.mockResolvedValue([joins, previews])
    api.put.mockImplementation(async (_url: string, body: { value: boolean }) => ({ ...previews, value: body.value, is_set: true }))
    render(<ReadReceiptsPolicyCard />)
    const sw = await screen.findByRole("switch", { name: PREVIEWS })
    expect(sw.getAttribute("aria-checked")).toBe("true")
    expect(document.querySelector("#general-join-lines + #general-link-previews")).toBeTruthy()
    expect(screen.getByText(/When off, nothing is fetched and links stay plain\./)).toBeTruthy()
    await act(async () => void fireEvent.click(sw))
    expect(api.put).toHaveBeenCalledWith("/admin/policies/chat.link_previews", { value: false })
    await waitFor(async () => expect((await screen.findByRole("switch", { name: PREVIEWS })).getAttribute("aria-checked")).toBe("false"))
  })

  it("shows no switch on a server that doesn't offer it", async () => {
    api.policies.mockResolvedValue([joins])
    render(<ReadReceiptsPolicyCard />)
    await joinsSwitch()
    expect(screen.queryByRole("switch", { name: PREVIEWS })).toBeNull()
    expect(document.querySelector("#general-link-previews")).toBeNull()
  })
})

const EMOJI = "Only admins add custom emoji"
const emoji = { key: "chat.custom_emoji_admins_only", kind: "bool", label: EMOJI, help: "", value: false, default: false, is_set: false }

// chat B25b: whether only admins add custom emoji. The emoji themselves live in
// Settings › Custom emoji (their one home): this section links there and
// lists none of them (components/admin/customEmojiCard.test).
describe("custom emoji kept to admins", () => {
  beforeEach(() => api.get.mockResolvedValue({ read_receipts_enabled: true }))

  it("shows the switch, off, after link previews, saves a flip, and links to Settings › Custom emoji with no list", async () => {
    api.policies.mockResolvedValue([joins, previews, emoji])
    api.put.mockImplementation(async (_url: string, body: { value: boolean }) => ({ ...emoji, value: body.value, is_set: true }))
    render(<ReadReceiptsPolicyCard />)
    const sw = await screen.findByRole("switch", { name: EMOJI })
    expect(sw.getAttribute("aria-checked")).toBe("false")
    expect(document.querySelector("#general-link-previews + #general-custom-emoji")).toBeTruthy()
    const section = document.querySelector("#general-custom-emoji") as HTMLElement
    expect(within(section).getByRole("link", { name: "Manage custom emoji in Settings" }).getAttribute("href")).toBe("/app/settings/emoji")
    expect(within(section).queryByRole("list")).toBeNull()
    expect(within(section).queryByRole("button", { name: "Add emoji" })).toBeNull()
    await act(async () => void fireEvent.click(sw))
    expect(api.put).toHaveBeenCalledWith("/admin/policies/chat.custom_emoji_admins_only", { value: true })
    await waitFor(async () => expect((await screen.findByRole("switch", { name: EMOJI })).getAttribute("aria-checked")).toBe("true"))
  })

  it("shows neither switch nor link on a server that doesn't offer it", async () => {
    api.policies.mockResolvedValue([joins])
    render(<ReadReceiptsPolicyCard />)
    await joinsSwitch()
    expect(document.querySelector("#general-custom-emoji")).toBeNull()
  })
})
