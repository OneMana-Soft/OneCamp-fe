import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import { pinTestClock, TEST_TODAY } from "@/lib/testing/testClock"

// Send again goes once however it is pressed, a page is listed once, the list
// reads again when its webhook is paused or resumed, and its clock counts
// (CODE-REVIEWER-904's P1-P4, B1 and DESIGN-REVIEWER-11's 2, 3 and 5). Test
// strings only.

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
const toasts = vi.hoisted(() => [] as Array<{ title: string }>)
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: http }))
vi.mock("@/hooks/use-toast", () => {
  const toast = (t: { title: string }) => toasts.push(t)
  return { toast, useToast: () => ({ toast }) }
})

import { WebhookDeliveries } from "@/components/admin/WebhookDeliveries"
import { toast } from "@/hooks/use-toast"
import { ErrorRow } from "@/components/ui/error-row"
import type { DeliveriesHttp, WebhookDelivery } from "@/components/admin/webhookDeliveries"

const handed = { http: http as unknown as DeliveriesHttp, toast, ErrorRow }
const NOW = TEST_TODAY.getTime()
const row = (id: number, over: Partial<WebhookDelivery> = {}): WebhookDelivery => ({
  id,
  webhook_id: "w2",
  event_id: `e${id}`,
  event_type: `ev${id}.created`,
  state: "dead",
  attempts: 10,
  next_at: new Date(NOW).toISOString(),
  created_at: new Date(NOW - id * 60_000).toISOString(),
  ...over,
})
const query = (url: string) => new URL(url, "https://api.example.com").searchParams
const againButtons = () => screen.queryAllByRole("button", { name: /^Send the .* delivery again$/ })
const page = (items: WebhookDelivery[], next_cursor?: string) => ({ data: { data: { items, next_cursor } } })
/** Answers the first read of each list; a page after it as more() says. */
function serve(pending: WebhookDelivery[], dead: WebhookDelivery[], more?: (state: string) => Promise<unknown>) {
  http.get.mockImplementation((url: string) => {
    const q = query(url)
    if (q.get("cursor") && more) return more(q.get("state") ?? "")
    return Promise.resolve(q.get("state") === "dead" ? page(dead, more ? "c-dead" : undefined) : page(pending, more ? "c-pending" : undefined))
  })
}
const refusal = (status: number, msg: string) => Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status, data: { msg } } })

