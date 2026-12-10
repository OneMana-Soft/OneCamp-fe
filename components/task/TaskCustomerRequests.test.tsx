import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SWRConfig } from "swr"
import type { ReactNode } from "react"

// A task's "Customer requests" part (linear-25), as a member reads it in the task's panel: each request with its
// customer, the quote and a way back to its source (a path in the app only, whatever was stored), Remove where the
// server says the reader may, revenue only where the server sent it; a guest draws nothing and asks for nothing. An
// add made from another entry point (the dialog: a comment in this panel, a message, Mail) shows here at once.

const h = vi.hoisted(() => ({ member: true, offline: false, get: vi.fn(), post: vi.fn(), toast: vi.fn() }))
vi.mock("@/hooks/useIsMember", () => ({ useIsMember: () => h.member, useMemberId: () => (h.member ? "me" : null) }))
vi.mock("@/hooks/use-toast", () => ({ toast: h.toast }))
// The app's ONE connectivity state (lib/connectivity isAppOffline), as OfflineNotice says it: the part's and useFetch's.
vi.mock("@/lib/connectivity", async (actual) => ({
  ...(await actual<typeof import("@/lib/connectivity")>()),
  isAppOffline: () => h.offline,
  subscribeConnectivity: () => () => {},
}))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: { get: (...a: unknown[]) => h.get(...a), post: (...a: unknown[]) => h.post(...a) },
}))
vi.mock("@/components/entityLink/EntityLinkSearch", () => ({ EntityLinkSearch: () => null }))
vi.mock("@/components/customers/CustomerPick", async (actual) => ({
  ...(await actual<typeof import("@/components/customers/CustomerPick")>()),
  CustomerPick: ({ value, onChange }: { value: { name: string } | null; onChange: (c: unknown) => void }) => (
    <button type="button" onClick={() => onChange({ id: "acme", name: "Acme" })}>
      {value ? value.name : "Pick Acme"}
    </button>
  ),
}))

import TaskCustomerRequests, { inAppLink } from "@/components/task/TaskCustomerRequests"
import AddRequestDialog from "@/components/customers/AddRequestDialog"
import type { CustomerRequest, TaskRequests } from "@/lib/customers/requests"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

const TASK = "00000000-0000-4000-8000-0000000000b1"
const PATH = `/task/${TASK}/requests`

const request = (over: Partial<CustomerRequest> = {}): CustomerRequest => ({
  id: "q1",
  customer: { id: "acme", name: "Acme", domain: "acme.com", tier: "Enterprise" },
  quote: "We need SSO before we roll out.",
  source_kind: "message",
  source_link: "/app/channel/c1?post=p1",
  added_by: "Maya Chen",
  added_at: "2026-12-07T10:00:00Z",
  can_remove: false,
  ...over,
})
const answer = (requests: CustomerRequest[], revenue?: number): TaskRequests => ({
  requests,
  demand: { customers: new Set(requests.map((r) => r.customer.id)).size, requests: requests.length, ...(revenue === undefined ? {} : { revenue }) },
})

/** Each render its own SWR cache, so one test's answer never stands for the next. */
const fresh = ({ children }: { children: ReactNode }) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false, revalidateOnFocus: false }}>{children}</SWRConfig>
)
const reads = () => h.get.mock.calls.filter(([url]) => url === PATH).length

beforeEach(() => {
  h.member = true
  h.offline = false
  h.get.mockReset()
  h.post.mockReset()
  h.toast.mockReset()
})
afterEach(cleanup)

