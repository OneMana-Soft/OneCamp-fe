import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, renderHook, waitFor } from "@testing-library/react"

// A doc's or a board's view, recorded once per open (hooks/useRecordView).
// Opening the page clears its Inbox items on the server (M6), so the badge
// reads the server's count once the record succeeds, never after a failed one.

const postRequest = vi.fn(async (_o: { apiEndpoint: string; payload?: unknown }) => ({}))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest: postRequest, isSubmitting: false }) }))
vi.mock("@/lib/swrMutate", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/swrMutate")>()), appMutate: vi.fn() }))

import { appMutate } from "@/lib/swrMutate"
import { INBOX_UNREAD } from "@/lib/activity/inboxRecount"
import { useRecordView } from "./useRecordView"

const BOARD = "/board/recordView"
const badgeReads = () => vi.mocked(appMutate).mock.calls.filter(([key]) => key === INBOX_UNREAD).length
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })

beforeEach(() => {
  postRequest.mockClear()
  vi.mocked(appMutate).mockClear()
})
afterEach(() => postRequest.mockImplementation(async () => ({})))

describe("useRecordView", () => {
  it("records once access is confirmed, then reads the badge and runs what follows, once", async () => {
    const recorded = vi.fn()
    const { rerender } = renderHook(({ ready }) => useRecordView(BOARD, "board_uuid", "b1", ready, () => recorded()), { initialProps: { ready: false } })
    await settle()
    expect(postRequest).not.toHaveBeenCalled()

    rerender({ ready: true })
    await waitFor(() => expect(badgeReads()).toBe(1))
    expect(postRequest).toHaveBeenCalledTimes(1)
    expect(postRequest.mock.calls[0][0]).toMatchObject({ apiEndpoint: BOARD, payload: { board_uuid: "b1" }, showErrorToast: false })
    expect(recorded).toHaveBeenCalledTimes(1)

    // The page renders again (a new callback each time): no second record.
    rerender({ ready: true })
    await settle()
    expect(postRequest).toHaveBeenCalledTimes(1)
    expect(badgeReads()).toBe(1)
    expect(recorded).toHaveBeenCalledTimes(1)
  })

  it("leaves the badge as it is, and says nothing, when the record fails", async () => {
    postRequest.mockImplementation(async () => {
      throw new Error("offline")
    })
    const recorded = vi.fn()
    renderHook(() => useRecordView(BOARD, "board_uuid", "b2", true, recorded))
    await waitFor(() => expect(postRequest).toHaveBeenCalledTimes(1))
    await settle()
    expect(badgeReads()).toBe(0)
    expect(recorded).not.toHaveBeenCalled()
  })

  it("records again for the next page opened in the same view", async () => {
    const { rerender } = renderHook(({ id }) => useRecordView("/doc/recordView", "doc_uuid", id, true), { initialProps: { id: "d1" } })
    await waitFor(() => expect(badgeReads()).toBe(1))
    rerender({ id: "d2" })
    await waitFor(() => expect(badgeReads()).toBe(2))
    expect(postRequest.mock.calls.map(([o]) => o.payload)).toEqual([{ doc_uuid: "d1" }, { doc_uuid: "d2" }])
  })
})
