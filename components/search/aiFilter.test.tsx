import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

// Filter with AI (jira-13, linear-31): the words go to the server, and only a
// text it built as the reader is written into the field; nothing is searched
// here, and words it couldn't read stay as typed.

const post = vi.fn()
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { post: (...a: unknown[]) => post(...a) } }))
const toast = vi.fn()
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => toast(...a) }))

const { AIFilter, AI_FILTER_PATH } = await import("@/components/search/aiFilter")

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function press(text: { now: string }, onText = vi.fn()) {
  render(<AIFilter runs textNow={() => text.now} onText={onText} />)
  fireEvent.click(screen.getByRole("button", { name: "Filter with AI" }))
  return onText
}

describe("Filter with AI", () => {
  it("writes the server's text into the field", async () => {
    post.mockResolvedValue({ data: { data: { text: "status:done assignee:@me", used: true } } })
    const onText = press({ now: " my done tasks " })
    await waitFor(() => expect(onText).toHaveBeenCalledWith("status:done assignee:@me"))
    expect(post).toHaveBeenCalledWith(AI_FILTER_PATH, { words: "my done tasks" }, { suppressErrorToast: true })
    expect(toast).not.toHaveBeenCalled()
  })

  it("leaves the words as typed when no filter came of them", async () => {
    post.mockResolvedValue({ data: { data: { text: "my done tasks", used: false } } })
    const onText = press({ now: "my done tasks" })
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: "No filters in those words", description: "They're searched as you typed them." }))
    expect(onText).not.toHaveBeenCalled()
  })

  it("keeps what was typed while it was asked", async () => {
    let answer: (v: unknown) => void = () => {}
    post.mockReturnValue(new Promise((r) => (answer = r)))
    const text = { now: "my done tasks" }
    const onText = press(text)
    text.now = "my done tasks this week"
    answer({ data: { data: { text: "status:done assignee:@me", used: true } } })
    await waitFor(() => expect(screen.getByRole("button", { name: "Filter with AI" }).getAttribute("aria-busy")).not.toBe("true"))
    expect(onText).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
  })

  it("says the server's refusal", async () => {
    post.mockRejectedValue({ response: { status: 429, data: { msg: "You've asked AI a lot in the last minute. Try again in a moment." } } })
    press({ now: "my done tasks" })
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ variant: "destructive", title: "You've asked AI a lot in the last minute. Try again in a moment." }))
  })

  it("is not there until the field holds words", () => {
    render(<AIFilter runs={false} textNow={() => ""} onText={vi.fn()} />)
    expect(screen.queryByRole("button", { name: "Filter with AI" })).toBeNull()
  })
})
