import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

// UX review A12: an agent that replies in every channel showed its switch off
// here, and turning it on narrowed it to this channel for everyone, without a
// word. The switch asks first; Cancel leaves it replying everywhere, and a
// refused save puts the whole row back, its reach everywhere too.

type Opts = { title: string; description: string; confirmText?: string; onConfirm: () => unknown }
const { asked, setTeammate, toasted } = vi.hoisted(() => ({ asked: [] as Opts[], setTeammate: vi.fn(), toasted: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ toast: toasted, useToast: () => ({ toast: toasted }) }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (o: Opts) => void asked.push(o) }))
vi.mock("@/services/agentService", () => ({
  getChannelAITeammates: async () => [
    { id: "g1", name: "Vella Agent", in_channel: false, global: true },
    { id: "s1", name: "Scoped Agent", in_channel: false, global: false },
  ],
  setChannelAITeammate: setTeammate,
}))

const { default: ChannelAITeammates } = await import("./channelAITeammates")

afterEach(() => {
  cleanup()
  asked.length = 0
  setTeammate.mockReset()
  toasted.mockClear()
})

describe("an agent that replies everywhere", () => {
  it("asks before narrowing it to this channel, and Cancel keeps its reach", async () => {
    render(<ChannelAITeammates channelId="c1" />)
    fireEvent.click(await screen.findByRole("switch", { name: "Add Vella Agent to channel" }))
    expect(setTeammate).not.toHaveBeenCalled()
    expect(asked).toHaveLength(1)
    expect(asked[0].title).toBe("Reply only in this channel?")
    expect(asked[0].description).toMatch(/stops replying in the others for everyone/)
    // Cancel: nothing sent, the row still says it replies everywhere.
    expect(screen.getByText("Currently replies everywhere it's mentioned")).toBeTruthy()
    expect(screen.getByRole("switch", { name: "Add Vella Agent to channel" }).getAttribute("aria-checked")).toBe("false")
  })

  it("narrows it only once confirmed", async () => {
    setTeammate.mockResolvedValue(undefined)
    render(<ChannelAITeammates channelId="c1" />)
    fireEvent.click(await screen.findByRole("switch", { name: "Add Vella Agent to channel" }))
    await asked[0].onConfirm()
    expect(setTeammate).toHaveBeenCalledWith("c1", "g1", true)
    expect(toasted).toHaveBeenCalledWith(expect.objectContaining({ description: "It now replies to @mentions in this channel only." }))
  })

  it("is put back whole when the save is refused", async () => {
    setTeammate.mockRejectedValue(new Error("refused"))
    render(<ChannelAITeammates channelId="c1" />)
    fireEvent.click(await screen.findByRole("switch", { name: "Add Vella Agent to channel" }))
    await asked[0].onConfirm()
    await vi.waitFor(() => expect(screen.getByText("Currently replies everywhere it's mentioned")).toBeTruthy())
  })

  it("leaves an agent already scoped to channels as one tap", async () => {
    setTeammate.mockResolvedValue(undefined)
    render(<ChannelAITeammates channelId="c1" />)
    fireEvent.click(await screen.findByRole("switch", { name: "Add Scoped Agent to channel" }))
    expect(asked).toHaveLength(0)
    expect(setTeammate).toHaveBeenCalledWith("c1", "s1", true)
  })
})
