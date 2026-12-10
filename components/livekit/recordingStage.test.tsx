// A recording keeps the board on the stage (UXA6-2, item 26a). The recorder's
// page draws the board where the call draws it, as a guest's stage draws it
// (CallGuestBoardStage), opened with the recorder's own board token from the
// fragment: read-only, never fetched. Without one (the backend couldn't mint
// it), the recording draws the people while a board is up, as before. The page
// against a real LiveKit is e2e/callRecordingLayout.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render } from "@testing-library/react"
import type { ReactNode } from "react"

// LiveKit's room, as the recorder joins it: connected at once, as recorder-r1.
const connects: Array<{ url: string; token: string }> = []
vi.mock("livekit-client", async (importOriginal) => {
  const real = await importOriginal<typeof import("livekit-client")>()
  class FakeRoom {
    localParticipant = { identity: "recorder-r1" }
    metadata = ""
    on() {
      return this
    }
    off() {
      return this
    }
    async connect(url: string, token: string) {
      connects.push({ url, token })
    }
    async disconnect() {}
  }
  return { ...real, Room: FakeRoom }
})

// Who is in the room: Maya (who put the board up) and Ben, each with a camera.
const person = (identity: string, name: string) => ({ participant: { identity, name, isLocal: false }, source: "camera" })
let tracks: ReturnType<typeof person>[] = []
vi.mock("@livekit/components-react", () => ({
  RoomContext: { Provider: ({ children }: { children: ReactNode }) => <>{children}</> },
  RoomAudioRenderer: () => null,
  useTracks: () => tracks,
}))
// The room's metadata: the board on the stage, if any; a test changes it as the room would (newMeta).
let meta: Record<string, unknown> = {}
let newMeta: (m: Record<string, unknown>) => void = () => {}
vi.mock("./stageTracks", async () => {
  const { useState } = await import("react")
  return {
    useCallMetadata: () => {
      const [m, set] = useState(meta)
      newMeta = set
      return m
    },
    useStageSpeaker: () => null,
  }
})
// The recording's frame: egress's size unless a test says otherwise (jsdom measures nothing).
let box = { w: 1920, h: 1080 }
vi.mock("./StageGrid", async (importOriginal) => ({ ...(await importOriginal<typeof import("./StageGrid")>()), useContentBox: () => box }))
vi.mock("./TileBody", () => ({ TileBody: ({ trackRef }: { trackRef: { participant: { identity: string } } }) => <div data-tile={trackRef.participant.identity} /> }))
const boards: Record<string, unknown>[] = []
vi.mock("./CallGuestBoardStage", () => ({
  default: (p: Record<string, unknown>) => (boards.push(p), <div data-recorded-board={(p.board as { uuid: string }).uuid} />),
}))

const { RecordingStage } = await import("./RecordingStage")

const BOARD = { uuid: "b1", by: "maya", draw: "everyone", guests: true }

beforeEach(() => {
  box = { w: 1920, h: 1080 }
  tracks = [person("maya", "Maya Chen"), person("ben", "Ben Okafor")]
  meta = { board: BOARD }
})
afterEach(() => {
  cleanup()
  boards.length = 0
  connects.length = 0
  window.history.replaceState(null, "", "/call-recording-layout")
  vi.restoreAllMocks()
})

/** The page as egress opens it, with fragment, once it has joined the room. */
async function recorderOpens(fragment: string) {
  window.history.replaceState(null, "", `/call-recording-layout#${fragment}`)
  const said = vi.spyOn(console, "log").mockImplementation(() => {})
  await act(async () => {
    render(<RecordingStage />)
  })
  return said
}

