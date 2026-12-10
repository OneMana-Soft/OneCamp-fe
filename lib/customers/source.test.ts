import { describe, expect, it } from "vitest"

import { mailSource, messageSource } from "@/lib/customers/requests"

// Where a customer request comes from (linear-25), as each entry point names it to the server (business/Customer
// reads each kind by its own rule): a comment before the message it answers, a channel's message before a chat's.

describe("a request's source", () => {
  it("is a comment first, then a channel's message, then a chat's", () => {
    expect(messageSource({ commentUUID: "c1", postUUID: "p1", chatMessageID: "m1", link: "/app/task/t1" })).toEqual({ kind: "comment", id: "c1", link: "/app/task/t1" })
    expect(messageSource({ postUUID: "p1", chatMessageID: "m1" })).toEqual({ kind: "message", id: "p1", link: undefined })
    expect(messageSource({ chatMessageID: "m1", link: "/app/chat/u2?message=m1" })).toEqual({ kind: "chat", id: "m1", link: "/app/chat/u2?message=m1" })
  })

  it("is nothing for a message it can't name, and leaves an empty link out", () => {
    expect(messageSource({})).toBeNull()
    expect(messageSource({ link: "/app/channel/c" })).toBeNull()
    expect(messageSource({ postUUID: "p1", link: null })?.link).toBeUndefined()
    expect(messageSource({ postUUID: "p1", link: "" })?.link).toBeUndefined()
  })

  it("names a mail by its owner (in lower case) and conversation, and opens it in Mail", () => {
    expect(mailSource("Pat@Acme.com", "th 1/2")).toEqual({ kind: "mail", id: "pat@acme.com:th 1/2", link: "/app/mail?thread=th%201%2F2" })
  })
})
