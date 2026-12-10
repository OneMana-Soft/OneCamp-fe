import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"

const makeRequest = vi.fn()
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest, isSubmitting: false }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("@/lib/preferences/usePreference", () => ({ usePreferences: () => undefined }))

import { BookingEditor } from "./bookingEditor"
import type { BookingPage } from "./bookingSettings"
import type { BookingQuestion } from "@/services/bookingService"

// gcal-7 H3w: the owner writes the questions their booking page asks, in the
// page's editor. The server checks them again (H3a); its 400 sentence shows as
// every save error does, in the toast.

afterEach(() => {
  cleanup()
  makeRequest.mockReset()
})

const PAGE: BookingPage = {
  id: "b1",
  slug: "sam-rivera",
  title: "Intro call",
  description: "",
  duration_minutes: 30,
  buffer_minutes: 10,
  min_notice_minutes: 240,
  max_days_ahead: 30,
  active: true,
  hours: { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", tz: "UTC" },
  questions: [
    { id: "q1", label: "Company", kind: "short", required: true },
    { id: "q2", label: "Best number", kind: "phone", required: false },
  ],
}

const open = (page: BookingPage | null = PAGE) => render(<BookingEditor page={page} onCancel={() => {}} onSaved={() => {}} />)
const questions = () => within(screen.getByRole("group", { name: "Questions" }))
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }))
const sent = () => (makeRequest.mock.calls.at(-1)![0] as { payload: BookingPage }).payload.questions

describe("the page's questions", () => {
  it("lists the page's questions, in order, with their kind and whether they're required", () => {
    open()
    expect(questions().getByLabelText("Question 1")).toHaveProperty("value", "Company")
    expect(questions().getByLabelText("Question 2")).toHaveProperty("value", "Best number")
    const required = questions().getAllByRole("switch", { name: "Required" })
    expect(required.map((s) => s.getAttribute("aria-checked"))).toEqual(["true", "false"])
  })

  it("moves, adds and removes questions with buttons, and saves them with the ids they came with", () => {
    open()
    fireEvent.click(questions().getByRole("button", { name: "Move question 2 up" }))
    expect(questions().getByLabelText("Question 1")).toHaveProperty("value", "Best number")
    expect(questions().getByRole("button", { name: "Move question 1 up" })).toHaveProperty("disabled", true)
    expect(questions().getByRole("button", { name: "Move question 2 down" })).toHaveProperty("disabled", true)
    fireEvent.click(questions().getByRole("button", { name: "Add a question" }))
    fireEvent.change(questions().getByLabelText("Question 3"), { target: { value: "What would you like to talk about?" } })
    save()
    expect(sent()).toEqual([
      { id: "q2", label: "Best number", kind: "phone", required: false },
      { id: "q1", label: "Company", kind: "short", required: true },
      { label: "What would you like to talk about?", kind: "short", required: false },
    ])
    fireEvent.click(questions().getByRole("button", { name: "Remove question 1" }))
    save()
    expect((sent() as BookingQuestion[]).map((q) => q.id)).toEqual(["q1", undefined])
  })

  it("stops adding at ten, and says so", () => {
    const ten = Array.from({ length: 10 }, (_, i): BookingQuestion => ({ id: `q${i}`, label: `Question ${i}`, kind: "short", required: false }))
    open({ ...PAGE, questions: ten })
    expect(questions().getByRole("button", { name: "Add a question" })).toHaveProperty("disabled", true)
    expect(questions().getByText("A page asks ten questions at most.")).toBeTruthy()
  })

  it("says what's wrong with a question under it, and saves nothing", () => {
    open({ ...PAGE, questions: [{ id: "q1", label: "", kind: "choice", required: true, options: ["Yes"] }] })
    save()
    const alerts = questions().getAllByRole("alert").map((a) => a.textContent)
    expect(alerts).toEqual(["Add the question.", "Give it at least two options."])
    expect(makeRequest).not.toHaveBeenCalled()
    fireEvent.change(questions().getByLabelText("Question 1"), { target: { value: "x".repeat(201) } })
    fireEvent.click(questions().getByRole("button", { name: "Add an option" }))
    fireEvent.change(questions().getByLabelText("Option 2"), { target: { value: "x".repeat(101) } })
    save()
    expect(questions().getAllByRole("alert").map((a) => a.textContent)).toEqual(["Keep the question to 200 characters.", "Keep the option to 100 characters."])
    expect(makeRequest).not.toHaveBeenCalled()
  })

  it("edits a choice's options, and sends them", () => {
    open({ ...PAGE, questions: [{ id: "q1", label: "Team size", kind: "choice", required: true, options: ["1-10", "11-50", "51+"] }] })
    fireEvent.change(questions().getByLabelText("Option 3"), { target: { value: "51 or more" } })
    fireEvent.click(questions().getByRole("button", { name: "Remove option 2" }))
    save()
    expect(sent()).toEqual([{ id: "q1", label: "Team size", kind: "choice", required: true, options: ["1-10", "51 or more"] }])
  })

  it("sends no questions for a page without any", () => {
    open({ ...PAGE, questions: undefined })
    expect(questions().queryAllByRole("textbox")).toEqual([])
    save()
    expect(sent()).toEqual([])
  })
})
