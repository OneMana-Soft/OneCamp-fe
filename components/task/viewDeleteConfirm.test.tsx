import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { SavedTaskView } from "@/lib/tasks/views"

// UX review A20: a saved view's Delete view in Display took it, at one click,
// from everyone it was shared with. It asks as the phone's bin does, in the
// same words (lib/tasks/viewDeleteNote). The app's confirm is lent by the
// list's toolbar (components/task/WorkToolbar); here it records what it asks.

type Opts = { title: string; description: string; confirmText?: string; destructive?: boolean; onConfirm: () => unknown }
const { asked } = vi.hoisted(() => ({ asked: [] as Opts[] }))
vi.mock("react-redux", () => ({ useDispatch: () => vi.fn(), useSelector: () => undefined }))
vi.mock("@/hooks/useFetch", () => ({ useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "u-maya" } } }) }))

const { ViewActions } = await import("./viewActions")

afterEach(() => {
  cleanup()
  asked.length = 0
})

const view: SavedTaskView = {
  id: "v1",
  scope: "project:p1",
  name: "Launch board",
  state: { filters: [], sort: [] },
  owner_id: "u-jonas",
  visibility: "project",
  is_default: true,
  rights: { read: true, change: false, delete: true, make_default: true },
}

describe("a saved view's Delete view, on a computer", () => {
  it("asks, in red, naming the view and who loses it, and deletes only on yes", async () => {
    const remove = vi.fn(async () => ({}))
    render(<ViewActions view={view} current={{ filters: [], sort: [] }} canSave={{}} canDefault={false} update={vi.fn()} remove={remove} setDefault={vi.fn()} confirm={(o) => void asked.push(o)} />)
    const more = screen.getByRole("button", { name: "Launch board: more" })
    await act(async () => {
      fireEvent.pointerDown(more, { button: 0, ctrlKey: false, pointerType: "mouse" })
      fireEvent.keyDown(more, { key: "Enter" })
    })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete view" }))
    expect(remove).not.toHaveBeenCalled()
    expect(asked[0]).toMatchObject({ title: "Delete the view “Launch board”?", confirmText: "Delete view", destructive: true })
    expect(asked[0].description).toBe("Everyone in the project loses it, and the project's list stops opening on it. The tasks it shows stay as they are.")
    asked[0].onConfirm()
    expect(remove).toHaveBeenCalledWith("v1")
  })
})