describe("the recording's stage with a board up", () => {
  it("draws the board on the stage with the recorder's own token, read-only, and the people beside it", async () => {
    const said = await recorderOpens("lk=ws%3A%2F%2Flivekit%3A7880&t=lk-recorder&b=board-token")
    await vi.waitFor(() => expect(document.querySelector("[data-recorded-board='b1']")).toBeTruthy())
    const p = boards.at(-1)!
    expect(p).toMatchObject({ board: BOARD, presenter: "Maya Chen", recorderToken: "board-token", me: { identity: "recorder-r1" } })
    // The recorder's board token opens the board alone: never a guest's call token, never LiveKit's.
    expect(p.callToken).toBeUndefined()
    expect(connects).toEqual([{ url: "ws://livekit:7880", token: "lk-recorder" }])
    // The board in focus, everyone in the strip beside it, as the call draws it for someone who pinned nothing.
    expect(document.querySelector("[data-stage-layout]")).toHaveAttribute("data-stage-layout", "focus")
    expect([...document.querySelectorAll("[data-tile]")].map((t) => t.getAttribute("data-tile"))).toEqual(["maya", "ben"])
    expect(said).toHaveBeenCalledWith("START_RECORDING")
    // Read once: the token is in no address the page keeps.
    expect(window.location.href).not.toContain("board-token")
  })

  it("gives the board the whole stage at a phone's width, as the call does, the people in no strip", async () => {
    box = { w: 366, h: 820 }
    await recorderOpens("lk=ws%3A%2F%2Flivekit%3A7880&t=lk-recorder&b=board-token")
    await vi.waitFor(() => expect(document.querySelector("[data-recorded-board='b1']")).toBeTruthy())
    expect(document.querySelectorAll("[data-tile]")).toHaveLength(0)
  })

  it("draws the people while a board is up when it came with no board token, as before", async () => {
    await recorderOpens("lk=ws%3A%2F%2Flivekit%3A7880&t=lk-recorder")
    await vi.waitFor(() => expect(document.querySelectorAll("[data-tile]")).toHaveLength(2))
    expect(document.querySelector("[data-recorded-board]")).toBeNull()
    expect(boards).toHaveLength(0)
    expect(document.querySelector("[data-stage-layout]")).toHaveAttribute("data-stage-layout", "grid")
  })

  // CR 4990: a recording is an export of the call. The backend marks a board whose label keeps its exports in, and
  // refuses the recorder's token for it; the page draws the people for it, never a frame the token can't fill.
  it("draws the people for a board the stage marks kept from recordings, and opens nothing for it", async () => {
    meta = { board: { ...BOARD, kept_from_recordings: true } }
    await recorderOpens("lk=ws%3A%2F%2Flivekit%3A7880&t=lk-recorder&b=board-token")
    await vi.waitFor(() => expect(document.querySelectorAll("[data-tile]")).toHaveLength(2))
    expect(document.querySelector("[data-recorded-board]")).toBeNull()
    expect(boards).toHaveLength(0)
    expect(document.querySelector("[data-stage-layout]")).toHaveAttribute("data-stage-layout", "grid")
  })

  // DESIGN-REVIEWER-8: a board that doesn't open (refused, or never synced) never leaves an empty frame in a recording.
  it("draws the people for a board that didn't open, until the stage's board changes", async () => {
    await recorderOpens("lk=ws%3A%2F%2Flivekit%3A7880&t=lk-recorder&b=board-token")
    await vi.waitFor(() => expect(document.querySelector("[data-recorded-board='b1']")).toBeTruthy())
    act(() => (boards.at(-1)!.onUnavailable as (b: string) => void)("b1"))
    await vi.waitFor(() => expect(document.querySelectorAll("[data-tile]")).toHaveLength(2))
    expect(document.querySelector("[data-recorded-board]")).toBeNull()
    expect(document.querySelector("[data-stage-layout]")).toHaveAttribute("data-stage-layout", "grid")
    // Another board goes up: drawn.
    act(() => newMeta({ board: { ...BOARD, uuid: "b2" } }))
    await vi.waitFor(() => expect(document.querySelector("[data-recorded-board='b2']")).toBeTruthy())
    // The first comes back after it: asked again.
    act(() => newMeta({ board: BOARD }))
    await vi.waitFor(() => expect(document.querySelector("[data-recorded-board='b1']")).toBeTruthy())
    // A word about a board no longer up changes nothing.
    act(() => (boards.at(-1)!.onUnavailable as (b: string) => void)("b2"))
    expect(document.querySelector("[data-recorded-board='b1']")).toBeTruthy()
  })

  it("draws no board when none is up, whatever token it holds", async () => {
    meta = {}
    await recorderOpens("lk=ws%3A%2F%2Flivekit%3A7880&t=lk-recorder&b=board-token")
    await vi.waitFor(() => expect(document.querySelectorAll("[data-tile]")).toHaveLength(2))
    expect(document.querySelector("[data-recorded-board]")).toBeNull()
  })
})
