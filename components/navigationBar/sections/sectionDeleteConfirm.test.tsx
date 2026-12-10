import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { ChatSection } from "@/types/chatSection"

// UX review A20: a section heading's Delete section took the section away at
// one tap. It asks first, saying where its conversations go, and only then
// sends the delete.

type Opts = { title: string; description: string; confirmText?: string; destructive?: boolean; onConfirm: () => unknown }
const { asked, kit } = vi.hoisted(() => ({ asked: [] as Opts[], kit: { sections: [] as ChatSection[], send: (() => {}) as (...a: unknown[]) => unknown } }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (o: Opts) => void asked.push(o) }))
vi.mock("@/components/navigationBar/sections/sectionKit", () => {
  const made = () => ({ sections: kit.sections, starred: new Set<string>(), set: () => {}, star: () => {}, send: kit.send, note: () => {}, reread: () => {} })
  return { useSectionKit: made, storeKit: made }
})

const { SectionHeaderMenu } = await import("./SectionMenus")

const section = (uuid: string, name: string): ChatSection => ({ chat_section_uuid: uuid, chat_section_name: name, chat_section_rule: "", chat_section_only_here: false, chat_section_collapsed: false })

afterEach(() => {
  cleanup()
  asked.length = 0
})

describe("a sidebar section's Delete section", () => {
  it("asks, in red, naming the section and where its conversations go, and deletes only on yes", async () => {
    const design = section("s1", "Design")
    kit.sections = [design, section("s2", "Clients")]
    const send = vi.fn(async () => ({}))
    kit.send = send
    render(<SectionHeaderMenu section={design} title="Design" trigger={<button type="button">Design options</button>} />)
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete section" }))
    expect(send).not.toHaveBeenCalled()
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ title: "Delete the section “Design”?", confirmText: "Delete section", destructive: true })
    expect(asked[0].description).toContain("Its conversations go back to Channels and Direct messages")
    await asked[0].onConfirm()
    expect(send).toHaveBeenCalledWith("delete", "/user/chatSections/s1")
  })
})
