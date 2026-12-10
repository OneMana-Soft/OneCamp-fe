// A booking page's own questions (gcal-7 H3): the limits the server keeps
// (H3a), said before the round trip in the words the forms show. The owner's
// editor checks a question; the guest's form checks an answer. Pure.

import type { BookingAnswer, BookingQuestion, QuestionKind } from "@/lib/booking/questionTypes"

export const MAX_QUESTIONS = 10
export const MAX_OPTIONS = 10
const LABEL_MAX = 200
const OPTION_MAX = 100
const ANSWER_MAX: Partial<Record<QuestionKind, number>> = { short: 200, long: 1000 }
const PHONE = /^[0-9 +().-]{6,20}$/

/** Characters as the server counts them: code points, not UTF-16 units. */
const chars = (s: string) => Array.from(s).length

export interface QuestionProblems {
  label?: string
  /** About the options as a whole: too few, or two the same. */
  options?: string
  /** About each option, by its place. */
  option?: (string | undefined)[]
}

/** What is wrong with a question, field by field; {} when nothing is. */
export function questionProblems(q: BookingQuestion): QuestionProblems {
  const out: QuestionProblems = {}
  const label = q.label.trim()
  if (!label) out.label = "Add the question."
  else if (chars(label) > LABEL_MAX) out.label = `Keep the question to ${LABEL_MAX} characters.`
  if (q.kind !== "choice") return out
  const options = q.options ?? []
  const each = options.map((o) => (!o.trim() ? "Add the option, or remove it." : chars(o.trim()) > OPTION_MAX ? `Keep the option to ${OPTION_MAX} characters.` : undefined))
  if (each.some(Boolean)) out.option = each
  const named = options.map((o) => o.trim().toLowerCase()).filter(Boolean)
  if (options.length < 2) out.options = "Give it at least two options."
  else if (new Set(named).size < named.length) out.options = "Each option has to be different."
  return out
}

export const hasProblems = (p: QuestionProblems) => !!(p.label || p.options || p.option)

/** A question as the save sends it: trimmed, its options only on a choice, its id kept. */
export const questionToSave = (q: BookingQuestion): BookingQuestion => ({
  id: q.id,
  label: q.label.trim(),
  kind: q.kind,
  required: q.required,
  options: q.kind === "choice" ? (q.options ?? []).map((o) => o.trim()) : undefined,
})

/** The list with item `i` swapped with its neighbour `by` (-1 up, 1 down); the same list at either end. */
export function moved<T>(list: T[], i: number, by: -1 | 1): T[] {
  const j = i + by
  if (j < 0 || j >= list.length) return list
  const out = list.slice()
  ;[out[i], out[j]] = [out[j], out[i]]
  return out
}

/** What is wrong with a guest's answer to `q`, or undefined. */
export function answerProblem(q: BookingQuestion, raw: string): string | undefined {
  const answer = raw.trim()
  if (!answer) return q.required ? "Add an answer." : undefined
  const max = ANSWER_MAX[q.kind]
  if (max && chars(answer) > max) return `Keep it to ${max.toLocaleString("en-US")} characters.`
  if (q.kind === "choice" && !(q.options ?? []).includes(answer)) return "Pick one of the options."
  if (q.kind === "phone" && (!PHONE.test(answer) || (answer.match(/\d/g)?.length ?? 0) < 6)) return "That phone number doesn't look right."
  return undefined
}

/** The answers the booking sends, in the page's order, the empty ones left out. */
export const guestAnswers = (questions: BookingQuestion[], values: Record<string, string>): BookingAnswer[] =>
  questions.flatMap((q) => {
    const answer = (values[q.id ?? ""] ?? "").trim()
    return q.id && answer ? [{ question_id: q.id, answer }] : []
  })
