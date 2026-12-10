// A booking page's own questions and a guest's answers (gcal-7 H3), as the
// server (H3a) sends them. Types only: services/bookingService re-exports them.

/** What a question takes: a line, a paragraph, one of its options, or a phone number. */
export type QuestionKind = "short" | "long" | "choice" | "phone"

/** One of the questions a booking page asks (gcal-7 H3); a new one has no id until the server gives it one. */
export interface BookingQuestion {
  id?: string
  label: string
  kind: QuestionKind
  required: boolean
  /** A choice's options, in order. */
  options?: string[]
}

/** A guest's answer, as the booking's POST sends it. */
export interface BookingAnswer {
  question_id: string
  answer: string
}

/** An answer as the guest's booking shows it: the question as it was asked when they booked. */
export interface AnsweredQuestion extends BookingAnswer {
  label: string
}
