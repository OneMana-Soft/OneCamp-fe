import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { OWN_ERRORS } from "@/lib/axiosInstance"
import { idlePreviewWords, type IdlePreview, type IdleRule } from "@/components/admin/idleChannels"

// Quiet channels (slack-02 B2): a workspace admin turns on the rule that
// archives a channel nobody has written in for its days, chooses the days
// within the server's range, and sees the channels kept active: the ones they
// can read by name, the private ones they aren't in only counted. Before the
// days are saved, it says what the next daily run would archive at them.

const { post, toast, state, mutate } = vi.hoisted(() => {
  const state = {
    rule: undefined as IdleRule | undefined,
    failed: false,
    // The server's preview at the days asked; undefined while it is counting.
    preview: undefined as ((days: number) => IdlePreview) | undefined,
    previewFailed: false,
    asked: [] as string[],
  }
  return {
    post: vi.fn(),
    toast: vi.fn(),
    state,
    mutate: vi.fn(async (next?: { data: IdleRule }) => {
      if (next) state.rule = next.data
      return next
    }),
  }
})
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { post: (...a: unknown[]) => post(...a) } }))
vi.mock("@/hooks/use-toast", () => ({ toast, useToast: () => ({ toast }) }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => {
    if (url === "/admin/channel-idle-archive") {
      return { data: state.rule ? { data: state.rule } : undefined, isError: state.failed ? new Error("Network Error") : undefined, mutate }
    }
    if (url) state.asked.push(url)
    const days = Number(new URLSearchParams(url.split("?")[1] ?? "").get("preview_days"))
    return {
      data: url && state.preview ? { data: state.preview(days) } : undefined,
      isError: url && state.previewFailed ? new Error("Network Error") : undefined,
      mutate: vi.fn(),
    }
  },
}))

const { default: IdleChannelsCard } = await import("./IdleChannelsCard")

/** Lets the card's pause before it asks for a preview pass. */
const pause = () => act(async () => void (await new Promise((done) => setTimeout(done, 450))))

/** The toast offering a change back, found by its words, which no other case's save shows (an earlier case's offer can arrive late: offerBack loads with the toast's chunk); presses its Undo. */
const undo = async (title: string) => {
  await waitFor(() => expect(toast.mock.calls.some(([t]) => t.action && t.title === title)).toBe(true))
  const offer = toast.mock.calls.map(([t]) => t).find((t) => t.action && t.title === title)
  toast.mockReset()
  await act(async () => offer.action.props.onClick())
}

const RULE = (over: Partial<IdleRule> = {}): IdleRule => ({ days: 0, min_days: 30, max_days: 3650, exempt: [], hidden: 0, ...over })

beforeEach(() => {
  state.rule = RULE()
  state.failed = false
  state.preview = undefined
  state.previewFailed = false
  state.asked = []
  post.mockImplementation(async (_path: string, body: { days?: number }) => ({ data: { data: RULE({ days: body.days ?? 0 }) } }))
})
afterEach(() => {
  cleanup()
  post.mockReset()
  toast.mockReset()
  mutate.mockClear()
})

