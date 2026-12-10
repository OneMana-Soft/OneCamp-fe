import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { pinTestClock, TEST_TODAY } from "@/lib/testing/testClock"

// A board's version history says when its versions couldn't be read, with Try
// again, rather than "No versions yet" over a board that has them. A version is
// previewed, read-only, before it is restored, or restored into a copy (miro-35).

pinTestClock()

const mutate = vi.fn()
let fetched: { data?: unknown; isLoading: boolean; isError?: unknown } = { isLoading: false }
let fetchedWith: unknown[] = []
let previewed: { data?: unknown; isLoading: boolean; isError?: unknown } = { isLoading: false }
let previewedWith = ""
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (...args: unknown[]) => {
    if (String(args[0]).includes("/board/getBoardSnapshot?")) {
      previewedWith = String(args[0])
      return { ...previewed, mutate }
    }
    fetchedWith = args
    return { ...fetched, mutate }
  },
}))
const makeRequest = vi.fn()
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest, isSubmitting: false }) }))
const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))
const toast = vi.fn()
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
const exportToSvg = vi.fn(async () => document.createElementNS("http://www.w3.org/2000/svg", "svg"))
vi.mock("@excalidraw/excalidraw", () => ({ exportToSvg }))

import { OWN_ERRORS } from "@/lib/axiosInstance"
import { BoardVersionHistoryDialog } from "./boardVersionHistoryDialog"

const dialog = () => render(<BoardVersionHistoryDialog open onOpenChange={() => {}} boardId="b1" />)
const refused = (status: number, msg?: string) => Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status, data: msg ? { msg } : {} } })
// A server without the route yet: chi's own bare 404, no envelope.
const bare404 = () => Object.assign(new Error("Request failed with status code 404"), { isAxiosError: true, response: { status: 404, data: "404 page not found" } })
const offline = () => Object.assign(new Error("Network Error"), { isAxiosError: true })
const footer = () => within(document.querySelector("[data-dialog-footer]") as HTMLElement)

afterEach(() => {
  cleanup()
  fetched = { isLoading: false }
  fetchedWith = []
  mutate.mockReset()
  previewed = { isLoading: false }
  previewedWith = ""
  makeRequest.mockReset()
  push.mockReset()
  toast.mockReset()
  exportToSvg.mockClear()
})

const kept = { id: "v1", element_count: 2, state_bytes: 10, reason: "interval", created_at: new Date(TEST_TODAY.getTime() - 3 * 3600_000).toISOString() }
const note = { id: "n1", type: "rectangle", x: 0, y: 0, width: 100, height: 100, isDeleted: false }
const openPreview = () => {
  fetched = { isLoading: false, data: { data: [kept] } }
  previewed = { isLoading: false, data: { data: { id: "v1", created_at: kept.created_at, elements: [note], files: [{ id: "f1", objectUuid: "o1", mimeType: "image/png" }] } } }
  dialog()
  fireEvent.click(screen.getByRole("button", { name: /preview/i }))
}

