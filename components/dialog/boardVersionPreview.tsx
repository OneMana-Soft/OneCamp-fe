"use client"

// One version of a board, drawn read-only before it is restored (miro-35): the
// server reads the version's drawing (only for the board's editors), and
// Excalidraw's own SVG export draws it, as More › Export… draws a PDF, so no
// second canvas boots. Pictures come through the board's own file route.

import * as React from "react"
import { useFetch } from "@/hooks/useFetch"
import { BoardsGet } from "@/services/endpoints/boards"
import { OWN_ERRORS } from "@/lib/axiosInstance"
import { apiErrorStatus, refusalReason } from "@/lib/utils/apiError"
import { notOnThisServerYet } from "@/lib/utils/notOnThisServerYet"
import { boardAttachmentURL } from "@/lib/board/attachmentURL"
import { useBoardTheme } from "@/components/board/useBoardTheme"
import { ErrorState } from "@/components/ui/error-state"
import { Skeleton } from "@/components/ui/skeleton"

// Kept here, not in types/board.ts: only the preview reads a version's
// drawing, and the shared types file counts against every route's first load.
/** One version's drawing, as its preview draws it: the elements that show and the pictures they name. */
interface BoardSnapshotScene {
  id: string
  created_at: string
  elements: Record<string, unknown>[]
  files: { id: string; objectUuid: string; mimeType: string }[]
}

interface BoardSnapshotSceneResponse {
  msg: string
  data: BoardSnapshotScene | null
}

/** A line in the preview's place that is news, not a failure: an empty version, an older server. */
const CALM_LINE = "rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground"

/** The version's drawing, fitted whole into its frame; nothing on it can be changed. */
export function BoardVersionPreview({ boardId, snapshotId }: { boardId: string; snapshotId: string }) {
  const endpoint = `${BoardsGet.GetBoardSnapshot}?board_uuid=${boardId}&snapshot_id=${snapshotId}`
  const { data, isLoading, isError, mutate } = useFetch<BoardSnapshotSceneResponse>(endpoint, undefined, undefined, OWN_ERRORS)
  const theme = useBoardTheme()
  const host = React.useRef<HTMLDivElement>(null)
  const [drawn, setDrawn] = React.useState<"drawing" | "drawn" | "failed">("drawing")
  const [attempt, setAttempt] = React.useState(0)
  const version = data?.data ?? null

  React.useEffect(() => {
    if (!version || version.elements.length === 0) return
    let live = true
    setDrawn("drawing")
    const files = Object.fromEntries(
      version.files.map((f) => [f.id, { id: f.id, mimeType: f.mimeType, dataURL: boardAttachmentURL(boardId, f.objectUuid), created: 0 }]),
    )
    import("@excalidraw/excalidraw")
      .then(({ exportToSvg }) =>
        exportToSvg({
          elements: version.elements as never,
          appState: { exportBackground: false, exportWithDarkMode: theme === "dark" } as never,
          files: files as never,
          exportPadding: 16,
        }),
      )
      .then((svg) => {
        if (!live || !host.current) return
        svg.removeAttribute("width")
        svg.removeAttribute("height")
        svg.setAttribute("role", "img")
        svg.setAttribute("aria-label", "The board as it was in this version")
        // Placed by its own classes over the whole frame (its padding keeps it off the edge) and fitted inside it both
        // ways by its viewBox (preserveAspectRatio's default, xMidYMid meet), so a tall version is drawn whole. Fitted
        // to the width alone ("h-auto max-h-full w-full", nothing definite to stop its height), it lost its foot.
        svg.classList.add("absolute", "inset-0", "h-full", "w-full", "p-2")
        host.current.replaceChildren(svg)
        setDrawn("drawn")
      })
      .catch(() => live && setDrawn("failed"))
    return () => {
      live = false
    }
  }, [version, boardId, theme, attempt])

  if (isLoading) return <Skeleton className="aspect-[4/3] w-full rounded-lg" aria-label="Loading this version" />
  // A server without the preview's route yet (a web deployed before its server): news, not a failure, and
  // trying again won't add the route.
  const notHere = isError && !version ? notOnThisServerYet(apiErrorStatus(isError), isError, "Previewing a version") : undefined
  if (notHere) return <p className={CALM_LINE}>{notHere}</p>
  if ((isError && !version) || drawn === "failed") {
    return <ErrorState compact subject="this version" detail={drawn === "failed" ? undefined : refusalReason(isError)} onRetry={() => (drawn === "failed" ? setAttempt((n) => n + 1) : void mutate())} />
  }
  if (version && version.elements.length === 0) {
    return <p className={CALM_LINE}>Nothing was on the board in this version.</p>
  }
  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg border bg-background" data-testid="board-version-preview">
      {drawn === "drawing" && <Skeleton className="absolute inset-2 rounded-md" aria-label="Drawing this version" />}
      <div ref={host} />
    </div>
  )
}

export default BoardVersionPreview
