"use client"

// A table's named versions (gsheets-collab-03 item 3, B15), the trash dialog's
// Versions part: a name on a time of the Row Ledger, newest first, a page at a
// time. The server decides who may (PLAN-collab03 §3) and these buttons follow
// it: everyone who opens the table lists them; whoever edits its rows names
// this moment (the dialog's footer asks, `naming`); whoever named a version,
// or manages the table, renames or deletes it; a manager alone puts the table
// back to one, through the trash's own put back to a time at the version's
// very time (`onPutBack`, given to managers only). A version's actions are a
// sheet of their own on a phone (ResponsiveDialog), its delete a confirm. It
// comes in the trash's own chunk (lazy from the table page), never the page's
// first load. What the page already loads from the shared core (who is
// looking, the app's confirm, the shared error state, the row's More mark)
// the page hands it as `parts`, never imported here (VersionParts). Its faces,
// its name field and its empty state's icon are lazy copies of their own
// (versionFaces, versionFields): importing the originals here moved the app
// layout's chunk groups on every route (MAIN 02:5x 3 Dec, W2's import-edge cut).

import * as React from "react"
import { ResponsiveDialog } from "@/components/ui/responsive-dialog"
import { Button } from "@/components/ui/button"
import { RESOURCE_ROW, ResourceListEmpty, ResourceListSkeleton } from "@/components/dialog/resourceListParts"
import { Faces } from "@/components/table/trash/versionFaces"
import { History, Input, Label } from "@/components/table/trash/versionFields"
import { useToast } from "@/hooks/use-toast"
import type { useConfirm } from "@/hooks/useConfirm"
import { isAppOffline, subscribeConnectivity } from "@/lib/connectivity"
import { apiErrorMessage, apiErrorStatus, refusalReason } from "@/lib/utils/apiError"
import { agoOrDate, fullDateTime } from "@/lib/utils/date/shortDate"
import { deleteVersion, nameVersion, readVersions, renameVersion, type TableVersion, type VersionsPage } from "@/lib/tables/versions"

/** A list of versions the server didn't give: why it refused, if it did, and a retry that reads it again. */
export interface VersionsFailure {
  detail?: string
  retry: () => void
}

/**
 * What the eager table page hands the versions. The page already loads each
 * of them; this lazy chunk never imports them, since a lazy chunk that reaches
 * the shared core re-cuts every route (LEAD-RULES, 30 Oct; TablesTrash's
 * renderFailed is the same). Imported here, the profile read, the app's
 * confirm, the shared error state and lucide's MoreHorizontal put the swr,
 * redux, error-state and icon modules in the trash's chunk too, and the app
 * layout's chunks were cut again for every signed-in route (W2C, 3 Dec).
 */
export interface VersionParts {
  /** Who is looking (the page's profile read; null until it answers): the versions they named are theirs to change. */
  me: string | null
  /** The app's confirm (hooks/useConfirm), for a version's delete. */
  confirm: ReturnType<typeof useConfirm>
  /** The shared error state, for a list it couldn't read. */
  renderFailed: (failure: VersionsFailure) => React.ReactNode
  /** A row's "More" mark. */
  moreIcon: React.ReactNode
}

const notOffline = () => false
const OFFLINE = "You're offline: changes wait for the connection."
/** A version's name, as the server takes it (B1: 1 to 120). */
const NAME_MAX = 120
const whoNamed = (v: TableVersion) => v.by_name || "Someone"
// A version deleted meanwhile (404): it's gone, as asked or not.
const gone = (e: unknown) => apiErrorStatus(e) === 404

