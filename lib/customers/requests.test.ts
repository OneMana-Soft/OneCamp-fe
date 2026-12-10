import { describe, expect, it, vi } from "vitest"

const post = vi.fn()
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { post: (...a: unknown[]) => post(...a), get: vi.fn() } }))

import { addRequest, customersWords, readDemand, revenueWords } from "@/lib/customers/requests"
import { OWN_ERRORS } from "@/lib/axiosInstance"

describe("customer requests", () => {
  it("says revenue in whole units, k and M, with no currency sign the answer never names", () => {
    expect(revenueWords(950)).toBe("950")
    expect(revenueWords(12_500)).toBe("13k")
    expect(revenueWords(1_500)).toBe("1.5k")
    expect(revenueWords(2_000_000)).toBe("2M")
    expect(revenueWords(1_250_000)).toBe("1.3M")
  })

  it("counts customers in words", () => {
    expect(customersWords(1)).toBe("1 customer")
    expect(customersWords(3)).toBe("3 customers")
  })

  it("sends a new customer or a listed one, with the source as the server reads it", async () => {
    post.mockResolvedValue({ data: { requests: [], demand: { customers: 1, requests: 1 } } })
    await addRequest({ taskUUID: "t1", newCustomer: { name: "Acme", domain: "acme.com" }, quote: "We need SSO", source: { kind: "message", id: "p1", link: "/app/channel/c?post=p1" } })
    expect(post).toHaveBeenLastCalledWith(
      "/customers/requests",
      { task_uuid: "t1", customer_id: "", new_customer: { name: "Acme", domain: "acme.com" }, quote: "We need SSO", source_kind: "message", source_id: "p1", source_link: "/app/channel/c?post=p1" },
      OWN_ERRORS,
    )
    await addRequest({ taskUUID: "t1", customerID: "c1", quote: "Again" })
    expect(post).toHaveBeenLastCalledWith("/customers/requests", expect.objectContaining({ customer_id: "c1", source_kind: "", source_id: "" }), OWN_ERRORS)
  })

  it("asks for no counts with no tasks, and for at most 500", async () => {
    post.mockClear()
    expect(await readDemand([])).toEqual({})
    expect(post).not.toHaveBeenCalled()
    post.mockResolvedValue({ data: { demand: {} } })
    await readDemand(Array.from({ length: 600 }, (_, i) => `t${i}`))
    expect((post.mock.calls[0][1] as { tasks: string[] }).tasks).toHaveLength(500)
  })
})
