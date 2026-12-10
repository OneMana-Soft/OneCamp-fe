import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"

// The app's overlays mount the dialog already open (UnifiedUIManager), and
// Radix never calls onOpenChange(true) for that: the name it promises
// ("We've auto-generated a name based on the task") has to be there as it
// mounts (UX review 7 Dec, A23).
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest: vi.fn(), isSubmitting: false }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))

const { default: CreateBranchDialog } = await import("./CreateBranchDialog")
const { taskBranchName } = await import("@/lib/work/taskBranchName")

afterEach(cleanup)

describe("Create branch", () => {
  it("shows the name made from the task as it opens", () => {
    render(<CreateBranchDialog open onOpenChange={() => {}} onSuccess={() => {}} taskId="t-42" taskName="Fix the login page" />)
    const field = screen.getByRole("textbox") as HTMLInputElement
    expect(taskBranchName("t-42", "Fix the login page")).not.toBe("")
    expect(field.value).toBe(taskBranchName("t-42", "Fix the login page"))
  })
})
