"use client"

// Settings > Permissions (gcal-8 H1w), "a ledger an admin can check": every
// person's Google Calendar or Outlook sync, how it stands in the words the
// person's own Calendars panel uses, filtered by the API's own state and
// provider and paged by its cursor. An admin may disconnect one through the
// shared confirm, which first says what a Google break also ends (CR-448
// NB2); its person sees that an admin disconnected it and reconnects
// themselves. Never a token, or an event's title or notes: the list carries
// none. It takes the page's own client, so the lazy card reaches no shared core.

import * as React from "react"

import { SettingsCard, SettingsCardError, SettingsRowsSkeleton, SettingsSection } from "@/components/ui/settingsSection"
import { SingleAvatar } from "@/components/groupedAvatar/singleAvatar"
import { Button } from "@/components/ui/button"
import { Chip } from "@/components/ui/chip"
import type { CampHue } from "@/lib/campHue"
import type { ChipTone } from "@/lib/ui/chipTone"
import { cn } from "@/lib/utils/helpers/cn"
import { useConfirm } from "@/hooks/useConfirm"
import type { UserProfileDataInterface } from "@/types/user"
import {
  BREAK_UNFINISHED,
  LINK_GONE,
  breakLink,
  breakWarning,
  firstOf,
  listSyncLedger,
  nameOf,
  rowWords,
  type BreakOutcome,
  type LedgerProvider,
  type LedgerQuery,
  type LedgerRow,
  type LedgerState,
  type RowWords,
  type SyncLedgerHttp,
} from "@/lib/calendar/syncLedger"

const OFFLINE = "You're offline. Connect, then try again."
const offline = () => typeof navigator !== "undefined" && navigator.onLine === false

const BADGE: Record<RowWords["state"], { label: string; tone?: ChipTone; dot?: CampHue }> = {
  synced: { label: "In step", dot: "moss" },
  moving: { label: "Moving", dot: "sky" },
  stale: { label: "Behind", tone: "sun" },
  failed: { label: "Failed", tone: "sun" },
  broken: { label: "Broken", tone: "danger" },
}
const PROVIDER_HUE: Record<LedgerProvider, CampHue> = { google: "sky", outlook: "lake" }

const STATES: [LedgerState | undefined, string][] = [
  [undefined, "All"],
  ["synced", "In step"],
  ["moving", "Moving"],
  ["failed", "Failed"],
  ["broken", "Broken"],
]
const PROVIDERS: [LedgerProvider | undefined, string][] = [
  [undefined, "Both"],
  ["google", "Google"],
  ["outlook", "Outlook"],
]

// A phone's taps get 44 px.
const TAP = "max-sm:min-h-11"

