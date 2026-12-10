"use client"

// A task's customer requests in its panel (linear-25): how many customers
// asked for it and, for the people money is for, their revenue; each request
// in the customer's own words, with who added it and a way back to where it was
// said (when the reader can open it). Members who can see the task add one
// here, picking a listed customer or adding one; whoever added it, the task's
// editors and admins take it off. The server decides all of it
// (business/Customer): revenue and a source the reader can't open are never
// sent. Lazy (taskInfoPanel), so a panel's first load carries none of it.

import * as React from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { CustomerPick, customerOf, type PickedCustomer } from "@/components/customers/CustomerPick"
import { PartLater, PartRetry } from "@/components/ui/part-retry"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/hooks/use-toast"
import { useFetch } from "@/hooks/useFetch"
import { useIsMember } from "@/hooks/useIsMember"
import { OWN_ERRORS } from "@/lib/axiosInstance"
import { isAppOffline, subscribeConnectivity } from "@/lib/connectivity"
import { addRequest, customersWords, removeRequest, revenueWords, taskRequestsPath, SOURCE_WORDS, type TaskRequests } from "@/lib/customers/requests"
import { Loader2, Plus, X } from "@/lib/icons"
import { madeOffline } from "@/lib/offline/offlineId"
import { inlineAdd } from "@/lib/ui/fieldRow"
import { panelSection } from "@/lib/ui/propertyRow"
import { apiErrorMessage } from "@/lib/utils/apiError"
import { cn } from "@/lib/utils/helpers/cn"

/** The counts in words: "2 customers · 12.5k revenue" (revenue only where the server sent it). */
export function demandWords(d: { customers: number; revenue?: number }): string {
  return d.revenue === undefined ? customersWords(d.customers) : `${customersWords(d.customers)} · ${revenueWords(d.revenue)} revenue`
}

/** A source's way back: only a path in the app, whatever was stored (the server keeps it as the adder sent it). */
export const inAppLink = (link?: string): link is string =>
  !!link && link.startsWith("/app/") && ![...link].some((c) => c < " " || c === "\u007f" || c === "\\")

const notOffline = () => false

