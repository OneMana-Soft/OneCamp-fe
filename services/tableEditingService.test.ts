import { describe, expect, it, vi } from "vitest"

// The edit rules' write (gsheets-collab-05): the rules whole, as PUT
// /tables/{id}/edit-rules takes them, and the rules the server now keeps.

const put = vi.hoisted(() => vi.fn())
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: { put: (...a: unknown[]) => put(...a), post: vi.fn() },
}))

import { setTableEditRules } from "@/services/tableEditingService"

describe("setTableEditRules", () => {
  it("puts the rules whole to the table's edit-rules address and answers the server's", async () => {
    const kept = { rows_by: "owner_or_assignee", assignee_field: "f2", columns: { f1: ["u1"] } }
    put.mockResolvedValueOnce({ data: { data: kept, changed: true } })
    const sent = { rows_by: "owner_or_assignee" as const, assignee_field: "f2", columns: { f1: ["u1"] } }
    await expect(setTableEditRules("t1", sent)).resolves.toEqual(kept)
    expect(put).toHaveBeenCalledWith("/tables/t1/edit-rules", sent)
  })
})
