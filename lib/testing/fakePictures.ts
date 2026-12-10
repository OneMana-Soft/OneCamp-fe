// A browser's pictures for tests, as jsdom loads none: each `new Image()`
// answers on the next microtask, loaded, or failed (a 404) where fails says
// so. hold() keeps every answer back until release(), to see what is drawn
// before a picture has loaded. vi.unstubAllGlobals() takes it away.
import { vi } from "vitest"

export function fakePictures(fails: (url: string) => boolean = () => false) {
  const held: (() => void)[] = []
  let holding = false
  class FakeImage {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    set src(url: string) {
      const answer = () => (fails(url) ? this.onerror : this.onload)?.()
      if (holding) held.push(answer)
      else queueMicrotask(answer)
    }
  }
  vi.stubGlobal("Image", FakeImage)
  return {
    hold: () => {
      holding = true
    },
    release: () => {
      holding = false
      held.splice(0).forEach((answer) => answer())
    },
  }
}
