import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react"

// UX review A20: a linked doc's or board's 22 px x unlinked it at one tap,
// with no way back. An unlink that lands offers Undo, which links the same
// item again; one the server refused offers nothing. The x is a full touch
// target on a phone.

const { undos } = vi.hoisted(() => ({ undos: [] as { title: string; undo: () => Promise<unknown>; description?: string }[] }))
vi.mock("@/services/restoreService", () => ({ offerUndo: (title: string, undo: () => Promise<unknown>, description?: string) => void undos.push({ title, undo, description }) }))
vi.mock("@/lib/navigation/appRouter", () => ({ useAppRouter: () => ({ push: vi.fn() }) }))
const { makeRequest, toast } = vi.hoisted(() => ({ makeRequest: vi.fn(), toast: vi.fn() }))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest, isSubmitting: false }) }))
vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({ data: { data: { docs: [], boards: [] } }, isLoading: false, isError: undefined, mutate: vi.fn() }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))

const { LinkedItemsList } = await import("./LinkedItemsSection")
const { useEntityLinks } = await import("@/services/entityLinkService")

afterEach(() => {
  cleanup()
  undos.length = 0
  makeRequest.mockReset()
  toast.mockReset()
})

const docs = [{ doc_uuid: "d1", doc_title: "Launch brief" }]
const boards = [{ board_uuid: "b1", board_title: "Roadmap" }]

describe("unlinking a doc or a board", () => {
  it("offers Undo, which links the same item again", async () => {
    const onRemove = vi.fn(async () => true)
    const onRelink = vi.fn(async () => true)
    render(<LinkedItemsList docs={docs} boards={boards} canEdit onRemove={onRemove} onRelink={onRelink} />)
    const [doc, board] = screen.getAllByRole("button", { name: "Unlink" })
    expect(doc.hasAttribute("data-touch-target")).toBe(true)
    await act(async () => fireEvent.click(board))
    expect(onRemove).toHaveBeenCalledWith("board", "b1")
    await vi.waitFor(() => expect(undos).toHaveLength(1))
    expect(undos[0]).toMatchObject({ title: "Unlinked “Roadmap”", description: "The board itself stays as it is." })
    await undos[0].undo()
    expect(onRelink).toHaveBeenCalledWith("board", "b1", true)
  })

  it("offers nothing when the server refused the unlink", async () => {
    const onRemove = vi.fn(async () => false)
    render(<LinkedItemsList docs={docs} boards={[]} canEdit onRemove={onRemove} onRelink={vi.fn()} />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Unlink" })))
    expect(onRemove).toHaveBeenCalledWith("doc", "d1")
    await act(async () => {})
    expect(undos).toEqual([])
  })
})

// What the list's Undo leans on (services/entityLinkService): an unlink says
// whether it landed, and the relink an Undo sends throws its failure for the
// Undo's own toast to say, instead of a second toast of its own.
describe("the links' writes", () => {
  it("say whether they landed, and a quiet relink throws its failure", async () => {
    const { result } = renderHook(() => useEntityLinks("task", "t1"))
    makeRequest.mockResolvedValueOnce({ docs: [], boards: [] })
    expect(await result.current.removeLink("doc", "d1")).toBe(true)
    makeRequest.mockRejectedValueOnce(new Error("offline"))
    expect(await result.current.removeLink("doc", "d1")).toBe(false)
    makeRequest.mockRejectedValueOnce(new Error("offline"))
    await expect(result.current.addLink("doc", "d1", true)).rejects.toThrow("offline")
    expect(toast).toHaveBeenCalledTimes(1)
    makeRequest.mockRejectedValueOnce(new Error("offline"))
    expect(await result.current.addLink("doc", "d1")).toBe(false)
    expect(toast).toHaveBeenCalledTimes(2)
  })
})
