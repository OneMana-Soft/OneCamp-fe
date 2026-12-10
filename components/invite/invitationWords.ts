// The words for what happened to an invitation's email, one source for every
// place that says it: both invite dialogs, the invitations card, the first-run
// invite round and the share dialogs' invite row. Pure, with no UI, so a lazy
// share dialog takes only these words.

import type { InvitationAnswer } from "@/services/invitationService"

/**
 * "Couldn't email it", and why when the server said: email_error is a phrase
 * that follows those words. A server from before it existed sends none. Pure.
 */
export function couldntEmail(answer: InvitationAnswer): string {
  const reason = (answer.email_error || "").trim().replace(/\.+$/, "")
  return reason ? `Couldn't email it: ${reason}` : "Couldn't email it"
}

/** What to say about an invitation the server made. Pure. */
export function describeInvitation(answer: InvitationAnswer, email: string): { sent: boolean; title: string; message: string } {
  if (answer.email_sent) {
    return {
      sent: true,
      title: "Email sent",
      message: `Email sent to ${email}. The link below is the same one, in case it doesn't arrive.`,
    }
  }
  return { sent: false, title: "Invitation created", message: `${couldntEmail(answer)}. Copy the link instead.` }
}
