/** A Retry-After header (seconds or a date) in seconds, or undefined. Pure. */
export function retryAfterSeconds(header: string | null, now = Date.now()): number | undefined {
  if (!header) return undefined
  const h = header.trim()
  if (/^\d+$/.test(h)) return Number(h)
  const at = Date.parse(h)
  return Number.isNaN(at) ? undefined : Math.max(0, Math.ceil((at - now) / 1000))
}
