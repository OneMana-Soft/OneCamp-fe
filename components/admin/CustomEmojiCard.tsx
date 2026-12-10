"use client"

// The workspace's own emoji (chat B25b, PROGRAM.md D-M8): the list, each
// with Delete where the reader may, and Add emoji for a reader who may add
// one (GET /emoji's may_add: any member, or admins only while
// chat.custom_emoji_admins_only is on). Its one home is Settings › Custom
// emoji, for every member; the admin page holds only that switch, with a link
// here (components/admin/ReadReceiptsPolicyCard), since a second importer
// would make Turbopack cut a second copy of this chunk. The server holds every
// rule (business/Emoji): a PNG, JPG or GIF of at most 50 frames under
// 256 KB, a name no standard emoji has, one live emoji a name, deleted by
// whoever added it or an admin; a refusal is said in the server's words. A
// deleted emoji's :name: turns back into words in messages and reactions, so
// Delete asks first.
//
// A lazy chunk: the page hands it the API (http), and it reads the emoji
// through lib/emoji/customEmoji by import(), so every surface's catalogue is
// the one it refreshes.

import { useEffect, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { OverlayBody } from "@/components/ui/overlay"
import { SettingsCard, SettingsCardError, SettingsRowsSkeleton, SettingsSection, sectionActionClass } from "@/components/ui/settingsSection"
import { useConfirm } from "@/hooks/useConfirm"
import { ImagePlus, Plus, Trash2 } from "@/lib/icons"
import { saidHere } from "@/lib/http/saidHere"
import type { Catalogue, CustomEmoji, Get } from "@/lib/emoji/customEmoji"

/** The picture's limit, as the server holds it. */
const MAX_BYTES = 256 * 1024

/** What the card needs of the API: lib/axiosInstance, passed in. */
export interface EmojiHttp {
  get: Get
  post: (url: string, body: FormData) => Promise<unknown>
  delete: (url: string) => Promise<unknown>
}

// A read that failed is said in place (the card's error), not as an empty list.
const load = (http: EmojiHttp, fresh = false) =>
  import("@/lib/emoji/customEmoji").then((m) =>
    m.catalogue(http.get, fresh).then((c) => {
      if (c.failed) throw new Error("The custom emoji couldn't be read")
      return { c, pictureOf: m.pictureOf }
    }),
  )

/** The add form, in a dialog (a sheet on a phone, its actions pinned at its foot). */
function AddEmojiDialog({ http, open, onOpenChange, onAdded }: { http: EmojiHttp; open: boolean; onOpenChange: (open: boolean) => void; onAdded: () => Promise<unknown> }) {
  const [name, setName] = useState("")
  const [aliases, setAliases] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const ids = useId()

  // The chosen picture, drawn before it is added; its address is let go after.
  useEffect(() => {
    if (!file) return setPreview(null)
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const reset = () => {
    setName("")
    setAliases("")
    setFile(null)
    setError(null)
  }

  const choose = (f: File | null) => {
    setError(null)
    if (f && f.size > MAX_BYTES) {
      setFile(null)
      setError("The picture has to be under 256 KB.")
      return
    }
    setFile(f)
    // A name from the file's, until one is typed.
    if (f && !name) setName(f.name.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9_+-]+/g, "_").replace(/^[^a-z0-9]+/, "").slice(0, 64))
  }

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!file || !name.trim() || busy) return
    setBusy(true)
    setError(null)
    const body = new FormData()
    body.append("name", name.trim())
    body.append("aliases", aliases)
    body.append("file", file)
    try {
      await http.post("/emoji", body)
      reset()
      onOpenChange(false)
      await onAdded()
    } catch (err) {
      setError(saidHere(err, "Couldn't add the emoji. Try again."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return
        if (!next) reset()
        onOpenChange(next)
      }}
    >
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Add a custom emoji</DialogTitle>
          <DialogDescription>Everyone here can use it: type :name: in a message, or find it in the picker&apos;s Custom group.</DialogDescription>
        </DialogHeader>
        <OverlayBody>
          <form id={`${ids}-form`} onSubmit={add} aria-label="Add a custom emoji" className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <input id={`${ids}-file`} type="file" accept="image/png,image/jpeg,image/gif" className="peer sr-only" onChange={(e) => choose(e.target.files?.[0] ?? null)} />
              <label
                htmlFor={`${ids}-file`}
                className="flex size-14 shrink-0 cursor-pointer items-center justify-center rounded-[12px] border border-dashed border-line-3 bg-hover text-ink-3 transition-colors hover:bg-press peer-focus-visible:outline-2 peer-focus-visible:outline-ring"
                title="Choose a picture"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- a local preview (an object URL) the image optimiser can't fetch */}
                {preview ? <img src={preview} alt="" className="size-10 object-contain" /> : <ImagePlus className="size-6" aria-hidden="true" />}
                <span className="sr-only">{file ? `Picture: ${file.name}. Choose another` : "Choose a picture"}</span>
              </label>
              <p className="text-meta text-ink-3">PNG, JPG or GIF (up to 50 frames), under 256 KB. Square works best.</p>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${ids}-name`} className="text-meta font-medium text-ink-2">Name</label>
              <Input id={`${ids}-name`} name="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="partyparrot" autoComplete="off" maxLength={66} className="h-11 md:h-9" />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${ids}-aliases`} className="text-meta font-medium text-ink-2">Other names</label>
              <Input id={`${ids}-aliases`} name="aliases" value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="parrot_party, birb" autoComplete="off" className="h-11 md:h-9" />
            </div>
            {error && (
              <p role="alert" className="text-meta text-danger-ink">
                {error}
              </p>
            )}
          </form>
        </OverlayBody>
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form={`${ids}-form`} busy={busy} disabled={!file || !name.trim()}>
            {busy ? "Adding…" : "Add emoji"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * The card. admin: the reader is a workspace admin, who may delete any
 * emoji (anyone else, only those they added).
 */
export default function CustomEmojiCard({ http, admin }: { http: EmojiHttp; admin: boolean }) {
  const [state, setState] = useState<{ c: Catalogue; pictureOf: (n: string) => string } | null>(null)
  const [failed, setFailed] = useState(false)
  const [adding, setAdding] = useState(false)
  const confirm = useConfirm()

  const refresh = (fresh = false) =>
    load(http, fresh).then(
      (s) => {
        setState(s)
        setFailed(false)
      },
      () => setFailed(true),
    )
  useEffect(() => {
    void refresh()
    // Read once; adds and deletes read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const remove = (emoji: CustomEmoji) =>
    confirm({
      title: `Delete the :${emoji.name}: emoji?`,
      description: `:${emoji.name}: turns back into text in every message and reaction that uses it.`,
      confirmText: "Delete emoji",
      destructive: true,
      // Held open until the server answers; a refusal is said in the dialog.
      onConfirm: () =>
        http.delete(`/emoji/${emoji.id}`).then(
          () => refresh(true),
          (err) => {
            throw saidHere(err, `Couldn't delete :${emoji.name}:. Try again.`)
          },
        ),
    })

  const mayAdd = !!state?.c.mayAdd
  return (
    <SettingsSection
      id="custom-emoji"
      title="All custom emoji"
      description="Type :name: in a message, or find them in the picker's Custom group."
      action={
        mayAdd && (
          <Button size="sm" onClick={() => setAdding(true)} className={sectionActionClass}>
            <Plus aria-hidden="true" />
            Add emoji
          </Button>
        )
      }
    >
      <SettingsCard>
        {failed && !state ? (
          <SettingsCardError what="the custom emoji" onRetry={() => void refresh(true)} />
        ) : !state ? (
          <div aria-label="Loading the custom emoji" className="contents">
            <SettingsRowsSkeleton rows={2} control="button" />
          </div>
        ) : state.c.list.length === 0 ? (
          <p className="set-row text-meta text-ink-3">{mayAdd ? "No custom emoji yet. Add the first one." : "No custom emoji yet."}</p>
        ) : (
          // One line a row at every width (picture, :name: and its other
          // names, Delete): a workspace may hold 1,000.
          <ul aria-label="Custom emoji" className="set-rows [&:not(:first-child)]:border-t [&:not(:first-child)]:border-line">
            {state.c.list.map((e) => (
              <li key={e.id} className="set-row flex items-center gap-3 py-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- served by this workspace's server, behind its session */}
                <img src={state.pictureOf(e.name)} alt="" className="size-6 shrink-0 object-contain" />
                <span className="min-w-0 flex-1 truncate text-ui">
                  <span className="font-medium text-ink">:{e.name}:</span>
                  {e.aliases.length > 0 && <span className="text-meta text-ink-3"> also {e.aliases.map((a) => `:${a}:`).join(", ")}</span>}
                </span>
                {(admin || e.mine) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete :${e.name}:`}
                    onClick={() => remove(e)}
                    className="size-11 shrink-0 text-ink-3 hover:text-danger-ink md:size-8"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </SettingsCard>
      {mayAdd && <AddEmojiDialog http={http} open={adding} onOpenChange={setAdding} onAdded={() => refresh(true)} />}
    </SettingsSection>
  )
}
