import { beforeEach, describe, expect, it, vi } from "vitest"
import { OWN_ERRORS } from "@/lib/axiosInstance"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

// Keep active (slack-02 B2): a workspace admin keeps a channel out of the
// workspace's rule for quiet channels from its details, or puts it back; the
// sheet's cached info hears the new state, and a refusal says the server's words.

const { post, toast } = vi.hoisted(() => ({ post: vi.fn(), toast: vi.fn() }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { post: (...a: unknown[]) => post(...a) } }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))

const { IdleExemptRow, isKeptActive, keptActive } = await import("./idleExemptRow")

beforeEach(() => {
  cleanup()
  post.mockReset()
  toast.mockReset()
})

describe("Keep active", () => {
  it("reads and sets the channel info's flag, which the shared type leaves out", () => {
    const info = { ch_uuid: "c1", ch_name: "ops" }
    expect(isKeptActive(info)).toBe(false)
    const kept = keptActive(info, true)
    expect(kept).toEqual({ ch_uuid: "c1", ch_name: "ops", ch_idle_exempt: true })
    expect(isKeptActive(kept)).toBe(true)
    expect(isKeptActive(keptActive(kept, false))).toBe(false)
    expect(info, "the cached info isn't changed in place").toEqual({ ch_uuid: "c1", ch_name: "ops" })
  })

  it("keeps the channel out of the rule, and tells the sheet", async () => {
    post.mockResolvedValue({})
    const saved = vi.fn()
    render(<IdleExemptRow channelId="c 1" name="ops" exempt={false} onSaved={saved} />)
    expect(screen.getByText(/Archived when nobody writes in it/)).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole("switch", { name: "Keep active" })))
    expect(post).toHaveBeenCalledWith("/ch/c%201/idle-exempt", { exempt: true }, OWN_ERRORS)
    expect(saved).toHaveBeenCalledWith(true)
    expect(toast).toHaveBeenCalledWith({ title: "#ops is kept active" })
  })

  it("puts a kept channel back under the rule", async () => {
    post.mockResolvedValue({})
    const saved = vi.fn()
    render(<IdleExemptRow channelId="c1" name="ops" exempt onSaved={saved} />)
    expect(screen.getByText("Never archived for being quiet, whatever the workspace's rule.")).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole("switch", { name: "Keep active" })))
    expect(post).toHaveBeenCalledWith("/ch/c1/idle-exempt", { exempt: false }, OWN_ERRORS)
    expect(saved).toHaveBeenCalledWith(false)
  })

  it("says a refusal in the server's words and leaves the switch as it was", async () => {
    post.mockRejectedValue(Object.assign(new Error("Request failed"), { isAxiosError: true, response: { status: 403, data: { msg: "Only a workspace admin can keep a channel active" } } }))
    const saved = vi.fn()
    render(<IdleExemptRow channelId="c1" name="ops" exempt={false} onSaved={saved} />)
    await act(async () => fireEvent.click(screen.getByRole("switch", { name: "Keep active" })))
    expect(saved).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "The setting wasn't saved", description: "Only a workspace admin can keep a channel active", variant: "destructive" }))
    expect(screen.getByRole("switch", { name: "Keep active" }).getAttribute("aria-checked")).toBe("false")
    expect(screen.getByRole("switch", { name: "Keep active" }).hasAttribute("disabled")).toBe(false)
  })
})