function Filter<T extends string>({ label, options, value, onPick }: { label: string; options: [T | undefined, string][]; value?: T; onPick: (v?: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      <span className="mr-0.5 text-meta text-ink-3">{label}</span>
      {options.map(([v, words]) => (
        <button
          key={words}
          type="button"
          aria-pressed={value === v}
          onClick={() => onPick(v)}
          className={cn(
            "h-8 rounded-sm border px-3 text-meta transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            TAP,
            value === v ? "border-transparent bg-brand-muted font-medium text-brand-text" : "border-line text-ink-2 hover:text-ink",
          )}
        >
          {words}
        </button>
      ))}
    </div>
  )
}

function SyncRow({ row, unfinished, onBreak, onRetry }: { row: LedgerRow; unfinished: boolean; onBreak: () => void; onRetry: () => Promise<void> }) {
  const w = rowWords(row)
  const name = nameOf(row.person)
  const badge = BADGE[w.state]
  const [retrying, setRetrying] = React.useState(false)
  const counts = [w.refusals, w.deadSends].filter(Boolean)
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3" data-sync-link={row.id}>
      <span className="mt-0.5 size-7 shrink-0">
        {/* The shared avatar reads only a person's names and picture, which the ledger carries. */}
        <SingleAvatar userInfo={row.person as UserProfileDataInterface} size={28} />
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="min-w-0 truncate text-ui font-medium text-ink">{name}</p>
          <Chip dot={PROVIDER_HUE[row.provider]}>{w.provider}</Chip>
          <Chip tone={badge.tone} dot={badge.dot}>
            {badge.label}
          </Chip>
        </div>
        {row.account ? <p className="truncate text-meta text-ink-2">{row.account}</p> : null}
        <p className="text-meta text-ink-2">
          <span>{w.words}</span>
          {w.lastSynced ? <span className="text-ink-3"> · {w.lastSynced}</span> : null}
        </p>
        {w.error ? <p className="text-meta text-danger-ink">{w.error}</p> : null}
        {counts.length ? (
          <p className="text-meta text-ink-3">
            {counts.map((c, i) => (
              <React.Fragment key={c}>
                {i ? " · " : ""}
                <span>{c}</span>
              </React.Fragment>
            ))}
          </p>
        ) : null}
        {unfinished ? (
          <div role="alert" className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-meta text-danger-ink">
            <span>{BREAK_UNFINISHED}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={TAP}
              disabled={retrying}
              onClick={async () => {
                setRetrying(true)
                await onRetry()
                setRetrying(false)
              }}
            >
              Try again
            </Button>
          </div>
        ) : null}
      </div>
      {row.state !== "broken" ? (
        // On a phone the action takes its own line under the name, so the name isn't squeezed.
        <div className="flex items-center max-sm:basis-full max-sm:pl-10">
          <Button variant="ghost" size="sm" className={cn("text-danger-ink hover:text-danger-ink", TAP)} aria-label={`Disconnect ${name}'s ${w.provider} sync`} onClick={onBreak}>
            Disconnect
          </Button>
        </div>
      ) : null}
    </li>
  )
}

