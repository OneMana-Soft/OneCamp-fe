import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import * as React from "react"
import { getCoreRowModel, useReactTable } from "@tanstack/react-table"
import { BUILT_IN_STATUSES } from "@/lib/taskStatus"
import { openUI } from "@/store/slice/uiSlice"
import type { Confirm } from "@/components/task/viewActions"
import type { ListDisplay } from "@/components/task/WorkToolbar"

// UX review A20 (CR-893 M5): a saved view's Delete view asks through a confirm
// the list's toolbar lends Display (components/task/viewActions): Display's
// chunk never imports hooks/useConfirm. The toolbar opens the app's confirm
// through the UI slice as useConfirm does, and its yes must reach the confirm:
// a lent confirm that dropped onConfirm left Delete view doing nothing.

const { sent, lent } = vi.hoisted(() => ({ sent: [] as unknown[], lent: { confirm: undefined as Confirm | undefined } }))
vi.mock("react-redux", () => ({ useDispatch: () => (a: unknown) => void sent.push(a), useSelector: () => undefined }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: () => ({ data: undefined, isLoading: false, mutate: vi.fn() }),
  useFetchOnlyOnce: () => ({ data: undefined, isLoading: false }),
}))
vi.mock("@/hooks/useSlaView", () => ({ useSlaView: () => ({ shows: false, refused: false }) }))
vi.mock("@/hooks/useProjectStatuses", () => ({ useProjectStatuses: () => ({ options: BUILT_IN_STATUSES }) }))
vi.mock("@/hooks/useProjectFields", () => ({ useProjectFields: () => ({ fields: [] }), usePeople: () => ({ nameOf: () => undefined, people: [] }) }))
// Display's body, keeping the confirm the toolbar lends it.
vi.mock("@/components/task/displayMenu", () => ({
  DisplayMenuBody: ({ confirm }: { confirm: Confirm }) => {
    lent.confirm = confirm
    return <p>Saved views</p>
  },
}))

const { WorkToolbar } = await import("./WorkToolbar")

/** A list's toolbar with its own Display (no display of the caller's); what Display shows isn't read here. */
const shown = { grouping: "none", onGrouping: vi.fn(), props: [], allProps: [], onProps: vi.fn(), showCompleted: "all", onShowCompleted: vi.fn(), onReset: vi.fn() } as unknown as ListDisplay
function List() {
  const table = useReactTable({ data: [], columns: [], getCoreRowModel: getCoreRowModel() })
  return <WorkToolbar table={table} projectId="p-launch" {...shown} />
}

afterEach(() => {
  cleanup()
  sent.length = 0
  lent.confirm = undefined
})

describe("the confirm a list's toolbar lends Display", () => {
  it("opens the app's confirm as useConfirm does, its yes the view's delete", async () => {
    render(<List />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Display" })))
    await screen.findByText("Saved views")
    const remove = vi.fn()
    lent.confirm!({ title: "Delete the view “Launch board”?", description: "Everyone in the project loses it.", confirmText: "Delete view", destructive: true, onConfirm: remove })
    const asks = sent.filter((a) => (a as { type?: string }).type === "ui/openUI")
    expect(asks).toEqual([
      openUI({
        key: "confirmAlert",
        data: { title: "Delete the view “Launch board”?", description: "Everyone in the project loses it.", confirmText: "Delete view", destructive: true, onConfirm: remove },
      }),
    ])
    ;(asks[0] as ReturnType<typeof openUI>).payload.data.onConfirm()
    expect(remove).toHaveBeenCalledTimes(1)
  })

  it("names its yes Confirm and draws it plain unless told otherwise, as useConfirm does", async () => {
    render(<List />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Display" })))
    await screen.findByText("Saved views")
    const onConfirm = vi.fn()
    lent.confirm!({ title: "Use this view?", description: "Your picks go.", onConfirm })
    expect(sent.filter((a) => (a as { type?: string }).type === "ui/openUI")).toEqual([
      openUI({ key: "confirmAlert", data: { title: "Use this view?", description: "Your picks go.", confirmText: "Confirm", destructive: false, onConfirm } }),
    ])
  })
})
