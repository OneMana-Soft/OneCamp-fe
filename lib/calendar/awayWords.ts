import { format } from "date-fns"
import { firstNameOf } from "@/lib/personName"

// Time off in words, from what the server gives members alone; a day it can't read is left unsaid.

/** "Tuesday 1 December" for a real day ("2026-12-01"), day before month as everywhere; "" for anything else, never "Invalid Date". */
export function dayInWords(date: string | null | undefined): string {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return ""
  const t = Date.parse(`${date}T00:00:00Z`)
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(date) ? format(new Date(`${date}T00:00:00`), "EEEE d MMMM") : ""
}

/** "Maya is away until Tuesday 1 December.", "They're away …" before a name, "Maya is away." without a day. */
export function awayWords(name: string | null | undefined, back: string | null | undefined): string {
  const first = firstNameOf(name)
  const day = dayInWords(back)
  return `${first ? `${first} is` : "They're"} away${day ? ` until ${day}` : ""}.`
}

/** "Away until Tuesday 1 December", for a profile; "" without a day. */
export function awayUntilWords(back: string | null | undefined): string {
  const day = dayInWords(back)
  return day ? `Away until ${day}` : ""
}
