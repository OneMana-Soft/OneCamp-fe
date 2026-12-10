import { describe, expect, it } from "vitest"
import { typedLinkHref } from "./typedLinkHref"
import { typedWebURL } from "./webURL"
import { isSafeHref } from "@/lib/utils/safeHref"

// The link form (components/minimal-tiptap/components/link/link-edit-block):
// what people type most, the app's own paths included.
describe("a link's address as typed into the link form", () => {
  it("gains https:// on a bare site, and keeps the app's paths, email and phone links", () => {
    expect(typedLinkHref(" onecamp.dev ")).toBe("https://onecamp.dev")
    expect(typedLinkHref("www.example.com/pricing")).toBe("https://www.example.com/pricing")
    for (const s of ["https://onecamp.dev/blog", "http://example.com", "/app/docs/7f3a?tab=2", "#notes", "?view=board", "mailto:team@example.com", "tel:+441632960000"]) expect(typedLinkHref(s), s).toBe(s)
  })

  it("is nothing for what isn't a web, email or phone link", () => {
    for (const s of ["", "  ", "launch", "javascript:alert(1)", "java\tscript:alert(1)", "data:text/html,x", "ftp://files.example.com", "a b.com", "mailto:", "http://", "user:pw@example.com", "localhost:3000"]) expect(typedLinkHref(s), JSON.stringify(s)).toBeNull()
  })

  // CODE-REVIEWER-889 (1): "//host" and "/\host" read as the app's own path,
  // and a browser follows them to another host. It reads a backslash as a
  // slash and drops a tab or a newline anywhere in the address, so "/<tab>/host"
  // is the same trick.
  it("never takes another host for the app's own path", () => {
    const tricks = ["//evil.example/phish", "/\\evil.example/phish", "/\t/evil.example/phish", "/\n\\evil.example/phish", "/\r\n/evil.example/phish", "  //evil.example/phish", "/\\/evil.example"]
    for (const s of tricks) {
      expect(new URL(s.trim(), "https://work.onecamp.dev").host, JSON.stringify(s)).toBe("evil.example")
      expect(typedLinkHref(s), JSON.stringify(s)).toBeNull()
    }
    // Still the app's own: a path, its root, a space or an escaped slash after the first.
    for (const s of ["/app/docs/x", "/", "/ /x", "/%2F/x"]) {
      expect(new URL(s, "https://work.onecamp.dev").host, s).toBe("work.onecamp.dev")
      expect(typedLinkHref(s), s).toBe(s)
    }
  })

  it("is nothing for a script or data address, whatever its case or the spaces hidden in it", () => {
    for (const s of ["JaVaScRiPt:alert(1)", " javascript:alert(1)", "java\nscript:alert(1)", "\u0001javascript:alert(1)", "jav&#x09;ascript:alert(1)", "javascript&colon;alert(1)", "DATA:text/html,x", "data:text/html;base64,PHNjcmlwdD4=", "vbscript:msgbox(1)", "  data:image/svg+xml,<svg onload=alert(1)>"])
      expect(typedLinkHref(s), JSON.stringify(s)).toBeNull()
  })

  // Its bare-site rule is typedWebURL's, kept apart for the link bar's chunk: the two never drift.
  it("takes a bare site as typedWebURL does", () => {
    for (const s of ["onecamp.dev", "www.example.com/pricing?a=1", "example.com:8080/x", "sub.example.co.uk#top", "user@example.com", "a b.com", "launch", "ex ample.com"]) {
      const web = typedWebURL(s)
      const want = web && web.hostname.includes(".") ? `https://${s}` : null
      expect(typedLinkHref(s), s).toBe(isSafeHref(s) ? want : null)
    }
  })
})
