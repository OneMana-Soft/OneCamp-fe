import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"
import type { TableEditing } from "@/services/tableService"

// UX review A20: "Only people I choose" took edit from every editor the moment
// the menu closed, and "Make private" took the table from the workspace, each
// in one tap. A choice that takes edit or the table away asks first, saying
// who loses what; one that gives it is still one tap.

type Opts = { title: string; description: string; confirmText?: string; destructive?: boolean; onConfirm: () => unknown }
const { asked, setTableEditing } = vi.hoisted(() => ({ asked: [] as Opts[], setTableEditing: vi.fn() }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (o: Opts) => void asked.push(o) }))
vi.mock("@/services/tableEditingService", () => ({ setTableEditing: (...a: unknown[]) => setTableEditing(...a) }))
vi.mock("@/services/docChromeService", () => ({ searchPeople: vi.fn(async () => []) }))
vi.mock("@/hooks/useCapabilities", async () => (await import("@/lib/testing/shareInvite")).capabilitiesModule())
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/app/table/t1", useSearchParams: () => new URLSearchParams() }))

const { WhoCanEdit } = await import("@/components/table/WhoCanEdit")
const { TableMoreMenu } = await import("@/components/table/TableMenus")

pinTestClock()

const editing = (general: TableEditing["general"], ...ids: string[]): TableEditing => ({
  general,
  people: ids.map((user_id) => ({ user_id, name: user_id, email: `${user_id}@x.test`, granted_at: "2026-11-01T00:00:00Z" })),
})
const open = (label: string) => fireEvent.keyDown(screen.getByRole("button", { name: label }), { key: "Enter" })
const pick = (label: string) => act(async () => void fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(`^${label}`) })))

afterEach(() => {
  cleanup()
  asked.length = 0
  setTableEditing.mockReset()
})

describe("who edits a table", () => {
  it("asks before only the people chosen edit, and sends nothing until yes", async () => {
    setTableEditing.mockResolvedValue(editing("comment"))
    render(<WhoCanEdit tableId="t1" editing={editing("edit")} isPrivate={false} />)
    open("Everyone who can open it")
    await pick("Only people I choose")
    expect(setTableEditing).not.toHaveBeenCalled()
    expect(asked[0].title).toBe("Change who edits this table?")
    expect(asked[0].description).toMatch(/everyone but its owner and admins only views and comments/)
    await act(async () => void (await asked[0].onConfirm()))
    expect(setTableEditing).toHaveBeenCalledWith("t1", { general: "comment" })
  })

  it("names the chosen people who lose edit for managers only", async () => {
    render(<WhoCanEdit tableId="t1" editing={editing("comment", "ana", "ben")} isPrivate={false} />)
    open("Only people I choose")
    await pick("Only managers")
    expect(setTableEditing).not.toHaveBeenCalled()
    expect(asked[0].description).toMatch(/the 2 people chosen to edit it too/)
  })

  it("gives edit to everyone in one tap", async () => {
    setTableEditing.mockResolvedValue(editing("edit"))
    render(<WhoCanEdit tableId="t1" editing={editing("comment")} isPrivate={false} />)
    open("Only managers")
    await pick("Everyone who can open it")
    expect(asked).toHaveLength(0)
    expect(setTableEditing).toHaveBeenCalledWith("t1", { general: "edit" })
  })
})

describe("making a table private", () => {
  const bundle = (visibility: "workspace" | "private") => ({ table: { id: "t1", name: "Vendors", visibility }, fields: [], views: [] }) as never
  const menu = (visibility: "workspace" | "private", onShare = vi.fn(async () => {})) => {
    render(
      <TableMoreMenu trigger={<button type="button">More</button>} open onOpenChange={() => {}} tableId="t1" bundle={bundle(visibility)} madeByAi={false}
        onShare={onShare} onExport={() => {}} onTrash={() => {}} onVersions={() => {}} />,
    )
    return onShare
  }

  it("asks, naming the table and who loses it, before it goes private", async () => {
    const onShare = menu("workspace")
    await pick("Make private")
    expect(onShare).not.toHaveBeenCalled()
    expect(asked[0]).toMatchObject({ title: "Make “Vendors” private?", confirmText: "Make private", destructive: true })
    expect(asked[0].description).toMatch(/Everyone else in the workspace loses it now/)
    await asked[0].onConfirm()
    expect(onShare).toHaveBeenCalledWith("private")
  })

  it("shows a private table to the workspace in one tap", async () => {
    const onShare = menu("private")
    await pick("Show to the workspace")
    expect(asked).toHaveLength(0)
    expect(onShare).toHaveBeenCalledWith("workspace")
  })
})
