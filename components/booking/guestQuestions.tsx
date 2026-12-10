"use client"

// A booking page's own questions on the guest's form, and the answers on the
// booking's page (gcal-7 H3). A chunk of its own, loaded only when a page has
// questions or a booking has answers, through BookingFlow's one import, which
// both public pages reach (so their chunk pool stays one). It imports nothing a
// booking page already ships (a lazy chunk that reaches the shared core regroups
// that pool): React, the pure checks and the service's types. So its radios are
// the browser's own, drawn as the app's, and the form hands it its field looks.

import * as React from "react"
import type { AnsweredQuestion, BookingQuestion } from "@/lib/booking/questionTypes"
import { answerProblem, guestAnswers } from "@/lib/booking/questions"

export { guestAnswers }

/** What is wrong with each answer, by its question's id; undefined when nothing is. */
export function answerProblems(questions: BookingQuestion[], answers: Record<string, string>): Record<string, string> | undefined {
  let out: Record<string, string> | undefined
  for (const q of questions) {
    const problem = q.id ? answerProblem(q, answers[q.id] ?? "") : ""
    if (problem && q.id) out = { ...out, [q.id]: problem }
  }
  return out
}

export interface GuestQuestionsProps {
  questions: BookingQuestion[]
  answers: Record<string, string>
  errors?: Record<string, string>
  /** The form's own looks for a line and a paragraph, so the questions match Name, Email and the note. */
  field: string
  area: string
  onChange: (id: string, value: string) => void
}

/** The page's questions on the guest's form, in the owner's order. */
export function GuestQuestions({ questions, answers, errors, field, area, onChange }: GuestQuestionsProps) {
  return (
    <div className="grid gap-4" data-guest-questions="">
      {questions.map((q, i) => (
        <GuestQuestion key={q.id ?? i} id={`g-q${i}`} q={q} field={q.kind === "long" ? area : field} value={answers[q.id ?? ""] ?? ""} error={errors?.[q.id ?? ""]} onChange={(v) => onChange(q.id ?? "", v)} />
      ))}
    </div>
  )
}

const LABEL = "text-ui-sm font-medium text-ink-2"
// The same circle as the app's RadioGroupItem: a neutral inset ring that turns
// accent, thick, when picked; its row carries the focus halo and the target.
const RADIO = "size-4 shrink-0 appearance-none rounded-full outline-none ring-[1.5px] ring-inset ring-faint-foreground transition-shadow hover:ring-muted-foreground checked:ring-[5px] checked:ring-primary"

/** One question, as its kind asks: a line, a paragraph, one of its options, or a phone number. */
function GuestQuestion({ id, q, field, value, error, onChange }: { id: string; q: BookingQuestion; field: string; value: string; error?: string; onChange: (v: string) => void }) {
  const title = (
    <>
      {q.label} <span className="font-normal text-ink-3">({q.required ? "required" : "optional"})</span>
    </>
  )
  const described = { "aria-invalid": !!error, "aria-describedby": error ? `${id}-err` : undefined }
  return (
    <div className="grid gap-1.5" data-guest-question="">
      {q.kind === "choice" ? (
        <fieldset role="radiogroup" aria-labelledby={`${id}-l`} className="grid gap-1.5" {...described}>
          <legend id={`${id}-l`} className={`${LABEL} mb-1.5`}>
            {title}
          </legend>
          {(q.options ?? []).map((o, k) => (
            <label key={k} className="flex min-h-9 cursor-pointer items-center gap-3 rounded-lg bg-raised px-3 py-2 text-ui text-ink shadow-e1 has-[:focus-visible]:focus-halo max-sm:min-h-11 max-sm:text-base">
              <input type="radio" name={id} id={`${id}-o${k}`} value={o} checked={value === o} onChange={() => onChange(o)} className={RADIO} />
              <span className="min-w-0 break-words">{o}</span>
            </label>
          ))}
        </fieldset>
      ) : (
        <>
          <label htmlFor={id} className={LABEL}>
            {title}
          </label>
          {q.kind === "long" ? (
            <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} className={field} {...described} />
          ) : (
            <input id={id} value={value} onChange={(e) => onChange(e.target.value)} className={field} {...(q.kind === "phone" ? { type: "tel", inputMode: "tel" as const, autoComplete: "tel" } : {})} {...described} />
          )}
        </>
      )}
      {error ? (
        <p id={`${id}-err`} role="alert" className="text-meta text-danger-ink">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/** What the guest answered when they booked, as text, on the booking's own page: kept on a cancelled booking too. */
export function BookingAnswers({ answers }: { answers: AnsweredQuestion[] }) {
  return (
    <section aria-labelledby="booking-answers" className="mt-5 w-full text-left" data-booking-answers="">
      <h2 id="booking-answers" className="text-ui-sm font-medium text-ink-2">
        Your answers
      </h2>
      <dl className="mt-2 grid gap-3">
        {answers.map((a) => (
          <div key={a.question_id} className="grid gap-0.5">
            <dt className="text-meta text-ink-3">{a.label}</dt>
            <dd className="whitespace-pre-wrap break-words text-ui text-ink">{a.answer}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
