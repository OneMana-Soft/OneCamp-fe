import axiosInstance from "@/lib/axiosInstance"

/**
 * A message read as HTML (textInput's StaticRichText) may say the workspace's
 * own emoji as `:name:` words (chat B25b): only a body with one loads the
 * catalogue module (lib/emoji/customEmoji, reached only by import()), handed
 * the API's get it never imports, and its drawStatic draws each live one over
 * its words.
 *
 * Its own module, textInput its only importer: the editor's blocks never
 * import it, so the build's merged code for them stays as it was.
 */
export function lookIn(el: HTMLElement) {
    if (/:[a-z0-9][\w+-]*:/.test(el.textContent ?? "")) import("@/lib/emoji/customEmoji").then((m) => m.drawStatic(el, axiosInstance.get), () => {})
}
