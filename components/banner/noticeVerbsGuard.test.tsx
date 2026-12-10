import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render } from "@testing-library/react"
import type { ReactNode } from "react"
import type { ImportOutcome } from "@/services/importService"

// GUARD (V-1272 F1): in a NoticeStack a notice's words end in an ellipsis on
// a sheet narrower than they are, and only its action never shrinks. A link or
// button inside the words is cut with them (the import notice's "Open imports"
// went past the clip with the reason, the notice's only verb). So every notice
// the shell stacks is drawn here in a state that offers a verb, and the verb
// must sit in the action.

const demoWas = vi.hoisted(() => {
  const was = process.env.NEXT_PUBLIC_DEMO_MODE
  process.env.NEXT_PUBLIC_DEMO_MODE = "true"
  return was
})
afterAll(() => {
  if (demoWas === undefined) delete process.env.NEXT_PUBLIC_DEMO_MODE
  else process.env.NEXT_PUBLIC_DEMO_MODE = demoWas
})

const answers = vi.hoisted(() => new Map<string, unknown>())
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => ({ data: url ? answers.get(url) : undefined, mutate: () => Promise.resolve(undefined) }),
}))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({}))
vi.mock("@/hooks/useClientConfig", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useClientConfig")>()),
  useClientConfig: () => ({ email_enabled: false }),
  useClientConfigStatus: () => ({ known: false, failed: true, retry: () => {} }),
}))
vi.mock("@/hooks/usePlan", () => ({
  usePlan: () => ({ known: true, used: 25, limit: 25, upgradeUrl: "https://example.com/upgrade" }),
}))
vi.mock("next/navigation", async () => {
  const { app_project_path } = await import("@/types/paths")
  return { usePathname: () => app_project_path, useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: () => {} }) }
})
vi.mock("next/link", () => ({
  default: ({ children, href, className }: { children: ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}))
vi.mock("@/lib/celebrateSoon", () => ({ celebrate: () => {} }))
vi.mock("@/components/admin/ImportInviteDialog", () => ({ ImportInviteDialog: () => null }))

const { NoticeStack } = await import("./NoticeBar")
const { DemoSharedNote } = await import("./DemoSharedNote")
const { EmailOffBanner } = await import("./EmailOffBanner")
const { MembersEditNotice } = await import("./MembersEditNotice")
const { FeaturesNotice } = await import("./FeaturesNotice")
const { DiskBanner } = await import("./DiskBanner")
const { SeatsNotice } = await import("./SeatsNotice")
const { ImportOutcomeBanner } = await import("./ImportOutcomeBanner")
const { GetEndpointUrl } = await import("@/services/endPoints")
const { NOTICES_KEY, MEMBERS_EDIT_NOTICE } = await import("@/services/workAccessService")
const { IMPORT_OUTCOMES_KEY } = await import("@/services/importService")

const imported = (o: Partial<ImportOutcome>): ImportOutcome => ({
  job_id: "j1",
  provider: "jira",
  label: "Platform team",
  status: "completed",
  items_imported: 1240,
  finished_at: new Date().toISOString(),
  people_to_invite: 0,
  ...o,
})

beforeEach(() => {
  localStorage.clear()
  answers.clear()
  answers.set(GetEndpointUrl.GetAdminDisk, { data: { available: true, used_pct: 97, free_bytes: 2_000_000_000, level: "critical" } })
  answers.set(NOTICES_KEY, { data: { notices: [{ key: MEMBERS_EDIT_NOTICE }] } })
})
afterEach(cleanup)

// Each notice the shell stacks, in a state that offers its verb (the import
// notice in all three: stopped, finished with people to invite, and without).
const CASES: { name: string; notice: () => ReactNode; outcome?: ImportOutcome }[] = [
  { name: "DemoSharedNote", notice: () => <DemoSharedNote /> },
  { name: "EmailOffBanner", notice: () => <EmailOffBanner isAdmin /> },
  { name: "MembersEditNotice", notice: () => <MembersEditNotice /> },
  { name: "FeaturesNotice", notice: () => <FeaturesNotice /> },
  { name: "DiskBanner", notice: () => <DiskBanner isAdmin /> },
  { name: "SeatsNotice", notice: () => <SeatsNotice /> },
  {
    name: "ImportOutcomeBanner",
    notice: () => <ImportOutcomeBanner isAdmin />,
    outcome: imported({ status: "failed", error: "Jira answered 401 Unauthorized", items_imported: 0 }),
  },
  { name: "ImportOutcomeBanner", notice: () => <ImportOutcomeBanner isAdmin />, outcome: imported({ people_to_invite: 3 }) },
  { name: "ImportOutcomeBanner", notice: () => <ImportOutcomeBanner isAdmin />, outcome: imported({}) },
]

describe("a stacked notice's verb sits in its action, never in words a narrow sheet cuts", () => {
  for (const c of CASES) {
    it(`${c.name}${c.outcome ? ` (${c.outcome.status}, ${c.outcome.people_to_invite} to invite)` : ""}`, () => {
      if (c.outcome) answers.set(IMPORT_OUTCOMES_KEY, { outcomes: [c.outcome] })
      const { container } = render(<NoticeStack shown={9}>{c.notice()}</NoticeStack>)
      const notice = container.querySelector(".notice")
      expect(notice, `${c.name} drew no notice`).not.toBeNull()
      const inWords = [...notice!.querySelectorAll(".notice-text a, .notice-text button")].map((v) => v.textContent)
      expect(inWords, `${c.name} has a verb in its words`).toEqual([])
      expect(notice!.querySelector(".notice-act a, .notice-act button"), `${c.name} offers no verb in its action`).not.toBeNull()
    })
  }

  it("covers every notice the shell's stacks mount", () => {
    const root = join(__dirname, "..", "..")
    const read = (f: string) => readFileSync(join(root, f), "utf8")
    const tags = (src: string) => [...src.matchAll(/<([A-Z]\w*)\b/g)].map((m) => m[1])
    const stacks = [...read("app/app/LayoutContent.tsx").matchAll(/<NoticeStack\b[^>]*>([\s\S]*?)<\/NoticeStack>/g)].map((m) => m[1])
    expect(stacks.length).toBeGreaterThan(0)
    const admin = tags(read("components/banner/AdminBanners.tsx").split("return (")[1] ?? "")
    expect(admin.length).toBeGreaterThan(0)
    const mounted = new Set(stacks.flatMap(tags).flatMap((t) => (t === "AdminBanners" ? admin : [t])))
    const covered = new Set(CASES.map((c) => c.name))
    expect([...mounted].filter((n) => !covered.has(n))).toEqual([])
  })
})
