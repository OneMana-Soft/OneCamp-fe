"use client"

import * as React from "react"
import { IdentityMark } from "@/components/ui/graphics/IdentityMark"
import { Check, Loader2, MailPlus } from "@/lib/icons"
import { isEmailAddress } from "@/lib/auth/inviteChips"
import { useCapabilities } from "@/hooks/useCapabilities"
import { CAP_INVITATION_CREATE } from "@/services/capabilityService"
import { invite as sendInvitation, type InvitationAnswer } from "@/services/invitationService"
import { describeInvitation } from "@/components/invite/invitationWords"

export interface ShareInviteRowProps {
  /** Whether the input's "no one matches" box shows: its search found no one for `text`. */
  shown: boolean
  /** What was typed: the row offers it only if it is a whole address. */
  text: string
  /** The input's listbox id; the invite option is `${listId}-invite`. */
  listId: string
  /** Draws the input's "no one matches" box, with the row in it. */
  frame: (row?: React.ReactNode) => React.ReactNode
  /** Says whether the invite option is offered, with its send for Enter; null while it isn't. */
  onOffer: (send: (() => void) | null) => void
  /** Clears what was typed, as focus goes to the dialog's link card. */
  onLinkCard: () => void
  /** The input's Copy link button, handed in (the row never imports the input back). */
  CopyLink: React.ComponentType<{ href?: string; label?: string }>
}

/** The dialog's "Anyone with the link" card, for someone outside the workspace. */
const linkCardOf = (from: Element | null) => from?.closest('[role="dialog"]')?.querySelector<HTMLElement>("[data-guest-link-card]") ?? null

/**
 * The share dialogs' Invite row (V-1461), a lazy part of the invite input
 * (components/dialog/shareParts.tsx) since V-1515: what it needs (the
 * capability check, the invitation call, the address test, the invitation's
 * words) ships in this one chunk, not in each of the nine share dialogs'.
 * The input draws it once a search in the workspace finds no one for text that
 * could be an address, and keeps it drawn while the dialog is open, so an
 * invitation on its way, or made, is still said when that address comes back.
 *
 * A whole address no one in the workspace has is offered, to whoever may
 * invite people, as the workspace's own invitation (POST /invitations), said
 * in its row however it goes; nothing is shared until they join. Everyone else
 * is told to ask an admin, or to share a link, which takes them to the
 * dialog's link card. Until the capability answer is in, it offers nothing and
 * says nothing (fails closed). The input reads one thing from it: whether the
 * invite option is offered, with its send, for Enter and the combobox's aria.
 */
export function ShareInviteRow({ shown, text, listId, frame, onOffer, onLinkCard, CopyLink }: ShareInviteRowProps) {
  const [asked, setAsked] = React.useState<{ email: string; sending?: boolean; done?: boolean; said?: string; answer?: InvitationAnswer } | null>(null)
  const [linkCard, setLinkCard] = React.useState(false)
  const lineRef = React.useRef<HTMLParagraphElement>(null)
  const { can, isLoading } = useCapabilities()

  const address = shown && !isLoading && isEmailAddress(text) ? text : ""
  const mayInvite = !!address && can(CAP_INVITATION_CREATE)
  const ask = asked?.email === address ? asked : null
  const offer = mayInvite && !ask?.done
  const sending = !!ask?.sending

  // The member's own invitation, as Invite people sends it; its refusal is said in the row, never a toast.
  const send = React.useCallback(async () => {
    if (!offer || sending) return
    const email = address
    setAsked({ email, sending: true })
    const out = await sendInvitation(email, false)
    setAsked(out.ok ? { email, done: true, answer: out.answer } : { email, said: out.msg })
  }, [address, offer, sending])
  // Said before paint, so the combobox points at the option in the frame it shows.
  React.useLayoutEffect(() => onOffer(offer ? () => void send() : null), [offer, send, onOffer])

  // Whether this dialog has a link card to point someone at, as the line shows.
  const askAdmin = !!address && !mayInvite
  React.useLayoutEffect(() => setLinkCard(askAdmin && !!linkCardOf(lineRef.current)), [askAdmin])
  const toLinkCard = () => {
    const card = linkCardOf(lineRef.current)
    onLinkCard()
    card?.querySelector<HTMLElement>('[role="switch"], button, [href], input')?.focus()
  }

  if (!shown) return null
  return frame(
    offer ? (
      <ul id={listId} role="listbox" aria-label="Invite to the workspace">
        <li
          id={`${listId}-invite`}
          role="option"
          aria-selected="true"
          aria-labelledby={`${listId}-invite-name`}
          aria-busy={sending || undefined}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void send()}
          className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg bg-hover px-2 py-1.5 pointer-coarse:min-h-11"
          data-share-invite-email=""
        >
          <IdentityMark
            variant="tile"
            size={24}
            id={address}
            label={address}
            icon={sending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <MailPlus aria-hidden="true" />}
          />
          <span className="min-w-0 flex-1">
            <span id={`${listId}-invite-name`} className="block text-ui-sm font-medium text-ink [overflow-wrap:anywhere]">
              Invite {address} to the workspace
            </span>
            {ask?.said ? (
              <p role="alert" className="text-meta text-danger-ink">
                {ask.said}
              </p>
            ) : null}
          </span>
        </li>
      </ul>
    ) : mayInvite && ask?.answer?.email_sent === true ? (
      <p role="status" className="flex items-start gap-2 px-2 py-1.5 text-ui-sm text-ink [overflow-wrap:anywhere]">
        <Check aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
        Invited {address}. Share with them once they join.
      </p>
    ) : mayInvite ? (
      <NotEmailed answer={ask?.answer ?? {}} email={address} CopyLink={CopyLink} />
    ) : address ? (
      <p ref={lineRef} className="px-2 pb-1.5 text-meta text-ink-3 [overflow-wrap:anywhere]">
        {address} isn&apos;t in your workspace: ask an admin
        {linkCard ? (
          <>
            , or{" "}
            <button type="button" data-touch-target="" onClick={toLinkCard} className="rounded-xs text-ink underline decoration-ink-3 underline-offset-2 hover:decoration-ink">
              share a link
            </button>
          </>
        ) : null}
      </p>
    ) : undefined,
  )
}

/**
 * An invitation the server made whose email didn't go (no email provider on
 * the server, the day's limit, a refused sender), said in the invite dialogs'
 * own words with its link to hand over: only the member who just made it sees
 * the link, as Invite people shows it. A warning, not a failure.
 */
function NotEmailed({ answer, email, CopyLink }: { answer: InvitationAnswer; email: string; CopyLink: ShareInviteRowProps["CopyLink"] }) {
  const { title, message } = describeInvitation(answer, email)
  return (
    <div className="grid justify-items-start gap-1.5 px-2 py-1.5">
      <p role="alert" className="text-ui-sm text-warning-ink [overflow-wrap:anywhere]">{`${title}. ${message}`}</p>
      {answer.invite_link ? <CopyLink href={answer.invite_link} label="Copy invitation link" /> : null}
    </div>
  )
}
