"use client"

// Mail's "Add as a request" (linear-25), in a chunk of its own: Mail's first
// load carries only the part's loader (components/inbox/InboxPage), and this
// comes once a conversation is open. A member's alone: a guest or a bot gets
// nothing, and nobody before their profile is read (hooks/useIsMember); the
// server refuses everyone else whatever the page shows. A mail's way back is
// its owner's (mailSource names the person adding it), so it opens in their
// Mail with the request's link (/app/mail?thread=<id>).

import { useDispatch } from "react-redux"
import { Button } from "@/components/ui/button"
import { useMemberId } from "@/hooks/useIsMember"
import { mailSource } from "@/lib/customers/requests"
import { Quote } from "@/lib/icons"
import { openUI } from "@/store/slice/uiSlice"

export interface MailRequestProps {
  /** The open conversation's id. */
  thread: string
  /** What the customer wrote (the summary, or the last mail's text), read when the button is pressed. */
  quote: () => string
}

export default function MailRequestButton({ thread, quote }: MailRequestProps) {
  const me = useMemberId()
  const dispatch = useDispatch()
  if (!me) return null
  const add = () => dispatch(openUI({ key: "customerRequest", data: { quote: quote().slice(0, 4000), source: mailSource(me, thread) } }))
  return (
    <Button variant="secondary" size="sm" onClick={add} title="Add as a request" aria-label="Add as a request">
      <Quote className="size-3.5" aria-hidden /> <span className="hidden sm:inline">Add as a request</span>
    </Button>
  )
}
