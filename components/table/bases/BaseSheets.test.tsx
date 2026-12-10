import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { audienceOf, BaseHome, closeWords, MoveToBase, NewBase, restoreWords, type BaseDeps } from "./BaseSheets"
import type { DataTable } from "@/services/tableService"

// A base's sheets (airtable-17) mirror what the server allows and say what a
// change closes before it is made: the server decides (business/Base).
const ID = "5b0c1d2e-0000-4000-8000-0000000000aa"
const item = (more: Record<string, unknown> = {}) => ({ id: ID, name: "Launch", visibility: "workspace", general_level: "edit", created_at: "", updated_at: "", tables: 2, mine: true, can_add: true, can_change: true, ...more })
const table = (id: string, name: string) => ({ id, name, visibility: "workspace", created_by: "", created_at: "", updated_at: "", base_id: ID })
const refused = (status: number, data: unknown) => Object.assign(new Error("refused"), { response: { status, data } })

function deps(get: (url: string) => unknown, post: (url: string, body?: unknown) => unknown): BaseDeps & { post: ReturnType<typeof vi.fn> } {
  const p = vi.fn(async (url: string, body?: unknown) => post(url, body))
  return {
    call: { get: vi.fn(async (url: string) => get(url)) as BaseDeps["call"]["get"], post: p as BaseDeps["call"]["post"] },
    post: p,
    own: {},
    toast: vi.fn(),
    confirm: vi.fn(),
    openTable: vi.fn(),
    openBase: vi.fn(),
    closeBase: vi.fn(),
    refresh: vi.fn(),
    ago: () => "an hour ago",
  }
}
const homeOf = (more: Record<string, unknown> = {}, tables = [table("t-1", "Budget"), table("t-2", "Vendors")]) => () => ({ data: { data: { ...item(more), table_list: tables } } })

afterEach(cleanup)

