"use client"

/**
 * Saved searches on the search page (asana-13): Save beside the field names
 * what is typed, Saved by it opens one, and the blank page lists them. A saved
 * search is a saved view of scope "search" (business/TaskView, the one
 * saved-view model): the server builds its text as the saver and runs it as
 * whoever opens it (/app/search?view=<id>, POST /query/search {view}), so a
 * name the reader can't see reads "(hidden)" and finds nothing of it. The list
 * never carries a search's text: opening one asks for it as the reader.
 *
 * Permission model (the server decides, business/WorkAccess viewRights; each
 * action shows only when the list said the reader may): a personal saved
 * search is its owner's alone; a shared one ("Everyone in the workspace") is
 * read by every member (never guests or bots), changed and deleted by its
 * owner or a workspace admin; any member may share one they own, when the
 * list's save says so. One they may not read is not found, like none. A star
 * is the person's own (lib/places/starring, through components/task/viewStar).
 *
 * A chunk of its own, drawn by the page through lazyPart: the page passes in
 * what it knows (the text, who reads), and this chunk takes nothing the
 * page's first load takes but the hook it shares with the task lists' views.
 */
import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useDispatch, useSelector } from "react-redux"
import { useSWRConfig } from "swr"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { OverlayBody, OverlayFooter } from "@/components/ui/overlay"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { toast } from "@/hooks/use-toast"
import { useTaskViews } from "@/hooks/useTaskViews"
import { Bookmark, CheckCircle2, MoreHorizontal, Star } from "@/lib/icons"
import { lazyChunk } from "@/lib/loadChunk"
import { ix } from "@/lib/ui/interactive"
import { cn } from "@/lib/utils/helpers/cn"
import type { SavedTaskView } from "@/lib/tasks/views"
import type { querySearch, querySearchKey, querySearchRequest } from "@/lib/search/queryApi"
import type { SearchWithin } from "@/lib/search/within"
import type { RootState } from "@/store/store"

/** The saved views' scope a search is saved in (business/TaskView ScopeSearch). */
export const SEARCH_SCOPE = "search"

/** A saved search's page: the search page, running it as the reader. */
export const savedSearchHref = (id: string) => `/app/search?view=${encodeURIComponent(id)}`

/** The longest name the server keeps (business/TaskView). */
const MAX_NAME = 80

// components/task/viewStar (with lib/places/starring) is fetched when a star
// is asked for, as the task lists' toolbar fetches it.
const starring = lazyChunk(() => import("@/components/task/viewStar"))

/** The page's search calls (lib/search/queryApi), lent by the page: this chunk takes none of the page's modules. */
export interface SearchApi {
  querySearch: typeof querySearch
  querySearchKey: typeof querySearchKey
  querySearchRequest: typeof querySearchRequest
}

/** SWR's cache, where the opened search's first page is kept (the chunk's useFetch reads the same). */
type Seed = ReturnType<typeof useSWRConfig>["mutate"]

/**
 * Opens a saved search: runs it as the reader, keeps its first page as the
 * answer to its text (so the page's search of that text is this one, not a
 * second), and gives the text as the reader reads it ("(hidden)" for a name
 * they can't open). null when it is gone or not theirs to read: the server
 * answers both alike.
 */
export async function openSavedSearch(api: SearchApi, seed: Seed, view: string, within: SearchWithin | null): Promise<string | null> {
  try {
    const answer = await api.querySearch(api.querySearchRequest("", "all", "best", within, undefined, view))
    const text = answer.query.text.trim()
    if (text) await seed(api.querySearchKey(api.querySearchRequest(text, "all", "best", within, undefined, view)), answer, { revalidate: false })
    return text || null
  } catch {
    return null
  }
}

/**
 * Saved and Save, at the end of the filter row: Saved when there are any,
 * Save when the text is long enough to search. The text is read when Save
 * opens (textNow), so a key doesn't redraw them (fluid-13). A saved search in
 * the address (viewId) is opened here, its text handed to the page
 * (onOpened; "" for one gone or not the reader's, which a toast says: a
 * line in the row would take a phone's chips' room).
 */
