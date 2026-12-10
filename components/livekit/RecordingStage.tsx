"use client"

// The call's stage as its recording draws it (H3, meet-17): LiveKit's egress
// opens /call-recording-layout in its own Chrome and records the page from the
// moment it says START_RECORDING, until it says END_RECORDING.
//
// - The way in is the recorder's ticket in the address's fragment
//   (lib/calls/recorderTicket), read once; the address is then the bare path.
//   Without one the page draws nothing, connects nowhere and never says
//   START_RECORDING, and egress records again on LiveKit's own grid.
// - It joins as the egress recorder (hidden, subscribe-only): it publishes
//   nothing, and draws everyone but itself.
// - The stage is the call's: the same builder (roomStageLayout) as the call
//   with no pin, the first page and the mode the call takes by itself
//   (recordingView), drawn by the call's own grid, focus and strip, and its
//   own tile (TileBody) without the tile's controls.
// - One theme: the call's own dark stage (CALL_SURFACE), whatever the
//   recording Chrome's colour scheme, as everyone on the call sees it.
// - The call's gutter (STAGE_INSET) on every side: no pills, no dock.
// - The board on the stage (UXA6-2, item 26a) is drawn where the call draws
//   it, as a guest's stage draws it (CallGuestBoardStage), with the
//   recorder's own board token from the fragment: read-only, the board on
//   this call's stage alone, while the call, its recording and this recorder
//   are there. Loaded when a board first goes up. The people are drawn instead
//   for a board the stage marks kept from recordings (its label keeps its
//   exports in: the backend refuses the token for it), and for one that
//   didn't open (refused, or never synced), until the stage's board changes:
//   never an empty frame.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import { RoomAudioRenderer, RoomContext, useTracks, type TrackReferenceOrPlaceholder } from "@livekit/components-react"
import { Room, RoomEvent, Track } from "livekit-client"
import { useHostPill } from "@/components/error/pillPlace"
import { boardKey, presentationOrder, recordingView, roomStageLayout, stageKey, type RoomStage, type StageKey } from "@/lib/calls/stageLayout"
import { readRecorderTicket, type RecorderTicket } from "@/lib/calls/recorderTicket"
import { TRANSCRIBER_IDENTITY } from "@/lib/calls/signals"
import { lazyPiece } from "@/lib/lazy/lazyPiece"
import { cn } from "@/lib/utils/helpers/cn"
import { STAGE_PLACE, StageFocus, StageGrid, StageMore, useContentBox } from "./StageGrid"
import { TileBody, type TileSize } from "./TileBody"
import { CALL_SURFACE, STAGE_INSET } from "./callSurface"
import { useCallMetadata, useStageSpeaker } from "./stageTracks"

// The board's canvas, a chunk of its own: loaded when a board first goes up, so the page's first load carries none of it.
// Through lazyPiece, which the page's first load already holds (next/dynamic's loader would add its own), and which asks
// again when the browser is back online.
const CallGuestBoardStage = lazyPiece(() => import("./CallGuestBoardStage"))

/** Where the page is: no ticket (idle), joining, refused or cut off before it drew (failed), drawing (live), or the call gone (ended). */
type Phase = "idle" | "connecting" | "failed" | "live" | "ended"

/** What egress waits for before it records, and what stops it (LiveKit's template protocol). */
const START = "START_RECORDING"
const END = "END_RECORDING"
/** Egress reads the page's console. */
const say = (word: string) => console.log(word)

const trackKey = (t: TrackReferenceOrPlaceholder) => stageKey(t.participant.identity, t.source)
const nothing = () => {}

export function RecordingStage() {
  const [phase, setPhase] = useState<Phase>("idle")
  const [room, setRoom] = useState<Room | null>(null)
  // The recorder's own board token, from the same fragment (none when the backend couldn't mint one).
  const [boardToken, setBoardToken] = useState<string | undefined>(undefined)
  const ticket = useRef<RecorderTicket | null | undefined>(undefined)
  const said = useRef({ start: false, end: false })
  // The connection pill (OfflineNotice) stands down, as under a shell that draws it: a recording shows no chrome.
  useHostPill()

  useEffect(() => {
    // Read once, then the address is the bare path: the token is in no history entry and no copy of the address.
    if (ticket.current === undefined) {
      ticket.current = readRecorderTicket(window.location.hash)
      if (window.location.hash || window.location.search) window.history.replaceState(null, "", window.location.pathname)
    }
    const way = ticket.current
    if (!way) return
    const joining = new Room({ adaptiveStream: true })
    let on = true
    setPhase("connecting")
    joining.on(RoomEvent.Disconnected, () => {
      if (on) setPhase((p) => (p === "live" ? "ended" : "failed"))
    })
    joining.connect(way.url, way.token, { autoSubscribe: true }).then(
      () => {
        if (!on) return
        setBoardToken(way.board)
        setRoom(joining)
        setPhase("live")
      },
      () => {
        if (on) setPhase("failed")
      },
    )
    return () => {
      on = false
      void joining.disconnect()
    }
  }, [])

  // START once the stage has drawn its first frame; END once, when the call is gone, so egress stops.
  const drawn = useCallback(() => {
    if (said.current.start) return
    said.current.start = true
    say(START)
  }, [])
  useEffect(() => {
    if (phase !== "ended" || !said.current.start || said.current.end) return
    said.current.end = true
    say(END)
  }, [phase])

  return (
    <div data-recording-stage={phase} className={cn(CALL_SURFACE, "fixed inset-0 overflow-hidden bg-[#0B0C0E] text-[#EEEEF0]")}>
      {room && phase !== "failed" ? (
        <RoomContext.Provider value={room}>
          <RoomAudioRenderer />
          <LiveStage room={room} onDrawn={drawn} boardToken={boardToken} />
        </RoomContext.Provider>
      ) : null}
    </div>
  )
}

