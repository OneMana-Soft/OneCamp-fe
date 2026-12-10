/**
 * The workspace's rule for quiet channels (slack-02 B2), as the server keeps
 * it (business/Channel idleArchive.go): a channel nobody has written in for
 * `days` is archived, softly, and can be restored by its admins or a
 * workspace admin; 0 is off, the default. Workspace admins set it and keep
 * channels out of it; #general and the channels new members join are always
 * kept. Imported only by lazy chunks (the admin card, the channel details
 * sheet), never by the shared core.
 */

/** Admin's read and write of the rule. */
export const IDLE_RULE_PATH = "/admin/channel-idle-archive"

/** Where a workspace admin keeps a channel out of the rule, or puts it back. */
export function idleExemptPath(channelId: string): string {
  return `/ch/${encodeURIComponent(channelId)}/idle-exempt`
}

/** A kept channel the admin can read. */
export interface IdleExemptChannel {
  ch_uuid: string
  ch_name: string
  ch_private: boolean
}

/** The rule as the server answers it to a workspace admin. */
export interface IdleRule {
  days: number
  min_days: number
  max_days: number
  /** The kept channels the admin can read, by name. */
  exempt: IdleExemptChannel[]
  /** Kept private channels the admin isn't in: counted, never named. */
  hidden: number
}

/** The days offered when the rule is turned on: about a quarter, as Slack suggests. */
export const DEFAULT_IDLE_DAYS = 90

/**
 * What a typed day count is: a whole number in the rule's range, or why it
 * isn't, in words for under the field. Pure.
 */
export function idleDaysProblem(raw: string, min: number, max: number): string | null {
  const v = Number(raw.trim())
  if (raw.trim() === "" || !Number.isInteger(v) || v < min || v > max) {
    return `Choose between ${min} and ${max.toLocaleString("en")} days.`
  }
  return null
}

/**
 * What the next daily run would archive at `days`, as the server previews it
 * (business/Channel IdlePreview): how many, at most a run's hundred, whether
 * more wait for the runs after, and the public ones by name, at most twenty.
 * A private channel is counted, never named.
 */
export interface IdlePreview {
  days: number
  count: number
  more: boolean
  named: string[]
}

/** The rule's path asking what `days` would archive, before they are saved. */
export function idlePreviewPath(days: number): string {
  return `${IDLE_RULE_PATH}?preview_days=${days}`
}

/**
 * The preview in words: what the next daily run would archive at its days,
 * and the public channels it names, with how many more it counted. Pure.
 */
export function idlePreviewWords(p: IdlePreview): { count: string; names: string | null } {
  const n = p.count
  const what = n === 0 ? "no channel" : `${n.toLocaleString("en")} ${n === 1 ? "channel" : "channels"}`
  const count = `At ${p.days.toLocaleString("en")} days, ${what} would be archived on the next daily run${p.more ? ", and more on the days after" : ""}.`
  if (p.named.length === 0) return { count, names: null }
  const rest = n - p.named.length
  return { count, names: `${p.named.map((name) => `#${name}`).join(", ")}${rest > 0 ? ` and ${rest.toLocaleString("en")} more` : ""}.` }
}
