import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

// UX review A20: the AI provider's "clear" deleted its stored API key, and an
// authorised model's trash moved its members to the default, each in one tap.
// Each asks first, in red, saying what stops working and for whom.

type Opts = { title: string; description: string; confirmText?: string; destructive?: boolean; onConfirm: () => unknown }
const { asked, service, toast } = vi.hoisted(() => ({
  toast: (() => {}) as (...a: unknown[]) => void,
  asked: [] as Opts[],
  service: {
    getAuthorizedModels: vi.fn(),
    revokeAuthorizedModel: vi.fn(),
    createProvider: vi.fn(),
    updateProvider: vi.fn(),
    deleteProvider: vi.fn(),
    testConnection: vi.fn(),
  },
}))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }), toast }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (o: Opts) => void asked.push(o) }))
vi.mock("@/components/admin/ai/ModelInstaller", () => ({ ModelInstaller: () => null }))
vi.mock("@/components/admin/ai/ModelCatalog", () => ({ ModelCatalog: () => null }))
vi.mock("@/services/aiModelService", async (orig) => ({ ...(await orig<object>()), ...service }))

const { ProviderEditor } = await import("@/components/admin/ai/ProviderEditor")
const { default: AuthorizedModelsSection } = await import("@/components/admin/ai/AuthorizedModelsSection")

afterEach(() => {
  cleanup()
  asked.length = 0
  for (const f of Object.values(service)) f.mockReset()
})

describe("an AI provider's stored key", () => {
  it("is cleared only after a yes that says the models on it stop", async () => {
    service.updateProvider.mockResolvedValue({})
    const provider = { id: "p1", kind: "openai_compatible", label: "Our vLLM", base_url: "https://models.example.com/v1", has_api_key: true, enabled: true, is_builtin: false, insecure_tls: false } as never
    render(<ProviderEditor provider={provider} models={[]} modelsLoading={false} stats={null} onEnsureModels={async () => {}} onDeleteModel={async () => {}} onChanged={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: /Configure/ }))
    fireEvent.click(screen.getByRole("button", { name: "clear" }))
    expect(service.updateProvider).not.toHaveBeenCalled()
    expect(asked[0]).toMatchObject({ title: "Clear the API key for Our vLLM?", confirmText: "Clear API key", destructive: true })
    expect(asked[0].description).toMatch(/every model that uses this provider stops working/)
    await asked[0].onConfirm()
    expect(service.updateProvider).toHaveBeenCalledWith("p1", { api_key: "" })
  })
})

describe("an authorised model's trash", () => {
  it("revokes only after a yes that says its members move to the default", async () => {
    service.getAuthorizedModels.mockResolvedValue([{ id: "m1", provider_id: "p1", model: "llama3.1:8b", label: "Llama", enabled: true, context_window_tokens: 0, max_output_tokens: 0 }])
    service.revokeAuthorizedModel.mockResolvedValue({})
    render(<AuthorizedModelsSection config={{ providers: [{ id: "p1", name: "Ollama", enabled: true }] } as never} />)
    fireEvent.click(await screen.findByRole("button", { name: "Revoke Llama" }))
    expect(service.revokeAuthorizedModel).not.toHaveBeenCalled()
    expect(asked[0]).toMatchObject({ title: "Revoke the model Llama?", confirmText: "Revoke model", destructive: true })
    expect(asked[0].description).toMatch(/moves to the workspace's default model/)
    await asked[0].onConfirm()
    expect(service.revokeAuthorizedModel).toHaveBeenCalledWith("m1", expect.anything())
  })
})
