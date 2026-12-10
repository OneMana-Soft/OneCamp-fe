import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

// The new task's Type chip reads the project's types as it opens, quietly (OWN_ERRORS): the chip says how the read went.
const s = vi.hoisted(() => ({ answer: undefined as unknown, error: undefined as unknown, mutate: vi.fn() }))
vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({ data: s.answer, isError: s.error, mutate: s.mutate }) }))

import { TypeChip } from "./taskTemplateParts"

const chip = () => <TypeChip chip="" projectId="p-1" type={undefined} open onOpenChange={() => {}} onPick={() => {}} />

afterEach(() => {
  cleanup()
  s.answer = undefined
  s.error = undefined
  vi.clearAllMocks()
})

describe("the new task's Type chip", () => {
  it("says it is loading the types while they are unread, and that there are none once read empty", async () => {
    render(chip())
    expect(await screen.findByText("Loading types…")).toBeTruthy()
    cleanup()
    s.answer = { data: [] }
    render(chip())
    expect(await screen.findByText("This project has no types.")).toBeTruthy()
  })

  // UX review A27 (MAIN, CR 4923): a failed read of the types stayed at "Loading types…", with no Try again.
  it("says a failed read of the types with Try again, never a 'Loading types…' that stays, and reads again", async () => {
    s.error = new Error("Request failed with status code 500")
    render(chip())
    expect(await screen.findByText("Couldn't load this project's types")).toBeTruthy()
    expect(screen.queryByText("Loading types…")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(s.mutate).toHaveBeenCalledTimes(1)
  })
})
