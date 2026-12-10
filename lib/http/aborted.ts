// isAbortedRequest reports whether a rejection is "we cancelled it", so a caller
// can stay silent instead of showing an error for something the user asked to
// stop. Covers both axios' own cancellation and a raw DOMException abort.
// A search its box aborted (hooks/useTypedQuery useSupersededAbort) is one: no
// failure to show or wait on. A file of its own, so the screens that read it
// take only it (lib/http/answered is on every first load).
export function isAbortedRequest(err: unknown): boolean {
  if (!err || typeof err !== "object") return false
  const e = err as { code?: string; name?: string; message?: string }
  return e.code === "ERR_CANCELED" || e.name === "AbortError" || e.name === "CanceledError"
}
