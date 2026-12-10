import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import type { TableField } from "@/services/tableService"
import type { TableEditRules } from "@/lib/tables/editLocks"
import { pinTestClock } from "@/lib/testing/testClock"
import { wasSaid } from "@/lib/http/writeSaid"

// A table's edit rules in its Share dialog (gsheets-collab-05, airtable-15's
// write side): its owner and admins read them (GET /tables/{id}/edit-rules)
// and set them whole (PUT), each change the server's at once.

pinTestClock()

const setTableEditRules = vi.fn()
vi.mock("@/services/tableEditingService", () => ({ setTableEditRules: (...a: unknown[]) => setTableEditRules(...a), setTableEditing: vi.fn() }))
// Who a search for people finds (ShareTokenInvite): no one unless a test says.
const found: unknown[] = []
vi.mock("@/services/docChromeService", () => ({ searchPeople: vi.fn(async () => found) }))
// What each read answers, by its key; a key with no answer is still loading.
const reads: Record<string, { data?: unknown; isLoading?: boolean; isError?: unknown }> = {}
const keys: string[] = []
const mutate = vi.fn()
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => {
    keys.push(url)
    return { mutate, ...(reads[url] ?? { data: undefined, isLoading: url !== "" }) }
  },
  // A person's face (ShareUserRow's avatar): none in a test.
  useMediaFetch: () => ({ data: undefined }),
}))
// The toast a failed read raises when nothing on screen says it.
const toast = vi.hoisted(() => vi.fn(() => ({ id: "t", dismiss: () => {}, update: () => {} })))
vi.mock("@/hooks/use-toast", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/hooks/use-toast")>()), toast }))

const { EditRules, editRulesKey } = await import("@/components/table/EditRules")
const { GetEndpointUrl } = await import("@/services/endPoints")
const { READ_FAILURE_BEAT_MS, tellReadFailure } = await import("@/lib/http/loadFailure")

const field = (id: string, name: string, type: TableField["type"] = "text"): TableField => ({ id, table_id: "t1", name, type, config: "{}", position: 0 })
const fields = [field("item", "Item"), field("budget", "Budget", "number"), field("owner", "Owner", "people")]
const people = { users: [{ user_uuid: "ana", user_name: "Ana Rao", user_email_id: "ana@x.test", user_profile_object_key: "" }] }
const given = (rules: TableEditRules) => {
  reads[editRulesKey("t1")] = { data: { data: rules } }
  reads[GetEndpointUrl.GetAllUser] = { data: people }
}

afterEach(() => {
  cleanup()
  setTableEditRules.mockReset()
  mutate.mockReset()
  keys.length = 0
  found.length = 0
  for (const k of Object.keys(reads)) delete reads[k]
})

describe("reading a table's edit rules", () => {
  it("reads them from the table's edit-rules address", () => {
    expect(editRulesKey("t1")).toBe("/tables/t1/edit-rules")
    given({ rows_by: "anyone", columns: { budget: ["ana"] } })
    render(<EditRules tableId="t1" fields={fields} isPrivate={false} />)
    expect(keys).toContain("/tables/t1/edit-rules")
    const card = document.querySelector('[data-locked-column="budget"]') as HTMLElement
    expect(within(card).getByText("Ana Rao")).toBeTruthy()
    expect(within(card).getByText(/Budget/)).toBeTruthy()
  })

  it("says so while they load, when they fail, and with none set", () => {
    const first = render(<EditRules tableId="t1" fields={fields} isPrivate={false} />)
    expect(document.querySelector('[data-edit-rules="loading"]')).not.toBeNull()
    first.unmount()
    reads[editRulesKey("t1")] = { isError: new Error("down") }
    const second = render(<EditRules tableId="t1" fields={fields} isPrivate={false} />)
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(mutate).toHaveBeenCalled()
    second.unmount()
    given({ rows_by: "anyone", columns: {} })
    render(<EditRules tableId="t1" fields={fields} isPrivate={false} />)
    expect(screen.getByText(/No column is locked/)).toBeTruthy()
  })

  it("says a failed read in their room, so the read raises no toast besides", () => {
    // The pinned clock's mocked date first gives way to fake timers (the read's beat).
    vi.useRealTimers()
    vi.useFakeTimers()
    toast.mockClear()
    const failure ={ response: { status: 500 }, config: { method: "get", url: editRulesKey("t1") } }
    reads[editRulesKey("t1")] = { isError: failure }
    render(<EditRules tableId="t1" fields={fields} isPrivate={false} />)
    expect(document.querySelector('[data-edit-rules="error"]')).not.toBeNull()
    tellReadFailure(failure)
    act(() => {
      vi.advanceTimersByTime(READ_FAILURE_BEAT_MS + 10)
    })
    expect(toast).not.toHaveBeenCalled()
  })

  it("says it's offline in their room when the read fails offline, with no Try again", () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    try {
      reads[editRulesKey("t1")] = { isError: new Error("Network Error") }
      render(<EditRules tableId="t1" fields={fields} isPrivate={false} />)
      expect(document.querySelector('[data-edit-rules="offline"]')).not.toBeNull()
      expect(document.querySelector('[data-edit-rules="error"]')).toBeNull()
      expect(screen.getByText("You're offline. The edit rules show once you're back.")).toBeTruthy()
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
    } finally {
      online.mockRestore()
    }
  })

  it("asks nothing for a private table, which takes no rules, and says why", () => {
    render(<EditRules tableId="t1" fields={fields} isPrivate />)
    expect(keys.filter((k) => k !== "")).toEqual([])
    expect(screen.getByText(/Share it with the workspace/)).toBeTruthy()
  })
})

