import { isSafeHref } from "@/lib/utils/safeHref"

const parsed = (s: string) => {
  try {
    return new URL(s)
  } catch {
    return null
  }
}

/**
 * A link's address as people type it into the link form: a web address with
 * or without https:// ("onecamp.dev", "www.example.com/x" gain it), an email
 * or phone link (mailto:, tel:), or the app's own path, fragment or query
 * ("/app/docs/…", "#notes"); null for anything else, "javascript:" and a word
 * with no dot ("launch") included. The form said "Please enter a URL." to
 * all but the first.
 *
 * The bare-site rule is lib/links/webURL's typedWebURL, written here on
 * purpose: the form loads with the editor's link bar, a lazy chunk, and only
 * some pages already hold webURL, so importing it cut that chunk once per
 * page that does (two more copies of the whole bar). isSafeHref every page
 * with the bar holds already.
 */
export function typedLinkHref(text: string): string | null {
  const t = text.trim()
  if (!t || !isSafeHref(t)) return null
  // "//host" and "/\host" are another host to a browser, which reads "\" as
  // "/" and drops a tab or a newline anywhere: never the app's own path.
  if (/^\/[\t\n\r]*[/\\]/.test(t)) return null
  const u = parsed(t)
  if (/^[/#?]/.test(t) || /^(mailto|tel):./i.test(t) || (u && /^https?:$/.test(u.protocol))) return t
  if (u || /^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return null
  const v = parsed(`https://${t}`)
  return v && v.hostname.includes(".") && !v.username && !v.password ? `https://${t}` : null
}
