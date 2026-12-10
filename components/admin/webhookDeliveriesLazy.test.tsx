import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"

// Admin › Webhooks: an outgoing webhook's waiting and failed list is a chunk of
// its own (WebhooksCard's lazyPart), fetched when an outgoing row first opens.
// While its code comes, its heading and two rows keep its room; when its code
// can't come, it says so in its place with Try again, and the rest of the row
// (its credentials, its recent deliveries) works.

const fetchState = vi.hoisted(() => ({ value: { data: undefined as unknown, isLoading: false, isError: undefined as unknown, mutate: vi.fn() } }))
const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }))
const list = vi.hoisted(() => ({ loads: 0, fail: false, gate: null as Promise<void> | null }))

vi.mock("@/hooks/useFetch", () => ({ useFetch: () => fetchState.value }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => vi.fn() }))
vi.mock("react-redux", () => ({ useDispatch: () => vi.fn() }))
vi.mock("@/hooks/use-toast", () => {
  const toast = vi.fn()
  return { toast, useToast: () => ({ toast }) }
})
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: http }))

const hook = {
  id: "w1",
  name: "CRM sync",
  type: "outgoing" as const,
  target_url: "https://crm.example.com/hook",
  events: '["task.created"]',
  is_active: true,
  created_by: "u1",
  bot_name: "CRM",
  failure_count: 0,
  created_at: "2026-10-01T00:00:00Z",
  updated_at: "2026-10-01T00:00:00Z",
}

// Loaded once before any test runs (lib/testing/inTestImportsGuard): each test
// then draws a fresh copy, whose lazy list has never been asked for.
beforeAll(async () => {
  await import("@/components/admin/WebhooksCard")
}, 30_000)

/**
 * WebhooksCard as new, its lazy list never asked for, under a mock of the
 * list's code: counted each time it is asked for, held back while a gate is
 * up, and failing while `fail` is set.
 */
async function freshCard() {
  vi.resetModules()
  vi.doMock("@/components/admin/WebhookDeliveries", async (importOriginal: () => Promise<unknown>) => {
    list.loads++
    if (list.gate) await list.gate
    if (list.fail) throw new Error("Loading chunk components/admin/WebhookDeliveries failed")
    return importOriginal()
  })
  return (await import("@/components/admin/WebhooksCard")).default
}

const openRow = () => fireEvent.click(screen.getByRole("button", { name: "Show recent deliveries" }))

pinTestClock()

beforeEach(() => {
  Object.assign(list, { loads: 0, fail: false, gate: null })
  for (const f of Object.values(http)) f.mockReset()
  http.get.mockImplementation(async (url: string) => (url.includes("/logs") ? { data: { logs: [] } } : { data: { data: { items: [] } } }))
  fetchState.value = { data: { webhooks: [hook] }, isLoading: false, isError: undefined, mutate: vi.fn().mockResolvedValue(undefined) }
})
afterEach(cleanup)

describe("an outgoing webhook's waiting and failed list", () => {
  it("comes when its row opens, not with the card, and keeps its room while its code comes", async () => {
    let release = () => {}
    list.gate = new Promise<void>((r) => (release = r))
    const WebhooksCard = await freshCard()
    const view = render(<WebhooksCard />)
    await act(async () => {})
    expect(list.loads).toBe(0)
    openRow()
    await act(async () => {})
    expect(list.loads).toBe(1)
    const coming = view.container.querySelector("[data-webhook-deliveries-coming]")
    expect(coming?.textContent).toContain("Waiting and failed")
    expect(screen.getByRole("status", { name: "Loading waiting and failed deliveries" })).toBeTruthy()
    release()
    expect(await screen.findByText("Nothing is waiting or failed.")).toBeTruthy()
    expect(view.container.querySelector("[data-webhook-deliveries-coming]")).toBeNull()
    expect(http.get).toHaveBeenCalledWith("/admin/webhooks/w1/deliveries?state=dead&limit=10")
  })

  it("says so in its place when its code can't come, the row still works, and Try again brings it", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    list.fail = true
    const WebhooksCard = await freshCard()
    const view = render(<WebhooksCard />)
    openRow()
    await vi.waitFor(() => expect(view.container.querySelector("[data-webhook-deliveries-failed]")).toBeTruthy())
    const failed = view.container.querySelector("[data-webhook-deliveries-failed]") as HTMLElement
    expect(failed.textContent).toContain("Couldn't load the waiting and failed deliveries")
    expect(failed.textContent).toContain("Check your connection.")
    // The rest of the row: its recent deliveries were read and are said.
    expect(await screen.findByText("No deliveries yet.")).toBeTruthy()
    list.fail = false
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByText("Nothing is waiting or failed.")).toBeTruthy()
    expect(view.container.querySelector("[data-webhook-deliveries-failed]")).toBeNull()
  })

  it("is never asked for by an incoming webhook's row", async () => {
    fetchState.value.data = { webhooks: [{ ...hook, type: "incoming" as const }] }
    const WebhooksCard = await freshCard()
    render(<WebhooksCard />)
    openRow()
    expect(await screen.findByText("No deliveries yet.")).toBeTruthy()
    expect(list.loads).toBe(0)
  })
})
