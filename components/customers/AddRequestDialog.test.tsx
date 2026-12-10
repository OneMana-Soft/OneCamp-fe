import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

// "Add as a request" (linear-25): one dialog for every entry point. It keeps the quote (trimmed, and the person may
// change it), finds the task by the workspace search unless the entry point knows it, picks the customer, sends the
// source as it came, and then says where it went, with Undo taking off exactly the request the add made.

const h = vi.hoisted(() => ({ addRequest: vi.fn(), removeRequest: vi.fn(), toast: vi.fn() }))
vi.mock("@/lib/customers/requests", async (actual) => ({
  ...(await actual<typeof import("@/lib/customers/requests")>()),
  addRequest: h.addRequest,
  removeRequest: h.removeRequest,
}))
vi.mock("@/hooks/use-toast", () => ({ toast: h.toast }))
vi.mock("@/components/entityLink/EntityLinkSearch", () => ({
  EntityLinkSearch: ({ kinds, onPick }: { kinds: readonly string[]; onPick: (kind: string, id: string, title: string) => void }) => (
    <button type="button" data-kinds={kinds.join(",")} onClick={() => onPick("task", "t9", "Single sign-on")}>
      Find a task
    </button>
  ),
}))
vi.mock("@/components/customers/CustomerPick", async (actual) => ({
  ...(await actual<typeof import("@/components/customers/CustomerPick")>()),
  CustomerPick: ({ value, onChange }: { value: { name: string } | null; onChange: (c: unknown) => void }) => (
    <button type="button" onClick={() => onChange({ id: "r1", name: "Acme" })}>
      {value ? value.name : "Pick Acme"}
    </button>
  ),
}))

import AddRequestDialog from "@/components/customers/AddRequestDialog"
import { pinTestClock } from "@/lib/testing/testClock"

afterEach(() => {
  cleanup()
  h.addRequest.mockReset()
  h.removeRequest.mockReset()
  h.toast.mockReset()
})

const SOURCE = { kind: "message" as const, id: "p1", link: "/app/channel/c1?post=p1" }
const ANSWER = {
  added: "q7",
  demand: { customers: 1, requests: 1 },
  requests: [{ id: "q7", customer: { id: "r1", name: "Acme Corp" }, quote: "We need SSO", added_at: "2026-12-07T10:00:00Z", can_remove: true }],
}
const addButton = () => screen.getByRole("button", { name: "Add request" }) as HTMLButtonElement

pinTestClock()

describe("the Add as a request dialog", () => {
  it("adds nothing until it has a task, a customer and words, then sends the source as it came", async () => {
    h.addRequest.mockResolvedValue(ANSWER)
    render(<AddRequestDialog data={{ quote: "  We need SSO \n", source: SOURCE }} onClose={() => {}} />)
    // It says where the words came from.
    expect(screen.getByText("What a customer asked, from a message, kept on the task it's for.")).toBeTruthy()
    expect((screen.getByLabelText("What they asked") as HTMLTextAreaElement).value).toBe("We need SSO")
    expect(addButton().disabled).toBe(true)
    // The task comes from the workspace search, tasks only.
    const find = await screen.findByRole("button", { name: "Find a task" })
    expect(find.getAttribute("data-kinds")).toBe("task")
    fireEvent.click(find)
    expect(screen.getByText("Single sign-on")).toBeTruthy()
    expect(addButton().disabled).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "Pick Acme" }))
    expect(addButton().disabled).toBe(false)
    // Words cleared are no request.
    fireEvent.change(screen.getByLabelText("What they asked"), { target: { value: "   " } })
    expect(addButton().disabled).toBe(true)
    fireEvent.change(screen.getByLabelText("What they asked"), { target: { value: "SSO by March" } })
    await act(async () => fireEvent.click(addButton()))
    expect(h.addRequest).toHaveBeenCalledWith({ taskUUID: "t9", quote: "SSO by March", source: SOURCE, customerID: "r1" })
    // Where it went: the customer as the server names it, and the way to the task.
    expect(screen.getByText("Acme Corp")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Single sign-on" }).getAttribute("href")).toBe("/app/task/t9")
  })

  it("quotes a message's text and makes its source of what the menu knew (a comment before its message)", async () => {
    h.addRequest.mockResolvedValue(ANSWER)
    const message = { commentUUID: "c1", postUUID: "p1", link: "/app/task/t1" }
    render(<AddRequestDialog data={{ html: "<p>We need <b>SSO</b></p>", message, task: { uuid: "t9", name: "Single sign-on" } }} onClose={() => {}} />)
    expect(screen.getByText("What a customer asked, from a comment, kept on the task it's for.")).toBeTruthy()
    expect((screen.getByLabelText("What they asked") as HTMLTextAreaElement).value).toBe("We need SSO")
    fireEvent.click(await screen.findByRole("button", { name: "Pick Acme" }))
    await act(async () => fireEvent.click(addButton()))
    expect(h.addRequest).toHaveBeenCalledWith({ taskUUID: "t9", quote: "We need SSO", source: { kind: "comment", id: "c1", link: "/app/task/t1" }, customerID: "r1" })
  })

  it("starts on the task its entry point knows, and lets another be picked", async () => {
    render(<AddRequestDialog data={{ quote: "Export to CSV", task: { uuid: "t1", name: "Exports" } }} onClose={() => {}} />)
    expect(screen.getByText("What a customer asked, kept on the task it's for.")).toBeTruthy()
    expect(screen.getByText("Exports")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Find a task" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Pick another task" }))
    expect(await screen.findByRole("button", { name: "Find a task" })).toBeTruthy()
  })

  it("Undo takes off the request the add made, and closes", async () => {
    h.addRequest.mockResolvedValue(ANSWER)
    h.removeRequest.mockResolvedValue({ requests: [], demand: { customers: 0, requests: 0 } })
    const onClose = vi.fn()
    render(<AddRequestDialog data={{ quote: "We need SSO", task: { uuid: "t1", name: "Exports" } }} onClose={onClose} />)
    fireEvent.click(screen.getByRole("button", { name: "Pick Acme" }))
    await act(async () => fireEvent.click(addButton()))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Undo" })))
    expect(h.removeRequest).toHaveBeenCalledWith("t1", "q7")
    expect(h.toast).toHaveBeenCalledWith({ title: "Request taken off" })
    expect(onClose).toHaveBeenCalled()
  })

  it("keeps the dialog and says why when the add is refused", async () => {
    h.addRequest.mockRejectedValue({ isAxiosError: true, response: { status: 403, data: { msg: "Only members add customer requests." } } })
    render(<AddRequestDialog data={{ quote: "We need SSO", task: { uuid: "t1", name: "Exports" } }} onClose={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: "Pick Acme" }))
    await act(async () => fireEvent.click(addButton()))
    expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Couldn't add that request", variant: "destructive" }))
    expect(addButton().disabled).toBe(false)
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull()
  })

  it("offers no Undo when the server named no request", async () => {
    h.addRequest.mockResolvedValue({ ...ANSWER, added: undefined })
    render(<AddRequestDialog data={{ quote: "We need SSO", task: { uuid: "t1", name: "Exports" } }} onClose={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: "Pick Acme" }))
    await act(async () => fireEvent.click(addButton()))
    expect((screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(true)
    // Without the request it made, the customer is the one picked.
    expect(screen.getByText("Acme")).toBeTruthy()
  })
})
