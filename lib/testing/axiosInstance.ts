import { OWN_ERRORS } from "@/lib/http/ownErrors"

/**
 * lib/axiosInstance as a test's vi.mock makes it: the test's own exports (its
 * client as `default`, say) and the module's OWN_ERRORS, so a screen that
 * passes OWN_ERRORS loads in the test as it does in the app, and an assertion
 * on a request's config reads what the app sends. Hand-made mocks left it out,
 * and what read it failed to load in those tests (the doc's comments and page
 * overlays in noFixedToolbar.test), or kept a value of their own ({} in 40),
 * which their assertions then read. OWN_ERRORS comes last so a test can't swap
 * one in, and from lib/http/ownErrors so this doesn't load the client, its
 * store and its toasts. vi.mock is hoisted above the imports, so a test reaches
 * this inside its factory:
 *
 *   vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { get } }))
 */
export function axiosInstanceModule<M extends object>(exports: M) {
  const client = (exports as { default?: Record<string, unknown> }).default
  // useFetch asks through request(config), the method in the config (fluid-13): a test's client that answers
  // get and post answers it as those, with the arguments they were called with before. Not enumerable, so a
  // test that walks its client's mocks (to reset them, say) meets only its own.
  if (client && typeof client === "object" && !("request" in client)) {
    const request = ({ url, method = "get", data, ...config }: { url: string; method?: string; data?: unknown }) => {
      const call = client[method.toLowerCase()] as ((...args: unknown[]) => unknown) | undefined
      if (!call) return Promise.reject(new Error(`the test's axios client has no ${method}`))
      return /^(post|put|patch)$/i.test(method) ? call(url, data, config) : call(url, config)
    }
    Object.defineProperty(client, "request", { value: request, enumerable: false, configurable: true, writable: true })
  }
  return { ...exports, OWN_ERRORS }
}
