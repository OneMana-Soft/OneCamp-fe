import * as React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { FollowState } from "@/services/followService"

// Following a row (gsheets-collab-02 B11): the record's Follow toggle. Following
// is hearing of every change to the row and every comment on it; unfollowing
// forgets the choice, so the row's default (an @mention, and your threads)
// applies again. Nothing to choose until the state has loaded.
let state: FollowState | undefined
let failed = false
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => ({ data: state && url ? { msg: "ok", data: state } : undefined, isError: failed ? new Error("down") : undefined }),
}))
const setFollow = vi.fn()
vi.mock("@/services/followService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/followService")>()),
  setFollow: (...args: unknown[]) => setFollow(...args),
}))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))

const { default: RowFollow } = await import("./RowFollow")

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  state = undefined
  failed = false
})

describe("following a row", () => {
  it("offers Follow, and following is hearing of everything", async () => {
    state = { resource_kind: "table_row", resource_uuid: "r1", mode: "none", chosen: false, default: "none" }
    setFollow.mockResolvedValue({ ...state, mode: "all", chosen: true })
    render(<RowFollow rowId="r1" />)
    const button = screen.getByRole("button", { name: /follow/i })
    expect(button.getAttribute("aria-pressed")).toBe("false")
    fireEvent.click(button)
    await waitFor(() => expect(setFollow).toHaveBeenCalledWith("r1", "all", "table_row"))
  })

  it("says Following, and unfollowing forgets the choice", async () => {
    state = { resource_kind: "table_row", resource_uuid: "r1", mode: "all", chosen: true, default: "none" }
    setFollow.mockResolvedValue({ ...state, mode: "none", chosen: false })
    render(<RowFollow rowId="r1" />)
    const button = screen.getByRole("button", { name: /following/i })
    expect(button.getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(button)
    await waitFor(() => expect(setFollow).toHaveBeenCalledWith("r1", null, "table_row"))
  })

  it("shows nothing to choose before the state loads, or when it can't", () => {
    render(<RowFollow rowId="r1" />)
    expect(screen.queryByRole("button")).toBeNull()
    cleanup()
    failed = true
    state = { resource_kind: "table_row", resource_uuid: "r1", mode: "all", chosen: true, default: "none" }
    render(<RowFollow rowId="r1" />)
    expect(screen.queryByRole("button")).toBeNull()
  })
})
