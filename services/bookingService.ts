// Booking pages, public side: anyone may look at a page's free slots, book
// one, and move or cancel it through their link. Plain fetch, so the signed-in axios
// instance (refresh, CSRF, logout) is never involved, as with guest links.

import type { Slot } from "@/lib/calendar/availability"

import { publicCall } from "@/services/publicApi"

// A page's questions (gcal-7 H3): types only, in a file of their own.
import type { AnsweredQuestion, BookingAnswer, BookingQuestion } from "@/lib/booking/questionTypes"
export type { AnsweredQuestion, BookingAnswer, BookingQuestion, QuestionKind } from "@/lib/booking/questionTypes"

export interface PublicBookingPage {
  slug: string
  title: string
  description: string
  duration_minutes: number
  owner_name: string
  owner_tz: string
  slots: Slot[]
  bookable_until: string
  /** The page's questions, in order (absent from an older server). */
  questions?: BookingQuestion[]
  /** A team page's accepted hosts, names only (gcal-7 H4). */
  host_names?: string[]
}

export interface Booked {
  title: string
  owner_name: string
  start: string
  end: string
  cancel_token: string
  /** The confirmation email went out, with the calendar invite in it. */
  emailed: boolean
  /** The booking's id, not secret: the invite's UID is `<booking_id>@onecamp`, so the page's .ics is the same event. */
  booking_id?: string
  /** The page's owner was told of it (an Inbox item, or an email). */
  owner_told?: boolean
}

export interface BookingView {
  title: string
  owner_name: string
  start: string
  end: string
  cancelled: boolean
  slug: string
  booking_id?: string
  /** The page still takes bookings: false once it is deleted, switched off, or its owner has left. */
  page_live?: boolean
  /** The owner cancelled it, by deleting the meeting. */
  cancelled_by_host?: boolean
  /** On the answer to a move or a cancel: the owner was told. */
  owner_told?: boolean
  /** What the guest answered when they booked. */
  answers?: AnsweredQuestion[]
}

export const getBookingPage = (slug: string, from: Date, to: Date) =>
  publicCall<PublicBookingPage>(`/public/book/${encodeURIComponent(slug)}?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`)

export const bookSlot = (slug: string, body: { start: string; name: string; email: string; note: string; tz: string; website: string; answers?: BookingAnswer[] }) =>
  publicCall<Booked>(`/public/book/${encodeURIComponent(slug)}`, { method: "POST", body: JSON.stringify(body) })

export const getBooking = (token: string) => publicCall<BookingView>(`/public/booking/${encodeURIComponent(token)}`)

export const cancelBooking = (token: string) =>
  publicCall<BookingView>(`/public/booking/${encodeURIComponent(token)}/cancel`, { method: "POST" })

/** Moves the booking to `start`, one of its page's free times (the token is the only credential). */
export const rescheduleBooking = (token: string, start: string) =>
  publicCall<BookingView>(`/public/booking/${encodeURIComponent(token)}/reschedule`, { method: "POST", body: JSON.stringify({ start }) })

export const bookingPageUrl = (slug: string) => (typeof window === "undefined" ? `/book/${slug}` : `${window.location.origin}/book/${slug}`)
