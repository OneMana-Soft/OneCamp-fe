"use client"

import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { ChevronDown } from "@/lib/icons"
import type { GuestCapability } from "@/services/guestService"

// The share card's small parts (components/guest/GuestLinkSection), which a
// board link's own controls (components/guest/boardLinkControls, which the
// card imports) and a board's guest invites (components/dialog/boardGuestInvite)
// use too: one copy of each, in the card's code.

// The expiry options' "Does not expire": a UI-only sentinel. It never travels
// as a ttl, because 0 already means "use the server default" on the wire, and a
// link that never expires is sent as its own flag rather than as an unusual
// duration.
export const NEVER = -1

const EXPIRY_OPTIONS = [
  { label: "7 days", hours: 24 * 7 },
  { label: "14 days", hours: 24 * 14 },
  { label: "30 days", hours: 24 * 30 },
  { label: "90 days", hours: 24 * 90 },
  { label: "Does not expire", hours: NEVER },
]

/** The lifetimes allowed under guest.link.max_days (0: no limit). Pure. */
export function expiryOptions(maxDays: number | undefined): { label: string; hours: number }[] {
  if (!maxDays || maxDays <= 0) return EXPIRY_OPTIONS
  const most = maxDays * 24
  const within = EXPIRY_OPTIONS.filter((o) => o.hours !== NEVER && o.hours <= most)
  if (!within.some((o) => o.hours === most)) within.push({ label: maxDays === 1 ? "1 day" : maxDays === 365 ? "1 year" : `${maxDays} days`, hours: most })
  return within
}

/** The limit in words, or "". Pure. */
export function capLine(maxDays: number | undefined): string {
  if (!maxDays || maxDays <= 0) return ""
  return `Links in this workspace last at most ${maxDays === 1 ? "1 day" : maxDays === 365 ? "1 year" : `${maxDays} days`}.`
}

/** The chosen lifetime if offered, else the longest. Pure. */
export function offered(hours: number, options: { hours: number }[]): number {
  return options.some((o) => o.hours === hours) ? hours : options[options.length - 1].hours
}

/** A role a link may give, in the words its menu says. */
export type Role = { value: GuestCapability; label: string }

/** A 28 px ghost menu: "Can view ▾"; className adds to its box (a form's 44 px under a finger). */
export function GhostMenu({ label, name, options, onSelect, className = "" }: { label: string; name: string; options: { value: string; label: string }[]; onSelect: (v: string) => void; className?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className={`h-7 gap-1 px-2 text-ui-sm font-medium text-ink-2 ${className}`.trimEnd()} aria-label={`${name}: ${label}`}>
          {label}
          <ChevronDown className="size-3.5" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {options.map((o) => (
          <DropdownMenuItem key={o.value} onSelect={() => onSelect(o.value)}>
            {o.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
