import { useCallback, type ForwardedRef } from "react"

// Marks a float's positioner and the page while it is up, for its sheet on a
// phone (app/overlay.css 8): a :has() tried every element for them. It says
// "closing" once every float up has begun to leave (app/phone.css C9).
const floats = new Set<HTMLElement>()
// Radix's popper swaps an open float's ref at each render, in one commit: no new placement.
const letGo = new Set<HTMLElement>()

function mark() {
  const html = document.documentElement
  if (!floats.size) html.removeAttribute("data-float")
  else html.setAttribute("data-float", [...floats].some((n) => n.dataset.state !== "closed") ? "open" : "closing")
}

// Animating these makes a box a fixed float's containing block.
const HOLDS = ["transform", "translate", "scale", "rotate", "filter", "perspective"]

function holdingAnimationsAbove(node: Element): Animation[] {
  if (typeof document.getAnimations !== "function") return []
  return document.getAnimations().filter((a) => {
    const effect = a.effect as KeyframeEffect | null
    const box = effect?.target
    return !!effect && !effect.pseudoElement && !!box && box !== node && box.contains(node) && a.timeline === document.timeline && a.playState === "running"
      && Number.isFinite(Number(effect.getComputedTiming().endTime)) && effect.getKeyframes().some((k) => HOLDS.some((p) => p in k))
  })
}

export function useFloatRef<T extends HTMLElement>(ref: ForwardedRef<T>) {
  return useCallback(
    (node: T | null) => {
      const set = (n: T | null) => (typeof ref === "function" ? ref(n) : ref && (ref.current = n))
      set(node)
      if (!node) return
      if (!letGo.delete(node)) {
        node.parentElement?.setAttribute("data-overlay-wrapper", "")
        // Finish a box's grow-in before the float is placed in it (e2e/newTaskTemplate).
        for (const a of holdingAnimationsAbove(node)) a.finish()
      }
      floats.add(node)
      mark()
      const leaving = new MutationObserver(mark)
      leaving.observe(node, { attributeFilter: ["data-state"] })
      return () => {
        set(null)
        leaving.disconnect()
        floats.delete(node)
        mark()
        letGo.add(node)
        queueMicrotask(() => letGo.delete(node))
      }
    },
    [ref],
  )
}