/** The stage, measured, as the call draws it for someone who pinned nothing. */
function LiveStage({ room, onDrawn, boardToken }: { room: Room; onDrawn: () => void; boardToken?: string }) {
  // Everyone in the room but the recorder itself (and the captions' transcriber, as on the call).
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  ).filter((t) => !t.participant.isLocal && t.participant.identity !== TRANSCRIBER_IDENTITY)
  const meta = useCallMetadata(room)
  const speaker = useStageSpeaker(tracks)

  // What is presented, in the order it began (presentationOrder), the board on the stage too, as the call puts it:
  // its canvas reads OneCamp with the recorder's own board token, as a guest's reads with theirs. With no token (the
  // backend couldn't mint one), the recording draws the people while a board is up (or the share or the spotlight,
  // as the call would beside it); so it does for a board the stage marks kept from recordings, and for the one that
  // didn't open (gone), until the stage's board changes.
  const stageBoard = meta.board
  const [gone, setGone] = useState("")
  useEffect(() => setGone(""), [stageBoard?.uuid])
  const boardOn = boardToken && stageBoard && !stageBoard.kept_from_recordings && stageBoard.uuid !== gone ? stageBoard : undefined
  const board = boardOn ? boardKey(boardOn.uuid) : null
  const presenter = boardOn ? (tracks.find((t) => t.participant.identity === boardOn.by)?.participant.name ?? "Someone") : ""
  const sharing = tracks.filter((t) => t.source === Track.Source.ScreenShare).map(trackKey)
  const [presented, setPresented] = useState<StageKey[]>([])
  const presenting = presentationOrder(presented, board ? [...sharing, board] : sharing)
  useLayoutEffect(() => {
    if (presenting.order !== presented) setPresented(presenting.order)
  }, [presenting.order, presented])

  const frame = useRef<HTMLDivElement>(null)
  const box = useContentBox(frame)
  const measured = box.w > 0 && box.h > 0
  const roomStage: RoomStage = {
    cameras: tracks.filter((t) => t.source === Track.Source.Camera).map(trackKey),
    presenting: presenting.order,
    board,
    spotlight: meta.spotlight?.identity ?? null,
    speaker: speaker ? trackKey(speaker) : null,
  }
  const stage = roomStageLayout(roomStage, recordingView(roomStage, box))
  useEffect(() => {
    if (measured) onDrawn()
  }, [measured, onDrawn])

  const byKey = new Map(tracks.map((t) => [trackKey(t), t]))
  // Each place's tile as the call draws it there: the focus's large, its picture fitted; the strip's small, the plate naming them.
  const tile = (key: StageKey, place: { size?: TileSize; contain?: boolean } = {}) => {
    const t = byKey.get(key)
    return t ? <TileBody trackRef={t} {...place} /> : null
  }
  // The board where the call draws it: on the stage, the board itself, read-only; in the strip or the grid, its place, named.
  const boardStage =
    boardOn && boardToken ? (
      <CallGuestBoardStage board={boardOn} presenter={presenter} recorderToken={boardToken} onUnavailable={setGone} me={{ identity: room.localParticipant.identity, name: "Recording" }} />
    ) : null
  const boardPlace = (className: string, style?: CSSProperties) => (
    <div key={board ?? "board"} style={style} data-strip-place={board ?? undefined} className={cn(STAGE_PLACE, "grid place-items-center gap-1 p-2 text-center text-ui-sm text-[#EEEEF0]", className)}>
      <span className="line-clamp-2">{presenter}&apos;s board</span>
    </div>
  )
  return (
    // Past 49 people the recording draws the grid's first page, as the call opens on it, and no pager. The board, as
    // its canvas draws it, without the canvas's controls (its zoom, Board view): the recording shows no controls.
    <div
      ref={frame}
      className={cn("h-full w-full [&_[data-stage-pager]]:hidden [&_[data-guest-board]_[class*=layer-ui]]:hidden [&_[data-guest-board]_[role=toolbar]]:hidden", STAGE_INSET)}
      data-stage-layout={stage.grid ? "grid" : "focus"}
    >
      {!measured ? null : stage.grid ? (
        <StageGrid grid={stage.grid} cell={(key) => (key === board ? boardPlace("h-full w-full") : tile(key))} onPage={nothing} />
      ) : (
        <StageFocus
          stage={stage}
          cell={(key) => (key === board ? boardStage : tile(key, { size: "lg", contain: true }))}
          place={(key, style) =>
            key === board ? (
              boardPlace("shrink-0", style)
            ) : (
              <div className="relative shrink-0" style={style}>
                {tile(key, { size: "sm" })}
              </div>
            )
          }
          more={(style) => <StageMore more={stage.strip.more} style={style} onShow={nothing} />}
        />
      )}
    </div>
  )
}
