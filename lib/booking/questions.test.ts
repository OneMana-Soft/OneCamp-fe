import { describe, expect, it } from "vitest"

import { answerProblem, guestAnswers, MAX_OPTIONS, MAX_QUESTIONS, moved, questionProblems } from "./questions"
import type { BookingQuestion } from "@/services/bookingService"

// gcal-7 H3w: a booking page asks its own questions. The server checks every
// question and every answer (H3a); these are the same limits, said before the
// round trip, in the words the form shows.

const q = (extra: Partial<BookingQuestion> = {}): BookingQuestion => ({ id: "q1", label: "Company", kind: "short", required: false, ...extra })

describe("an owner's question", () => {
  it("is fine with a label of 1 to 200 characters", () => {
    expect(questionProblems(q())).toEqual({})
    expect(questionProblems(q({ label: "x".repeat(200) }))).toEqual({})
  })

  it("says what is wrong with an empty or too long label", () => {
    expect(questionProblems(q({ label: "  " })).label).toBe("Add the question.")
    expect(questionProblems(q({ label: "x".repeat(201) })).label).toBe("Keep the question to 200 characters.")
  })

  it("wants two to ten distinct options of 1 to 100 characters on a choice", () => {
    expect(questionProblems(q({ kind: "choice", options: ["Yes", "No"] }))).toEqual({})
    expect(questionProblems(q({ kind: "choice", options: ["Yes"] })).options).toBe("Give it at least two options.")
    expect(questionProblems(q({ kind: "choice", options: ["Yes", "yes "] })).options).toBe("Each option has to be different.")
    const bad = questionProblems(q({ kind: "choice", options: ["Yes", "", "x".repeat(101)] }))
    expect(bad.option).toEqual([undefined, "Add the option, or remove it.", "Keep the option to 100 characters."])
    expect(MAX_OPTIONS).toBe(10)
    expect(MAX_QUESTIONS).toBe(10)
  })

  it("ignores the options of a question that isn't a choice", () => {
    expect(questionProblems(q({ kind: "long", options: [""] }))).toEqual({})
  })
})

describe("moving a question", () => {
  it("swaps it with its neighbour, and keeps the list at its ends", () => {
    expect(moved(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"])
    expect(moved(["a", "b", "c"], 1, 1)).toEqual(["a", "c", "b"])
    const list = ["a", "b"]
    expect(moved(list, 0, -1)).toBe(list)
    expect(moved(list, 1, 1)).toBe(list)
  })
})

describe("a guest's answer", () => {
  it("is needed only on a required question", () => {
    expect(answerProblem(q({ required: true }), " ")).toBe("Add an answer.")
    expect(answerProblem(q(), "")).toBeUndefined()
  })

  it("keeps a short answer to 200 characters and a long one to 1,000", () => {
    expect(answerProblem(q(), "x".repeat(200))).toBeUndefined()
    expect(answerProblem(q(), "x".repeat(201))).toBe("Keep it to 200 characters.")
    expect(answerProblem(q({ kind: "long" }), "x".repeat(1000))).toBeUndefined()
    expect(answerProblem(q({ kind: "long" }), "x".repeat(1001))).toBe("Keep it to 1,000 characters.")
  })

  it("takes only one of a choice's options", () => {
    const choice = q({ kind: "choice", options: ["Yes", "No"] })
    expect(answerProblem(choice, "No")).toBeUndefined()
    expect(answerProblem(choice, "Maybe")).toBe("Pick one of the options.")
  })

  it("takes a phone number of 6 to 20 digits, spaces and + ( ) - .", () => {
    const phone = q({ kind: "phone" })
    expect(answerProblem(phone, "+91 (98) 765-43.210")).toBeUndefined()
    expect(answerProblem(phone, "12345")).toBe("That phone number doesn't look right.")
    expect(answerProblem(phone, "+1 (2) 3-4")).toBe("That phone number doesn't look right.")
    expect(answerProblem(phone, "call me 123456")).toBe("That phone number doesn't look right.")
    expect(answerProblem(phone, "1".repeat(21))).toBe("That phone number doesn't look right.")
  })

  it("is sent as {question_id, answer}, in the page's order, the empty ones left out", () => {
    const qs = [q({ id: "a" }), q({ id: "b", kind: "long" }), q({ id: "c", kind: "phone" })]
    expect(guestAnswers(qs, { c: " +91 98765 43210 ", a: "", b: "line one\nline two\n" })).toEqual([
      { question_id: "b", answer: "line one\nline two" },
      { question_id: "c", answer: "+91 98765 43210" },
    ])
  })
})
