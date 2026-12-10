// A project's mailbox on the web (the mail door, linear-21; backend business/TriageMail): what its
// admins read and send, and the words for a paused one. Read only by the triage sheet's lazy chunk.
import { shortAgo } from "@/lib/tasks/activityStream"

/** A mailbox as its admins read it (business/TriageMail View): never its password, sealed or not. */
export interface MailboxView {
  connected: boolean
  /** The account it reads as; "" on the demo, whose visitor never sees an address but their own (helpers/demoPrivacy.go). */
  connected_as?: string
  host?: string
  port?: number
  tls?: string
  folder?: string
  /** Why it isn't read, when it isn't (business/TriageMail poll.go Paused*). */
  paused_reason?: string
  last_polled_at?: string
}

/**
 * What a save or a test sends (business/TriageMail Settings). An empty password keeps the saved one,
 * or tests with it, while the host, port, security and account are unchanged (setup.go keepsPassword).
 */
export interface MailboxSettings {
  host: string
  port: number
  tls: string
  username: string
  password: string
  folder: string
  paused: boolean
}

export const mailboxPath = (projectId: string) => `/project/${projectId}/triage/mailbox`

/** The two ways in the server takes, each on its own port (business/TriageMail mailbox.go checkBox). */
export const MAIL_SECURITY = [
  { value: "tls", label: "TLS, port 993", port: 993 },
  { value: "starttls", label: "STARTTLS, port 143", port: 143 },
]
export const portOf = (tls: string) => MAIL_SECURITY.find((s) => s.value === tls)?.port ?? 993
export const securityWords = (tls?: string) => MAIL_SECURITY.find((s) => s.value === tls)?.label ?? ""

/** The account the demo's practice mailbox reads as: its server forces the stub box (setup.go boxOf), never real mail. */
export const DEMO_BOX_USER = "help@demo.invalid"

/** A connected box's settings, sent again to pause, resume or test it: the password left to the server. */
export function settingsOf(view: MailboxView, demo: boolean, paused = !!view.paused_reason): MailboxSettings {
  const tls = view.tls || "tls"
  return {
    host: view.host ?? "",
    port: view.port || portOf(tls),
    tls,
    username: view.connected_as || (demo ? DEMO_BOX_USER : ""),
    password: "",
    folder: view.folder || "INBOX",
    paused,
  }
}

/** Why a mailbox is paused, and what to do next (business/TriageMail poll.go). */
const PAUSED: Record<string, string> = {
  admin: "Paused by an admin. Resume to read new mail again.",
  auth_failed: "Paused: the mail server refused the username and password. Change the mailbox and enter its password again.",
  tls: "Paused: the mail server's secure connection failed. Change the mailbox's security, then save it.",
  refused: "Paused: the mail server refused the connection. Change the host or security, then save it.",
  unreachable: "Paused: the mail server couldn't be reached from here. Change the host, or Resume once it's back.",
  triage_off: "Triage is off for this project, so the mailbox paused itself. Turn triage on, then Resume.",
  owner_left: "Paused: the admin who connected it left the project. Resume to read it as you.",
  project_deleted: "Paused: the project was deleted, and the mailbox's password with it.",
}
export const pausedWords = (reason: string) => PAUSED[reason] ?? "Paused. Resume to read new mail again."

/** When the server last read the box: "Not checked yet", "Checked just now", "Last checked 5 m ago". */
export function checkedWords(iso?: string, now = Date.now()) {
  const ago = shortAgo(iso, now)
  if (!ago) return "Not checked yet"
  if (ago === "now") return "Checked just now"
  return /^\d+ [mhd]$/.test(ago) ? `Last checked ${ago} ago` : `Last checked ${ago}`
}
