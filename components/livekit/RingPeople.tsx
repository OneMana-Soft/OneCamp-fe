"use client"

// Ring, in a channel's call (V-1436): someone in the call picks members of the
// channel, up to RING_MAX at a time, and the call's door rings them. The list
// leaves out whoever the door never rings that the member read shows (you,
// anyone in the call, bots); the door drops guests and the deactivated too,
// and answers how many it rang. Loaded only once its reader is in a channel's
// call (CallView).

import { useMemo, useState } from "react"
import { Phone } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { ErrorState } from "@/components/ui/error-state"
import { useSheetMode } from "@/components/ui/overlayMode"
import { SearchInput } from "@/components/ui/search-input"
import { Skeleton } from "@/components/ui/skeleton"
import { ChatFace } from "@/components/message/chatFace"
import { useChannelMemberList } from "@/components/member/useChannelMemberList"
import axiosInstance from "@/lib/axiosInstance"
import { OWN_ERRORS } from "@/lib/http/ownErrors"
import { displayNameOf } from "@/lib/personName"
import { apiErrorMessage } from "@/lib/utils/apiError"
import { cn } from "@/lib/utils/helpers/cn"
import type { UserProfileDataInterface } from "@/types/user"
import type { CallSessionRead } from "./callState"
import { callToast } from "./callSurface"
import { InvitePanel } from "./invite"

/** The most people one Ring takes: the door's own cap (chatBusiness.InviteMax). */
export const RING_MAX = 7

/** The members Ring offers: not you, not anyone in the call, never a bot; by name. Pure. */
export function ringable(members: UserProfileDataInterface[] | undefined, selfId: string | undefined, inCall: ReadonlySet<string>) {
  return (members ?? [])
    .filter((m) => m.user_uuid && m.user_uuid !== selfId && !inCall.has(m.user_uuid) && !m.is_bot)
    .map((m) => ({ uuid: m.user_uuid, name: displayNameOf(m) || m.user_name, profile: m.user_profile_object_key }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export default function RingPeople({ channelId, session, selfId }: { channelId: string; session: NonNullable<CallSessionRead["session"]>; selfId?: string }) {
  const members = useChannelMemberList(channelId)
  const sheet = useSheetMode()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [chosen, setChosen] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState("")
  const inCall = useMemo(() => new Set(session.people.flatMap((p) => (p.in_call && p.user_uuid ? [p.user_uuid] : []))), [session.people])
  const offered = useMemo(() => ringable(members.data?.channel_info?.ch_members, selfId, inCall), [members.data, selfId, inCall])
  // Whoever joined since they were chosen drops out of the choice.
  const live = (c: string[]) => c.filter((id) => offered.some((p) => p.uuid === id))
  const picked = live(chosen)
  const full = picked.length >= RING_MAX
  const q = query.trim().toLowerCase()
  const shown = q ? offered.filter((p) => p.name.toLowerCase().includes(q)) : offered

  const show = (next: boolean) => {
    setOpen(next)
    if (!next) setSaid("")
  }
  const choose = (id: string, on: boolean) => {
    setSaid("")
    // The cap counts those still to ring: one who joined since frees a place.
    setChosen((c) => {
      const now = live(c)
      return on ? (now.length < RING_MAX && !now.includes(id) ? [...now, id] : now) : now.filter((x) => x !== id)
    })
  }
  const ring = async () => {
    setBusy(true)
    setSaid("")
    try {
      const resp = await axiosInstance.post<{ data?: { rung?: number } }>(`/calls/${encodeURIComponent(session.id)}/ring`, { people: picked }, OWN_ERRORS)
      const rung = resp.data?.data?.rung ?? 0
      if (!rung) {
        setSaid("Nobody you chose can be rung.")
        return
      }
      callToast({ title: `Ringing ${rung} ${rung === 1 ? "person" : "people"}` })
      setChosen([])
      setQuery("")
      show(false)
    } catch (e) {
      setSaid(apiErrorMessage(e, "Couldn't ring them. Try again."))
    } finally {
      setBusy(false)
    }
  }

  let list
  // The failure first, as the Details sheet says this read: SWR's own retries
  // load again with nothing held, and Try again shows Retrying meanwhile.
  if (!members.data && members.isError) {
    list = <ErrorState subject="this channel's members" onRetry={() => void members.mutate()} retrying={members.isLoading} compact className="mt-2.5" />
  } else if (!members.data && members.isLoading) {
    list = (
      <div role="status" aria-label="Loading this channel's members" className="mt-2.5 flex flex-col gap-2">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-9 rounded-[8px]" />
        ))}
      </div>
    )
  } else if (!offered.length) {
    list = <p className="mt-2.5 text-meta text-ink-3 text-pretty">Everyone in this channel is in the call.</p>
  } else {
    list = (
      <>
        <SearchInput aria-label="Find someone" placeholder="Find someone" value={query} onValueChange={setQuery} className="mt-2.5" />
        {shown.length ? (
          // On a phone the drawer is the one scroller (responsive-sheet): the list grows in it.
          <ul aria-label="This channel's members" className={cn("mt-1.5", !sheet && "max-h-64 overflow-y-auto overscroll-contain")}>
            {shown.map((p) => {
              const on = picked.includes(p.uuid)
              return (
                <li key={p.uuid}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[8px] px-1.5 hover:bg-white/[0.05] has-[:disabled]:cursor-default has-[:disabled]:opacity-50 pointer-fine:min-h-9">
                    <Checkbox checked={on} disabled={!on && full} onCheckedChange={(v) => choose(p.uuid, v === true)} aria-label={p.name} />
                    <ChatFace name={p.name} profileKey={p.profile} userUUID={p.uuid} size={24} />
                    <span className="min-w-0 truncate text-ui-sm text-foreground">{p.name}</span>
                  </label>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="mt-2.5 text-meta text-ink-3 text-pretty">No one here matches “{query.trim()}”.</p>
        )}
        {full ? <p className="mt-2 text-meta text-ink-3">{`Ring up to ${RING_MAX} at a time.`}</p> : null}
      </>
    )
  }

  return (
    <InvitePanel
      label="Ring people from this channel"
      icon={Phone}
      word="Ring"
      title="Ring people"
      description={`Ring members of this channel to join you, up to ${RING_MAX} at a time.`}
      open={open}
      onOpenChange={show}
      body={
        <>
          {list}
          {said ? (
            <p role="alert" className="mt-2 text-meta text-danger-ink text-pretty">
              {said}
            </p>
          ) : null}
        </>
      }
      actions={
        <Button size="sm" onClick={() => void ring()} busy={busy} disabled={!picked.length}>
          {picked.length ? `Ring ${picked.length}` : "Ring"}
        </Button>
      }
    />
  )
}
