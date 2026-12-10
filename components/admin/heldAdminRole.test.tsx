import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"

// A deactivated admin keeps their admin row, and Reactivate brings them back
// an admin. The admins list the Admins card and the tellers read is live
// admins only, so the Members tab asks for the HELD list (held=true): its
// Role column says who holds the role, deactivated holders included, Make
// admin is not offered to a holder, and Reactivate says the role comes back.

globalThis.IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver

type Answer = { data?: unknown; isLoading?: boolean; isError?: unknown; mutate: () => void }
const state = vi.hoisted(() => ({
  toasts: [] as { title?: unknown; description?: unknown }[],
  /** How often the admins list was read again (its mutate). */
  adminRereads: 0,
}))

const ZERO = "0001-01-01T00:00:00Z"
const LIVE = { user_uuid: "u1", user_name: "Priya Raman", user_full_name: "Priya Raman", user_email_id: "priya@kestrel.studio", user_profile_object_key: "", user_deleted_at: ZERO }
const GONE = { user_uuid: "u9", user_name: "Gone Admin", user_full_name: "Gone Admin", user_email_id: "gone@kestrel.studio", user_profile_object_key: "", user_deleted_at: "2026-11-01T10:00:00Z" }
const LEFT = { user_uuid: "u7", user_name: "Left Member", user_full_name: "Left Member", user_email_id: "left@kestrel.studio", user_profile_object_key: "", user_deleted_at: "2026-11-02T10:00:00Z" }

function answer(url: string): Omit<Answer, "mutate"> {
  if (url.startsWith("/admin/plan")) return { data: { data: { plan: "free", used: 2, limit: 25, free_plan: true, locked: [], controls: [] } } }
  if (url.startsWith("/admin/getAllUsersList")) return { data: { data: [LIVE, GONE, LEFT], has_more: false } }
  // The server: live admins by default; held=true adds the deactivated holder.
  if (url.startsWith("/admin/getAllAdminUsers")) return { data: { data: /[?&]held=true(&|$)/.test(url) ? [LIVE, GONE] : [LIVE], has_more: false } }
  return { data: undefined }
}
const answers = new Map<string, Answer>()
function stable(url: string) {
  if (!answers.has(url)) {
    const mutate = url.startsWith("/admin/getAllAdminUsers") ? () => void state.adminRereads++ : vi.fn()
    answers.set(url, { isError: undefined, isLoading: false, mutate, ...answer(url) })
  }
  return answers.get(url)!
}

vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => stable(url),
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "u1" } }, isLoading: false }),
}))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest: vi.fn(async () => ({})), isSubmitting: false }) }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => vi.fn() }))
vi.mock("@/hooks/use-toast", () => {
  const toast = (t: { title?: unknown; description?: unknown }) => void state.toasts.push(t)
  return { toast, useToast: () => ({ toast }) }
})
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: "" }) }))
vi.mock("@/hooks/useCopyToClipboard", () => ({ useCopyToClipboard: () => ({ copy: vi.fn(async () => true) }) }))
vi.mock("@/services/invitationService", () => ({ resendInvitation: vi.fn() }))
vi.mock("react-redux", () => ({
  useDispatch: () => vi.fn(),
  useSelector: (pick: (s: unknown) => unknown) => pick({ ui: { createTeam: { isOpen: false } } }),
}))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isTablet: false, isDesktop: true }) }))
vi.mock("./AddAdminDialog", () => ({ AddAdminDialog: () => null }))

const { default: UserCard } = await import("./userCard")

beforeEach(() => {
  answers.clear()
  state.toasts = []
  state.adminRereads = 0
})
afterEach(cleanup)

function roleOf(container: HTMLElement, name: string) {
  const roles = Array.from(container.querySelectorAll("[data-member-role]")) as HTMLElement[]
  const hit = roles.find((r) => (r.closest("li") ?? r.parentElement?.parentElement)?.textContent?.includes(name))
  return hit?.getAttribute("data-member-role") ?? `no row for ${name} (${roles.length} role cells)`
}

async function menuItems(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: `Actions for ${name}` }), { key: "Enter" })
  return (await screen.findAllByRole("menuitem")).map((i) => i)
}

async function reactivate(name: string) {
  const item = (await menuItems(name)).find((i) => i.textContent?.startsWith("Reactivate"))
  expect(item, `Reactivate on ${name}'s row`).toBeTruthy()
  await act(async () => void fireEvent.click(item!))
  // the request resolves on a later tick
  await act(async () => {})
}

// The users here carry deletion times: the clock is pinned so they read the same any day (app/testClock.test.ts).
pinTestClock()

describe("the Members tab: a deactivated admin still holds the role", () => {
  it("a deactivated admin's row says Admin; a deactivated member's says Member", () => {
    const { container } = render(<UserCard />)
    expect(roleOf(container, "Priya Raman")).toBe("admin")
    expect(roleOf(container, "Gone Admin")).toBe("admin")
    expect(roleOf(container, "Left Member")).toBe("member")
  })

  it("Reactivate on a deactivated admin says they come back an admin, re-reads the admins, and offers no Make admin", async () => {
    render(<UserCard />)
    await reactivate("Gone Admin")
    const said = state.toasts.find((t) => t.title === "Reactivated as admin")
    expect(said, `toasts: ${JSON.stringify(state.toasts)}`).toBeTruthy()
    expect(String(said?.description)).toContain("Gone Admin")
    expect(state.adminRereads).toBeGreaterThan(0)
    const items = await menuItems("Gone Admin")
    expect(items.map((i) => i.textContent)).not.toContain("Make admin")
  })

  it("Reactivate on a member does not say admin", async () => {
    render(<UserCard />)
    await reactivate("Left Member")
    expect(state.toasts.filter((t) => /admin/i.test(`${t.title} ${t.description}`))).toEqual([])
  })
})
