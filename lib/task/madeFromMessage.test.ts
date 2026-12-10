import { describe, expect, it } from "vitest"
import { taskMadeReply, triageMessageOf } from "./madeFromMessage"

describe("taskMadeReply", () => {
  it("links the new task by name", () => {
    expect(taskMadeReply("https://acme.test", "t-1", "Fix <SSO>")).toBe(
      '<p>Made this a task: <a href="https://acme.test/app/task/t-1">Fix &lt;SSO&gt;</a></p>',
    )
  })

  it("says the task was sent to triage when it was", () => {
    expect(taskMadeReply("https://acme.test", "t-1", "Toner", true)).toBe('<p>Sent this to triage: <a href="https://acme.test/app/task/t-1">Toner</a></p>')
  })
})

describe("triageMessageOf", () => {
  it("names a channel post or a direct message, and nothing for a doc comment or no message", () => {
    expect(triageMessageOf({ postUUID: "p1", link: "x" })).toEqual({ kind: "post", id: "p1" })
    expect(triageMessageOf({ chatMessageID: "c1", link: "x" })).toEqual({ kind: "chat", id: "c1" })
    expect(triageMessageOf({ threadID: "th", postUUID: "p1", link: "x" })).toBeUndefined()
    expect(triageMessageOf({ link: "x" })).toBeUndefined()
    expect(triageMessageOf(undefined)).toBeUndefined()
  })
})
