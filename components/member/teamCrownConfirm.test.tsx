import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

// UX review A20: one click on a team member's crown made them an admin, or
// took it away, at once. It asks first, naming the person and what changes.

type Opts = { title: string; description: string; confirmText?: string; destructive?: boolean; onConfirm: () => unknown }
const { asked } = vi.hoisted(() => ({ asked: [] as Opts[] }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (o: Opts) => void asked.push(o) }))
vi.mock("@/hooks/useFetch", () => ({ useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "me" } } }) }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: "" }) }))
vi.mock("@/hooks/useBotKinds", () => ({ useBotKind: () => undefined }))

const { default: MemberInfo } = await import("./memberInfo")

const person = (admin: boolean) => ({ user_uuid: "u2", user_name: "Maya Rao", user_full_name: "Maya Rao", user_is_admin: admin } as never)

afterEach(() => {
  cleanup()
  asked.length = 0
})

function row(admin: boolean) {
  const make = vi.fn()
  const unmake = vi.fn()
  render(<MemberInfo userInfo={person(admin)} isAdmin blockedUUID={false} handleMakeAdmin={make} handleRemoveAdmin={unmake} handleRemoveMember={vi.fn()} />)
  return { make, unmake }
}

describe("the team crown", () => {
  it("asks before making someone an admin", () => {
    const { make } = row(false)
    fireEvent.click(screen.getByRole("button", { name: "Make admin" }))
    expect(make).not.toHaveBeenCalled()
    expect(asked[0].title).toBe("Make Maya Rao a team admin?")
    asked[0].onConfirm()
    expect(make).toHaveBeenCalledWith("u2")
  })

  it("asks, in red, before taking the role away", () => {
    const { unmake } = row(true)
    fireEvent.click(screen.getByRole("button", { name: "Remove admin role" }))
    expect(unmake).not.toHaveBeenCalled()
    expect(asked[0]).toMatchObject({ title: "Remove Maya Rao as a team admin?", confirmText: "Remove admin", destructive: true })
    asked[0].onConfirm()
    expect(unmake).toHaveBeenCalledWith("u2")
  })
})
