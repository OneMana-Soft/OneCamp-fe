import { describe, expect, it } from "vitest"
import { pinTestClock, TEST_TODAY } from "@/lib/testing/testClock"
import { canSendAgain, deliveryLine, waitWords, type WebhookDelivery } from "@/components/admin/webhookDeliveries"
import { isSecretKey, MASK, maskSecrets } from "@/components/admin/webhookSecrets"

pinTestClock()
const NOW = TEST_TODAY.getTime()

const delivery = (over: Partial<WebhookDelivery>): WebhookDelivery => ({
  id: 7,
  webhook_id: "w2",
  event_id: "e7",
  event_type: "task.created",
  state: "pending",
  attempts: 0,
  next_at: new Date(NOW).toISOString(),
  created_at: new Date(NOW - 60_000).toISOString(),
  ...over,
})

describe("a delivery's row", () => {
  it("says how each state stands, a retry with its next try", () => {
    expect(deliveryLine(delivery({}), NOW).word).toBe("Waiting to send")
    const retry = deliveryLine(delivery({ attempts: 2, next_at: new Date(NOW + 40_000).toISOString() }), NOW)
    expect(retry).toEqual({ tone: "warning", word: "Retrying · try 2 of 10 failed · next in 40 s" })
    expect(deliveryLine(delivery({ state: "dead", attempts: 10 }), NOW)).toEqual({ tone: "danger", word: "Failed after 10 tries" })
    expect(deliveryLine(delivery({ state: "done", attempts: 3 }), NOW).word).toBe("Delivered on try 3")
    expect(deliveryLine(delivery({ state: "cancelled" }), NOW).word).toBe("Not sent")
  })

  // Paused, a waiting one waits for the resume, not for a next try.
  it("waits for the resume while its webhook is paused", () => {
    expect(deliveryLine(delivery({ attempts: 1, next_at: new Date(NOW + 9_000).toISOString() }), NOW, true)).toEqual({
      tone: "neutral",
      word: "Waiting while paused · 1 try failed",
    })
  })

  it("offers Send again only on one that failed every try", () => {
    expect(canSendAgain(delivery({ state: "dead" }))).toBe(true)
    for (const state of ["pending", "done", "cancelled"] as const) expect(canSendAgain(delivery({ state }))).toBe(false)
  })

  it("says a wait in a few words", () => {
    expect([waitWords(400), waitWords(40_000), waitWords(3 * 60_000), waitWords(2 * 3_600_000)]).toEqual(["1 s", "40 s", "3 min", "2 h"])
  })
})

describe("a logged body, with its secrets hidden", () => {
  it("hides every string under a credential's key, however it is spelled, and keeps the rest", () => {
    const raw = JSON.stringify({
      event: "task.created",
      author: "Sam",
      token_count: 12,
      data: { title: "Ship it", api_key: "k-123456", "X-Api-Key": "k-abcdef", nested: { password: "hunter22" } },
      credentials: { user: "bot", list: ["a1", "b2"] },
      access_token: "",
    })
    const { text, hidden } = maskSecrets(raw)
    const shown = JSON.parse(text)
    expect(shown.author).toBe("Sam")
    expect(shown.token_count).toBe(12)
    expect(shown.data.title).toBe("Ship it")
    expect(shown.data.api_key).toBe(MASK)
    expect(shown.data["X-Api-Key"]).toBe(MASK)
    expect(shown.data.nested.password).toBe(MASK)
    expect(shown.credentials).toEqual({ user: MASK, list: [MASK, MASK] })
    // Nothing to hide in an empty one.
    expect(shown.access_token).toBe("")
    expect(hidden).toBe(6)
    expect(text).not.toMatch(/k-123456|k-abcdef|hunter22/)
    // Pretty, as the sheet always showed JSON.
    expect(text).toContain('\n  "event": "task.created"')
  })

  // The far end's answer is often not JSON: an HTML page, a cut-off body
  // (the server keeps 2 KB of one), headers echoed back.
  it("hides them in a body that isn't JSON", () => {
    const raw = [
      'Authorization: Bearer abc.def.ghi',
      'X-Request-Id: r-77',
      'callback=https://far.example.com/x?token=t0ps3cret&page=2',
      '{"ok": false, "secret": "s3cr3t-value", "note": "cut off he',
      'retry with Bearer zzz111',
    ].join("\n")
    const { text, hidden } = maskSecrets(raw)
    expect(text).not.toMatch(/abc\.def\.ghi|t0ps3cret|s3cr3t-value|zzz111/)
    expect(text).toContain("X-Request-Id: r-77")
    expect(text).toContain("page=2")
    expect(text).toContain(`Authorization: ${MASK}`)
    expect(text).toContain(`"secret": "${MASK}"`)
    expect(text).toContain(`Bearer ${MASK}`)
    expect(hidden).toBe(4)
  })

  // CODE-REVIEWER-904's S3 and S4: key=value after a space, and a credential header on a later line.
  it("hides key=value after a space, and a credential header on any line", () => {
    const { text, hidden } = maskSecrets(["HTTP/1.1 401", "Server: far", "X-Api-Key: k-2", "retry password=hunter22 later"].join("\n"))
    expect(text).not.toMatch(/k-2|hunter22/)
    expect(text).toContain("Server: far")
    expect(text).toContain("later")
    expect(hidden).toBe(2)
  })

  // The server's masking comes first: what it hid is counted as hidden here too.
  it("counts what the server hid", () => {
    expect(maskSecrets(JSON.stringify({ url: `https://x.test/h?sig=${MASK}`, n: 1 })).hidden).toBe(1)
  })

  it("hides the webhook's own signing secret wherever the far end echoes it", () => {
    const { text, hidden } = maskSecrets('{"echo": "signed with whsec_9f8e7d6c"}', ["whsec_9f8e7d6c", undefined, "abc"])
    expect(text).toBe(`{\n  "echo": "signed with ${MASK}"\n}`)
    expect(hidden).toBe(1)
    // Every echo, not the first only (CODE-REVIEWER-904's S6).
    const twice = maskSecrets("whsec_9f8e7d6c then whsec_9f8e7d6c", ["whsec_9f8e7d6c"])
    expect(twice.text).toBe(`${MASK} then ${MASK}`)
    expect(twice.hidden).toBe(2)
  })

  it("says nothing for no body", () => {
    expect(maskSecrets(undefined)).toEqual({ text: "", hidden: 0 })
    expect(maskSecrets("")).toEqual({ text: "", hidden: 0 })
  })

  it("reads a credential's key with its separators gone", () => {
    for (const k of ["secret", "client_secret", "apiKey", "X-Api-Key", "Authorization", "Set-Cookie", "session_id", "X-OneCamp-Signature", "passwd"]) expect(isSecretKey(k), k).toBe(true)
    for (const k of ["author", "event", "title", "session_count_total", "description"]) expect(isSecretKey(k), k).toBe(false)
  })
})
