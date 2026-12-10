import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { SWRConfig } from "swr"
import axiosInstance from "@/lib/axiosInstance"
import { useFetch, useFetchOnlyOnce } from "./useFetch"

// fluid-13, MAIN's size ruling (5 Dec): the hook every screen loads keeps no
// code for one caller. A read is keyed by its URL unless its caller names the
// key (fetchConfig.key: the search service builds the search's, the words in
// the body included), and its request goes out as its request config says, a
// POST caller's method and body with it. useFetch reads no body into a key and
// has no GET/POST branch of its own: that code was on every /app route's first
// load for the one search that posts.

let cache = new Map<string, unknown>()
const fresh = ({ children }: { children: ReactNode }) => (
  <SWRConfig value={{ provider: () => (cache = new Map()), dedupingInterval: 0, shouldRetryOnError: false, revalidateOnFocus: false }}>{children}</SWRConfig>
)

// Every read goes out through axios's request(config): get and post refuse, so a branch that picks one fails here.
function axiosAsked() {
  const request = vi.spyOn(axiosInstance, "request").mockImplementation(async (config) => ({ data: { asked: config.url } }) as never)
  const get = vi.spyOn(axiosInstance, "get").mockRejectedValue(new Error("useFetch picked get"))
  const post = vi.spyOn(axiosInstance, "post").mockRejectedValue(new Error("useFetch picked post"))
  return { request, get, post }
}
const keys = () => [...cache.keys()].filter((k) => !k.startsWith("$"))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe("useFetch's shape (fluid-13)", () => {
  it("a POST caller's read is kept under the key it names, and its method and body reach axios in its request config", async () => {
    const ax = axiosAsked()
    const body = { global_search_text: "launch email" }
    const { result } = renderHook(() => useFetch<{ asked: string }>("/search/unifiedSearch", undefined, { key: "search launch email" }, { method: "post", data: body }), { wrapper: fresh })
    await waitFor(() => expect(result.current.data).toEqual({ asked: "/search/unifiedSearch" }))
    expect(ax.request).toHaveBeenCalledTimes(1)
    expect(ax.request.mock.calls[0][0]).toMatchObject({ url: "/search/unifiedSearch", method: "post", data: body })
    expect(ax.get).not.toHaveBeenCalled()
    expect(ax.post).not.toHaveBeenCalled()
    expect(keys()).toEqual(["search launch email"])
  })

  it("reads no body into a key: a read whose caller names no key is kept under its URL alone", async () => {
    const ax = axiosAsked()
    const { result } = renderHook(() => useFetch<{ asked: string }>("/project/p1/forecast", undefined, undefined, { data: { weeks: 4 } }), { wrapper: fresh })
    await waitFor(() => expect(result.current.data).toEqual({ asked: "/project/p1/forecast" }))
    expect(keys()).toEqual(["/project/p1/forecast"])
    // No branch picks a method for it: what the config says goes, axios's default otherwise.
    expect(ax.request.mock.calls[0][0]).toMatchObject({ url: "/project/p1/forecast", data: { weeks: 4 } })
    expect(ax.request.mock.calls[0][0].method).toBeUndefined()
  })

  it("a GET read goes out through the same request call, quiet, its method left to axios", async () => {
    const ax = axiosAsked()
    const { result } = renderHook(() => useFetch<{ asked: string }>("/project/p1"), { wrapper: fresh })
    await waitFor(() => expect(result.current.data).toEqual({ asked: "/project/p1" }))
    expect(ax.request.mock.calls).toEqual([[{ url: "/project/p1", suppressErrorToast: true }]])
    expect(ax.get).not.toHaveBeenCalled()
    expect(keys()).toEqual(["/project/p1"])
  })

  it("an empty URL and no key reads nothing", async () => {
    const ax = axiosAsked()
    renderHook(() => useFetch("", undefined, { key: "" }), { wrapper: fresh })
    await new Promise((done) => setTimeout(done, 20))
    expect(ax.request).not.toHaveBeenCalled()
  })

  it("useFetchOnlyOnce keys a read by its URL and asks through the same request call", async () => {
    const ax = axiosAsked()
    const { result } = renderHook(() => useFetchOnlyOnce<{ asked: string }>("/user/profile"), { wrapper: fresh })
    await waitFor(() => expect(result.current.data).toEqual({ asked: "/user/profile" }))
    expect(ax.request.mock.calls).toEqual([[{ url: "/user/profile", suppressErrorToast: true }]])
    expect(ax.get).not.toHaveBeenCalled()
    expect(keys()).toEqual(["/user/profile"])
  })
})
