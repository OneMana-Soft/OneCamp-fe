import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { pinTestClock, TEST_TODAY } from "@/lib/testing/testClock"

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
const toasts = vi.hoisted(() => [] as Array<{ title: string; description?: string; tone?: string; variant?: string }>)

vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: http }))
// The shared write toast (lib/http/writeFailure) and the card's own, both counted.
vi.mock("@/hooks/use-toast", () => {
  const toast = (t: (typeof toasts)[number]) => toasts.push(t)
  return { toast, useToast: () => ({ toast }) }
})

import { WebhookDeliveries } from "@/components/admin/WebhookDeliveries"
import { tellWriteFailure } from "@/lib/http/writeFailure"
import { toast } from "@/hooks/use-toast"
import { ErrorRow } from "@/components/ui/error-row"
import type { DeliveriesHttp, WebhookDelivery } from "@/components/admin/webhookDeliveries"

/** What the card hands the list: its client, its toast and its error row. */
const handed = { http: http as unknown as DeliveriesHttp, toast, ErrorRow }

const NOW = TEST_TODAY.getTime()
const row = (id: number, over: Partial<WebhookDelivery>): WebhookDelivery => ({
  id,
  webhook_id: "w2",
  event_id: `e${id}`,
  event_type: "task.created",
  state: "dead",
  attempts: 10,
  next_at: new Date(NOW).toISOString(),
  created_at: new Date(NOW - id * 60_000).toISOString(),
  ...over,
})
const waiting = row(1, { state: "pending", attempts: 2, next_at: new Date(NOW + 40_000).toISOString(), last_status: 502, last_error: "Bad gateway" })
const failedA = row(2, { event_type: "post.created", last_error: 'Post "https://crm.example.com/hook?token=t0ps3cret": timeout' })
const failedB = row(3, { event_type: "doc.updated" })

/** Answers the two lists by the state asked for. */
function lists(pending: WebhookDelivery[], dead: WebhookDelivery[]) {
  http.get.mockImplementation(async (url: string) => {
    const state = new URL(url, "https://api.example.com").searchParams.get("state")
    return { data: { data: { items: state === "pending" ? pending : dead } } }
  })
}

/** A refusal as axios rejects one: the server's status and words. */
const refusal = (status: number, msg: string) => Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status, data: { msg } } })

pinTestClock()

beforeEach(() => {
  toasts.length = 0
  http.get.mockReset()
  http.post.mockReset()
})
afterEach(cleanup)

