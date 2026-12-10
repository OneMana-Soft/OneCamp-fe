"use client"

/**
 * The board on a call's stage, for a call's guest (calls package B): opened
 * with the guest's own call token (POST /guest/calls/board-token), never a
 * member's session, and asked again on every connect, so it opens nothing
 * once the board leaves the stage, the guest leaves or the call ends. The
 * guest draws while its presenter lets everyone draw and "Guests can draw" is
 * on; the collaboration server has the last word, and names their strokes
 * "Name (guest)". Its pictures come through the board's token. The camera
 * follows the room's slide, as everyone's does (stageSlides). Loaded when a
 * board first goes up, so no call route's first load carries the canvas.
 *
 * The call's recording draws the same stage (RecordingStage, UXA6-2 item 26a):
 * its recorder opens the board with a board token of its own, which the
 * backend minted for that recorder alone and put in the page's fragment; it
 * is never fetched, and the recorder only looks, whatever the call lets
 * guests do (the collaboration server answers it read-only). It frames the
 * drawing as a member's canvas does, so the recording shows the board as the
 * call did, and says which board didn't open (refused, or never synced), so
 * the recording draws the people for it rather than an empty frame.
 */

import * as React from "react"
import type * as Y from "yjs"
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types"
import { GuestBoardViewer } from "@/components/guest/GuestBoardViewer"
import { publicCall } from "@/services/publicApi"
import { asGuest } from "./callLevels"
import type { CallBoard } from "./callState"
import { STAGE_BOARD_FRAME, boardBarClass, useBoardCompact } from "./boardFrame"
import { STAGE_OVERLAY } from "./callSurface"
import { StageSlides, useStageSlide } from "./stageSlides"

/** What the server answers a guest's ask for the board on their call's stage. */
interface BoardToken {
  collab_token: string
  document_name: string
  board: string
}

/** How the board opens: a guest's call token buys its token on every connect; the recorder holds its own. */
type Opens =
  | {
      /** The call token the guest joined with. */
      callToken: string
      recorderToken?: never
      onUnavailable?: never
    }
  | {
      /** The recorder's own board token, from its page's fragment: read-only, never fetched. */
      recorderToken: string
      callToken?: never
      /** Said with the board's uuid when it doesn't open: refused, or not synced ten seconds after it went up. */
      onUnavailable?: (board: string) => void
    }

export default function CallGuestBoardStage({
  board,
  presenter,
  callToken,
  recorderToken,
  onUnavailable,
  me,
}: {
  board: CallBoard
  /** The presenter's name, as the call shows it. */
  presenter: string
  /** The guest, as the call knows them: their identity and LiveKit name. */
  me: { identity: string; name: string }
} & Opens) {
  // The board's token, which also lets the guest's pictures load; refreshed on every connect.
  const [token, setToken] = React.useState("")
  const tokenFetcher = React.useCallback(async () => {
    if (recorderToken) {
      setToken(recorderToken)
      return recorderToken
    }
    const res = await publicCall<BoardToken>("/guest/calls/board-token", { method: "POST", headers: { Authorization: `Bearer ${callToken}` } })
    if (!res.ok) throw new Error(res.msg)
    setToken(res.data.collab_token)
    return res.data.collab_token
  }, [callToken, recorderToken])
  // The recorder only looks.
  const canDraw = !recorderToken && board.draw === "everyone" && board.guests
  // As on a phone (the canvas's own rule), its tools take the board's top
  // row, so the pills get a row of their own above it.
  const frameRef = React.useRef<HTMLDivElement>(null)
  const compact = useBoardCompact(frameRef)
  // The room's slide: the guest's camera follows it too.
  const [scene, setScene] = React.useState<{ api: ExcalidrawImperativeAPI; doc: Y.Doc } | null>(null)
  const onApiReady = React.useCallback((api: ExcalidrawImperativeAPI, doc: Y.Doc) => setScene({ api, doc }), [])
  const slide = board.slide ?? ""
  const refit = useStageSlide(scene?.api ?? null, board.uuid, slide, frameRef)
  const uuid = board.uuid
  const unavailable = React.useCallback(() => onUnavailable?.(uuid), [onUnavailable, uuid])

  return (
    <div ref={frameRef} className={STAGE_BOARD_FRAME} data-call-board={board.uuid} data-board-view-only={canDraw ? undefined : ""}>
      <div className={boardBarClass(compact)} data-board-bar={compact ? "row" : "overlay"}>
        <span className={`${STAGE_OVERLAY} truncate px-2 py-1 text-ui-sm font-medium`} data-board-presenter="">
          {presenter}&apos;s board
        </span>
        {canDraw ? <span className={`${STAGE_OVERLAY} shrink-0 px-2 py-1 text-ui-sm`}>You can draw</span> : null}
        {scene ? <StageSlides api={scene.api} doc={scene.doc} slide={slide} moves={false} refit={refit} stage={frameRef} /> : null}
      </div>
      <div className="relative min-h-0 flex-1">
        <GuestBoardViewer
          documentName={`board:${board.uuid}`}
          boardId={board.uuid}
          token={token}
          tokenFetcher={tokenFetcher}
          canDraw={canDraw}
          user={{ id: me.identity, name: asGuest(me.identity, me.name) }}
          // The call's stage is dark: one theme for the board's chrome too.
          theme="dark"
          opensAt={board.slide}
          onApiReady={onApiReady}
          // The recording shows the board as the call does, and never an empty frame.
          fit={recorderToken ? "drawing" : undefined}
          onUnavailable={onUnavailable ? unavailable : undefined}
        />
      </div>
    </div>
  )
}
