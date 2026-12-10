import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { pinTestClock, TEST_TODAY } from "@/lib/testing/testClock"

// Admin › Webhooks: Pause deliveries and Resume deliveries in a webhook's ⋯,
// and a try's request and answer with what looks like a credential hidden.

const fetchState = vi.hoisted(() => ({ value: { data: undefined as unknown, isLoading: false, isError: undefined as unknown, mutate: vi.fn() } }))
const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }))
const toasts = vi.hoisted(() => [] as Array<{ title: string; description?: string }>)

vi.mock("@/hooks/useFetch", () => ({ useFetch: () => fetchState.value }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => vi.fn() }))
vi.mock("react-redux", () => ({ useDispatch: () => vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: (t: (typeof toasts)[number]) => toasts.push(t) }) }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: http }))

import WebhooksCard from "@/components/admin/WebhooksCard"
import { MASK } from "@/components/admin/webhookSecrets"

const SECRET = "whsec_live_9f8e7d6c5b"
const hook = {
  id: "w1",
  name: "CRM sync",
  type: "outgoing" as const,
  secret: SECRET,
  target_url: "https://crm.example.com/hook",
  events: '["task.created"]',
  is_active: true,
  created_by: "u1",
  bot_name: "CRM",
  failure_count: 0,
  created_at: "2026-10-01T00:00:00Z",
  updated_at: "2026-10-01T00:00:00Z",
}

const log = {
  id: "l1",
  webhook_id: "w1",
  event_type: "task.created",
  request_body: JSON.stringify({ event: "task.created", data: { title: "Ship it", api_token: "tok-abc123" } }),
  response_status: 401,
  response_body: `Authorization: Bearer rcv-xyz789\nunknown signature ${SECRET}`,
  success: false,
  duration_ms: 120,
  error_message: 'Post "https://crm.example.com/hook?token=q1w2e3r4": 401',
  created_at: "2026-10-14T09:00:00Z",
}

/** The deliveries' reads: the log answers one try, the lists nothing. */
function reads() {
  http.get.mockImplementation(async (url: string) => (url.includes("/logs") ? { data: { logs: [log] } } : { data: { data: { items: [] } } }))
}

const openMenu = () => fireEvent.keyDown(screen.getByRole("button", { name: "More for CRM sync" }), { key: "Enter" })

pinTestClock()

beforeEach(() => {
  toasts.length = 0
  for (const f of Object.values(http)) f.mockReset()
  fetchState.value = { data: { webhooks: [hook] }, isLoading: false, isError: undefined, mutate: vi.fn().mockResolvedValue(undefined) }
})
afterEach(cleanup)

describe("pausing a webhook's deliveries", () => {
  it("pauses from its ⋯, says the server's words, and reads the list again", async () => {
    http.post.mockResolvedValue({ data: { msg: "Paused. What it would send waits until you resume it." } })
    render(<WebhooksCard />)
    openMenu()
    expect(screen.queryByRole("menuitem", { name: "Resume deliveries" })).toBeNull()
    fireEvent.click(screen.getByRole("menuitem", { name: "Pause deliveries" }))
    await waitFor(() => expect(http.post).toHaveBeenCalledWith("/admin/webhooks/w1/pause"))
    expect(http.post).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(fetchState.value.mutate).toHaveBeenCalled())
    expect(toasts).toEqual([expect.objectContaining({ title: "CRM sync paused", description: "Paused. What it would send waits until you resume it." })])
  })

  it("offers Resume deliveries on a paused one, and resumes it", async () => {
    fetchState.value.data = { webhooks: [{ ...hook, paused_at: "2026-10-14T08:00:00Z", paused_reason: "admin" }] }
    http.post.mockResolvedValue({ data: { msg: "Resumed. What was waiting is on its way." } })
    render(<WebhooksCard />)
    openMenu()
    expect(screen.queryByRole("menuitem", { name: "Pause deliveries" })).toBeNull()
    fireEvent.click(screen.getByRole("menuitem", { name: "Resume deliveries" }))
    await waitFor(() => expect(http.post).toHaveBeenCalledWith("/admin/webhooks/w1/resume"))
    await waitFor(() => expect(toasts).toEqual([expect.objectContaining({ title: "CRM sync resumed" })]))
  })

  // The server refuses anyone but an admin; its words come in the shared
  // write toast (the interceptor), and the card claims no pause.
  it("claims nothing when the server refuses", async () => {
    http.post.mockRejectedValue(Object.assign(new Error("Request failed with status code 403"), { response: { status: 403, data: { msg: "Only workspace admins can do that." } } }))
    render(<WebhooksCard />)
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Pause deliveries" }))
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1))
    await Promise.resolve()
    expect(toasts).toEqual([])
    expect(fetchState.value.mutate).not.toHaveBeenCalled()
  })

  it("offers neither on an incoming webhook", () => {
    fetchState.value.data = { webhooks: [{ ...hook, type: "incoming" as const }] }
    render(<WebhooksCard />)
    openMenu()
    expect(screen.queryByRole("menuitem", { name: /deliveries/ })).toBeNull()
  })
})