describe("a webhook's waiting and failed deliveries", () => {
  it("lists what waits and what failed, each failed one with Send again, and hides a token in an error", async () => {
    lists([waiting], [failedA])
    const view = render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    const w = within(await screen.findByRole("list", { name: "Waiting" })).getByRole("listitem")
    const f = within(screen.getByRole("list", { name: "Failed" })).getByRole("listitem")
    expect(http.get).toHaveBeenCalledWith("/admin/webhooks/w2/deliveries?state=pending&limit=10")
    expect(http.get).toHaveBeenCalledWith("/admin/webhooks/w2/deliveries?state=dead&limit=10")
    expect(w.textContent).toContain("Retrying · try 2 of 10 failed · next in 40 s")
    expect(w.textContent).toContain("502 · Bad gateway")
    expect(within(w).queryByRole("button", { name: /again/ })).toBeNull()
    expect(f.textContent).toContain("Failed after 10 tries")
    expect(within(f).getByRole("button", { name: "Send the post.created delivery again" })).toBeTruthy()
    expect(document.body.textContent).not.toContain("t0ps3cret")
    // Its attributes too: a row's title holds the whole error, masked as its text is.
    expect(view.container.innerHTML).not.toContain("t0ps3cret")
    expect(f.querySelector("[data-delivery-error]")?.getAttribute("title")).toContain("token=••••••••")
  })

  it("says when nothing waits or failed", async () => {
    lists([], [])
    render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    expect(await screen.findByText("Nothing is waiting or failed.")).toBeTruthy()
  })

  // A failed read is a claim about the request, never "nothing failed".
  it("says when they couldn't be loaded, with Try again", async () => {
    http.get.mockRejectedValue(new Error("Network Error"))
    render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    expect(await screen.findByText("Couldn't load the waiting and failed deliveries")).toBeTruthy()
    expect(screen.queryByText("Nothing is waiting or failed.")).toBeNull()
    lists([], [failedA])
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByRole("button", { name: "Send the post.created delivery again" })).toBeTruthy()
  })

  // A resend that has arrived would arrive twice: a double tap sends one.
  it("sends a failed delivery again once, however fast it is pressed twice, then reads the lists again", async () => {
    lists([waiting], [failedA])
    let answer = () => {}
    http.post.mockImplementation(() => new Promise((resolve) => (answer = () => resolve({ data: { msg: "Sending it again." } }))))
    render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    const again = await screen.findByRole("button", { name: "Send the post.created delivery again" })
    // Both in one batch, as a double tap lands in a browser: the second comes
    // before the first's busy is drawn.
    act(() => {
      again.click()
      again.click()
    })
    expect(http.post).toHaveBeenCalledTimes(1)
    expect(http.post).toHaveBeenCalledWith("/admin/webhooks/w2/deliveries/2/replay")
    expect(again.getAttribute("aria-busy")).toBe("true")
    lists([row(2, { event_type: "post.created", state: "pending", attempts: 0 }), waiting], [])
    await act(async () => answer())
    await waitFor(() => expect(screen.queryByRole("button", { name: "Send the post.created delivery again" })).toBeNull())
    expect(toasts).toEqual([expect.objectContaining({ title: "Sending it again", tone: "success" })])
    expect(screen.getByRole("list", { name: "Waiting" }).textContent).toContain("Waiting to send")
  })

  // A member never reaches this card (the admin page's gate); an admin who
  // stopped being one meanwhile is refused by the server, and the row says
  // so in its words: nothing is said to have gone, and nothing moves.
  it("says the server's refusal on the row and changes nothing", async () => {
    lists([], [failedA, failedB])
    // As the request interceptor does: the shared toast, a task later, unless the card claims the failure first.
    http.post.mockImplementation(async () => {
      const e = refusal(403, "Only workspace admins can do that.")
      tellWriteFailure(e, { title: "Not allowed", description: "Only workspace admins can do that." })
      throw e
    })
    render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    fireEvent.click(await screen.findByRole("button", { name: "Send the post.created delivery again" }))
    const said = await screen.findByRole("alert")
    expect(said.textContent).toBe("Only workspace admins can do that.")
    expect(said.closest("li")?.textContent).toContain("post.created")
    // Said once: the row claimed it, so the shared toast stays quiet.
    await act(() => new Promise((r) => setTimeout(r, 20)))
    expect(toasts).toEqual([])
    expect(http.get).toHaveBeenCalledTimes(2)
    // Still there, and it can be pressed again.
    expect(screen.getByRole("button", { name: "Send the post.created delivery again" }).hasAttribute("disabled")).toBe(false)
    fireEvent.click(screen.getByRole("button", { name: "Send all failed again" }))
    await waitFor(() => expect(document.querySelector('[data-delivery-refused="all"]')?.textContent).toBe("Only workspace admins can do that."))
    await act(() => new Promise((r) => setTimeout(r, 20)))
    expect(toasts).toEqual([])
  })

  it("sends every failed one again in one go, once, and says how many", async () => {
    lists([], [failedA, failedB])
    let answer = () => {}
    http.post.mockImplementation(() => new Promise((resolve) => (answer = () => resolve({ data: { msg: "Sending them again.", data: { count: 2 } } }))))
    render(<WebhookDeliveries webhookId="w2" paused {...handed} />)
    const all = await screen.findByRole("button", { name: "Send all failed again" })
    act(() => {
      all.click()
      all.click()
    })
    expect(http.post).toHaveBeenCalledTimes(1)
    expect(http.post).toHaveBeenCalledWith("/admin/webhooks/w2/deliveries/replay-failed")
    lists([], [])
    await act(async () => answer())
    await screen.findByText("Nothing is waiting or failed.")
    expect(toasts).toEqual([expect.objectContaining({ title: "Sending 2 deliveries again", description: "They go when you resume the webhook." })])
  })

  it("offers Send all failed again only when more than one failed", async () => {
    lists([waiting], [failedA])
    render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    await screen.findByRole("list", { name: "Waiting" })
    expect(screen.queryByRole("button", { name: "Send all failed again" })).toBeNull()
  })

  it("says a waiting one waits for the resume while paused", async () => {
    lists([waiting], [])
    render(<WebhookDeliveries webhookId="w2" paused {...handed} />)
    expect((await screen.findByRole("list", { name: "Waiting" })).textContent).toContain("Waiting while paused · 2 tries failed")
  })

  // The card's error row, handed down: a More that can't be read says so in place, and its Try again reads that
  // list's next page again; nothing already listed goes.
  it("says a More that can't be read in place, and Try again reads that list's next page", async () => {
    let more = 0
    http.get.mockImplementation(async (url: string) => {
      const q = new URL(url, "https://api.example.com").searchParams
      if (q.get("cursor") === "c2") {
        more++
        if (more === 1) throw Object.assign(new Error("Request failed with status code 502"), { isAxiosError: true, response: { status: 502, data: { msg: "The server is busy." } } })
        return { data: { data: { items: [failedB] } } }
      }
      return { data: { data: q.get("state") === "dead" ? { items: [failedA], next_cursor: "c2" } : { items: [] } } }
    })
    const view = render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    await screen.findByRole("list", { name: "Failed" })
    fireEvent.click(screen.getByRole("button", { name: "More failed" }))
    await waitFor(() => expect(view.container.textContent).toContain("Couldn't load more failed deliveries"))
    expect(view.container.textContent).toContain("The server is busy.")
    expect(within(screen.getByRole("list", { name: "Failed" })).getAllByRole("listitem")).toHaveLength(1)
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Failed" })).getAllByRole("listitem")).toHaveLength(2))
    expect(http.get).toHaveBeenLastCalledWith("/admin/webhooks/w2/deliveries?state=dead&limit=10&cursor=c2")
    expect(view.container.textContent).not.toContain("Couldn't load more")
  })

  // A More that failed is said under its own group only, and a full read of
  // both lists (after a Send again) takes it away.
  it("says a failed More under its own group, and a read of both lists clears it", async () => {
    http.get.mockImplementation(async (url: string) => {
      const q = new URL(url, "https://api.example.com").searchParams
      if (q.get("cursor") === "c2") throw refusal(502, "The server is busy.")
      return { data: { data: q.get("state") === "dead" ? { items: [failedA], next_cursor: "c2" } : { items: [waiting] } } }
    })
    http.post.mockResolvedValue({ data: { msg: "Sending it again." } })
    const view = render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    await screen.findByRole("list", { name: "Failed" })
    fireEvent.click(screen.getByRole("button", { name: "More failed" }))
    await waitFor(() => expect(view.container.textContent).toContain("Couldn't load more failed deliveries"))
    const dead = view.container.querySelector('[data-delivery-group="dead"]')
    const pending = view.container.querySelector('[data-delivery-group="pending"]')
    expect(dead?.textContent).toContain("Couldn't load more failed deliveries")
    expect(pending?.textContent).not.toContain("Couldn't load more")
    fireEvent.click(screen.getByRole("button", { name: "Send the post.created delivery again" }))
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(view.container.textContent).not.toContain("Couldn't load more"))
    expect(http.get).toHaveBeenLastCalledWith("/admin/webhooks/w2/deliveries?state=dead&limit=10")
  })
})
