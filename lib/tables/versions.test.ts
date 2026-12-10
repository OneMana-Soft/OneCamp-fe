import { afterEach, describe, expect, it, vi } from "vitest"

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { get: (...a: unknown[]) => http.get(...a), post: (...a: unknown[]) => http.post(...a), patch: (...a: unknown[]) => http.patch(...a), delete: (...a: unknown[]) => http.delete(...a) } }))

import { OWN_ERRORS } from "@/lib/http/ownErrors"
import { deleteVersion, nameVersion, readVersions, renameVersion, type TableVersion } from "@/lib/tables/versions"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// A table's named versions (gsheets-collab-03 item 3, B15): a name on a time of
// its Row Ledger, listed newest first a page at a time; each call asks the
// server once and says why it was refused itself (OWN_ERRORS).

const v: TableVersion = {
  id: "v1",
  table_id: "t",
  name: "Before the launch",
  at: "2026-11-20T09:00:00.123456Z",
  created_by: "u1",
  created_at: "2026-11-20T09:00:00.123456Z",
  by_name: "Asha",
}

afterEach(() => Object.values(http).forEach((f) => f.mockReset()))

describe("a table's named versions", () => {
  it("reads the first page, then the next with the cursor exactly as the server gave it", async () => {
    http.get.mockResolvedValueOnce({ data: { data: { items: [v], more: true, next: "2026-11-20T09:00:00.123456Z|v1" } } })
    await expect(readVersions("t")).resolves.toEqual({ items: [v], more: true, next: "2026-11-20T09:00:00.123456Z|v1" })
    expect(http.get).toHaveBeenLastCalledWith("/tables/t/versions", OWN_ERRORS)
    http.get.mockResolvedValueOnce({ data: { data: { items: [], more: false } } })
    await readVersions("t", "2026-11-20T09:00:00.123456Z|v1")
    expect(http.get).toHaveBeenLastCalledWith(`/tables/t/versions?cursor=${encodeURIComponent("2026-11-20T09:00:00.123456Z|v1")}`, OWN_ERRORS)
  })

  it("reads an empty list when the server sends no items", async () => {
    http.get.mockResolvedValueOnce({ data: { data: { more: false } } })
    await expect(readVersions("t")).resolves.toEqual({ items: [], more: false })
  })

  it("names this moment, renames and deletes a version", async () => {
    http.post.mockResolvedValue({ data: { data: v } })
    await expect(nameVersion("t", "Before the launch")).resolves.toEqual(v)
    expect(http.post).toHaveBeenCalledWith("/tables/t/versions", { name: "Before the launch" }, OWN_ERRORS)
    http.patch.mockResolvedValue({ data: { data: { ...v, name: "Launch" } } })
    await expect(renameVersion("t", "v1", "Launch")).resolves.toEqual({ ...v, name: "Launch" })
    expect(http.patch).toHaveBeenCalledWith("/tables/t/versions/v1", { name: "Launch" }, OWN_ERRORS)
    http.delete.mockResolvedValue({ data: { data: v } })
    await deleteVersion("t", "v1")
    expect(http.delete).toHaveBeenCalledWith("/tables/t/versions/v1", OWN_ERRORS)
  })

  it("lets a refusal through for its own words", async () => {
    const refused = Object.assign(new Error("400"), { response: { status: 400, data: { msg: "Give the version a name" } } })
    http.post.mockRejectedValue(refused)
    await expect(nameVersion("t", " ")).rejects.toBe(refused)
  })
})
