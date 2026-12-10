import { describe, expect, it, vi } from "vitest"

// UX-REVIEW 7 Dec A25: /app pushed Home from the browser, so Back from Home
// came to /app and was pushed on to Home again. It redirects on the server.

const redirect = vi.fn((to: string) => {
  throw Object.assign(new Error("NEXT_REDIRECT"), { to })
})
const push = vi.fn()
vi.mock("next/navigation", () => ({ redirect: (to: string) => redirect(to), useRouter: () => ({ push, replace: push }) }))

const { default: App } = await import("./page")

describe("/app", () => {
  it("redirects to Home on the server, with no page of its own in the history", () => {
    expect(() => App()).toThrow("NEXT_REDIRECT")
    expect(redirect).toHaveBeenCalledWith("/app/home")
    expect(push).not.toHaveBeenCalled()
  })
})