pinTestClock()
beforeEach(() => {
  toasts.length = 0
  http.get.mockReset()
  http.post.mockReset()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("a webhook's waiting and failed deliveries, sent again once", () => {
  // P1: both presses read the same cursor.
  it("reads a More pressed twice once, busy while it reads, and lists its page once", async () => {
    const answers: Array<() => void> = []
    serve([], [row(2), row(3)], () => new Promise((resolve) => answers.push(() => resolve(page([row(4), row(5)])))))
    render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    const more = await screen.findByRole("button", { name: "More failed" })
    // Both in one batch, before its busy is drawn (which blocks a later press on its own).
    act(() => {
      more.click()
      more.click()
    })
    expect(http.get.mock.calls.filter(([u]) => query(u).get("cursor"))).toHaveLength(1)
    expect(more.getAttribute("aria-busy")).toBe("true")
    await act(async () => answers.forEach((a) => a()))
    await waitFor(() => expect(againButtons()).toHaveLength(4))
    expect(screen.queryByRole("button", { name: "More failed" })).toBeNull()
  })

  // P2: the server took it; until a read shows where it is, it isn't offered again.
  it("offers no Send again for one that went, until a read lands, and says a read that failed over the rows", async () => {
    let reads = 0
    http.get.mockImplementation((url: string) => {
      reads++
      if (reads > 2) return Promise.reject(Object.assign(new Error("Network Error"), { isAxiosError: true }))
      return Promise.resolve(page(query(url).get("state") === "dead" ? [row(2), row(3)] : []))
    })
    http.post.mockResolvedValue({ data: { msg: "Sending it again." } })
    const view = render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    const again = await screen.findByRole("button", { name: "Send the ev2.created delivery again" })
    await act(async () => again.click())
    await waitFor(() => expect(view.container.textContent).toContain("Couldn't load the waiting and failed deliveries again"))
    expect(screen.queryByRole("button", { name: "Send the ev2.created delivery again" })).toBeNull()
    expect(within(screen.getByRole("list", { name: "Failed" })).getAllByRole("listitem")[0].textContent).toContain("Sent again")
    expect(screen.getByRole("button", { name: "Send the ev3.created delivery again" })).toBeTruthy()
    expect(http.post).toHaveBeenCalledTimes(1)
    // Try again reads the lists; the server says where it went.
    http.get.mockImplementation((url: string) => Promise.resolve(page(query(url).get("state") === "dead" ? [row(3)] : [row(2, { state: "pending", attempts: 0 })])))
    await act(async () => screen.getByRole("button", { name: "Try again" }).click())
    await waitFor(() => expect(screen.getByRole("list", { name: "Waiting" }).textContent).toContain("Waiting to send"))
    expect(view.container.textContent).not.toContain("Couldn't load")
  })

  // P3: and the other way round.
  it("holds every row's Send again while Send all failed again is on its way, and Send all while a row's is", async () => {
    serve([], [row(2), row(3)])
    let answer = () => {}
    http.post.mockImplementation(() => new Promise((resolve) => (answer = () => resolve({ data: { data: { count: 2 } } }))))
    render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    const all = await screen.findByRole("button", { name: "Send all failed again" })
    // In one batch, before Send all's busy is drawn; then the rows' are drawn held too.
    act(() => {
      all.click()
      screen.getByRole("button", { name: "Send the ev2.created delivery again" }).click()
    })
    expect(http.post).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("button", { name: "Send the ev3.created delivery again" }).hasAttribute("disabled")).toBe(true)
    await act(async () => answer())
    // Both went: neither is offered again before a read shows where they are.
    await waitFor(() => expect(http.get.mock.calls.length).toBeGreaterThan(2))

    cleanup()
    http.post.mockReset()
    serve([], [row(2), row(3)])
    http.post.mockImplementation(() => new Promise(() => {}))
    render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    const one = await screen.findByRole("button", { name: "Send the ev2.created delivery again" })
    act(() => {
      one.click()
      screen.getByRole("button", { name: "Send all failed again" }).click()
    })
    expect(http.post).toHaveBeenCalledTimes(1)
  })

  // P2 for Send all failed again: every one it sent is held the same way.
  it("offers no Send again for the ones Send all failed again sent, when the read after it fails", async () => {
    let reads = 0
    http.get.mockImplementation((url: string) => {
      reads++
      if (reads > 2) return Promise.reject(Object.assign(new Error("Network Error"), { isAxiosError: true }))
      return Promise.resolve(page(query(url).get("state") === "dead" ? [row(2), row(3)] : []))
    })
    http.post.mockResolvedValue({ data: { data: { count: 2 } } })
    const view = render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    const all = await screen.findByRole("button", { name: "Send all failed again" })
    await act(async () => all.click())
    await waitFor(() => expect(view.container.textContent).toContain("Couldn't load the waiting and failed deliveries again"))
    expect(againButtons()).toHaveLength(0)
    expect(within(screen.getByRole("list", { name: "Failed" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringContaining("Sent again"),
      expect.stringContaining("Sent again"),
    ])
  })

  // A page read with a cursor that went stale (a row moved meanwhile) lists nothing twice.
  it("lists a delivery once when a later page repeats it", async () => {
    serve([], [row(2), row(3)], () => Promise.resolve(page([row(3), row(4)])))
    render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    const more = await screen.findByRole("button", { name: "More failed" })
    await act(async () => more.click())
    await waitFor(() => expect(againButtons()).toHaveLength(3))
    expect(screen.queryByRole("button", { name: "More failed" })).toBeNull()
  })

  // B1: a refusal is about the press that was refused.
  it("clears a row's refusal when a later Send again of it goes", async () => {
    serve([], [row(2)])
    http.post.mockRejectedValueOnce(refusal(409, "It's on its way again already, or it hasn't failed.")).mockResolvedValueOnce({ data: {} })
    const view = render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    const again = await screen.findByRole("button", { name: "Send the ev2.created delivery again" })
    await act(async () => again.click())
    await waitFor(() => expect(view.container.querySelector("[data-delivery-refused]")?.textContent).toContain("on its way again"))
    await act(async () => screen.getByRole("button", { name: "Send the ev2.created delivery again" }).click())
    await waitFor(() => expect(toasts.length).toBe(1))
    expect(view.container.querySelector("[data-delivery-refused]")).toBeNull()
  })

  // P4: paused, its waiting rows wait for the resume; resumed, they go at once.
  it("reads again when its webhook is paused or resumed", async () => {
    serve([row(1, { state: "pending", attempts: 2, next_at: new Date(NOW + 3 * 3600_000).toISOString() })], [])
    const { rerender } = render(<WebhookDeliveries webhookId="w2" paused {...handed} />)
    await screen.findByText(/Waiting while paused/)
    const first = http.get.mock.calls.length
    rerender(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    await waitFor(() => expect(http.get.mock.calls.length).toBe(first + 2))
    expect(await screen.findByText(/next in 3 h/)).toBeTruthy()
    rerender(<WebhookDeliveries webhookId="w2" paused {...handed} />)
    await waitFor(() => expect(http.get.mock.calls.length).toBe(first + 4))
  })

  // An address that couldn't be reached is said with its query, which may carry the signing secret.
  it("hides the webhook's signing secret in an error, in its text and its title", async () => {
    const SECRET = "whsec_TESTsignsecret77"
    serve([], [row(2, { last_error: `Couldn't reach it: Post "https://x.test/h?sig=${SECRET}": dial tcp` })])
    const view = render(<WebhookDeliveries webhookId="w2" paused={false} secret={SECRET} {...handed} />)
    await screen.findByRole("list", { name: "Failed" })
    expect(view.container.innerHTML).not.toContain(SECRET)
    expect(view.container.textContent).toContain("dial tcp")
  })

  // DESIGN-REVIEWER-11 (5): "next in 38 s" was still that 8 s later.
  it("counts the wait to the next try down while the list is open", async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ now: NOW, toFake: ["Date", "setInterval", "clearInterval"] })
    serve([row(1, { state: "pending", attempts: 2, next_at: new Date(NOW + 40_000).toISOString() })], [])
    render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    expect(await screen.findByText(/next in 40 s/)).toBeTruthy()
    act(() => vi.advanceTimersByTime(10_000))
    expect(screen.getByRole("list", { name: "Waiting" }).textContent).toContain("next in 30 s")
  })

  // DESIGN-REVIEWER-11 (3): More waiting's rows landed between the groups, far from the press.
  it("puts each More under its own group, and its page lands in that group", async () => {
    serve([row(1, { state: "pending", attempts: 1 })], [row(2)], (state) =>
      Promise.resolve(page(state === "pending" ? [row(6, { state: "pending", attempts: 1 })] : [row(7)])),
    )
    render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    const waitingGroup = (await screen.findByRole("list", { name: "Waiting" })).closest("[data-delivery-group]") as HTMLElement
    const failedGroup = screen.getByRole("list", { name: "Failed" }).closest("[data-delivery-group]") as HTMLElement
    expect(within(waitingGroup).getByRole("button", { name: "More waiting" })).toBeTruthy()
    expect(within(failedGroup).getByRole("button", { name: "More failed" })).toBeTruthy()
    await act(async () => within(waitingGroup).getByRole("button", { name: "More waiting" }).click())
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Waiting" })).getAllByRole("listitem")).toHaveLength(2))
    expect(within(screen.getByRole("list", { name: "Failed" })).getAllByRole("listitem")).toHaveLength(1)
  })

  // DESIGN-REVIEWER-11 (2): the house busy spins in a leading icon's place, so the button keeps its width.
  it("gives Send again and Send all failed again a leading icon for the busy spinner to take", async () => {
    serve([], [row(2), row(3)])
    render(<WebhookDeliveries webhookId="w2" paused={false} {...handed} />)
    const again = await screen.findByRole("button", { name: "Send the ev2.created delivery again" })
    expect(again.firstElementChild?.tagName.toLowerCase()).toBe("svg")
    expect(screen.getByRole("button", { name: "Send all failed again" }).firstElementChild?.tagName.toLowerCase()).toBe("svg")
  })
})
