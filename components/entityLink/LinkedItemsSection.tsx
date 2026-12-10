"use client"

// LinkedItemsSection: shows the docs and boards linked to a task or project,
// with an inline picker to add more and a hover affordance to unlink. Reads
// once on open; add/remove update from the mutation response (no refetch).

import * as React from "react"
import { useAppRouter } from "@/lib/navigation/appRouter"
import { sectionTitle } from "@/lib/ui/fieldRow"
import { cn } from "@/lib/utils/helpers/cn"
import { FileText, LayoutDashboard, X, Lock, Loader2 } from "@/lib/icons"
import { useEntityLinks, type LinkRefType, type LinkSourceType, type LinkedBoard, type LinkedDoc } from "@/services/entityLinkService"
import { EntityLinkPicker } from "@/components/entityLink/EntityLinkPicker"
import { offerUndo } from "@/services/restoreService"

interface LinkedItemsSectionProps {
  sourceType: LinkSourceType
  sourceUUID: string
  canEdit: boolean
  /** What the title's row carries at its end, from the same read: a project's way to its boards. */
  aside?: (links: { docs: LinkedDoc[]; boards: LinkedBoard[] }) => React.ReactNode
}

export function LinkedItemsSection({ sourceType, sourceUUID, canEdit, aside }: LinkedItemsSectionProps) {
  const { docs, boards, isLoading, mutating, forbidden, addLink, removeLink, hasLink } = useEntityLinks(sourceType, sourceUUID)

  // The backend is the source of truth for authorisation: if it rejects the
  // read (not a member), never show edit affordances even if the caller passed
  // canEdit optimistically.
  const effectiveCanEdit = canEdit && !forbidden

  const total = docs.length + boards.length

  return (
    <div className="mb-4">
      <div className="mb-2 flex items-center gap-2">
        <h3 className={sectionTitle}>Linked docs and boards</h3>
        {mutating && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        {aside ? <span className="ml-auto flex min-w-0 items-center">{aside({ docs, boards })}</span> : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <LinkedItemsList docs={docs} boards={boards} canEdit={effectiveCanEdit} onRemove={removeLink} onRelink={addLink} />

        {total === 0 && !isLoading && !effectiveCanEdit && (
          <p className="text-sm text-muted-foreground">None linked.</p>
        )}
        {isLoading && total === 0 && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
          </div>
        )}

        {effectiveCanEdit && (
          <div>
            <EntityLinkPicker
              onPick={(refType, refUUID) => addLink(refType, refUUID)}
              isLinked={hasLink}
              disabled={mutating}
            />
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * The linked docs and boards themselves, one row each: the task panel's
 * section draws them under its title, and a project's Attachments tab under
 * its own, with the picker in the tab's toolbar.
 */
export function LinkedItemsList({
  docs,
  boards,
  canEdit,
  onRemove,
  onRelink,
}: {
  docs: LinkedDoc[]
  boards: LinkedBoard[]
  canEdit: boolean
  /** Unlinks it; true once the server took it (useEntityLinks removeLink). */
  onRemove: (refType: LinkRefType, refUUID: string) => Promise<boolean>
  /** Links it again, for Undo; quiet, it throws instead of saying a failure (useEntityLinks addLink). */
  onRelink: (refType: LinkRefType, refUUID: string, quiet: boolean) => Promise<boolean>
}) {
  const router = useAppRouter()
  // A 22 px x unlinked at one tap (UX review A20): an unlink offers Undo,
  // which links the same doc or board again.
  const unlink = async (refType: LinkRefType, refUUID: string, title: string) => {
    if (!(await onRemove(refType, refUUID))) return
    offerUndo(`Unlinked “${title}”`, () => onRelink(refType, refUUID, true), `The ${refType} itself stays as it is.`)
  }
  return (
    <>
      {docs.map((d) => {
        const locked = d.doc_private && !(d.doc_read_access && d.doc_read_access > 0)
        return (
          <LinkedChip
            key={`doc-${d.doc_uuid}`}
            icon={FileText}
            accent="emerald"
            title={d.doc_title || "Untitled doc"}
            locked={!!locked}
            canEdit={canEdit}
            onOpen={() => !locked && router.push(`/app/doc/${d.doc_uuid}`)}
            onUnlink={() => void unlink("doc", d.doc_uuid, d.doc_title || "Untitled doc")}
          />
        )
      })}
      {boards.map((b) => {
        const locked = b.board_private && !(b.board_read_access && b.board_read_access > 0)
        return (
          <LinkedChip
            key={`board-${b.board_uuid}`}
            icon={LayoutDashboard}
            accent="sky"
            title={b.board_title || "Untitled board"}
            locked={!!locked}
            canEdit={canEdit}
            onOpen={() => !locked && router.push(`/app/board/${b.board_uuid}`)}
            onUnlink={() => void unlink("board", b.board_uuid, b.board_title || "Untitled board")}
          />
        )
      })}
    </>
  )
}

interface LinkedChipProps {
  icon: React.ComponentType<{ className?: string }>
  accent: "emerald" | "sky"
  title: string
  locked: boolean
  canEdit: boolean
  onOpen: () => void
  onUnlink: () => void
}

function LinkedChip({ icon: Icon, accent, title, locked, canEdit, onOpen, onUnlink }: LinkedChipProps) {
  const accentClass = accent === "emerald" ? "bg-success/10 text-success-ink" : "bg-sky-500/10 text-sky-600"
  return (
    <div
      className={cn(
        "group flex items-center gap-2.5 rounded-lg border bg-background px-2.5 py-2 transition-colors",
        locked ? "opacity-70" : "hover:border-border hover:bg-accent/40",
      )}
    >
      <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-md", accentClass)}>
        <Icon className="h-4 w-4" />
      </span>
      <button
        type="button"
        onClick={onOpen}
        disabled={locked}
        className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm"
      >
        <span className="truncate">{title}</span>
        {locked && <Lock className="h-3 w-3 shrink-0 text-muted-foreground" />}
      </button>
      {canEdit && (
        <button
          type="button"
          onClick={onUnlink}
          aria-label="Unlink"
          data-touch-target=""
          className="shrink-0 rounded-md p-1 text-muted-foreground opacity-0 pointer-events-none transition-opacity hover:bg-destructive/10 hover:text-danger-ink focus:opacity-100 group-hover:opacity-100 group-hover:pointer-events-auto [@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}

