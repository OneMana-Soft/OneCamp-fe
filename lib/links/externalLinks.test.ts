import { describe, expect, it } from "vitest"
import { externalLinksIn } from "@/lib/links/externalLinks"

const host = "camp.example.com"
const a = (href: string, extra = "") => `<a${extra} href="${href}">${href}</a>`

describe("externalLinksIn", () => {
  it("previews only the first three of fifty links", () => {
    const html = "<p>" + Array.from({ length: 50 }, (_, i) => a(`https://site${i}.example/page`)).join(" ") + "</p>"
    expect(externalLinksIn(html, host)).toEqual(["https://site0.example/page", "https://site1.example/page", "https://site2.example/page"])
  })

  it("takes each page once, without its fragment", () => {
    const html = a("https://news.example/story#top") + a("https://news.example/story") + a("https://news.example/other")
    expect(externalLinksIn(html, host)).toEqual(["https://news.example/story", "https://news.example/other"])
  })

  it("leaves this workspace's links, other schemes and credentials alone", () => {
    const html =
      a(`https://${host}/app/task/1`) + a("mailto:ana@example.com") + a("javascript:alert(1)") + a("ftp://files.example/x") + a("https://user:pw@site.example/") + a("https://ok.example/")
    expect(externalLinksIn(html, host)).toEqual(["https://ok.example/"])
  })

  it("skips a link its sender took the card off, in any quoting", () => {
    const html = a("https://off.example/", ' data-preview="off"') + `<a data-preview=off href=https://off2.example/>x</a>` + a("https://on.example/", ' data-preview="offline"')
    expect(externalLinksIn(html, host)).toEqual(["https://on.example/"])
  })

  it("reads single-quoted, unquoted and entity-escaped hrefs, and nothing outside a link", () => {
    const html = `<p>https://plain.example/ <a class='x' href='https://one.example/?a=1&amp;b=2'>1</a> <A HREF=https://two.example/>2</A></p>`
    expect(externalLinksIn(html, host)).toEqual(["https://one.example/?a=1&b=2", "https://two.example/"])
  })

  it("answers nothing for no text, no links or a bad address", () => {
    expect(externalLinksIn("", host)).toEqual([])
    expect(externalLinksIn("<p>hello</p>", host)).toEqual([])
    expect(externalLinksIn(a("https://exa mple/"), host)).toEqual([])
  })
})
