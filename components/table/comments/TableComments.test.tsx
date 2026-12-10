import * as React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"
import type { TableField } from "@/services/tableService"

// One list of a table's comments (gsheets-collab-02): every thread on its rows
// and cells, open or resolved, newest first, each saying its row, its cell,
// its first words, who wrote them and how many comments it holds; a tap opens
// the row's record at that thread. Every state is said: loading, none, and a
// list that couldn't be read, with a way to try again.
let answer: { data?: unknown; isLoading?: boolean; isError?: unknown } = {}
const urls: string[] = []
const mutate = vi.fn()
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => {
    urls.push(url)
    return { ...answer, mutate }
  },
}))
const { get } = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { get } }))

const { TableCommentsList, TableCommentsDoor, openTableComments } = await import("./TableComments")

pinTestClock()

const fields: TableField[] = [
  { id: "name", table_id: "t1", name: "Name", type: "text", config: "{}", position: 0 },
  { id: "status", table_id: "t1", name: "Status", type: "text", config: "{}", position: 1 },
]
const item = (id: string, over: Record<string, unknown> = {}) => ({
  thread_id: id,
  row_id: "r1",
  row: "Acme",
  field: "status",
  status: "open",
  text: "Signed today",
  author_uuid: "u1",
  author_name: "Maya",
  comments: 3,
  at: "2026-11-26T09:00:00Z",
  ...over,
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  answer = {}
  urls.length = 0
})

describe("a table's comments", () => {
  it("lists each thread with its row, its cell, its first words and its count, and a tap opens it", () => {
    answer = { data: { msg: "ok", data: { items: [item("th1"), item("th2", { field: "", row: "Globex", comments: 1 })] } } }
    const onOpenThread = vi.fn()
    render(<TableCommentsList tableId="t1" fields={fields} status="open" onOpenThread={onOpenThread} />)
    expect(urls.at(-1)).toBe("/tables/t1/comments?status=open")
    const first = screen.getByRole("button", { name: /Acme/ })
    expect(first.textContent).toContain("On Status")
    expect(first.textContent).toContain("Signed today")
    expect(first.textContent).toContain("Maya")
    expect(first.textContent).toContain("3 comments")
    expect(screen.getByRole("button", { name: /Globex/ }).textContent).toContain("On this row")
    fireEvent.click(first)
    expect(onOpenThread).toHaveBeenCalledWith("r1", "th1")
  })

  it("says when there are none", () => {
    answer = { data: { msg: "ok", data: { items: [] } } }
    render(<TableCommentsList tableId="t1" fields={fields} status="resolved" onOpenThread={vi.fn()} />)
    expect(urls.at(-1)).toBe("/tables/t1/comments?status=resolved")
    expect(screen.getByText(/no resolved comments/i)).toBeTruthy()
  })

  it("says when the list couldn't be read, and tries again", () => {
    answer = { isError: new Error("offline") }
    render(<TableCommentsList tableId="t1" fields={fields} status="open" onOpenThread={vi.fn()} />)
    expect(screen.getByText(/couldn't load/i)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /try again/i }))
    expect(mutate).toHaveBeenCalled()
  })

  it("says it's loading", () => {
    answer = { isLoading: true }
    render(<TableCommentsList tableId="t1" fields={fields} status="open" onOpenThread={vi.fn()} />)
    expect(screen.getByRole("status").textContent).toMatch(/loading/i)
  })
})

// The page draws the Comments button alone; whether the comments are open is
// the door's (TableCommentsDoor), so the table's first load carries none of it.
describe("the table's comments, opened by its Comments button", () => {
  const list = () => screen.queryByText("Every thread on this table's rows and cells, newest first.")

  it("open for their own table alone, and Done closes them", () => {
    answer = { data: { msg: "ok", data: { items: [] } } }
    render(<TableCommentsDoor tableId="t1" fields={fields} onOpenThread={vi.fn()} />)
    expect(list()).toBeNull()
    act(() => openTableComments("t2"))
    expect(list()).toBeNull()
    act(() => openTableComments("t1"))
    expect(list()).not.toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    expect(list()).toBeNull()
  })

  it("open when the button was pressed before the door was drawn, once", () => {
    answer = { data: { msg: "ok", data: { items: [] } } }
    openTableComments("t1")
    const first = render(<TableCommentsDoor tableId="t1" fields={fields} onOpenThread={vi.fn()} />)
    expect(list()).not.toBeNull()
    first.unmount()
    render(<TableCommentsDoor tableId="t1" fields={fields} onOpenThread={vi.fn()} />)
    expect(list()).toBeNull()
  })

  it("close when a thread is chosen, and open its row's record at it", () => {
    answer = { data: { msg: "ok", data: { items: [item("th1")] } } }
    const onOpenThread = vi.fn()
    render(<TableCommentsDoor tableId="t1" fields={fields} onOpenThread={onOpenThread} />)
    act(() => openTableComments("t1"))
    fireEvent.click(screen.getByRole("button", { name: /Acme/ }))
    expect(onOpenThread).toHaveBeenCalledWith("r1", "th1")
    expect(list()).toBeNull()
  })

  // Open and Resolved are two lists: a Show more that failed under one is
  // never said under the other.
  it("keep a failed Show more to the list it failed in", async () => {
    answer = { data: { msg: "ok", data: { items: [item("th1")], next: "c1" } } }
    get.mockRejectedValueOnce(new Error("offline"))
    render(<TableCommentsDoor tableId="t1" fields={fields} onOpenThread={vi.fn()} />)
    act(() => openTableComments("t1"))
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Show more" }))
    })
    expect(get).toHaveBeenCalledWith("/tables/t1/comments?status=open&before=c1")
    expect(screen.queryByText(/Couldn.t load more/)).not.toBeNull()
    fireEvent.click(screen.getByRole("radio", { name: "Resolved" }))
    expect(urls.at(-1)).toBe("/tables/t1/comments?status=resolved")
    expect(screen.queryByText(/Couldn.t load more/)).toBeNull()
    expect(screen.getByRole("button", { name: "Show more" })).toBeTruthy()
  })
})