describe("changing a table's edit rules", () => {
  const pick = async (trigger: RegExp, option: RegExp) => {
    fireEvent.keyDown(screen.getByRole("button", { name: trigger }), { key: "Enter" })
    await act(async () => {
      fireEvent.click(await screen.findByRole("menuitem", { name: option }))
    })
  }

  it("sends the rules whole: a row rule with the column its people come from", async () => {
    given({ rows_by: "anyone", columns: { budget: ["ana"] } })
    setTableEditRules.mockImplementation(async (_id: string, r: TableEditRules) => r)
    render(<EditRules tableId="t1" fields={fields} isPrivate={false} />)
    await pick(/Anyone who edits it/, /Only a row's own people/)
    expect(setTableEditRules).toHaveBeenLastCalledWith("t1", { rows_by: "owner_or_assignee", columns: { budget: ["ana"] } })
    await pick(/No people column/, /^Owner/)
    expect(setTableEditRules).toHaveBeenLastCalledWith("t1", { rows_by: "owner_or_assignee", assignee_field: "owner", columns: { budget: ["ana"] } })
  })

  it("locks a column to no one yet, and unlocks one", async () => {
    given({ rows_by: "anyone", columns: { budget: ["ana"] } })
    setTableEditRules.mockImplementation(async (_id: string, r: TableEditRules) => r)
    render(<EditRules tableId="t1" fields={fields} isPrivate={false} />)
    await pick(/Lock a column/, /^Item/)
    expect(setTableEditRules).toHaveBeenLastCalledWith("t1", { rows_by: "anyone", columns: { budget: ["ana"], item: [] } })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Unlock Budget" }))
    })
    expect(setTableEditRules).toHaveBeenLastCalledWith("t1", { rows_by: "anyone", columns: { item: [] } })
  })

  it("keeps what it showed when the server refuses a change (the request's toast says why)", async () => {
    given({ rows_by: "anyone", columns: {} })
    setTableEditRules.mockRejectedValue({ response: { status: 400, data: { msg: "A table can lock at most 50 columns, each to at most 50 people." } } })
    render(<EditRules tableId="t1" fields={fields} isPrivate={false} />)
    await pick(/Lock a column/, /^Item/)
    expect(document.querySelector('[data-locked-column="item"]')).toBeNull()
  })

  // CR-617 L5: people picked to add to a locked column, whom the server
  // refuses, stay picked to try again; its words show once, under the input
  // (claimed, so no request toast says them again).
  it("keeps the people picked when the server refuses them, and says why once", async () => {
    given({ rows_by: "anyone", columns: { budget: ["ana"] } })
    found.push({ user_uuid: "ben", user_name: "Ben Ito", user_email_id: "ben@x.test", user_profile_object_key: "" })
    const WORDS = "A table can lock at most 50 columns, each to at most 50 people."
    const refusal = { response: { status: 400, data: { msg: WORDS } } }
    setTableEditRules.mockRejectedValue(refusal)
    render(<EditRules tableId="t1" fields={fields} isPrivate={false} />)
    fireEvent.change(screen.getByRole("combobox", { name: "Add people" }), { target: { value: "be" } })
    fireEvent.click(await screen.findByRole("option", { name: /Ben Ito/ }))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Invite" })))
    expect(setTableEditRules).toHaveBeenCalledWith("t1", { rows_by: "anyone", columns: { budget: ["ana", "ben"] } })
    expect(document.querySelectorAll("[data-share-chip]")).toHaveLength(1)
    expect(screen.getByRole("button", { name: "Invite" })).toBeTruthy()
    expect(screen.getAllByText(WORDS)).toHaveLength(1)
    expect(wasSaid(refusal)).toBe(true)
  })
})
