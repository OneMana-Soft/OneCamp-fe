// A team booking page (gcal-7 H4): its owner asks members to host it with
// them. "collective": booked together, every host who accepted free;
// "round_robin": each booking goes to one free host, in turn. What the editor
// sends of it, and the words it says. Pure.

export type TeamMode = "solo" | "collective" | "round_robin"

/** A host of a page as its owner reads them (GET /event/bookingPages). */
export interface BookingHost {
  user_id: string
  name: string
  state: "invited" | "accepted" | "left"
  /** When they were asked; absent from one added in the editor and not yet saved. */
  invited_at?: string
}

/** Hosts a page has besides its owner, at most (the server's maxHosts). */
export const MAX_HOSTS = 9

export const TEAM_MODES: readonly { value: TeamMode; label: string; says: string }[] = [
  { value: "solo", label: "Just me", says: "Bookings go on your calendar when you're free." },
  { value: "collective", label: "Together", says: "Everyone must be free; the booking goes on your calendar with them on it." },
  { value: "round_robin", label: "Take turns", says: "Each booking goes to the next free host." },
]

const STATE_WORDS: Record<BookingHost["state"], string> = { invited: "Invited", accepted: "Hosting", left: "Left" }

/** A host's state in words: "New" until the save that asks them. */
export const hostStateWord = (h: BookingHost) => (h.invited_at === undefined && h.state === "invited" ? "New" : STATE_WORDS[h.state])

/** The hosts still on a page: one who left keeps a struck-through chip, but is never counted, named or sent (CR-531 F2). */
export const activeHosts = (hosts: readonly BookingHost[] | undefined) => (hosts ?? []).filter((h) => h.state !== "left")

/**
 * A save's team: its mode always, and its hosts by id only when the owner
 * changed them from `opened` (left out, the server keeps the stored ones).
 * Only hosts still on the page are sent or compared: a left one sent back
 * would be asked again. Back to solo, a page with any host rows sends none,
 * which takes them all off.
 */
export function teamToSave(opened: readonly BookingHost[] | undefined, mode: TeamMode | undefined, hosts: readonly BookingHost[] | undefined): { team_mode: TeamMode; hosts?: string[] } {
  const team_mode = mode ?? "solo"
  if (team_mode === "solo") return opened?.length ? { team_mode, hosts: [] } : { team_mode }
  const was = activeHosts(opened).map((h) => h.user_id)
  const now = activeHosts(hosts).map((h) => h.user_id)
  return now.join() === was.join() ? { team_mode } : { team_mode, hosts: now }
}
