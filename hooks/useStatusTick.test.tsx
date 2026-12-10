import { afterEach, describe, expect, it, vi } from "vitest"
import { renderHook } from "@testing-library/react"

// A list's ticks: each shows at once and each is sent, a second while the
// first is saving included; one task's go in turn (UX review 7 Dec, A6).
const pending: { payload: { task_uuid: string; task_status: string }; answer: (ok: boolean) => void }[] = []
const makeRequest = vi.fn(
  (req: { payload: { task_uuid: string; task_status: string } }) =>
    new Promise((res, rej) => pending.push({ payload: req.payload, answer: (ok) => (ok ? res({}) : rej(new Error("500"))) })),
)
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest, isSubmitting: pending.length > 0 }) }))
vi.mock("@/hooks/useTaskUpdate", () => ({ useTaskUpdate: () => ({ optimisticUpdateTask: vi.fn(), revalidateTaskKeys: vi.fn() }) }))

const { useStatusTick } = await import("./useStatusTick")

afterEach(() => {
  pending.length = 0
  makeRequest.mockClear()
})

describe("a list's tick", () => {
  it("sends a second tick while the first is saving, and shows both at once", async () => {
    const shown: string[] = []
    const { result } = renderHook(() => useStatusTick((id, status) => shown.push(`${id}:${status}`)))
    result.current("t1", "todo", "done", "p1")
    result.current("t2", "todo", "done", "p1")
    expect(shown).toEqual(["t1:done", "t2:done"])
    await vi.waitFor(() => expect(pending.map((p) => p.payload.task_uuid)).toEqual(["t1", "t2"]))
  })

  it("sends one task's tick and untick in turn, and puts the row back when the server refuses", async () => {
    const shown: string[] = []
    const { result } = renderHook(() => useStatusTick((id, status) => shown.push(`${id}:${status}`)))
    result.current("t3", "todo", "done", "p1")
    result.current("t3", "done", "todo", "p1")
    await vi.waitFor(() => expect(pending).toHaveLength(1))
    pending[0].answer(true)
    await vi.waitFor(() => expect(pending).toHaveLength(2))
    expect(pending[1].payload.task_status).toBe("todo")
    pending[1].answer(false)
    await vi.waitFor(() => expect(shown.at(-1)).toBe("t3:done"))
  })
})
