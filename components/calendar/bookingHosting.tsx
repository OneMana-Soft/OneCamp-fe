"use client"

// The team pages the reader is asked to host or hosts (gcal-7 H4w I): their own rows only.
import * as React from "react"
import { Button } from "@/components/ui/button"
import { ErrorState } from "@/components/ui/error-state"
import { Users } from "@/lib/icons"
import { RESOURCE_ROW } from "@/components/dialog/resourceListParts"
import { useFetch } from "@/hooks/useFetch"
import { usePost } from "@/hooks/usePost"
import { useConfirm } from "@/hooks/useConfirm"
import { apiErrorMessage } from "@/lib/utils/apiError"

// GET the reader's rows; POST /accept or /leave {page_id}. Here, not in services/endpoints/calendar.ts: the calendar route has no source room.
const HOSTING = "/event/bookingPages/hosting"

export interface HostedPage {
  page_id: string
  owner_name: string
  title: string
  state: "invited" | "accepted" | "left"
}

export function BookingHosting() {
  const { data, isLoading, isError, mutate } = useFetch<{ data: HostedPage[] }>(HOSTING)
  const { makeRequest, isSubmitting } = usePost()
  const confirm = useConfirm()
  const [refused, setRefused] = React.useState<Record<string, string>>({})
  const rows = (data?.data ?? []).filter((r) => r.state !== "left")

  // Once the server has answered: the row's new state, then the list again.
  const settle = (id: string, state: HostedPage["state"]) =>
    void mutate((d) => d && { data: d.data.map((r) => (r.page_id === id ? { ...r, state } : r)) })
  const send = (r: HostedPage, accept: boolean) =>
    makeRequest({ apiEndpoint: `${HOSTING}/${accept ? "accept" : "leave"}`, payload: { page_id: r.page_id }, quiet: true })

  const answer = async (r: HostedPage, accept: boolean) => {
    setRefused((m) => ({ ...m, [r.page_id]: "" }))
    try {
      await send(r, accept)
    } catch (err) {
      setRefused((m) => ({ ...m, [r.page_id]: apiErrorMessage(err, "Couldn't answer just now. Try again.") }))
      return
    }
    settle(r.page_id, accept ? "accepted" : "left")
  }
  // A refusal is said in the dialog.
  const leave = (r: HostedPage) =>
    confirm({
      title: `Leave the booking page “${r.title}”?`,
      description: "Bookings already made with you stay yours.",
      confirmText: "Leave booking page",
      destructive: true,
      onConfirm: async () => {
        await send(r, false)
        settle(r.page_id, "left")
      },
    })

  // Nothing until the list is in (CR-531 F1): most members host nobody's page, and a heading drawn while it
  // loads would vanish again and pull their own list up. A failed read still says so.
  if (isLoading || (!(isError && !data) && rows.length === 0)) return null
  return (
    <section className="mb-6 grid gap-2" data-booking-hosting="">
      <h2 className="px-1 text-ui font-semibold text-ink-2">Pages you host</h2>
      <div className="rounded-[16px] bg-sheet p-2 shadow-e1 ring-1 ring-line">
        {isError && !data ? (
          <ErrorState compact subject="pages you host" onRetry={() => void mutate()} />
        ) : (
          <ul className="grid">
            {rows.map((r) => {
              const invited = r.state === "invited"
              return (
                <li key={r.page_id} className={`${RESOURCE_ROW} flex-wrap`} data-touch-group="">
                  <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-muted text-brand-text">
                    <Users className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-ui font-medium text-ink">{r.title}</span>
                    <span className="block truncate text-meta text-ink-3">
                      {r.owner_name}&apos;s page · <span className={invited ? "font-medium text-brand-text" : undefined}>{invited ? "Invited" : "Hosting"}</span>
                    </span>
                  </span>
                  <span className="flex shrink-0 gap-1.5 max-sm:w-full max-sm:justify-end">
                    {invited ? (
                      <>
                        <Button size="sm" busy={isSubmitting} onClick={() => void answer(r, true)}>
                          Accept
                        </Button>
                        <Button size="sm" variant="ghost" busy={isSubmitting} onClick={() => void answer(r, false)}>
                          Decline
                        </Button>
                      </>
                    ) : (
                      <Button size="sm" variant="ghost" busy={isSubmitting} onClick={() => leave(r)}>
                        Leave
                      </Button>
                    )}
                  </span>
                  {refused[r.page_id] && <p role="alert" className="w-full pl-[42px] text-meta text-danger-ink">{refused[r.page_id]}</p>}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}
