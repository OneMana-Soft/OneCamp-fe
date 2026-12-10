"use client"

// "Add as a request" (linear-25): what a customer asked, kept in their words on
// the task it's for, from wherever a member read it: a message (a channel's or
// a chat's), a comment (a client's among them), a mail or a form's answer. One
// dialog for every entry point, opened through the UI manager
// (key "customerRequest") and loaded with its first opening. It picks or adds
// the customer (one a domain: components/customers/CustomerPick), finds the
// task across the person's projects by the workspace search (the entity-link
// search, tasks only), keeps the quote, and says where it went with Undo. On a
// phone it is the shared sheet, its actions in the pinned footer
// (components/ui/responsive-dialog). The server decides who may add and what
// they may quote (business/Customer); the entry points show it to members only.

import * as React from "react"
import Link from "next/link"
import { useSWRConfig } from "swr"
import { CustomerPick, customerOf, type PickedCustomer } from "@/components/customers/CustomerPick"
import { Button } from "@/components/ui/button"
import { ResponsiveDialog } from "@/components/ui/responsive-dialog"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/hooks/use-toast"
import { addRequest, messageSource, removeRequest, SOURCE_WORDS, taskRequestsPath, type MessageRef, type RequestSource } from "@/lib/customers/requests"
import { htmlToPreviewText } from "@/lib/utils/htmlToPreviewText"
import { ListTodo, Undo2, X } from "@/lib/icons"
import { busyWith } from "@/lib/ui/busyWith"
import { lazyView } from "@/lib/lazy/lazyView"
import { apiErrorMessage } from "@/lib/utils/apiError"

export interface AddRequestData {
  /** What the customer asked, as the source said it (the person may trim it). */
  quote?: string
  /** Or a message's or a comment's text as it was written (HTML): the dialog quotes it, so the menu that opens it doesn't. */
  html?: string
  source?: RequestSource
  /** Or the message or comment it quotes, as its menu knows it: the dialog makes that the source (messageSource). */
  message?: MessageRef
  /** The task it's for, when the entry point knows (a comment on a task). */
  task?: { uuid: string; name: string } | null
}

const TASK_ONLY = ["task"] as const
// The one entity-link search the task panel and an event's files link with (components/entityLink), the same chunk,
// asked for with the dialog's first draw.
const SearchPart = lazyView(() => import("@/components/entityLink/EntityLinkSearch"))

/** The added request, for Undo and the way to its task. */
interface Added {
  id: string
  taskUUID: string
  taskName: string
  customer: string
}

export default function AddRequestDialog({ data, onClose }: { data: AddRequestData; onClose: () => void }) {
  const [task, setTask] = React.useState<{ id: string; name: string } | null>(data.task ? { id: data.task.uuid, name: data.task.name || "This task" } : null)
  const [customer, setCustomer] = React.useState<PickedCustomer | null>(null)
  const [domain, setDomain] = React.useState("")
  const [quote, setQuote] = React.useState(() => (data.quote ?? htmlToPreviewText(data.html ?? "", 4000)).trim())
  const source = data.source ?? (data.message ? messageSource(data.message) ?? undefined : undefined)
  const [busy, setBusy] = React.useState(false)
  const [added, setAdded] = React.useState<Added | null>(null)
  // The task's own panel, when it is open, reads the answer as the server gave it (never an empty write: SWR's
  // mutate(key, undefined) blanks the part).
  const { mutate } = useSWRConfig()

  const ready = !!task && !!customer && !!quote.trim()
  const save = async () => {
    if (!task || !customer || !quote.trim()) return
    setBusy(true)
    try {
      const next = await addRequest({ taskUUID: task.id, quote, source, ...customerOf(customer, domain) })
      void mutate(taskRequestsPath(task.id), next, { revalidate: false })
      const mine = next.requests.find((r) => r.id === next.added)
      setAdded({ id: next.added ?? "", taskUUID: task.id, taskName: task.name, customer: mine?.customer.name ?? customer.name })
    } catch (e) {
      toast({ title: "Couldn't add that request", description: apiErrorMessage(e), variant: "destructive" })
    } finally {
      setBusy(false)
    }
  }
  const undo = async () => {
    if (!added?.id) return
    setBusy(true)
    try {
      void mutate(taskRequestsPath(added.taskUUID), await removeRequest(added.taskUUID, added.id), { revalidate: false })
      toast({ title: "Request taken off" })
      onClose()
    } catch (e) {
      toast({ title: "Couldn't take it off", description: apiErrorMessage(e), variant: "destructive" })
      setBusy(false)
    }
  }

  if (added) {
    return (
      <ResponsiveDialog
        title="Added as a request"
        onClose={onClose}
        focusSelf
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => void undo()} busy={busy} disabled={!added.id}>
              <Undo2 className="mr-1 size-4" aria-hidden />
              Undo
            </Button>
            {/* Done waits while Undo runs (lib/ui/busyWith): it isn't Done's own action. */}
            <Button type="button" onClick={onClose} {...busyWith(busy ? "undo" : null, "done")}>
              Done
            </Button>
          </>
        }
      >
        <div data-request-added="" className="grid gap-2 text-sm">
          <p>
            <span className="font-[510]">{added.customer}</span> asked for{" "}
            <Link href={`/app/task/${added.taskUUID}`} onClick={onClose} className="font-[510] text-brand-text underline-offset-2 hover:underline focus-visible:underline">
              {added.taskName}
            </Link>
            .
          </p>
          <blockquote className="line-clamp-4 whitespace-pre-line border-l-2 border-camp-sun pl-2 text-ink-2">{quote.trim()}</blockquote>
        </div>
      </ResponsiveDialog>
    )
  }

  return (
    <ResponsiveDialog
      title="Add as a request"
      description={source ? `What a customer asked, ${source.words ?? SOURCE_WORDS[source.kind]}, kept on the task it's for.` : "What a customer asked, kept on the task it's for."}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" onClick={() => void save()} busy={busy} disabled={!ready}>
            Add request
          </Button>
        </>
      }
    >
      <div data-add-request-dialog="" className="grid gap-3">
        <div className="grid gap-1.5">
          <span className="text-meta font-[510] text-ink-2">Task</span>
          {task ? (
            <div data-request-task="" className="flex min-h-9 items-center gap-2 rounded-lg border border-line bg-raised px-2.5">
              <ListTodo className="size-4 shrink-0 text-brand-text" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-sm">{task.name}</span>
              <button
                type="button"
                onClick={() => setTask(null)}
                aria-label="Pick another task"
                className="flex size-7 shrink-0 items-center justify-center rounded-md text-ink-3 outline-none hover:bg-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
          ) : (
            <div className="rounded-lg border border-line">
              <SearchPart.View
                fallback={
                  <div className="py-6 text-center text-meta text-ink-3" role="status">
                    Opening…
                  </div>
                }
                render={(m) => <m.EntityLinkSearch kinds={TASK_ONLY} onPick={(_, id, title) => setTask({ id, name: title })} isLinked={() => false} />}
              />
            </div>
          )}
        </div>
        <div className="grid gap-1.5">
          <span className="text-meta font-[510] text-ink-2">Customer</span>
          <CustomerPick value={customer} onChange={setCustomer} domain={domain} onDomainChange={setDomain} />
        </div>
        <label className="grid gap-1.5">
          <span className="text-meta font-[510] text-ink-2">What they asked</span>
          <Textarea aria-label="What they asked" placeholder="What they asked, in their words" value={quote} onChange={(e) => setQuote(e.target.value)} rows={4} />
        </label>
      </div>
    </ResponsiveDialog>
  )
}
