import { afterEach, describe, vi } from "vitest"
import { cleanup, render } from "@testing-library/react"

// A table's Share dialog, its who-edits people (V-170) found with the share
// dialogs' one invite input (V-1461): no one found, an address no one has,
// and the dialog's "Anyone with the link" card for everyone who may not invite.

const toast = vi.hoisted(() => vi.fn())
vi.mock("@/services/tableEditingService", () => ({ setTableEditing: vi.fn() }))
// A choice that takes edit away asks first (tableRightsConfirm.test.tsx); here every ask is answered yes.
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (o: { onConfirm: () => unknown }) => o.onConfirm() }))
vi.mock("@/services/docChromeService", () => ({ searchPeople: vi.fn(async () => []) }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))
// The dialog's edit rules (EditRules) read GET /tables/{id}/edit-rules through useFetch: no answer here, as in ShareTableDialog.test.
vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({ data: undefined, mutate: vi.fn() }) }))
vi.mock("@/hooks/use-toast", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/hooks/use-toast")>()), toast }))
vi.mock("@/components/guest/GuestLinkSection", () => ({
  GuestLinkSection: () => (
    <div data-guest-link-card="">
      <button type="button">Anyone with the link</button>
    </div>
  ),
}))
vi.mock("@/hooks/useCapabilities", async () => (await import("@/lib/testing/shareInvite")).capabilitiesModule())
vi.mock("@/services/invitationService", async () => (await import("@/lib/testing/shareInvite")).invitationModule())

const { ShareTableDialog } = await import("@/components/table/ShareTableDialog")
const { inviteInputContract } = await import("@/lib/testing/shareInvite")

const BEA = { user_id: "u-bea", name: "Bea Park", email: "bea@acme.test", granted_at: "2026-11-01T00:00:00Z" }

describe("a table's Share dialog, choosing who edits", () => {
  afterEach(() => {
    cleanup()
    toast.mockReset()
  })
  inviteInputContract({
    open: () => render(<ShareTableDialog tableId="t1" tableName="Booths" canShare editing={{ general: "comment", people: [BEA] }} onClose={() => {}} />),
    linkCard: true,
    toasts: () => toast.mock.calls.length,
  })
})