export function CalendarSyncCard({ http }: { http: SyncLedgerHttp }) {
  const [query, setQuery] = React.useState<Omit<LedgerQuery, "cursor">>({})
  const [rows, setRows] = React.useState<LedgerRow[] | null>(null)
  const [next, setNext] = React.useState<string>()
  const [failed, setFailed] = React.useState<"" | "failed" | "offline">("")
  const [moreBusy, setMoreBusy] = React.useState(false)
  const [moreFailed, setMoreFailed] = React.useState<"" | "failed" | "offline">("")
  const [notice, setNotice] = React.useState("")
  const [unfinished, setUnfinished] = React.useState<ReadonlySet<string>>(() => new Set())
  // Only the latest read lands: a filter picked while one is out wins.
  const seq = React.useRef(0)
  const confirm = useConfirm()

  const load = React.useCallback(
    async (q: Omit<LedgerQuery, "cursor">) => {
      const n = ++seq.current
      setFailed("")
      try {
        const page = await listSyncLedger(http, q)
        if (n !== seq.current) return
        setRows(page.links)
        setNext(page.next)
      } catch {
        if (n === seq.current) setFailed(offline() ? "offline" : "failed")
      }
    },
    [http],
  )
  React.useEffect(() => void load(query), [load, query])

  const pick = (q: Omit<LedgerQuery, "cursor">) => {
    setRows(null)
    setNotice("")
    setMoreFailed("")
    setQuery(q)
  }

  const showMore = async () => {
    if (!next) return
    setMoreBusy(true)
    setMoreFailed("")
    const n = seq.current
    try {
      const page = await listSyncLedger(http, { ...query, cursor: next })
      if (n !== seq.current) return
      setRows((list) => [...(list ?? []), ...page.links.filter((l) => !list?.some((r) => r.id === l.id))])
      setNext(page.next)
    } catch {
      if (n === seq.current) setMoreFailed(offline() ? "offline" : "failed")
    } finally {
      setMoreBusy(false)
    }
  }

  const mark = (id: string, on: boolean) =>
    setUnfinished((s) => {
      const out = new Set(s)
      if (on) out.add(id)
      else out.delete(id)
      return out
    })
  // A break is a state change, never a delete: the row stays, broken.
  const settle = (row: LedgerRow, outcome: BreakOutcome) => {
    if (outcome === "gone") {
      mark(row.id, false)
      setNotice(LINK_GONE)
      void load(query)
      return
    }
    // Said as the server will say it (error_class), before any read.
    setRows((list) => list?.map((r) => (r.id === row.id ? { ...r, state: "broken", error_class: "admin_disconnected" } : r)) ?? list)
    mark(row.id, outcome === "unfinished")
    setNotice(outcome === "broken" ? `Disconnected ${nameOf(row.person)}'s ${rowWords(row).provider} sync.` : "")
  }
  // The app's one confirm, as the feeds card asks. It says first what a Google
  // break also ends (CR-448 NB2). Refusals other than 404, 500 and a codeless
  // 503 throw (breakLink), and the confirm says them in place.
  const askBreak = (row: LedgerRow) => {
    const first = firstOf(row.person)
    confirm({
      title: `Disconnect ${first}'s ${rowWords(row).provider} sync?`,
      description: breakWarning(row.provider, first),
      confirmText: "Disconnect sync",
      destructive: true,
      onConfirm: async () => settle(row, await breakLink(http, row.id)),
    })
  }
  const retry = async (row: LedgerRow) => {
    try {
      settle(row, await breakLink(http, row.id))
    } catch {
      setNotice(offline() ? OFFLINE : BREAK_UNFINISHED)
    }
  }

  const filtered = !!(query.state || query.provider)
  let body: React.ReactNode
  if (failed) {
    body = (
      <SettingsCard>
        <SettingsCardError what="calendar sync" reason={failed === "offline" ? OFFLINE : undefined} onRetry={() => void load(query)} />
      </SettingsCard>
    )
  } else if (!rows) {
    body = (
      <SettingsCard aria-label="Loading calendar sync">
        <SettingsRowsSkeleton rows={2} control="button" />
      </SettingsCard>
    )
  } else if (!rows.length) {
    body = (
      <SettingsCard>
        <p className="px-4 py-3 text-ui text-ink-2" data-calendar-sync-empty="">
          {filtered ? "No sync links match these filters." : "No one has connected Google Calendar or Outlook yet."}
        </p>
      </SettingsCard>
    )
  } else {
    body = (
      <SettingsCard>
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <SyncRow key={r.id} row={r} unfinished={unfinished.has(r.id)} onBreak={() => askBreak(r)} onRetry={() => retry(r)} />
          ))}
        </ul>
        {moreFailed ? (
          <div className="border-t border-line">
            <SettingsCardError what="more of calendar sync" reason={moreFailed === "offline" ? OFFLINE : undefined} retrying={moreBusy} onRetry={() => void showMore()} />
          </div>
        ) : next ? (
          <div className="border-t border-line px-4 py-2">
            <Button type="button" variant="ghost" size="sm" className={TAP} disabled={moreBusy} onClick={() => void showMore()}>
              Show more
            </Button>
          </div>
        ) : null}
      </SettingsCard>
    )
  }

  return (
    <SettingsSection
      id="permissions-calendar-sync"
      title="Calendar sync"
      description="Each person's Google Calendar or Outlook sync, as their own Calendars panel says it. Disconnecting one tells them an admin did."
    >
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-2" data-calendar-sync-filters="">
        <Filter label="State" options={STATES} value={query.state} onPick={(state) => pick({ ...query, state })} />
        <Filter label="Provider" options={PROVIDERS} value={query.provider} onPick={(provider) => pick({ ...query, provider })} />
      </div>
      {body}
      <p role="status" className={notice ? "mt-2 px-1 text-meta text-ink-2" : "sr-only"}>
        {notice}
      </p>
    </SettingsSection>
  )
}
