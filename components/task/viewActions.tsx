"use client"

// A saved view's own menu in Display (linear-30), part of Display's chunk
// (components/task/displayMenu): star it into the sidebar, keep what the list
// shows now in it, choose who sees it, make it the project's default, delete
// it. Each item shows only when the server said the reader may (the view's
// rights, the list's save and default); the server checks again and says why
// when it refuses. The star's code (components/task/viewStar, with
// lib/places/starring and the places API) is
// fetched by the list's toolbar (components/task/WorkToolbar) when a star is
// asked for: imported from Display, it would cut Display's chunk anew for
// every list that opens it.
//
// Permission model: a personal view is its owner's alone; a project's is read
// by everyone in the project, changed by its members who edit tasks, deleted
// by its owner or the project's admins, who alone make one the default; the
// workspace's (My Tasks) is made, changed and deleted by workspace admins and
// read by every member. Who sees a view is its owner's to choose. A star is
// the person's own (lib/places/starring).

import * as React from "react"
import { useDispatch, useSelector } from "react-redux"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { ViewChange } from "@/hooks/useTaskViews"
import { useFetchOnlyOnce } from "@/hooks/useFetch"
import { toast } from "@/hooks/use-toast"
import type { useConfirm } from "@/hooks/useConfirm"
import { GetEndpointUrl } from "@/services/endPoints"
import type { UserProfileInterface } from "@/types/user"
import { MoreHorizontal } from "@/lib/icons"
import type * as ViewStarModule from "@/components/task/viewStar"
import { VISIBILITY_WORDS, type SavedTaskView, type TaskViewState, type ViewVisibility } from "@/lib/tasks/views"
import { viewDeleteNote } from "@/lib/tasks/viewDeleteNote"
import type { RootState } from "@/store/store"

/** A view's page: its list, opened through it (business/TaskView HrefOf). */
export const viewHref = (v: SavedTaskView) => (v.scope.startsWith("project:") ? `/app/project/${v.scope.slice(8)}?view=${v.id}` : `/app/myTask?view=${v.id}`)

/**
 * The app's confirm (hooks/useConfirm), lent by the list's toolbar
 * (components/task/WorkToolbar) as the star is: imported from Display, it
 * gave Display's chunk group the confirm's module, and Turbopack cut the
 * app's shared chunks anew, down to a third copy of prosemirror-history's
 * rope-sequence on a guest's doc page (9 Dec 2026).
 */
export type Confirm = ReturnType<typeof useConfirm>

/** components/task/viewStar, fetched when a star is asked for (components/task/WorkToolbar's lazyChunk). */
export interface Starring {
  use: (said: (cause: unknown) => void) => Promise<typeof ViewStarModule | null>
}

interface ViewActionsProps {
  view: SavedTaskView
  /** What the list shows now, to keep in the view. */
  current: TaskViewState
  canSave: Partial<Record<ViewVisibility, boolean>>
  canDefault: boolean
  update: (id: string, change: ViewChange) => Promise<unknown>
  remove: (id: string) => Promise<unknown>
  setDefault: (id: string | null) => Promise<unknown>
  /** Starring a view into the sidebar: offered when the list's toolbar lends it. */
  starring?: Starring
  /** Asks before a view is deleted: the app's confirm, lent by the list's toolbar. */
  confirm: Confirm
}

export function ViewActions(props: ViewActionsProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${props.view.name}: more`}
        className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-ink-3 outline-none hover:bg-press hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <MoreHorizontal className="size-3.5" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <Items {...props} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The menu's items: read (the star, who the reader is) only once it opens. */
function Items({ view, current, canSave, canDefault, update, remove, setDefault, starring, confirm }: ViewActionsProps) {
  const dispatch = useDispatch()
  const starred = useSelector((s: RootState) => s.users.userSidebar.userStarred?.find((p) => p.resource_uuid === view.id))
  const self = useFetchOnlyOnce<UserProfileInterface>(GetEndpointUrl.SelfProfile).data?.data?.user_uuid
  const rights = view.rights
  const mine = !!self && view.owner_id === self
  const shares = (Object.keys(VISIBILITY_WORDS) as ViewVisibility[]).filter((v) => canSave[v])
  const named = `“${view.name}”`
  // One click took the view from everyone it was shared with (UX review A20).
  const askRemove = () =>
    confirm({
      title: `Delete the view “${view.name}”?`,
      description: viewDeleteNote(view),
      confirmText: "Delete view",
      destructive: true,
      onConfirm: () => void remove(view.id),
    })
  return (
    <>
      {starring && (
        <DropdownMenuItem
          onSelect={() => {
            const failure = starred ? `Couldn't take ${named} from starred` : `Couldn't star ${named}`
            void starring
              .use(() => toast({ variant: "destructive", title: failure, description: "Try again in a moment." }))
              .then((s) => s && s.toggleViewStar(dispatch, { id: view.id, name: view.name, href: viewHref(view) }, starred, failure))
          }}
        >
          {starred ? "Unstar" : "Star in the sidebar"}
        </DropdownMenuItem>
      )}
      {rights?.change && <DropdownMenuItem onSelect={() => void update(view.id, { state: current })}>Keep what&rsquo;s shown in this view</DropdownMenuItem>}
      {(mine || (view.visibility === "workspace" && rights?.change)) && shares.length > 1 && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Who sees it</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={view.visibility ?? "personal"} onValueChange={(v) => void update(view.id, { visibility: v as ViewVisibility })}>
              {shares.map((v) => (
                <DropdownMenuRadioItem key={v} value={v}>
                  {VISIBILITY_WORDS[v]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      {canDefault && view.visibility === "project" && (
        <DropdownMenuItem onSelect={() => void setDefault(view.is_default ? null : view.id)}>
          {view.is_default ? "Stop being the project's default" : "Make it the project's default"}
        </DropdownMenuItem>
      )}
      {rights?.delete && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-danger-ink" onSelect={askRemove}>
            Delete view
          </DropdownMenuItem>
        </>
      )}
    </>
  )
}