describe("the Quiet channels card", () => {
  it("is off until an admin turns it on, then offers the days at about a quarter", async () => {
    render(<IdleChannelsCard />)
    const sw = screen.getByRole("switch", { name: "Archive quiet channels" })
    expect(sw.getAttribute("aria-checked")).toBe("false")
    expect(screen.getByText("Off: no channel is archived for being quiet.")).toBeTruthy()
    expect(screen.queryByRole("spinbutton", { name: "Days without a message" })).toBeNull()

    await act(async () => fireEvent.click(sw))
    expect(post).toHaveBeenCalledWith("/admin/channel-idle-archive", { days: 90 }, OWN_ERRORS)
    expect(screen.getByRole("switch", { name: "Archive quiet channels" }).getAttribute("aria-checked")).toBe("true")
    expect(screen.getByText("After 90 days without a message, checked once a day.")).toBeTruthy()
    expect((screen.getByRole("spinbutton", { name: "Days without a message" }) as HTMLInputElement).value).toBe("90")
  })

  it("saves days in the range when the field is left or Enter is pressed, and says why others can't be", async () => {
    state.rule = RULE({ days: 60 })
    render(<IdleChannelsCard />)
    const field = screen.getByRole("spinbutton", { name: "Days without a message" })
    expect((field as HTMLInputElement).value).toBe("60")

    fireEvent.change(field, { target: { value: "10" } })
    await act(async () => fireEvent.blur(field))
    expect(post, "under the minimum is never sent").not.toHaveBeenCalled()
    expect(screen.getByText("Choose between 30 and 3,650 days.")).toBeTruthy()
    expect(field.getAttribute("aria-invalid")).toBe("true")

    fireEvent.change(field, { target: { value: "45" } })
    await act(async () => fireEvent.keyDown(field, { key: "Enter" }))
    expect(post).toHaveBeenCalledWith("/admin/channel-idle-archive", { days: 45 }, OWN_ERRORS)
    expect(screen.getByText("After 45 days without a message, checked once a day.")).toBeTruthy()
    expect(field.getAttribute("aria-invalid")).toBeNull()

    post.mockClear()
    await act(async () => fireEvent.blur(field))
    expect(post, "the same days aren't sent again").not.toHaveBeenCalled()
  })

  it("turns the rule off with 0", async () => {
    state.rule = RULE({ days: 120 })
    render(<IdleChannelsCard />)
    await act(async () => fireEvent.click(screen.getByRole("switch", { name: "Archive quiet channels" })))
    expect(post).toHaveBeenCalledWith("/admin/channel-idle-archive", { days: 0 }, OWN_ERRORS)
    expect(screen.queryByRole("spinbutton", { name: "Days without a message" })).toBeNull()
  })

  it("names the kept channels the admin can read, counts the others, and stops keeping one", async () => {
    state.rule = RULE({
      days: 90,
      exempt: [
        { ch_uuid: "c-ops", ch_name: "ops", ch_private: false },
        { ch_uuid: "c-board", ch_name: "board", ch_private: true },
      ],
      hidden: 2,
    })
    post.mockResolvedValue({ data: {} })
    render(<IdleChannelsCard />)
    const list = screen.getByRole("list", { name: "Channels kept active" })
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["opsStop keeping", "boardStop keeping"])
    expect(screen.getByText("And 2 private channels you aren't in.")).toBeTruthy()

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Stop keeping #ops active" })))
    expect(post).toHaveBeenCalledWith("/ch/c-ops/idle-exempt", { exempt: false }, OWN_ERRORS)
    expect(mutate, "the list is read again").toHaveBeenCalledWith()
  })

  // design-14, item 2: every save ticks and is offered back; Undo puts back what was there.
  it("offers new days back, and Undo saves the days before", async () => {
    state.rule = RULE({ days: 60 })
    render(<IdleChannelsCard />)
    const field = () => screen.getByRole("spinbutton", { name: "Days without a message" }) as HTMLInputElement
    fireEvent.change(field(), { target: { value: "75" } })
    await act(async () => fireEvent.blur(field()))
    expect(post).toHaveBeenLastCalledWith("/admin/channel-idle-archive", { days: 75 }, OWN_ERRORS)

    await undo("Days without a message: 75")
    expect(post).toHaveBeenLastCalledWith("/admin/channel-idle-archive", { days: 60 }, OWN_ERRORS)
    expect(field().value).toBe("60")
    expect(toast).toHaveBeenCalledWith({ title: "Undone" })
  })

  it("offers a channel it stopped keeping back, and Undo keeps it active again", async () => {
    state.rule = RULE({ days: 90, exempt: [{ ch_uuid: "c-launch", ch_name: "launch", ch_private: false }] })
    post.mockResolvedValue({ data: {} })
    render(<IdleChannelsCard />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Stop keeping #launch active" })))
    expect(post).toHaveBeenLastCalledWith("/ch/c-launch/idle-exempt", { exempt: false }, OWN_ERRORS)
    mutate.mockClear()

    await undo("Stopped keeping #launch active")
    expect(post).toHaveBeenLastCalledWith("/ch/c-launch/idle-exempt", { exempt: true }, OWN_ERRORS)
    expect(mutate, "the list is read again").toHaveBeenCalledWith()
    expect(toast).toHaveBeenCalledWith({ title: "Undone" })
  })

  it("says how to keep one when none is kept", () => {
    render(<IdleChannelsCard />)
    expect(screen.getByText("None yet. Keep a channel from its details: Keep active.")).toBeTruthy()
    expect(screen.queryByRole("list", { name: "Channels kept active" })).toBeNull()
  })

  it("says the rule couldn't load, and tries again", () => {
    state.rule = undefined
    state.failed = true
    render(<IdleChannelsCard />)
    fireEvent.click(screen.getByRole("button", { name: /try again/i }))
    expect(mutate).toHaveBeenCalledWith()
    expect(screen.queryByRole("switch", { name: "Archive quiet channels" })).toBeNull()
  })

  it("says what the next daily run would archive before the rule is turned on, at the switch's days", async () => {
    state.preview = (days) => ({ days, count: 3, more: false, named: ["launch", "old-ops"] })
    render(<IdleChannelsCard />)
    const status = screen.getByRole("status", { name: "What the next daily run would archive" })
    expect(status.textContent).toBe("At 90 days, 3 channels would be archived on the next daily run.#launch, #old-ops and 1 more.")
    expect(state.asked).toContain("/admin/channel-idle-archive?preview_days=90")
    expect(post, "a preview saves nothing").not.toHaveBeenCalled()

    await act(async () => fireEvent.click(screen.getByRole("switch", { name: "Archive quiet channels" })))
    expect(post, "turning it on is still one click").toHaveBeenCalledTimes(1)
    expect(post).toHaveBeenCalledWith("/admin/channel-idle-archive", { days: 90 }, OWN_ERRORS)
  })

  it("counts again for typed days before they are saved, and not for days it can't save", async () => {
    state.rule = RULE({ days: 60 })
    state.preview = (days) => ({ days, count: days >= 365 ? 0 : 2, more: false, named: [] })
    render(<IdleChannelsCard />)
    const status = () => screen.queryByRole("status", { name: "What the next daily run would archive" })
    await pause()
    expect(status()?.textContent).toBe("At 60 days, 2 channels would be archived on the next daily run.")
    const field = screen.getByRole("spinbutton", { name: "Days without a message" })

    fireEvent.change(field, { target: { value: "400" } })
    await pause()
    expect(status()?.textContent).toBe("At 400 days, no channel would be archived on the next daily run.")
    expect(state.asked).toContain("/admin/channel-idle-archive?preview_days=400")
    expect(post, "typing saves nothing").not.toHaveBeenCalled()

    fireEvent.change(field, { target: { value: "10" } })
    expect(status(), "no preview for days out of range").toBeNull()
    await pause()
    expect(state.asked, "days out of range are never asked").not.toContain("/admin/channel-idle-archive?preview_days=10")
  })

  it("says it is counting, or that it couldn't", () => {
    const { unmount } = render(<IdleChannelsCard />)
    expect(screen.getByRole("status", { name: "What the next daily run would archive" }).textContent).toBe("Counting the channels the next daily run would archive…")
    unmount()
    state.previewFailed = true
    render(<IdleChannelsCard />)
    expect(screen.getByRole("status", { name: "What the next daily run would archive" }).textContent).toBe("Couldn't count the channels the next daily run would archive.")
  })
})

describe("the preview in words", () => {
  it("counts, says when more wait, and names the public ones with how many more", () => {
    expect(idlePreviewWords({ days: 90, count: 0, more: false, named: [] })).toEqual({ count: "At 90 days, no channel would be archived on the next daily run.", names: null })
    expect(idlePreviewWords({ days: 30, count: 1, more: false, named: ["launch"] })).toEqual({
      count: "At 30 days, 1 channel would be archived on the next daily run.",
      names: "#launch.",
    })
    expect(idlePreviewWords({ days: 3650, count: 100, more: true, named: ["a", "b"] })).toEqual({
      count: "At 3,650 days, 100 channels would be archived on the next daily run, and more on the days after.",
      names: "#a, #b and 98 more.",
    })
  })
})