export function TableVersions({
  tableId,
  canEdit,
  canManage,
  naming,
  onNamingDone,
  onPutBack,
  parts: { me, confirm, renderFailed, moreIcon },
}: {
  tableId: string
  /** Edits the table's rows: may name this moment. */
  canEdit: boolean
  /** The table's creator or a workspace admin: renames and deletes anyone's version. */
  canManage: boolean
  /** The dialog's "Name this moment" was pressed. */
  naming: boolean
  onNamingDone: () => void
  /** For a manager alone: put the table back to a version's very time (RestoreToTime). */
  onPutBack?: (version: { at: string; name: string }) => void
  /** What the eager table page hands over, through the trash (VersionParts). */
  parts: VersionParts
}) {
  const { toast } = useToast()
  // The app's one connectivity state: no network, or a server that stopped answering.
  const online = !React.useSyncExternalStore(subscribeConnectivity, isAppOffline, notOffline)
  const [page, setPage] = React.useState<VersionsPage | null>(null)
  const [failed, setFailed] = React.useState<unknown>(null)
  const [round, setRound] = React.useState(0)
  const [more, setMore] = React.useState(false)
  const [open, setOpen] = React.useState<TableVersion | null>(null)
  const [renaming, setRenaming] = React.useState<TableVersion | null>(null)

  // The first page, again after a name (the server sends who named it with the list alone).
  React.useEffect(() => {
    let live = true
    setFailed(null)
    readVersions(tableId, undefined)
      .then((p) => live && setPage(p))
      .catch((e) => live && setFailed(e ?? true))
    return () => {
      live = false
    }
  }, [tableId, round])
  const readAgain = () => setRound((n) => n + 1)

  const showMore = async () => {
    if (!page?.next || more) return
    setMore(true)
    try {
      const next = await readVersions(tableId, page.next)
      setPage((p) => (p ? { items: [...p.items, ...next.items], more: next.more, next: next.next } : next))
    } catch (e) {
      toast({ title: "Couldn't read more versions", description: apiErrorMessage(e, "Try again in a moment."), variant: "destructive" })
    } finally {
      setMore(false)
    }
  }

  const changes = (v: TableVersion) => canEdit && (canManage || (!!me && v.created_by === me))
  const without = (id: string) => setPage((p) => (p ? { ...p, items: p.items.filter((x) => x.id !== id) } : p))

  const name = async (text: string) => {
    await nameVersion(tableId, text)
    onNamingDone()
    toast({ title: `Named "${text}"` })
    readAgain()
  }
  const rename = (v: TableVersion) => async (text: string) => {
    try {
      const was = await renameVersion(tableId, v.id, text)
      setPage((p) => (p ? { ...p, items: p.items.map((x) => (x.id === v.id ? { ...x, name: was?.name ?? text } : x)) } : p))
      toast({ title: "Renamed" })
    } catch (e) {
      if (!gone(e)) throw e
      toast({ title: "That version was deleted." })
      readAgain()
    }
    setRenaming(null)
  }
  const remove = (v: TableVersion) => {
    setOpen(null)
    confirm({
      title: `Delete version "${v.name}"?`,
      description: "Only the name goes: every change stays in the table's history.",
      confirmText: "Delete version",
      destructive: true,
      onConfirm: async () => {
        try {
          await deleteVersion(tableId, v.id)
        } catch (e) {
          if (!gone(e)) throw e
        }
        without(v.id)
        toast({ title: "Version deleted" })
      },
    })
  }

  const items = page?.items ?? []
  return (
    <div data-table-versions="" className="max-h-[60vh] min-h-24 overflow-y-auto">
      {!online ? <p className="px-2 pb-2 text-meta text-ink-3">{OFFLINE}</p> : null}
      {failed && !page ? (
        renderFailed({ detail: refusalReason(failed), retry: readAgain })
      ) : !page ? (
        <ResourceListSkeleton label="Loading versions" />
      ) : items.length === 0 ? (
        <ResourceListEmpty icon={History} title="No named versions yet" description="Every change is kept, on every plan: name a moment to find it again." />
      ) : (
        <>
          <ul className="space-y-0.5">
            {items.map((v) => (
              <li key={v.id} className={RESOURCE_ROW}>
                <Faces people={[{ user_uuid: v.created_by, name: whoNamed(v) }]} size={28} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{v.name}</p>
                  <p className="truncate text-meta text-ink-3">
                    {whoNamed(v)} · <span title={fullDateTime(new Date(v.at))}>{agoOrDate(new Date(v.at))}</span>
                  </p>
                </div>
                {changes(v) || onPutBack ? (
                  <Button variant="ghost" size="icon-sm" data-touch-target="" aria-label={`More for ${v.name}`} onClick={() => setOpen(v)}>
                    {moreIcon}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          {page.more && page.next ? (
            <div className="flex justify-center pt-2">
              <Button variant="ghost" size="sm" busy={more} onClick={() => void showMore()}>
                Show more
              </Button>
            </div>
          ) : null}
        </>
      )}

      {open ? (
        <ResponsiveDialog
          title={open.name}
          description={`${whoNamed(open)} named it for ${fullDateTime(new Date(open.at))}.`}
          onClose={() => setOpen(null)}
          footer={
            <>
              {changes(open) ? (
                <>
                  <Button variant="ghost" className="text-danger-ink" disabled={!online} onClick={() => remove(open)}>
                    Delete
                  </Button>
                  <Button variant="secondary" disabled={!online} onClick={() => (setRenaming(open), setOpen(null))}>
                    Rename
                  </Button>
                </>
              ) : null}
              {onPutBack ? <Button onClick={() => onPutBack({ at: open.at, name: open.name })}>Put the table back to this version</Button> : null}
            </>
          }
        >
          <p className="text-ui-sm text-ink-2">
            {onPutBack ? "Putting the table back to it changes every row edited since to how it was then. The history after it is kept, and one Undo takes it back." : "A name on a moment of this table's history: every change since is kept."}
          </p>
          {!online ? <p className="pt-2 text-meta text-ink-3">{OFFLINE}</p> : null}
        </ResponsiveDialog>
      ) : null}

      {naming || renaming ? (
        <VersionName
          key={renaming?.id ?? "new"}
          title={renaming ? "Rename version" : "Name this moment"}
          description={renaming ? "A new name for the same moment." : "The table as it is now, to find and put back later."}
          initial={renaming?.name ?? ""}
          online={online}
          onSave={renaming ? rename(renaming) : name}
          onClose={() => (renaming ? setRenaming(null) : onNamingDone())}
        />
      ) : null}
    </div>
  )
}

/** A version's name, new or changed: the server's refusal in its own words, what was typed kept. */
function VersionName({
  title,
  description,
  initial,
  online,
  onSave,
  onClose,
}: {
  title: string
  description: string
  initial: string
  online: boolean
  onSave: (name: string) => Promise<unknown>
  onClose: () => void
}) {
  const id = React.useId()
  const [text, setText] = React.useState(initial)
  const [busy, setBusy] = React.useState(false)
  const [failed, setFailed] = React.useState<string | null>(null)
  const sending = React.useRef(false)
  const trimmed = text.trim()
  const save = async () => {
    if (!trimmed || !online || sending.current) return
    sending.current = true
    setBusy(true)
    setFailed(null)
    try {
      await onSave(trimmed)
    } catch (e) {
      setFailed(apiErrorMessage(e, "Couldn't save the name."))
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  const close = () => void (sending.current || onClose())
  return (
    <ResponsiveDialog
      title={title}
      description={description}
      onClose={close}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button busy={busy} disabled={!trimmed || !online} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <form
        className="space-y-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <Label htmlFor={id}>Name</Label>
        <Input id={id} value={text} maxLength={NAME_MAX} autoFocus autoComplete="off" onChange={(e) => setText(e.target.value)} />
      </form>
      {!online ? <p className="pt-2 text-meta text-ink-3">{OFFLINE}</p> : null}
      {failed ? (
        <p role="alert" className="pt-2 text-meta text-danger-ink">
          {failed}
        </p>
      ) : null}
    </ResponsiveDialog>
  )
}
