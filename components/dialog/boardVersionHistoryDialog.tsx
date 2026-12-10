"use client"

// BoardVersionHistoryDialog: lists a board's snapshots (version history) and
// lets an editor/owner preview one, then restore the board to it or restore it
// into a copy (miro-35). Snapshots are captured server-side on the persist
// path (periodic + on sharp shrink / mass-delete) so a wiped board can be
// recovered. Restoring rewrites the persisted state and takes effect when the
// board is next opened with no collaborators connected; that caveat is
// surfaced to the user. A copy is a new private board of the person's own,
// opened once it is made; the board itself is left as it is.

import { displayNameOf } from "@/lib/personName"
import * as React from "react"
import { useRouter } from "next/navigation"
import { useToast } from "@/hooks/use-toast"
import { useFetch } from "@/hooks/useFetch"
import { usePost } from "@/hooks/usePost"
import { BoardsGet, BoardsPost } from "@/services/endpoints/boards"
import type { BoardSnapshot, BoardSnapshotContributor, BoardSnapshotListResponse } from "@/types/board"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { ErrorState } from "@/components/ui/error-state"
import { OWN_ERRORS } from "@/lib/axiosInstance"
import { apiErrorMessage, apiErrorStatus, refusalReason } from "@/lib/utils/apiError"
import { notOnThisServerYet } from "@/lib/utils/notOnThisServerYet"
import { ArrowLeft, Copy, Eye, History, RotateCcw, Loader2 } from "@/lib/icons"
import { cn } from "@/lib/utils/helpers/cn"
import { RESOURCE_ROW, ResourceListEmpty, ResourceListSkeleton, VersionReason } from "@/components/dialog/resourceListParts"
import { Faces } from "@/components/ui/graphics/Faces"
import { useRelativeTime } from "@/hooks/useRelativeTime"
import { BoardVersionPreview } from "@/components/dialog/boardVersionPreview"

interface BoardVersionHistoryDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  boardId: string
}

const REASON_META: Record<BoardSnapshot["reason"], { label: string; warning: boolean }> = {
  mass_delete: {
    label: "Before large deletion",
    warning: true,
  },
  manual: {
    label: "Before a restore",
    warning: false,
  },
  interval: {
    label: "Auto-saved",
    warning: false,
  },
}