export function SavedSearchTools({ runs, textNow, viewId, within, onOpened, api }: {
  runs: boolean
  textNow: () => string
  viewId: string
  within: SearchWithin | null
  onOpened: (id: string, text: string) => void
  api: SearchApi
}) {
  const { views, canSave, save, busy } = useTaskViews(SEARCH_SCOPE)
  const router = useRouter()
  const { mutate: seed } = useSWRConfig()
  React.useEffect(() => {
    if (!viewId) return
    let alive = true
    void openSavedSearch(api, seed, viewId, within).then((text) => {
      if (!alive) return
      if (text === null) toast({ title: "That saved search was deleted, or isn’t shared with you." })
      onOpened(viewId, text ?? "")
    })
    return () => {
      alive = false
    }
  }, [api, seed, viewId, within, onOpened])
  return (
    <div data-saved-search-tools="" className="flex shrink-0 items-center gap-1">
      {views.length > 0 ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="xs" data-saved-search-menu="" className="gap-1 text-ink-2">
              <Bookmark className="size-3.5" aria-hidden />
              Saved
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-56 max-w-80">
            <DropdownMenuLabel className="text-meta text-ink-3">Saved searches</DropdownMenuLabel>
            {views.map((v) => (
              <DropdownMenuItem key={v.id} onSelect={() => router.push(savedSearchHref(v.id))}>
                <span className="min-w-0 flex-1 truncate">{v.name}</span>
                {v.visibility === "workspace" ? <span className="text-meta text-ink-3">Shared</span> : null}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {runs ? <SaveSearch textNow={textNow} share={!!canSave.workspace} save={save} busy={busy} /> : null}
    </div>
  )
}

/**
 * Save: a name for what is typed, and whether everyone in the workspace may
 * use it (a sheet on a phone). The popover is drawn only while open, at the
 * button, so the button costs a key nothing (fluid-13), and focus goes back
 * to it when it closes.
 */
function SaveSearch({ textNow, share, save, busy }: {
  textNow: () => string
  share: boolean
  save: ReturnType<typeof useTaskViews>["save"]
  busy: boolean
}) {
  const [open, setOpen] = React.useState(false)
  const button = React.useRef<HTMLButtonElement>(null)
  const [text, setText] = React.useState("")
  const [name, setName] = React.useState("")
  const [shared, setShared] = React.useState(false)
  const onOpenChange = (next: boolean) => {
    if (next) {
      const now = textNow().trim()
      setText(now)
      setName(now.slice(0, MAX_NAME))
      setShared(false)
    }
    setOpen(next)
  }
  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const named = name.trim()
    if (!named) return
    const saved = await save(named, { q: text }, shared && share ? "workspace" : "personal")
    if (saved === undefined) return
    setOpen(false)
    toast({ title: `Saved “${named}”`, description: shared && share ? "Everyone in the workspace can use it." : "Find it under Saved." })
  }
  return (
    <>
      <Button
        ref={button}
        type="button"
        variant="ghost"
        size="xs"
        data-saved-search-save=""
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => onOpenChange(true)}
        className="gap-1 text-ink-2"
      >
        <Star className="size-3.5" aria-hidden />
        Save
      </Button>
      {open ? (
        <Popover open onOpenChange={onOpenChange}>
          <PopoverAnchor virtualRef={button as React.RefObject<HTMLButtonElement>} />
          <PopoverContent
            align="end"
            className="w-80 p-0"
            aria-label="Save this search"
            // A press on Save while open is not outside: it would close, and its click open again.
            onPointerDownOutside={(e) => {
              if (button.current?.contains(e.target as Node)) e.preventDefault()
            }}
            onCloseAutoFocus={(e) => {
              e.preventDefault()
              button.current?.focus()
            }}
          >
            <form onSubmit={onSubmit} data-saved-search-form="" className="flex min-h-0 flex-col">
              <OverlayBody className="space-y-3 p-4">
                <h2 className="text-ui font-semibold text-foreground">Save this search</h2>
                <label className="block space-y-1.5">
                  <span className="text-meta font-medium text-ink-2">Name</span>
                  <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_NAME} autoFocus aria-label="Name" name="saved-search-name" />
                </label>
                <p className="truncate font-mono text-meta text-ink-3" title={text}>{text}</p>
                {share ? (
                  // A chip that holds its state (aria-pressed): the row's own chips, so the chunk takes no checkbox.
                  <button
                    type="button"
                    aria-pressed={shared}
                    onClick={() => setShared((v) => !v)}
                    {...ix("chip", { selected: shared })}
                    className={cn("chip h-[26px] gap-1.5 px-2.5 text-xs", shared ? "text-foreground" : "text-ink-2")}
                  >
                    <CheckCircle2 className={cn("size-3.5", shared ? "text-success-ink" : "text-ink-3")} aria-hidden />
                    Everyone in the workspace can use it
                  </button>
                ) : null}
              </OverlayBody>
              <OverlayFooter className="flex justify-end gap-2 border-t border-line p-3">
                <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" busy={busy} disabled={!name.trim()}>
                  Save search
                </Button>
              </OverlayFooter>
            </form>
          </PopoverContent>
        </Popover>
      ) : null}
    </>
  )
}

/**
 * The blank page's list (asana-13): each saved search the reader may read,
 * theirs and the workspace's, with what they may do with it.
 */
export function SavedSearchList({ selfUUID }: { selfUUID: string }) {
  const { views, canSave, update, remove } = useTaskViews(SEARCH_SCOPE)
  if (views.length === 0) return null
  return (
    <section data-saved-search-list="" aria-labelledby="saved-searches-head" className="mt-8 w-full">
      <h2 id="saved-searches-head" className="mb-1 text-meta font-medium text-ink-3">
        Saved searches
      </h2>
      <ul>
        {views.map((v) => (
          <SavedRow key={v.id} view={v} mine={!!selfUUID && v.owner_id === selfUUID} share={!!canSave.workspace} update={update} remove={remove} />
        ))}
      </ul>
    </section>
  )
}

function SavedRow({ view, mine, share, update, remove }: {
  view: SavedTaskView
  mine: boolean
  share: boolean
  update: ReturnType<typeof useTaskViews>["update"]
  remove: ReturnType<typeof useTaskViews>["remove"]
}) {
  const dispatch = useDispatch()
  const starred = useSelector((s: RootState) => s.users.userSidebar.userStarred?.find((p) => p.resource_uuid === view.id))
  const [renaming, setRenaming] = React.useState(false)
  const [name, setName] = React.useState(view.name)
  const rights = view.rights
  const shared = view.visibility === "workspace"
  const named = `“${view.name}”`

  const toggleStar = () => {
    const failure = starred ? `Couldn't take ${named} from starred` : `Couldn't star ${named}`
    void starring
      .use(() => toast({ variant: "destructive", title: failure, description: "Try again in a moment." }))
      .then((s) => s && s.toggleViewStar(dispatch, { id: view.id, name: view.name, href: savedSearchHref(view.id) }, starred, failure))
  }
  const onRename = async (e: React.FormEvent) => {
    e.preventDefault()
    const next = name.trim()
    if (next && next !== view.name && (await update(view.id, { name: next })) === undefined) return
    setRenaming(false)
  }

  return (
    <li data-saved-search={view.id} className="group flex h-10 items-center gap-2 rounded-md px-2 hover:bg-hover focus-within:bg-hover">
      <Bookmark className="size-3.5 shrink-0 text-ink-3" aria-hidden />
      {renaming ? (
        <form onSubmit={onRename} className="min-w-0 flex-1">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault()
                setName(view.name)
                setRenaming(false)
              }
            }}
            onBlur={(e) => void onRename(e)}
            maxLength={MAX_NAME}
            autoFocus
            aria-label={`Rename ${named}`}
            // Escape takes back the name typed, not the page's Escape (lib/keys/escapeGuard).
            data-escape-own=""
            className="h-8"
          />
        </form>
      ) : (
        <Link href={savedSearchHref(view.id)} className="min-w-0 flex-1 truncate rounded-sm text-ui text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {view.name}
        </Link>
      )}
      <span className="shrink-0 text-meta text-ink-3">{shared ? "Everyone" : "Only you"}</span>
      <button
        type="button"
        aria-label={starred ? `Unstar ${named}` : `Star ${named} in the sidebar`}
        aria-pressed={!!starred}
        onClick={toggleStar}
        data-touch-target=""
        className={cn(
          "inline-flex size-7 shrink-0 items-center justify-center rounded-md text-ink-3 outline-none hover:bg-press hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
          starred && "text-warning-ink",
        )}
      >
        <Star className={cn("size-3.5", starred && "fill-current")} aria-hidden />
      </button>
      {rights?.change || rights?.delete ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`${view.name}: more`}
            data-touch-target=""
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-ink-3 outline-none hover:bg-press hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MoreHorizontal className="size-3.5" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            {rights?.change ? (
              <DropdownMenuItem
                onSelect={() => {
                  setName(view.name)
                  setRenaming(true)
                }}
              >
                Rename
              </DropdownMenuItem>
            ) : null}
            {rights?.change && mine && (shared || share) ? (
              <DropdownMenuItem onSelect={() => void update(view.id, { visibility: shared ? "personal" : "workspace" })}>
                {shared ? "Only you can use it" : "Share with everyone in the workspace"}
              </DropdownMenuItem>
            ) : null}
            {rights?.delete ? (
              <>
                {rights?.change ? <DropdownMenuSeparator /> : null}
                <DropdownMenuItem variant="destructive" onSelect={() => void remove(view.id)}>
                  Delete
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </li>
  )
}
