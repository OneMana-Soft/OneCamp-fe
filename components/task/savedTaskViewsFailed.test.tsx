import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { TaskViewState } from "@/lib/tasks/views"

// UX review A27 (CODE-REVIEWER-888 item 6): useTaskViews dropped its read's failure (views: data ?? []), so the saved
// views panel said "No saved views yet" on a failed read. Read through the hook itself: the failure, with Try again.

let fetched: { data?: unknown; isLoading: boolean; isError?: unknown } = { isLoading: false }
const mutate = vi.fn()
vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({ ...fetched, mutate }) }))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest: vi.fn(), isSubmitting: false }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
// A view's delete asks first (uxa4b), through the store's confirm dialog; this panel is rendered without the store.
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => vi.fn() }))

const { SavedTaskViewsPanel } = await import("./savedTaskViews")

afterEach(() => {
  cleanup()
  fetched = { isLoading: false }
  mutate.mockReset()
})

const panel = () => render(<SavedTaskViewsPanel scope="me" current={{} as TaskViewState} apply={() => {}} withColumns={false} />)

describe("the saved views panel", () => {
  it("says a failed read with Try again, never 'No saved views yet'", () => {
    fetched = { isLoading: false, isError: new Error("500") }
    panel()
    expect(screen.getByText("Couldn't load the saved views")).toBeTruthy()
    expect(screen.queryByText(/No saved views yet/)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it("says there are none for an empty answer", () => {
    fetched = { isLoading: false, data: { data: [] } }
    panel()
    expect(screen.getByText(/No saved views yet/)).toBeTruthy()
    expect(screen.queryByText("Couldn't load the saved views")).toBeNull()
  })
})
