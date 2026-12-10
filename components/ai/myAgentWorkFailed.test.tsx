import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

// UX review A27: a failed read set [], so the dialog said "Nothing in progress"
// while an agent might be waiting on you.
const listMyAgentWork = vi.fn()
vi.mock("@/services/agentService", () => ({ listMyAgentWork: (n: number) => listMyAgentWork(n) }))
vi.mock("@/components/mqtt/mqttContext", () => ({ useMqtt: () => ({ connectionState: { isConnected: true } }) }))
vi.mock("@/hooks/useAgentWorkEvents", () => ({ useAgentWorkEvents: () => {} }))
vi.mock("@/hooks/useStreamGapResync", () => ({ useStreamGapResync: () => {} }))
vi.mock("@/hooks/useResilientPolling", () => ({ useResilientPolling: () => {} }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))

import MyAgentWorkDialog from "./MyAgentWorkDialog"

afterEach(() => {
  cleanup()
  listMyAgentWork.mockReset()
})

describe("your AI teammates' work, when the read fails", () => {
  it("says it couldn't load, with Try again, never 'Nothing in progress'", async () => {
    listMyAgentWork.mockRejectedValue(new Error("500"))
    render(<MyAgentWorkDialog open onOpenChange={() => {}} />)
    expect(await screen.findByText("Couldn't load your agents' work")).toBeTruthy()
    expect(screen.queryByText("Nothing in progress")).toBeNull()
    listMyAgentWork.mockResolvedValue([])
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }))
    await waitFor(() => expect(screen.getByText("Nothing in progress")).toBeTruthy())
  })
})