describe("a try's request and answer", () => {
  it("hides what looks like a credential, the signing secret too, and copies what it shows", async () => {
    reads()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    render(<WebhooksCard />)
    fireEvent.click(screen.getByRole("button", { name: "Show recent deliveries" }))
    fireEvent.click(await screen.findByRole("button", { name: /task\.created.*401/ }))
    const sheet = await screen.findByRole("dialog")
    expect(sheet.textContent).not.toContain("q1w2e3r4")
    fireEvent.mouseDown(within(sheet).getByRole("tab", { name: "Request" }))
    fireEvent.click(within(sheet).getByRole("tab", { name: "Request" }))
    expect(await within(sheet).findByText("Request body · 1 secret hidden")).toBeTruthy()
    const request = within(sheet).getByText(/"title": "Ship it"/)
    expect(request.textContent).toContain(`"api_token": "${MASK}"`)
    fireEvent.click(within(sheet).getByRole("button", { name: "Copy" }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText.mock.calls[0][0]).not.toContain("tok-abc123")
    fireEvent.mouseDown(within(sheet).getByRole("tab", { name: "Response" }))
    fireEvent.click(within(sheet).getByRole("tab", { name: "Response" }))
    expect(await within(sheet).findByText("Response body · 2 secrets hidden")).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/rcv-xyz789|tok-abc123|q1w2e3r4/)
    expect(document.body.textContent).not.toContain(SECRET)
    // The answer's Copy copies what it shows too.
    fireEvent.click(within(sheet).getByRole("button", { name: "Copy" }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2))
    expect(writeText.mock.calls[1][0]).toContain(MASK)
    expect(writeText.mock.calls[1][0]).not.toMatch(/rcv-xyz789|whsec_live/)
  })

  // An address that couldn't be reached is said with its query, and a far end
  // may sign its URL with the webhook's own secret: every error line hides it,
  // Recent deliveries' and the waiting and failed list's, attributes included.
  it("hides the signing secret in every error line, the card's and the list's", async () => {
    const unreachable = `Couldn't reach it: Post "https://crm.example.com/hook?sig=${SECRET}": dial tcp: refused`
    http.get.mockImplementation(async (url: string) =>
      url.includes("/logs")
        ? { data: { logs: [{ ...log, error_message: unreachable }] } }
        : { data: { data: { items: url.includes("state=dead") ? [{ id: 4, webhook_id: "w1", event_id: "e4", event_type: "task.created", state: "dead", attempts: 10, next_at: "2026-10-14T09:00:00Z", last_error: unreachable, created_at: "2026-10-14T09:00:00Z" }] : [] } } },
    )
    render(<WebhooksCard />)
    fireEvent.click(screen.getByRole("button", { name: "Show recent deliveries" }))
    await screen.findByRole("button", { name: "Send the task.created delivery again" })
    await waitFor(() => expect(document.body.textContent).toContain("dial tcp: refused"))
    expect(document.body.innerHTML).not.toContain(SECRET)
  })
})

describe("the waiting and failed list and its webhook's pause", () => {
  // The card tells the list its webhook is paused: its waiting rows wait for
  // the resume, and the list reads them again on Pause and on Resume.
  it("says a waiting delivery waits while paused, and reads the list again on Pause and Resume", async () => {
    const pending = {
      id: 9, webhook_id: "w1", event_id: "e9", event_type: "task.created", state: "pending", attempts: 2,
      next_at: new Date(TEST_TODAY.getTime() + 3 * 3600_000).toISOString(), created_at: "2026-10-14T09:00:00Z",
    }
    http.get.mockImplementation(async (url: string) =>
      url.includes("/logs") ? { data: { logs: [] } } : { data: { data: { items: url.includes("state=pending") ? [pending] : [] } } },
    )
    const listReads = () => http.get.mock.calls.filter(([u]) => String(u).includes("/deliveries")).length
    http.post.mockResolvedValue({ data: { msg: "Done." } })
    // The card's read again answers the webhook as the server now has it.
    let pausedAt: string | undefined = "2026-10-15T11:00:00Z"
    fetchState.value.mutate = vi.fn(async () => {
      fetchState.value = { ...fetchState.value, data: { webhooks: [{ ...hook, paused_at: pausedAt, paused_reason: pausedAt && "admin" }] } }
    })
    render(<WebhooksCard />)
    fireEvent.click(screen.getByRole("button", { name: "Show recent deliveries" }))
    const says = (words: string) => waitFor(() => expect(document.querySelector("[data-webhook-deliveries]")?.textContent).toContain(words))
    await says("Retrying · try 2 of 10 failed · next in 3 h")
    const beforePause = listReads()
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Pause deliveries" }))
    await says("Waiting while paused · 2 tries failed")
    expect(listReads()).toBeGreaterThan(beforePause)
    const beforeResume = listReads()
    pausedAt = undefined
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Resume deliveries" }))
    await says("Retrying · try 2 of 10 failed · next in 3 h")
    await waitFor(() => expect(listReads()).toBeGreaterThan(beforeResume))
  })
})