describe("a board's version, before it is restored", () => {
  it("is drawn read-only from the server's version, its pictures through the board's file route, and nothing is restored", async () => {
    openPreview()
    expect(previewedWith).toBe("/board/getBoardSnapshot?board_uuid=b1&snapshot_id=v1")
    await waitFor(() => expect(screen.getByRole("img", { name: /as it was in this version/i })).toBeTruthy())
    const drawn = (exportToSvg.mock.calls[0] as unknown[])[0] as { elements: unknown[]; files: Record<string, { dataURL: string }> }
    expect(drawn.elements).toEqual([note])
    expect(drawn.files.f1.dataURL).toMatch(/\/board\/getBoardAttachment\/b1\/o1$/)
    expect(makeRequest).not.toHaveBeenCalled()
    expect(screen.getByRole("button", { name: /restore this version/i })).toBeTruthy()
    expect(screen.getByRole("button", { name: /restore into a copy/i })).toBeTruthy()
  })

  it("goes back to the list without restoring anything, by the Back in its pinned footer", () => {
    openPreview()
    fireEvent.click(footer().getByRole("button", { name: /back/i }))
    expect(screen.getByRole("button", { name: /preview/i })).toBeTruthy()
    expect(makeRequest).not.toHaveBeenCalled()
  })

  it("restores the board to the version it shows", () => {
    makeRequest.mockResolvedValue({})
    openPreview()
    fireEvent.click(screen.getByRole("button", { name: /restore this version/i }))
    expect(makeRequest).toHaveBeenCalledWith(expect.objectContaining({ apiEndpoint: "/board/restoreBoardSnapshot", payload: { board_uuid: "b1", snapshot_id: "v1" } }))
  })

  it("restores it into a copy, a board of the person's own, and opens the copy", async () => {
    makeRequest.mockResolvedValue({ board_uuid: "b2" })
    openPreview()
    fireEvent.click(screen.getByRole("button", { name: /restore into a copy/i }))
    expect(makeRequest).toHaveBeenCalledWith(expect.objectContaining({ apiEndpoint: "/board/copyBoardSnapshot", payload: { board_uuid: "b1", snapshot_id: "v1" } }))
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app/board/b2"))
  })

  it("says the version couldn't be read, with the server's reason, and tries again", () => {
    fetched = { isLoading: false, data: { data: [kept] } }
    previewed = { isLoading: false, isError: refused(403, "Only the board's editors can open its versions.") }
    dialog()
    fireEvent.click(screen.getByRole("button", { name: /preview/i }))
    expect(screen.getByText(/only the board's editors can open its versions/i)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /try again/i }))
    expect(mutate).toHaveBeenCalled()
  })

  // CR-698 F3: a web can reach a server without the preview's route yet (the demo's web deploys before its server).
  const previewRefused = (isError: unknown) => {
    fetched = { isLoading: false, data: { data: [kept] } }
    previewed = { isLoading: false, isError }
    dialog()
    fireEvent.click(screen.getByRole("button", { name: /preview/i }))
  }
  const NOT_HERE = "Previewing a version isn't available on this server yet."

  it.each([
    ["a bare 404", bare404],
    ["a 405", () => refused(405)],
  ])("says calmly that previewing isn't on this server yet for %s, with nothing to try again", (_, error) => {
    previewRefused(error())
    expect(screen.getByText(NOT_HERE)).toBeTruthy()
    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.queryByRole("button", { name: /try again/i })).toBeNull()
  })

  it("keeps the server's own words for a 404 that gives them", () => {
    previewRefused(refused(404, "That version belongs to another board."))
    expect(screen.getByText("That version belongs to another board.")).toBeTruthy()
    expect(screen.queryByText(NOT_HERE)).toBeNull()
  })

  it.each([
    ["offline", offline],
    ["a 503", () => refused(503)],
  ])("says once that the version couldn't load when %s, and tries again", (_, error) => {
    previewRefused(error())
    expect(screen.getAllByRole("alert")).toHaveLength(1)
    expect(screen.getByText("Couldn't load this version")).toBeTruthy()
    expect(screen.queryByText(NOT_HERE)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /try again/i }))
    expect(mutate).toHaveBeenCalled()
  })

  // The copy's refusal is said in one toast, the dialog's own (the request stays quiet): an older server calmly.
  const copyRefused = async (error: unknown) => {
    makeRequest.mockRejectedValue(error)
    openPreview()
    fireEvent.click(screen.getByRole("button", { name: /restore into a copy/i }))
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
    expect(makeRequest).toHaveBeenCalledWith(expect.objectContaining({ apiEndpoint: "/board/copyBoardSnapshot", showErrorToast: false }))
    expect(push).not.toHaveBeenCalled()
  }

  it("says calmly that restoring into a copy isn't on this server yet, for a bare 404", async () => {
    await copyRefused(bare404())
    expect(toast).toHaveBeenCalledWith({ title: "Restoring into a copy isn't available on this server yet." })
  })

  it("keeps the server's own words for a copy refused with them", async () => {
    await copyRefused(refused(404, "That version belongs to another board."))
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: "That version belongs to another board." }))
  })

  // CR-698 N1: the refusal was said in a toast; it goes no further.
  it.each([/restore into a copy/i, /restore this version/i])("leaves no unhandled rejection when %s is refused", async (name) => {
    const unhandled = vi.fn()
    process.on("unhandledRejection", unhandled)
    try {
      makeRequest.mockRejectedValue(refused(500))
      openPreview()
      fireEvent.click(screen.getByRole("button", { name }))
      await waitFor(() => expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(false))
      await new Promise((r) => setTimeout(r, 20))
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off("unhandledRejection", unhandled)
    }
  })

  it("says an empty version is empty rather than drawing nothing", () => {
    fetched = { isLoading: false, data: { data: [kept] } }
    previewed = { isLoading: false, data: { data: { id: "v1", created_at: kept.created_at, elements: [], files: [] } } }
    dialog()
    fireEvent.click(screen.getByRole("button", { name: /preview/i }))
    expect(screen.getByText(/nothing was on the board in this version/i)).toBeTruthy()
    expect(exportToSvg).not.toHaveBeenCalled()
  })
})

describe("a board's version history", () => {
  it("says the versions couldn't be read, and tries again, instead of saying there are none", () => {
    fetched = { isLoading: false, isError: refused(500) }
    dialog()
    expect(screen.getByText("Couldn't load this board's history")).toBeTruthy()
    expect(screen.queryByText("No versions yet")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /try again/i }))
    expect(mutate).toHaveBeenCalled()
  })

  it("raises no toast for a failed read, which it says in the list's place", () => {
    dialog()
    expect(fetchedWith[3]).toBe(OWN_ERRORS)
  })

  it("gives the server's own reason when it refused", () => {
    fetched = { isLoading: false, isError: refused(403, "You can't see this board's history.") }
    dialog()
    expect(screen.getByText("You can't see this board's history.")).toBeTruthy()
  })

  it("keeps the versions it has when a later read fails", () => {
    fetched = { isLoading: false, isError: refused(500), data: { data: [{ id: "s1", reason: "interval", created_at: new Date().toISOString(), element_count: 3 }] } }
    dialog()
    expect(screen.queryByText("Couldn't load this board's history")).toBeNull()
    expect(screen.getByText("Auto-saved")).toBeTruthy()
  })

  it("still says there are none when the read worked and found none", () => {
    fetched = { isLoading: false, data: { data: [] } }
    dialog()
    expect(screen.getByText("No versions yet")).toBeTruthy()
  })
})
