/**
 * A virtua list laid out in a test (the conversation's message list). jsdom
 * lays nothing out, so virtua measures a viewport of no size and draws only
 * what it is told to keep. virtua measures its viewport and its items through
 * ResizeObserver, and only elements that are laid out (an offsetParent): this
 * reports `viewport` px for a scroller (role="region") and `row` px for every
 * other element observed, and gives every element an offsetParent. A browser
 * reports a frame later (`sync: false`, a microtask here); `sync: true`
 * reports as an element is observed, for a test that renders and asserts in
 * one step. `relayout` measures everything again at a new row height, as
 * narrowing the list does; `undo` puts jsdom back.
 *
 * `scrolls: true` scrolls the scroller as a browser does (6 Dec 2026): it is
 * `viewport` px tall (clientHeight), its content as tall as the virtualiser's
 * own box (scrollHeight), a scrollTop set is held within them, and a change
 * fires a scroll event after the script that set it (a microtask here: a
 * browser fires it in the next frame, before that frame's animation frame
 * callbacks, which a jsdom timer could run ahead of). jsdom fires none, so a
 * list that scrolls itself into place never told its virtualiser it moved.
 */
export function layOutVirtua({ viewport, row, sync = false, scrolls = false }: { viewport: number; row: number; sync?: boolean; scrolls?: boolean }) {
    let rowPx = row
    const observers = new Set<FakeResizeObserver>()
    class FakeResizeObserver {
        els = new Set<Element>()
        constructor(private cb: ResizeObserverCallback) {
            observers.add(this)
        }
        observe(el: Element) {
            this.els.add(el)
            if (sync) this.report([el])
            else queueMicrotask(() => this.report([el]))
        }
        unobserve(el: Element) {
            this.els.delete(el)
        }
        disconnect() {
            this.els.clear()
            observers.delete(this)
        }
        report(els: Element[]) {
            const entries = els
                .filter((el) => this.els.has(el))
                .map((target) => ({ target, contentRect: { height: target.getAttribute("role") === "region" ? viewport : rowPx, width: 800 } }))
            if (entries.length) this.cb(entries as unknown as ResizeObserverEntry[], this as unknown as ResizeObserver)
        }
    }
    const wasObserver = globalThis.ResizeObserver
    const wasParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetParent")
    globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver
    Object.defineProperty(HTMLElement.prototype, "offsetParent", { configurable: true, get: () => document.body })
    const scrolled = ["clientHeight", "scrollHeight", "scrollTop"] as const
    const was = scrolled.map((k) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, k))
    if (scrolls) {
        const tops = new WeakMap<Element, number>()
        const isScroller = (el: Element) => el.getAttribute("role") === "region"
        // The virtualiser's box carries its height inline (its rows don't).
        const content = (el: Element) => {
            let px = 0
            el.querySelectorAll<HTMLElement>("*").forEach((e) => {
                if (e.style.height.endsWith("px")) px = Math.max(px, parseFloat(e.style.height))
            })
            return px
        }
        const clientHeight = (el: Element) => (isScroller(el) ? viewport : 0)
        const scrollHeight = (el: Element) => (isScroller(el) ? Math.max(viewport, content(el)) : 0)
        Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get(this: HTMLElement) { return clientHeight(this) } })
        Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get(this: HTMLElement) { return scrollHeight(this) } })
        Object.defineProperty(HTMLElement.prototype, "scrollTop", {
            configurable: true,
            get(this: HTMLElement) {
                return tops.get(this) ?? 0
            },
            set(this: HTMLElement, top: number) {
                const held = Math.min(Math.max(0, top), Math.max(0, scrollHeight(this) - clientHeight(this)))
                if (held === (tops.get(this) ?? 0)) return
                tops.set(this, held)
                queueMicrotask(() => this.dispatchEvent(new Event("scroll")))
            },
        })
    }
    return {
        relayout(px: number) {
            rowPx = px
            observers.forEach((o) => o.report([...o.els]))
        },
        undo() {
            globalThis.ResizeObserver = wasObserver
            if (wasParent) Object.defineProperty(HTMLElement.prototype, "offsetParent", wasParent)
            scrolled.forEach((k, i) => {
                const d = was[i]
                if (d) Object.defineProperty(HTMLElement.prototype, k, d)
                else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k]
            })
        },
    }
}
