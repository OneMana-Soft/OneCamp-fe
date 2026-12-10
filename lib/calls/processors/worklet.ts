// What the call's sound processors (noise.ts's RNNoise, studio.ts's Studio
// sound) share: their worklet modules, added once to each audio context, and
// their WebAssembly, fetched once per page.

import { once } from "@/lib/lazy/once"

/** RNNoise's library: its worklet node, and the SIMD check both models' loads use. */
export const noiseLib = once(() => import("@sapphi-red/web-noise-suppressor"))

/** A model's WebAssembly, fetched once per page: the SIMD build where the browser runs SIMD (the library's own check). */
export const wasmOnce = (urls: { url: string; simdUrl: string }): (() => Promise<ArrayBuffer>) =>
  once(async () => (await noiseLib()).loadRnnoise(urls))

const added = new WeakMap<BaseAudioContext, Map<string, Promise<void>>>()

/** An AudioWorklet module, added once to a context; one that failed to add is tried again next time. */
export function addWorklet(ctx: BaseAudioContext, url: string): Promise<void> {
  let mods = added.get(ctx)
  if (!mods) added.set(ctx, (mods = new Map()))
  let p = mods.get(url)
  if (!p) {
    p = ctx.audioWorklet.addModule(url).catch((e: unknown) => {
      mods.delete(url)
      throw e
    })
    mods.set(url, p)
  }
  return p
}
