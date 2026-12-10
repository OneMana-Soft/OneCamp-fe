import type { ReactNode } from "react"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isDesktop: true }) }))
vi.mock("@/components/ui/undoToast", () => ({ offerBack: vi.fn() }))
vi.mock("@/components/ui/responsive-dialog", () => ({
  ResponsiveDialog: ({ title, description, footer, children }: { title: string; description?: string; footer?: ReactNode; children?: ReactNode }) => (
    <div role="dialog" aria-label={title} aria-description={description}>
      {children}
      {footer}
    </div>
  ),
}))
// The confirm dialog: what it asks, and its action run as a confirm would.
const confirm = vi.fn()
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => confirm }))

import WorkRolesCard, { type WorkRolesState } from "./WorkRolesCard"
import type { WorkRolesHttp } from "@/lib/work/workRoles"

const qa = { id: "r-qa", name: "QA", adds: ["comment", "set_status"] }
const reporter = { id: "r-rep", name: "Reporter", adds: ["create_tasks"] }

// The app's client as the card calls it: its mocks, typed as the client too.
function fakeHttp() {
  const http = {
    post: vi.fn(async (url: string, body?: { name: string; adds: string[] }) => ({ data: { data: url.endsWith("/delete") ? null : { id: "r-new", ...body } } })),
    put: vi.fn(async (url: string, body?: { name: string; adds: string[] }) => ({ data: { data: { id: url.split("/").pop(), ...body } } })),
  }
  return http as typeof http & WorkRolesHttp
}
const loaded = (roles = [qa, reporter], most = 30): WorkRolesState => ({ data: { data: { roles, capabilities: [], most } }, mutate: vi.fn(async () => undefined) })

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("Settings › Permissions › Project roles", () => {
  it("lists each role with what it adds", () => {
    render(<WorkRolesCard roles={loaded()} http={fakeHttp()} />)
    const row = screen.getByRole("listitem", { name: "QA" })
    expect(within(row).getAllByRole("listitem").map((c) => c.textContent)).toEqual(["Comment", "Status"])
    expect(screen.getByRole("listitem", { name: "Reporter" })).toBeTruthy()
  })

  it("waits, says a failed read with a retry, and invites a first role", () => {
    const { rerender } = render(<WorkRolesCard roles={{ mutate: vi.fn() }} http={fakeHttp()} />)
    expect(screen.getByLabelText("Loading the project roles")).toBeTruthy()
    expect((screen.getByRole("button", { name: /Make a role/ }) as HTMLButtonElement).disabled).toBe(true)
    const mutate = vi.fn(async () => undefined)
    rerender(<WorkRolesCard roles={{ isError: new Error("down"), mutate }} http={fakeHttp()} />)
    fireEvent.click(screen.getByRole("button", { name: /Try again|Retry/ }))
    expect(mutate).toHaveBeenCalled()
    rerender(<WorkRolesCard roles={loaded([])} http={fakeHttp()} />)
    expect(screen.getByText("No roles of your own yet")).toBeTruthy()
  })

  it("makes a role from its name and the capabilities picked, and reads the roles again", async () => {
    const http = fakeHttp()
    const roles = loaded()
    render(<WorkRolesCard roles={roles} http={http} />)
    fireEvent.click(screen.getByRole("button", { name: /Make a role/ }))
    const dialog = screen.getByRole("dialog", { name: "Make a role" })
    // Nothing picked: the server isn't asked, and the dialog says why.
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: " Release  QA " } })
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Make the role" })))
    expect(within(dialog).getByRole("alert").textContent).toBe("Pick at least one thing it can do. A role that only reads is a Viewer.")
    expect(http.post).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole("button", { name: "Comment" }))
    fireEvent.click(within(dialog).getByRole("button", { name: "Status" }))
    fireEvent.click(within(dialog).getByRole("button", { name: "Log time" }))
    expect(dialog.textContent).toContain("Reads, and: comment, status, log time.")
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Make the role" })))
    expect(http.post).toHaveBeenCalledWith("/admin/workRoles", { name: "Release QA", adds: ["comment", "set_status", "log_time"] }, expect.anything())
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(roles.mutate).toHaveBeenCalled()
  })

  it("sends no parts of a task with Change any task, which brings them all", async () => {
    const http = fakeHttp()
    render(<WorkRolesCard roles={loaded()} http={http} />)
    fireEvent.click(screen.getByRole("button", { name: "Change QA" }))
    const dialog = screen.getByRole("dialog", { name: "Change QA" })
    expect(within(dialog).getByRole("button", { name: "Status" }).getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(within(dialog).getByRole("button", { name: "Change any task" }))
    expect(within(dialog).queryByRole("button", { name: "Status" })).toBeNull()
    expect(dialog.textContent).toContain("Every part comes with Change any task.")
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Save the role" })))
    expect(http.put).toHaveBeenCalledWith("/admin/workRoles/r-qa", { name: "QA", adds: ["comment", "edit_tasks"] }, expect.anything())
  })

  it("keeps a clash of names in the dialog, and says the server's refusal there", async () => {
    const http = fakeHttp()
    http.post.mockRejectedValueOnce(Object.assign(new Error("full"), { isAxiosError: true, response: { status: 400, data: { msg: "a workspace keeps at most 30 roles of its own: remove one first" } } }))
    render(<WorkRolesCard roles={loaded()} http={http} />)
    fireEvent.click(screen.getByRole("button", { name: /Make a role/ }))
    const dialog = screen.getByRole("dialog", { name: "Make a role" })
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "reporter" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Add tasks" }))
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Make the role" })))
    expect(within(dialog).getByRole("alert").textContent).toBe("Another role has that name.")
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Writer" } })
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Make the role" })))
    expect(within(dialog).getByRole("alert").textContent).toMatch(/at most 30 roles/i)
  })

  it("removes a role only once asked, saying its holders fall back to its floor", async () => {
    const http = fakeHttp()
    render(<WorkRolesCard roles={loaded()} http={http} />)
    fireEvent.click(screen.getByRole("button", { name: "Remove QA" }))
    expect(http.post).not.toHaveBeenCalled()
    const asked = confirm.mock.calls[0][0]
    expect(asked).toMatchObject({ title: "Remove the QA role?", confirmText: "Remove role", destructive: true })
    expect(asked.description).toContain("falls back to Commenter")
    await act(async () => asked.onConfirm())
    expect(http.post).toHaveBeenCalledWith("/admin/workRoles/r-qa/delete", undefined, expect.anything())
    fireEvent.click(screen.getByRole("button", { name: "Remove Reporter" }))
    expect(confirm.mock.calls[1][0].description).toContain("falls back to Viewer")
  })

  it("makes no more than the workspace keeps", () => {
    render(<WorkRolesCard roles={loaded([qa, reporter], 2)} http={fakeHttp()} />)
    const make = screen.getByRole("button", { name: /Make a role/ }) as HTMLButtonElement
    expect(make.disabled).toBe(true)
    expect(make.title).toBe("A workspace keeps 2 roles of its own. Remove one first.")
  })
})