describe("a base's home", () => {
  it("offers Share, Rename and Delete only to who may change it, and Delete only when it holds no table", async () => {
    render(<BaseHome deps={deps(homeOf({ can_change: false }), () => ({}))} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    await screen.findByRole("group", { name: "Base actions" })
    expect(screen.queryByRole("button", { name: /Share/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /Rename/ })).toBeNull()
    expect(screen.getByRole("button", { name: /Snapshots/ })).toBeTruthy()
    cleanup()
    render(<BaseHome deps={deps(homeOf(), () => ({}))} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    await screen.findByRole("button", { name: /Share/ })
    expect(screen.queryByRole("button", { name: /Delete/ })).toBeNull()
    cleanup()
    render(<BaseHome deps={deps(homeOf({ tables: 0 }, []), () => ({}))} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    expect(await screen.findByRole("button", { name: /Delete/ })).toBeTruthy()
  })

  it("never offers to delete or rename the Tables base", async () => {
    render(<BaseHome deps={deps(homeOf({ is_default: true, tables: 0 }, []), () => ({}))} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    await screen.findByRole("button", { name: /Share/ })
    expect(screen.queryByRole("button", { name: /Delete/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /Rename/ })).toBeNull()
  })

  it("says a base it can't open isn't there, without its name", async () => {
    render(<BaseHome deps={deps(() => Promise.reject(refused(404, { msg: "base not found" })), () => ({}))} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    expect(await screen.findByText(/isn't there, or it isn't shown to you/)).toBeTruthy()
    expect(screen.queryByText("Launch")).toBeNull()
  })

  it("closing it to the workspace says what it closes, and asks before sending confirm", async () => {
    let sent: unknown[] = []
    const d = deps(homeOf(), (_url, body) => {
      sent = [...sent, body]
      return (body as { confirm?: boolean }).confirm
        ? { data: { data: item({ visibility: "private" }) } }
        : Promise.reject(refused(409, { msg: "This closes 1 table to everyone in the workspace but the base's owner and admins, and 1 private table of 1 member to the member who made them: confirm to go on", loses: { workspace: true, maker: true, tables: 2, makers: 1 } }))
    })
    render(<BaseHome deps={d} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    fireEvent.click(await screen.findByRole("button", { name: /Share/ }))
    fireEvent.click(screen.getByRole("radio", { name: /Only you/ }))
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    // In the person's words from the server's counts: it counts tables the closer can't open, and never names them.
    expect(await screen.findByText("Others lose 2 tables: the workspace stops seeing the ones shown to it, and 1 person loses the private ones they made. Only the base's owner and admins keep them.")).toBeTruthy()
    expect(screen.queryByText(/confirm to go on/)).toBeNull()
    expect(sent).toEqual([{ visibility: "private", general_level: "edit", confirm: undefined }])
    // The red button names the change it makes, not a sheet's close (DESIGN-REVIEWER-3 item 12).
    expect(screen.queryByRole("button", { name: "Close it" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Make it private" }))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent[1]).toEqual({ visibility: "private", general_level: "edit", confirm: true })
  })

  it("offers Move only on the tables the person manages (AT17-7)", async () => {
    const tables = [{ ...table("t-1", "Budget"), can_manage: true }, table("t-2", "Vendors")]
    render(<BaseHome deps={deps(homeOf({}, tables), () => ({}))} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    expect(await screen.findByRole("button", { name: "Move Budget to another base" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Move Vendors to another base" })).toBeNull()
  })

  it("says how many tables it doesn't list, past the first by name (AT17-7)", async () => {
    render(<BaseHome deps={deps(homeOf({ tables: 612 }), () => ({}))} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    expect(await screen.findByText("The first 2 tables by name, of 612 you open: search the list for the rest")).toBeTruthy()
  })

  it("offers no snapshot to take without can_add, only the list (AT17-7, WX1)", async () => {
    const d = deps((url) => (url.endsWith("/snapshots") ? { data: { data: [] } } : homeOf({ can_add: false })()), () => ({}))
    render(<BaseHome deps={d} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    fireEvent.click(await screen.findByRole("button", { name: /Snapshots/ }))
    expect(await screen.findByText(/No snapshots yet/)).toBeTruthy()
    expect(document.querySelector("[data-snapshot-take]")).toBeNull()
    expect(screen.queryByRole("textbox")).toBeNull()
  })

  it("shows the guest-link refusal in words, with nothing to confirm", async () => {
    const d = deps(homeOf(), () => Promise.reject(refused(400, { msg: "Guests open 1 of its tables by link: stop those links first" })))
    render(<BaseHome deps={d} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    fireEvent.click(await screen.findByRole("button", { name: /Share/ }))
    fireEvent.click(screen.getByRole("radio", { name: /Only you/ }))
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(await screen.findByText(/stop those links first/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Make it private" })).toBeNull()
  })

  it("restores a snapshot only after its preview, which writes nothing", async () => {
    const snap = { id: "s-1", name: "Before Q3", at: "", created_by: "", tables: 2 }
    const answer = { tables: [{ table_id: "t-1", name: "Budget", result: { rows: 3, rows_back: 2, rows_removed: 1, cells: 0, skipped: 0 } }, { table_id: "t-2", name: "Vendors", result: { rows: 2, rows_back: 0, rows_removed: 0, cells: 4, skipped: 0 } }], skipped: 1 }
    const bodies: unknown[] = []
    const d = deps(
      (url) => (url.endsWith("/snapshots") ? { data: { data: [snap] } } : homeOf()()),
      (_url, body) => {
        bodies.push(body)
        return { data: { data: answer } }
      },
    )
    render(<BaseHome deps={d} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    fireEvent.click(await screen.findByRole("button", { name: /Snapshots/ }))
    fireEvent.click(await screen.findByRole("button", { name: "Restore Before Q3" }))
    expect(await screen.findByText("Restores 5 rows in 2 tables")).toBeTruthy()
    expect(screen.getByText("2 rows come back, 1 row goes")).toBeTruthy()
    expect(screen.getByText(/1 table you don't manage stays as it is/)).toBeTruthy()
    expect(bodies).toEqual([{ preview: true }])
    fireEvent.click(screen.getByRole("button", { name: "Restore" }))
    await waitFor(() => expect(bodies).toEqual([{ preview: true }, {}]))
  })
})

describe("moving a table to a base", () => {
  const bases = [item({ id: "b-0", name: "Tables", is_default: true }), item({ id: "b-1", name: "Private one", visibility: "private" }), item({ id: "b-2", name: "Closed", can_add: false })]

  it("offers only the bases the person may add to, never its own", () => {
    render(<MoveToBase deps={deps(() => ({}), () => ({}))} table={{ ...table("t-1", "Budget"), base_id: "b-0" } as DataTable} bases={bases as never} onClose={vi.fn()} />)
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual([expect.stringContaining("Private one")])
  })

  it("says what a move closes and moves on confirm", async () => {
    const d = deps(() => ({}), (_url, body) => ((body as { confirm?: boolean }).confirm ? { data: { data: {} } } : Promise.reject(refused(409, { msg: "closes", loses: { workspace: true } }))))
    render(<MoveToBase deps={d} table={{ ...table("t-1", "Budget"), base_id: "b-0" } as DataTable} bases={bases as never} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole("button", { name: "Move" }))
    expect(await screen.findByText(/won't see it in “Private one”/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Move anyway" }))
    await waitFor(() => expect(d.post).toHaveBeenLastCalledWith("/tables/t-1/move", { base_id: "b-1", confirm: true }, {}))
  })
})

describe("a restore in words", () => {
  it("counts the rows and the tables that change", () => {
    expect(restoreWords({ tables: [{ table_id: "a", name: "A", result: { rows: 0, rows_back: 0, rows_removed: 0, cells: 0, skipped: 0 } }], skipped: 0 })).toMatch(/^Nothing to restore/)
    expect(restoreWords({ tables: [{ table_id: "a", name: "A", result: { rows: 1, rows_back: 1, rows_removed: 0, cells: 0, skipped: 0 } }], skipped: 0 })).toBe("Restores 1 row in 1 table")
  })
})

// DESIGN-REVIEWER-3 (CR 4947): what a finger and an eye meet in the sheets.
// A class list holds what the built CSS draws; each case names its item.
const classes = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/)

describe("the sheets under a finger and in their words (CR 4947)", () => {
  it("draws the home's actions with a finger's 44px reach, set apart as a touch group (item 1a)", async () => {
    render(<BaseHome deps={deps(homeOf({ tables: 0 }, []), () => ({}))} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    const actions = await screen.findByRole("group", { name: "Base actions" })
    await screen.findByRole("button", { name: /Delete/ })
    expect(actions.getAttribute("data-touch-group")).toBe("32")
    const buttons = [...actions.querySelectorAll("button")]
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(["Share", "Snapshots", "Duplicate", "Rename", "Delete"])
    for (const b of buttons) expect(b.hasAttribute("data-touch-target"), `${b.textContent} reaches 44px`).toBe(true)
  })

  it("draws Delete red, at rest and on hover: no grey of the other actions is left to win by CSS order (item 1b)", async () => {
    render(<BaseHome deps={deps(homeOf({ tables: 0 }, []), () => ({}))} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    const del = classes(await screen.findByRole("button", { name: /Delete/ }))
    expect(del).toEqual(expect.arrayContaining(["text-danger-ink", "hover:text-danger-ink"]))
    expect(del).not.toContain("text-ink-2")
    expect(del).not.toContain("hover:text-ink")
    expect(classes(screen.getByRole("button", { name: /Snapshots/ }))).toEqual(expect.arrayContaining(["text-ink-2", "hover:text-ink"]))
  })

  it("makes Start here a 44px line that says it opens, with a chevron that turns (item 2)", async () => {
    render(<BaseHome deps={deps(homeOf(), () => ({}))} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    await screen.findByRole("group", { name: "Base actions" })
    const summary = document.querySelector("[data-base-guide] summary")
    expect(classes(summary)).toEqual(expect.arrayContaining(["flex", "min-h-11", "items-center"]))
    const chevron = summary?.querySelector("svg.lucide-chevron-right")
    expect(chevron, "a chevron in the summary").not.toBeNull()
    expect(classes(chevron!)).toEqual(expect.arrayContaining(["group-open:rotate-90", "motion-reduce:transition-none"]))
    // The band's padding is on its parts now, so the summary is its whole top line.
    expect(classes(document.querySelector("[data-base-guide]"))).not.toContain("py-3")
  })

  it("draws the home's table rows and Move's choices 44px tall on a touch screen (item 3)", async () => {
    render(<BaseHome deps={deps(homeOf(), () => ({}))} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    const tables = await screen.findByRole("region", { name: "Tables in this base" })
    const rows = [...tables.querySelectorAll("li > button")]
    expect(rows).toHaveLength(2)
    for (const r of rows) expect(classes(r)).toContain("pointer-coarse:min-h-11")
    cleanup()
    const bases = [item({ id: "b-0", name: "Tables", is_default: true }), item({ id: "b-1", name: "Private one", visibility: "private" })]
    render(<MoveToBase deps={deps(() => ({}), () => ({}))} table={{ ...table("t-1", "Budget"), base_id: "b-0" } as DataTable} bases={bases as never} onClose={vi.fn()} />)
    for (const r of screen.getAllByRole("radio")) expect(classes(r)).toContain("pointer-coarse:min-h-11")
  })

  it("copies the rows by the house checkbox, with its touch reach (item 5)", async () => {
    const d = deps(homeOf(), () => ({ data: { data: { base: item({ id: "b-9" }), tables: {}, rows: 0 } } }))
    render(<BaseHome deps={d} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    fireEvent.click(await screen.findByRole("button", { name: /Duplicate/ }))
    const box = screen.getByRole("checkbox", { name: /Copy the rows too/ })
    expect(box.hasAttribute("data-touch-target")).toBe(true)
    expect(box.getAttribute("data-state")).toBe("checked")
    fireEvent.click(box)
    expect(box.getAttribute("data-state")).toBe("unchecked")
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }))
    await waitFor(() => expect(d.post).toHaveBeenCalledWith(`/bases/${ID}/duplicate`, { name: "Copy of Launch", with_rows: false }, {}))
  })

  it("draws the home's lone Done as a dismissal, not the primary (item 6)", async () => {
    render(<BaseHome deps={deps(homeOf(), () => ({}))} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    await screen.findByRole("group", { name: "Base actions" })
    const done = screen.getByRole("button", { name: "Done" })
    expect(done.getAttribute("data-tone")).toBeNull()
    expect(classes(done)).not.toContain("bg-brand")
  })

  it("draws the emoji field 112px wide, not the sheet's width (item 8)", () => {
    render(<NewBase deps={deps(() => ({}), () => ({}))} onClose={vi.fn()} />)
    const field = classes(screen.getByRole("textbox", { name: "Or type an emoji" }))
    expect(field).toContain("w-28")
    expect(field).not.toContain("w-full")
  })

  it("draws Take as tall as the name field beside it (item 9)", async () => {
    const d = deps((url) => (url.endsWith("/snapshots") ? { data: { data: [] } } : homeOf()()), () => ({}))
    render(<BaseHome deps={d} id={ID} onClose={vi.fn()} onMove={vi.fn()} />)
    fireEvent.click(await screen.findByRole("button", { name: /Snapshots/ }))
    const take = classes(await screen.findByRole("button", { name: "Take" }))
    expect(classes(screen.getByRole("textbox", { name: "Snapshot name" }))).toContain("h-9")
    expect(take).toContain("h-9")
    expect(take).not.toContain("h-8")
  })

  it("says who sees a base as the picker that sets it does (item 11)", () => {
    expect(audienceOf({ visibility: "workspace", general_level: "edit", mine: true })).toBe("Everyone can add")
    expect(audienceOf({ visibility: "workspace", general_level: "view", mine: false })).toBe("Everyone can view")
    expect(audienceOf({ visibility: "private", general_level: "edit", mine: true })).toBe("Only you")
    expect(audienceOf({ visibility: "private", general_level: "edit", mine: false })).toBe("Private")
  })

  it("says what a close shuts who out of in the person's words, from the 409's counts (item 12)", () => {
    expect(closeWords({ workspace: true, tables: 1 })).toBe("1 table stops showing to the workspace; only the base's owner and admins keep it.")
    expect(closeWords({ workspace: true, maker: true, tables: 3 })).toBe("3 tables stop showing to the workspace; only the base's owner and admins keep them.")
    expect(closeWords({ maker: true, tables: 1, makers: 1 })).toBe("1 private table closes to the person who made it.")
    expect(closeWords({ maker: true, tables: 2, makers: 1 })).toBe("2 private tables close to the person who made them.")
    expect(closeWords({ maker: true, tables: 3, makers: 2 })).toBe("3 private tables close to the 2 people who made them.")
    expect(closeWords({ workspace: true, maker: true, tables: 4, makers: 2 })).toBe(
      "Others lose 4 tables: the workspace stops seeing the ones shown to it, and 2 people lose the private ones they made. Only the base's owner and admins keep them.",
    )
    // No count to say (a server that sent none): the server's own words stand.
    expect(closeWords({ workspace: true })).toBeNull()
  })
})
