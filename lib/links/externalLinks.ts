// The links in a message that get a preview card (chat P4): web links to
// other sites, read by the workspace's server (GET /unfurl?in=message). A link
// to this workspace is WorkLinkCards' (components/message/WorkLinkCards), and
// a link its sender took the card off carries data-preview="off" (the API's
// business/LinkPreview MarkOff), so neither gets one. The cards' lazy part
// (components/message/linkPreviewsBody) and the phone's message sheet
// (components/drawers/messageActionSheet) read links with it; the first load
// doesn't carry it.

/**
 * The phone's message sheet asks for a message's cards to go with this event,
 * its detail the message's id: the cards listen for it.
 */
export const REMOVE_PREVIEWS_EVENT = "onecamp:remove-link-previews"

const TAG = /<a\s[^>]*>/gi
const HREF = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i
const OFF = /\sdata-preview\s*=\s*["']?off["'\s>]/i

/**
 * The http and https links of a message's HTML to another host, in order,
 * once each by their page (no fragment: the server keys a card so), at most
 * `max`: a message with fifty links previews its first three. A link to
 * `host`, one with a user name or password in it, or one marked
 * data-preview="off" is left alone. Pure, for its test.
 */
export function externalLinksIn(html: string, host: string, max = 3): string[] {
  if (!html || html.indexOf("http") === -1) return []
  const out: string[] = []
  for (const [tag] of html.matchAll(TAG)) {
    const href = HREF.exec(tag)
    const raw = href && (href[1] ?? href[2] ?? href[3])
    if (!raw || OFF.test(tag)) continue
    let u: URL
    try {
      u = new URL(raw.replace(/&amp;/g, "&"))
    } catch {
      continue
    }
    if (!/^https?:$/.test(u.protocol) || u.host === host || u.username || u.password) continue
    u.hash = ""
    if (out.includes(u.href)) continue
    out.push(u.href)
    if (out.length >= max) break
  }
  return out
}
