import { describe, expect, it } from "vitest"
import { themeText } from "./boardAI"

// What Draft tasks sends (claude-boards-02 1): the notes Cluster grouped, under their themes ("## <theme>", then
// "- <note>"), as the server's board prompt reads them; only the words given, which are the board's as they may
// leave the tab.

const items = [
  { id: "a", text: "Maya: rewrite the signup copy" },
  { id: "b", text: "Verify emails\n  bounce" },
  { id: "c", text: "Pay button hides on phones" },
  { id: "d", text: "Ship by Friday" },
]

describe("themeText", () => {
  it("puts each theme's notes under it, in the theme's order, one line each", () => {
    const text = themeText(
      [
        { theme: "Signup", item_ids: ["b", "a"] },
        { theme: "Payments", item_ids: ["c"] },
      ],
      items.slice(0, 3),
    )
    expect(text).toBe("## Signup\n- Verify emails bounce\n- Maya: rewrite the signup copy\n## Payments\n- Pay button hides on phones")
  })

  it("lists a note no theme took under Other notes, and a note two themes took once", () => {
    const text = themeText(
      [
        { theme: "Signup", item_ids: ["a"] },
        { theme: "Again", item_ids: ["a", "c"] },
      ],
      items,
    )
    expect(text).toBe("## Signup\n- Maya: rewrite the signup copy\n## Again\n- Pay button hides on phones\n## Other notes\n- Verify emails bounce\n- Ship by Friday")
  })

  it("leaves out a theme whose notes are gone, and words that were never given", () => {
    expect(themeText([{ theme: "Gone", item_ids: ["x"] }, { theme: "Here", item_ids: ["d", "y"] }], [items[3]])).toBe("## Here\n- Ship by Friday")
  })

  it("is empty when none of the notes is there any more", () => {
    expect(themeText([{ theme: "Signup", item_ids: ["a"] }], [])).toBe("")
  })
})
