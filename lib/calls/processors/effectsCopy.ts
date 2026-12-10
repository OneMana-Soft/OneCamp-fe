// The words for the effects' choices (effects.ts), for the picker and its
// notices: loaded with the picker, none of a call's first load.

import type { BackdropId, Background, NoiseLevel, TouchUp } from "./effects"

export const BACKDROPS: readonly { id: BackdropId; name: string }[] = [
  { id: "moss", name: "Meadow" },
  { id: "sun", name: "Sunrise" },
  { id: "lake", name: "Lagoon" },
  { id: "sky", name: "Open sky" },
  { id: "dusk", name: "Dusk" },
  { id: "berry", name: "Berry" },
]

export const NOISE_LEVELS: readonly { level: NoiseLevel; name: string; detail: string }[] = [
  { level: "standard", name: "Standard", detail: "Your browser's own noise reduction" },
  { level: "strong", name: "Strong", detail: "Removes typing, traffic and fans, on this device" },
  { level: "off", name: "Off", detail: "Your sound as it is, for music" },
]

export const TOUCH_UPS: readonly { level: TouchUp; name: string }[] = [
  { level: "off", name: "Off" },
  { level: "subtle", name: "Subtle" },
  { level: "smooth", name: "Smooth" },
]

/** The words for a background, for a menu or a notice. Pure. */
export function backgroundName(b: Background): string {
  switch (b.kind) {
    case "none":
      return "No effect"
    case "blur":
      return b.strength === "light" ? "Light blur" : "Strong blur"
    case "backdrop":
      return BACKDROPS.find((d) => d.id === b.id)?.name ?? "Backdrop"
    case "picture":
      return "Your picture"
    case "scene":
      return "Your scene"
  }
}

/** Studio sound's switch: its name and its line. */
export const STUDIO_SOUND = { name: "Studio sound", detail: "Fuller voice from Bluetooth headsets, on this device" } as const
/** Said under it while it is rebuilding this microphone's highs (the microphone is narrowband). */
export const STUDIO_ACTING = "Filling out your headset's voice now"