export default function TaskCustomerRequests({ taskUUID, canAdd }: { taskUUID: string; canAdd: boolean }) {
  // Members only: a guest (a client among them) never sees customers, and isn't asked.
  const member = useIsMember()
  const read = useFetch<TaskRequests>(member ? taskRequestsPath(taskUUID) : "", undefined, undefined, OWN_ERRORS)
  const [busy, setBusy] = React.useState(false)
  // The server always answers { requests, demand }; anything else (a proxy's page, an envelope with no data) is no
  // answer, never a part that takes the task's page down with it.
  const data = read.data && Array.isArray(read.data.requests) && read.data.demand ? read.data : undefined
  // With no requests on screen, the part waits for the network in the panel's offline words (its Linked tasks' and
  // Points row's) when the app is offline (lib/connectivity, the state OfflineNotice says), or for a task made on this
  // device that the server hasn't got yet, whose read the device answers "still waiting" (lib/offline/http). Never a
  // failure there: the read asks again once the app is back (hooks/useFetch). Try again is for a read that failed online.
  const offline = React.useSyncExternalStore(subscribeConnectivity, isAppOffline, notOffline)
  const later = !data && (offline || madeOffline(taskUUID))
  const remove = async (id: string) => {
    setBusy(true)
    try {
      await read.mutate(await removeRequest(taskUUID, id), { revalidate: false })
    } catch (e) {
      toast({ title: "Couldn't take that request off", description: apiErrorMessage(e), variant: "destructive" })
    } finally {
      setBusy(false)
    }
  }

  if (!member) return null
  return (
    <section className="mb-4" data-task-requests="">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className={panelSection}>Customer requests</h3>
        {data && data.demand.customers > 0 && (
          <span data-demand="" className="rounded-sm bg-camp-sun-tint px-2 py-0.5 text-meta font-[510] tabular-nums text-camp-sun-ink">
            {demandWords(data.demand)}
          </span>
        )}
        {(busy || (read.isLoading && !data && !later)) && <Loader2 aria-label="Loading" className="size-3.5 animate-spin text-muted-foreground" />}
      </div>
      {later ? (
        <PartLater>{"Customer requests show when you're back online"}</PartLater>
      ) : read.isError && !data ? (
        <PartRetry what="the customer requests" retry={() => void read.mutate()} />
      ) : (
        <div className="grid gap-2">
          {data?.requests.map((r) => (
            <div key={r.id} data-request="" className="group rounded-lg border border-line bg-raised px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="min-w-0 truncate text-sm font-[510]">{r.customer.name}</span>
                {r.customer.domain && <span className="truncate text-meta text-ink-3">{r.customer.domain}</span>}
                {r.customer.tier && <span className="shrink-0 rounded bg-hover px-1.5 text-meta text-ink-2">{r.customer.tier}</span>}
                <span className="flex-1" />
                {r.can_remove && (
                  <button
                    type="button"
                    onClick={() => void remove(r.id)}
                    disabled={busy}
                    aria-label={`Take off ${r.customer.name}'s request`}
                    className="flex size-7 shrink-0 items-center justify-center rounded-md text-ink-3 outline-none hover:bg-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
              <blockquote className="mt-1 line-clamp-4 whitespace-pre-line border-l-2 border-camp-sun pl-2 text-sm text-ink-2">{r.quote}</blockquote>
              <p className="mt-1 text-meta text-ink-3">
                {r.added_by ? `Added by ${r.added_by}` : "Added"}
                {inAppLink(r.source_link) && (
                  <>
                    {" · "}
                    <Link href={r.source_link} className="underline-offset-2 hover:underline focus-visible:underline">
                      {SOURCE_WORDS[r.source_kind ?? "message"]}
                    </Link>
                  </>
                )}
              </p>
            </div>
          ))}
          {data?.requests.length === 0 && !canAdd && <p className="text-sm text-muted-foreground">No customer has asked for it yet.</p>}
          {canAdd && data && <AddRequest taskUUID={taskUUID} onAdded={(next) => void read.mutate(next, { revalidate: false })} />}
        </div>
      )}
    </section>
  )
}

/** "Add a request": a listed customer or a new one (components/customers/CustomerPick), and what they asked, typed or pasted. */
function AddRequest({ taskUUID, onAdded }: { taskUUID: string; onAdded: (next: TaskRequests) => void }) {
  const [open, setOpen] = React.useState(false)
  const [customer, setCustomer] = React.useState<PickedCustomer | null>(null)
  const [domain, setDomain] = React.useState("")
  const [quote, setQuote] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const reset = () => {
    setOpen(false)
    setCustomer(null)
    setDomain("")
    setQuote("")
  }
  const save = async () => {
    if (!customer || !quote.trim()) return
    setSaving(true)
    try {
      onAdded(await addRequest({ taskUUID, quote, ...customerOf(customer, domain) }))
      reset()
    } catch (e) {
      toast({ title: "Couldn't add that request", description: apiErrorMessage(e), variant: "destructive" })
    } finally {
      setSaving(false)
    }
  }

  if (!open) {
    return (
      <Button type="button" variant="ghost" size="sm" className={cn(inlineAdd, "w-fit")} onClick={() => setOpen(true)}>
        <Plus className="h-3.5 w-3.5" aria-hidden />
        Add a request
      </Button>
    )
  }
  return (
    <div data-add-request="" className="grid gap-2 rounded-lg border border-line p-2">
      <CustomerPick value={customer} onChange={setCustomer} domain={domain} onDomainChange={setDomain} />
      <Textarea aria-label="What they asked" placeholder="What they asked, in their words" value={quote} onChange={(e) => setQuote(e.target.value)} rows={3} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={reset} disabled={saving}>
          Cancel
        </Button>
        <Button type="button" size="sm" onClick={() => void save()} busy={saving} disabled={!customer || !quote.trim()}>
          Add request
        </Button>
      </div>
    </div>
  )
}