export function BoardVersionHistoryDialog({ open, onOpenChange, boardId }: BoardVersionHistoryDialogProps) {
  // Fetch only while open so closing the dialog drops the request. A failed
  // read is said in the list's place, so it raises no toast too.
  const endpoint = open && boardId ? `${BoardsGet.GetBoardSnapshots}?board_uuid=${boardId}` : ""
  const { data, isLoading, isError, mutate } = useFetch<BoardSnapshotListResponse>(endpoint, undefined, undefined, OWN_ERRORS)
  const { makeRequest, isSubmitting } = usePost()
  const [restoringId, setRestoringId] = React.useState<string | null>(null)
  const [copying, setCopying] = React.useState(false)
  const [previewing, setPreviewing] = React.useState<BoardSnapshot | null>(null)
  const router = useRouter()
  const { toast } = useToast()
  React.useEffect(() => {
    if (!open) setPreviewing(null)
  }, [open])

  const snapshots = data?.data ?? []

  const handleRestore = React.useCallback(
    (snapshotId: string) => {
      if (isSubmitting) return
      setRestoringId(snapshotId)
      makeRequest({
        apiEndpoint: BoardsPost.RestoreBoardSnapshot,
        payload: { board_uuid: boardId, snapshot_id: snapshotId },
        showToast: true,
      })
        .then(() => {
          // The pre-restore state is itself snapshotted, so refresh the list.
          void mutate()
          onOpenChange(false)
        })
        // Refused: the request's own toast said why, so the refusal goes no further.
        .catch(() => {})
        .finally(() => setRestoringId(null))
    },
    [boardId, isSubmitting, makeRequest, mutate, onOpenChange],
  )

  // A copy is a new board of the person's own, made from the version; it opens once made.
  const handleCopy = React.useCallback(
    (snapshotId: string) => {
      if (isSubmitting) return
      setCopying(true)
      makeRequest<{ board_uuid: string; snapshot_id: string }, { board_uuid?: string }>({
        apiEndpoint: BoardsPost.CopyBoardSnapshot,
        payload: { board_uuid: boardId, snapshot_id: snapshotId },
        // The refusal is said below, in one toast: the request's own would read an older server as "Not found".
        showErrorToast: false,
      })
        .then((made) => {
          if (!made?.board_uuid) return
          toast({ title: "Copy made", description: "It's a new board, private to you. The board you copied is as it was." })
          onOpenChange(false)
          router.push(`/app/board/${made.board_uuid}`)
        })
        .catch((e: unknown) => {
          // A server without the copy's route yet is news, not a failure; any other refusal says why.
          const notHere = notOnThisServerYet(apiErrorStatus(e), e, "Restoring into a copy")
          toast(notHere ? { title: notHere } : { variant: "destructive", title: "Couldn't make the copy", description: apiErrorMessage(e, "Try again in a moment.") })
        })
        .finally(() => setCopying(false))
    },
    [boardId, isSubmitting, makeRequest, onOpenChange, router, toast],
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="h-4 w-4 shrink-0" />
            {previewing ? <PreviewTitle snapshot={previewing} /> : "Version history"}
          </DialogTitle>
          <DialogDescription>
            {previewing
              ? "Nothing changes until you choose. A copy is a new board of yours; the board itself stays as it is."
              : "Preview an earlier version, then restore the board to it or into a copy. A restore takes effect when the board is reopened with everyone disconnected, and is itself reversible."}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] overflow-y-auto">
          {previewing ? (
            <BoardVersionPreview boardId={boardId} snapshotId={previewing.id} />
          ) : isLoading ? (
            <ResourceListSkeleton label="Loading versions" />
          ) : isError && !data ? (
            <ErrorState compact subject="this board's history" detail={refusalReason(isError)} onRetry={() => void mutate()} />
          ) : snapshots.length === 0 ? (
            <ResourceListEmpty icon={History} title="No versions yet" description="A version is kept as it is edited, every so often and before a large deletion." />
          ) : (
            snapshots.map((snap) => (
              <SnapshotRow key={snap.id} snapshot={snap} onPreview={() => setPreviewing(snap)} />
            ))
          )}
        </div>
        {/* A phone's sheet keeps its way out, and a preview its choices and its way back, pinned at its foot, in a thumb's reach (design-22 4). */}
        {previewing ? (
          <DialogFooter
            className="gap-2"
            tertiary={
              <Button variant="ghost" onClick={() => setPreviewing(null)} className="min-h-11 w-full gap-1.5 sm:min-h-9 sm:w-auto">
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </Button>
            }
          >
            <Button variant="outline" onClick={() => handleCopy(previewing.id)} disabled={copying || restoringId !== null} className="min-h-11 gap-1.5 sm:min-h-9">
              {copying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Copy className="h-3.5 w-3.5" />}
              Restore into a copy
            </Button>
            <Button onClick={() => handleRestore(previewing.id)} disabled={copying || restoringId !== null} className="min-h-11 gap-1.5 sm:min-h-9">
              {restoringId === previewing.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
              Restore this version
            </Button>
          </DialogFooter>
        ) : (
          <DialogFooter className="sm:hidden">
            <DialogClose asChild>
              <Button variant="outline">Close</Button>
            </DialogClose>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** The preview's title: when the version was kept. */
function PreviewTitle({ snapshot }: { snapshot: BoardSnapshot }) {
  const relative = useRelativeTime(snapshot.created_at)
  return <span className="truncate">Version from {relative || "just now"}</span>
}

function SnapshotRow({ snapshot, onPreview }: { snapshot: BoardSnapshot; onPreview: () => void }) {
  const relative = useRelativeTime(snapshot.created_at)
  const meta = REASON_META[snapshot.reason] ?? REASON_META.interval
  const contributors = snapshot.contributors ?? []
  const contributorName = (c: BoardSnapshotContributor) =>
    displayNameOf(c) || "Someone"
  const namesSummary =
    contributors.length === 0
      ? ""
      : contributors.length <= 2
        ? contributors.map(contributorName).join(", ")
        : `${contributors.slice(0, 2).map(contributorName).join(", ")} +${contributors.length - 2}`

  return (
    <div className={cn(RESOURCE_ROW, "justify-between gap-3")}>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium">{relative || "Just now"}</span>
          <VersionReason label={meta.label} warning={meta.warning} />
        </div>
        <div className="mt-0.5 flex items-center gap-1.5">
          <Faces people={contributors.map((c) => ({ user_uuid: c.user_uuid, name: contributorName(c) }))} size={16} />
          <span className="truncate text-xs text-muted-foreground">
            {namesSummary ? `Edited by ${namesSummary}` : `${snapshot.element_count} element${snapshot.element_count === 1 ? "" : "s"}`}
          </span>
        </div>
      </div>
      <Button variant="outline" size="sm" onClick={onPreview} className="min-h-11 shrink-0 gap-1.5 sm:min-h-8">
        <Eye className="h-3.5 w-3.5" />
        Preview
      </Button>
    </div>
  )
}

export default BoardVersionHistoryDialog