describe("a task's customer requests", () => {
  it("draws each request: its customer, their domain and tier, the quote, who added it and its way back", async () => {
    h.get.mockResolvedValue({ data: answer([request(), request({ id: "q2", customer: { id: "globex", name: "Globex" }, quote: "Audit logs, please.", source_kind: "comment", source_link: "/app/task/t1" })]) })
    render(<TaskCustomerRequests taskUUID={TASK} canAdd={false} />, { wrapper: fresh })
    expect(await screen.findByText("We need SSO before we roll out.")).toBeTruthy()
    expect(screen.getByText("Audit logs, please.")).toBeTruthy()
    for (const text of ["Acme", "acme.com", "Enterprise", "Globex"]) expect(screen.getByText(text)).toBeTruthy()
    expect(screen.getAllByText(/^Added by Maya Chen/)).toHaveLength(2)
    expect(screen.getByRole("link", { name: "from a message" }).getAttribute("href")).toBe("/app/channel/c1?post=p1")
    expect(screen.getByRole("link", { name: "from a comment" }).getAttribute("href")).toBe("/app/task/t1")
    expect(document.querySelector("[data-demand]")?.textContent).toBe("2 customers")
  })

  it("draws a way back only to a path in the app, whatever was stored", async () => {
    const stored = ["/\t/evil.example/x", "https://evil.example/x", "//evil.example/x", "/settings", "/app/x\\y", "/app/a\u007fb"]
    h.get.mockResolvedValue({ data: answer(stored.map((source_link, i) => request({ id: `q${i}`, source_link }))) })
    render(<TaskCustomerRequests taskUUID={TASK} canAdd={false} />, { wrapper: fresh })
    await waitFor(() => expect(document.querySelectorAll("[data-request]")).toHaveLength(stored.length))
    expect(screen.queryAllByRole("link")).toHaveLength(0)
    for (const link of stored) expect(inAppLink(link)).toBe(false)
    expect(inAppLink("/app/mail?thread=18c2")).toBe(true)
    expect(inAppLink(undefined)).toBe(false)
  })

  it("offers Remove only where the server says the reader may, and draws the server's answer after it", async () => {
    h.get.mockResolvedValue({ data: answer([request({ id: "mine", can_remove: true }), request({ id: "theirs", customer: { id: "globex", name: "Globex" } })]) })
    h.post.mockResolvedValue({ data: answer([request({ id: "theirs", customer: { id: "globex", name: "Globex" } })]) })
    render(<TaskCustomerRequests taskUUID={TASK} canAdd={false} />, { wrapper: fresh })
    const remove = await screen.findByRole("button", { name: "Take off Acme's request" })
    expect(screen.queryByRole("button", { name: "Take off Globex's request" })).toBeNull()
    await act(async () => fireEvent.click(remove))
    expect(h.post).toHaveBeenCalledWith(`${PATH}/delete`, { id: "mine" }, expect.anything())
    await waitFor(() => expect(document.querySelectorAll("[data-request]")).toHaveLength(1))
    expect(screen.queryByText("Acme")).toBeNull()
  })

  it("says revenue only when the server sent it", async () => {
    h.get.mockResolvedValue({ data: answer([request()]) })
    render(<TaskCustomerRequests taskUUID={TASK} canAdd={false} />, { wrapper: fresh })
    await screen.findByText("We need SSO before we roll out.")
    expect(document.querySelector("[data-demand]")?.textContent).toBe("1 customer")
    cleanup()
    h.get.mockResolvedValue({ data: answer([request()], 48_000) })
    render(<TaskCustomerRequests taskUUID={TASK} canAdd={false} />, { wrapper: fresh })
    await waitFor(() => expect(document.querySelector("[data-demand]")?.textContent).toBe("1 customer · 48k revenue"))
    // No currency sign: the answer doesn't say which currency the Revenue column is in.
    expect(document.body.textContent).not.toMatch(/[$€£₹]/)
  })

  it("draws nothing for a guest, and asks for nothing", async () => {
    h.member = false
    h.get.mockResolvedValue({ data: answer([request()]) })
    const { container } = render(<TaskCustomerRequests taskUUID={TASK} canAdd />, { wrapper: fresh })
    await new Promise((r) => setTimeout(r, 20))
    expect(container.innerHTML).toBe("")
    expect(h.get).not.toHaveBeenCalled()
  })

  it("shows an add made in the dialog at once, and the Undo after it, without reading again", async () => {
    h.get.mockResolvedValue({ data: answer([]) })
    const added = answer([request({ id: "q7", source_kind: "comment", source_link: "/app/task/" + TASK, can_remove: true })], 48_000)
    h.post.mockImplementation(async (url: string) => ({ data: url === "/customers/requests" ? { ...added, added: "q7" } : answer([]) }))
    render(
      <>
        <TaskCustomerRequests taskUUID={TASK} canAdd />
        <AddRequestDialog data={{ quote: "We need SSO before we roll out.", task: { uuid: TASK, name: "Single sign-on" } }} onClose={() => {}} />
      </>,
      { wrapper: fresh },
    )
    // The dialog is modal, so the part behind it is read by its marks, not its roles.
    await waitFor(() => expect(document.querySelector("[data-task-requests] [data-add-request], [data-task-requests] button")).toBeTruthy())
    expect(document.querySelectorAll("[data-request]")).toHaveLength(0)
    const before = reads()
    fireEvent.click(screen.getByRole("button", { name: "Pick Acme" }))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add request" })))
    await waitFor(() => expect(document.querySelectorAll("[data-task-requests] [data-request]")).toHaveLength(1))
    expect(document.querySelector("[data-task-requests] [data-demand]")?.textContent).toBe("1 customer · 48k revenue")
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Undo" })))
    await waitFor(() => expect(document.querySelectorAll("[data-task-requests] [data-request]")).toHaveLength(0))
    expect(reads()).toBe(before)
  })

  // The wZ40t cut's offlineTasks reds (8 Dec): offline, the part said "Couldn't load" where the panel's other parts wait
  // quietly. With nothing kept for it, it waits in the panel's offline words (ui/part-retry PartLater), as Linked tasks do;
  // Try again is for a read that failed online.
  const FAILURE = /Couldn't|Try again|Not found|still waiting to be sent/
  const failed = (status: number, msg = "Request failed") =>
    Object.assign(new Error(msg), { isAxiosError: true, response: { status, data: { msg } } })

  it("offline, a read with no answer draws no failure: the panel's offline words, no Try again, no spinner", async () => {
    h.offline = true
    h.get.mockRejectedValue(failed(500))
    const { container } = render(<TaskCustomerRequests taskUUID={TASK} canAdd />, { wrapper: fresh })
    await waitFor(() => expect(h.get).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 20))
    expect(container.querySelector("[data-task-requests] [data-part-later]")?.textContent).toBe("Customer requests show when you're back online")
    expect(container.textContent).not.toMatch(FAILURE)
    expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull()
    expect(screen.queryByLabelText("Loading")).toBeNull()
    // Nothing to add a request to until it's read.
    expect(screen.queryByRole("button", { name: /Add a request/ })).toBeNull()
  })

  it("a task made on this device, which the server hasn't got: the device's \"still waiting\" is said as the offline words", async () => {
    const made = "offline-7c1e2d3f-0a4b-4c5d-8e6f-7a8b9c0d1e2f"
    h.get.mockRejectedValue(failed(404, "What you made offline is still waiting to be sent. Try this again once it's sent."))
    const { container } = render(<TaskCustomerRequests taskUUID={made} canAdd />, { wrapper: fresh })
    await waitFor(() => expect(container.querySelector("[data-part-later]")?.textContent).toBe("Customer requests show when you're back online"))
    expect(container.textContent).not.toMatch(FAILURE)
  })

  it("online, a read the server answered with an error says so, with Try again", async () => {
    h.get.mockRejectedValue(failed(500))
    render(<TaskCustomerRequests taskUUID={TASK} canAdd />, { wrapper: fresh })
    expect(await screen.findByRole("button", { name: /Couldn't load the customer requests\. Try again/ })).toBeTruthy()
    expect(document.querySelector("[data-part-later]")).toBeNull()
  })

  it("an answer that isn't the server's shape draws no requests and breaks nothing around it", async () => {
    h.get.mockResolvedValue({ data: { msg: "ok", data: null } })
    const { container } = render(<TaskCustomerRequests taskUUID={TASK} canAdd />, { wrapper: fresh })
    await waitFor(() => expect(h.get).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.getByRole("heading", { name: "Customer requests" })).toBeTruthy()
    expect(container.querySelector("[data-request]")).toBeNull()
    expect(container.querySelector("[data-demand]")).toBeNull()
    expect(container.textContent).not.toMatch(FAILURE)
  })

  it("offline, the requests the device has still show, with no offline words", async () => {
    h.get.mockResolvedValue({ data: answer([request()]) })
    const { container, rerender } = render(<TaskCustomerRequests taskUUID={TASK} canAdd={false} />, { wrapper: fresh })
    expect(await screen.findByText("We need SSO before we roll out.")).toBeTruthy()
    h.offline = true
    rerender(<TaskCustomerRequests taskUUID={TASK} canAdd={false} />)
    expect(screen.getByText("We need SSO before we roll out.")).toBeTruthy()
    expect(container.querySelector("[data-part-later]")).toBeNull()
  })
})
