"use client"

// Backgrounds and sound, one picker for the green room and the call: what is
// behind someone (none, a light or strong blur, a backdrop drawn in the camp
// palette, a picture of their own, a scene made from their words), their
// touch-up and low light, and how their microphone is cleaned up. Everything
// it offers runs on this device; a scene's words go to the workspace's model.

import * as React from "react"
import { AudioLines, Check, CircleSlash, ImagePlus, Loader2, Sparkles, Trash2, WandSparkles } from "@/lib/icons"
import type { Background, BackdropId, CallEffects, NoiseLevel, TouchUp } from "@/lib/calls/processors/effects"
import { BACKDROPS, NOISE_LEVELS, STUDIO_ACTING, STUDIO_SOUND, TOUCH_UPS, backgroundName } from "@/lib/calls/processors/effectsCopy"
import { Switch } from "@/components/ui/switch"
import type { PickerControls } from "./pickerControls"
import { cn } from "@/lib/utils/helpers/cn"

/** A background as a radio value, and back. Pure. */
export function valueOf(b: Background): string {
  if (b.kind === "blur") return `blur-${b.strength}`
  if (b.kind === "backdrop") return `backdrop-${b.id}`
  return b.kind
}
export function backgroundOf(value: string): Background {
  if (value === "blur-light" || value === "blur-strong") return { kind: "blur", strength: value === "blur-light" ? "light" : "strong" }
  if (value.startsWith("backdrop-")) return { kind: "backdrop", id: value.slice("backdrop-".length) as BackdropId }
  if (value === "picture" || value === "scene") return { kind: value }
  return { kind: "none" }
}

export interface EffectsPickerProps {
  /** The radio groups, segmented control, switch and person icon, from the surface that draws the chooser (pickerControls.ts). */
  controls: PickerControls
  effects: CallEffects
  onBackground: (b: Background) => void
  onNoise: (n: NoiseLevel) => void
  onTouchUp: (t: TouchUp) => void
  onLowLight: (on: boolean) => void
  /** Studio sound (studio.ts), and whether it is rebuilding this microphone's highs now. */
  onStudio: (on: boolean) => void
  studioActing?: boolean
  busy?: "camera" | "noise" | null
  /** Why backgrounds can't run in this browser, or null. */
  unavailable?: string | null
  /** The backdrops' pictures, drawn on first look (backdropUrl). */
  backdrop: (id: BackdropId) => Promise<string>
  /** One's own picture, if one is kept, and how to change or forget it. */
  picture: { url: string | null; onChoose: (file: File) => void; onForget: () => void; note?: string | null }
  /**
   * A scene made from words (AiBackground.tsx), where one may be made or one
   * is kept: onMake opens the composer (absent where the workspace's AI is
   * off), and the composer is drawn under the tiles, inline.
   */
  scene?: { url: string | null; onMake?: () => void; onForget: () => void; note?: string | null; composer?: React.ReactNode }
  /** Tiles to a row: three in a panel or a sheet, four in the green room's wider popover. */
  columns?: 3 | 4
  /** A quiet line under the options while something holds them (the CPU watch). */
  note?: string | null
}

// The chosen tile's ring sits outside it, 2 px of light past 2 px of the
// surface: inset, a light ring vanished on the pale backdrops. Focus is a
// brand outline in that same band, the light ring drawn in against the tile
// while it shows (V-863: the light ring had won over the focus ring).
// scroll-mt-5: brought into view (Use this, the arrows), a tile stops clear of the scroll area's top edge, its rings whole.
const TILE =
  "group relative flex aspect-video w-full scroll-mt-5 items-end overflow-hidden rounded-[10px] border border-white/[0.08] bg-white/[0.06] text-left outline-none ring-offset-2 ring-offset-[#131416] transition-[box-shadow,background-color] duration-150 hover:bg-white/[0.10] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand focus-visible:ring-offset-0 data-[state=checked]:ring-2 data-[state=checked]:ring-[#EEEEF0] disabled:cursor-not-allowed disabled:opacity-50"
const TILE_NAME = "relative m-1 truncate rounded-[6px] bg-black/55 px-1.5 py-0.5 text-micro font-medium text-[#EEEEF0]"

export function EffectsPicker(p: EffectsPickerProps) {
  const { RadioGroup: RadioGroupPrimitive, SegmentedControl, User } = p.controls
  const headingId = React.useId()
  const noiseId = React.useId()
  const lookId = React.useId()
  const file = React.useRef<HTMLInputElement>(null)
  const off = !!p.unavailable
  return (
    <div className="space-y-5" data-effects-picker="">
      <section aria-labelledby={headingId}>
        <h3 id={headingId} className="mb-2 flex items-center gap-1.5 text-ui-sm font-medium text-[#EEEEF0]">
          Background
          {p.busy === "camera" ? <Loader2 className="size-3.5 animate-spin text-ink-3" aria-label="Putting it on" /> : null}
        </h3>
        {off ? (
          <p className="mb-2 text-meta text-ink-3" data-effects-unavailable="">
            {p.unavailable}
          </p>
        ) : null}
        <RadioGroupPrimitive.Root
          aria-labelledby={headingId}
          value={valueOf(p.effects.background)}
          onValueChange={(v) => {
            if (v === "picture" && !p.picture.url) file.current?.click()
            else if (v === "scene" && !p.scene?.url) p.scene?.onMake?.()
            else p.onBackground(backgroundOf(v))
          }}
          className={cn("grid gap-2", p.columns === 4 ? "grid-cols-4" : "grid-cols-3")}
          disabled={off}
        >
          <RadioGroupPrimitive.Item value="none" className={TILE} aria-label="No effect">
            <span className="absolute inset-0 grid place-items-center text-ink-3 [&_svg]:size-5">
              <CircleSlash aria-hidden />
            </span>
            <span className={TILE_NAME}>None</span>
          </RadioGroupPrimitive.Item>
          {(["light", "strong"] as const).map((strength) => (
            <RadioGroupPrimitive.Item key={strength} value={`blur-${strength}`} className={TILE} aria-label={backgroundName({ kind: "blur", strength })}>
              {/* A room's shape behind a person, softened as much as the blur would. */}
              <span aria-hidden className={cn("absolute inset-0 bg-[linear-gradient(120deg,#3B7DDD_0%,#0E97A6_45%,#2F9E5B_100%)] opacity-70", strength === "light" ? "blur-[3px]" : "blur-[8px]")} />
              <span aria-hidden className="absolute inset-0 grid place-items-center text-white/90 [&_svg]:size-6">
                <User />
              </span>
              <span className={TILE_NAME}>{strength === "light" ? "Light blur" : "Strong blur"}</span>
            </RadioGroupPrimitive.Item>
          ))}
          {BACKDROPS.map((b) => (
            <RadioGroupPrimitive.Item key={b.id} value={`backdrop-${b.id}`} className={TILE} aria-label={b.name}>
              <BackdropThumb id={b.id} draw={p.backdrop} />
              <span className={TILE_NAME}>{b.name}</span>
            </RadioGroupPrimitive.Item>
          ))}
          <KeptTile Item={RadioGroupPrimitive.Item} value="picture" url={p.picture.url} icon={<ImagePlus />} names={["Your picture", "Add yours", "Add a picture of your own"]} />
          {p.scene && (p.scene.url || p.scene.onMake) ? <KeptTile Item={RadioGroupPrimitive.Item} value="scene" url={p.scene.url} icon={<WandSparkles />} names={["Your scene", "Make one", "Make a background from words"]} /> : null}
        </RadioGroupPrimitive.Root>
        <input
          ref={file}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ""
            if (f) p.picture.onChoose(f)
          }}
        />
        {p.picture.url ? <KeptLinks again="Change your picture" onAgain={() => file.current?.click()} onForget={p.picture.onForget} /> : null}
        {p.picture.note ? <p className="mt-1.5 text-meta text-ink-3">{p.picture.note}</p> : null}
        {p.scene?.url ? <KeptLinks again="Make another" onAgain={p.scene.onMake} onForget={p.scene.onForget} forget="Remove your scene" /> : null}
        {p.scene?.note ? <p className="mt-1.5 text-meta text-ink-3">{p.scene.note}</p> : null}
        {p.scene?.composer}
      </section>

      {/* Generated backgrounds join the Background tiles above; the touch-up and low light are the same camera's. */}
      <section aria-labelledby={lookId} className="space-y-3">
        <h3 id={lookId} className="flex items-center gap-1.5 text-ui-sm font-medium text-[#EEEEF0] [&_svg]:size-4">
          <Sparkles aria-hidden className="text-ink-3" />
          Touch-up and light
        </h3>
        <div className="space-y-2">
          <span className="flex min-w-0 flex-col">
            <span id={`${lookId}-touch-up`} className="text-ui-sm text-[#EEEEF0]">
              Touch-up
            </span>
            <span id={`${lookId}-touch-up-detail`} className="text-meta text-ink-3">
              Softens skin. Your eyes and edges stay sharp.
            </span>
          </span>
          <SegmentedControl
            aria-labelledby={`${lookId}-touch-up`}
            aria-describedby={`${lookId}-touch-up-detail`}
            value={p.effects.touchUp}
            onValueChange={p.onTouchUp}
            options={TOUCH_UPS.map((t) => ({ value: t.level, label: t.name }))}
            disabled={off}
          />
        </div>
        <label className="flex min-h-11 items-center justify-between gap-3">
          <span className="flex min-w-0 flex-col">
            <span className="text-ui-sm text-[#EEEEF0]">Low light</span>
            <span id={`${lookId}-low-light`} className="text-meta text-ink-3">
              Brightens you when your room is dark.
            </span>
          </span>
          <Switch aria-label="Low light" aria-describedby={`${lookId}-low-light`} checked={p.effects.lowLight} onCheckedChange={p.onLowLight} disabled={off} />
        </label>
      </section>

      <section aria-labelledby={noiseId}>
        <h3 id={noiseId} className="mb-2 flex items-center gap-1.5 text-ui-sm font-medium text-[#EEEEF0] [&_svg]:size-4">
          <AudioLines aria-hidden className="text-ink-3" />
          Noise reduction
          {p.busy === "noise" ? <Loader2 className="size-3.5 animate-spin text-ink-3" aria-label="Changing it" /> : null}
        </h3>
        <RadioGroupPrimitive.Root aria-labelledby={noiseId} value={p.effects.noise} onValueChange={(v) => p.onNoise(v as NoiseLevel)} className="space-y-1">
          {NOISE_LEVELS.map((n) => (
            <RadioGroupPrimitive.Item
              key={n.level}
              value={n.level}
              className="group flex min-h-11 w-full items-start gap-2.5 rounded-[10px] px-2 py-2 text-left outline-none hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-brand data-[state=checked]:bg-white/[0.07]"
              aria-describedby={`${noiseId}-${n.level}`}
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-ui-sm text-[#EEEEF0]">{n.name}</span>
                <span id={`${noiseId}-${n.level}`} className="text-meta text-ink-3">
                  {n.detail}
                </span>
              </span>
              {/* The chosen level is the lit row, marked with a check (a row, not a circle). */}
              <RadioGroupPrimitive.Indicator className="mt-0.5 shrink-0 text-[#EEEEF0] [&_svg]:size-4">
                <Check aria-hidden />
              </RadioGroupPrimitive.Indicator>
            </RadioGroupPrimitive.Item>
          ))}
        </RadioGroupPrimitive.Root>
        {/* Studio sound comes after the noise is gone, so never with Off (for music). */}
        <label className="mt-1 flex min-h-11 items-center justify-between gap-3 px-2">
          <span className="flex min-w-0 flex-col">
            <span className="text-ui-sm text-[#EEEEF0]">{STUDIO_SOUND.name}</span>
            <span id={`${noiseId}-studio`} className="text-meta text-ink-3">
              {STUDIO_SOUND.detail}
            </span>
            {p.studioActing && p.effects.studio ? (
              <span className="mt-0.5 flex items-center gap-1.5 text-meta text-[#8FD8B0]" data-studio-acting="">
                {/* StatusDot's 6px dot as a circle: importing ui/statusWord would copy it into this lazy chunk. */}
                <svg aria-hidden="true" viewBox="0 0 6 6" className="size-1.5 shrink-0 fill-current">
                  <circle cx="3" cy="3" r="3" />
                </svg>
                {STUDIO_ACTING}
              </span>
            ) : null}
          </span>
          <Switch
            aria-label={STUDIO_SOUND.name}
            aria-describedby={`${noiseId}-studio`}
            checked={p.effects.studio}
            onCheckedChange={p.onStudio}
            disabled={p.effects.noise === "off"}
          />
        </label>
      </section>

      {p.note ? (
        <p className="-mt-3 text-meta text-ink-3" role="status" data-effects-note="">
          {p.note}
        </p>
      ) : null}

      <p className="text-meta text-ink-3" data-effects-on-device="">
        Effects run on this device. Nothing you show or say is sent anywhere to make them.
      </p>
    </div>
  )
}

/** A tile for a picture kept on this device (one's own, or a scene): its thumb once kept, else an icon offering to add one. */
function KeptTile({ Item, value, url, icon, names: [kept, empty, offer] }: { Item: PickerControls["RadioGroup"]["Item"]; value: "picture" | "scene"; url: string | null; icon: React.ReactNode; names: [string, string, string] }) {
  return (
    <Item value={value} className={TILE} aria-label={url ? kept : offer}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- a data URL on this device, never optimised
        <img src={url} alt="" className="absolute inset-0 size-full object-cover" />
      ) : (
        <span aria-hidden className="absolute inset-0 grid place-items-center text-ink-3 [&_svg]:size-5">
          {icon}
        </span>
      )}
      <span className={TILE_NAME}>{url ? kept : empty}</span>
    </Item>
  )
}

/** Under the tiles, for a kept picture or scene: another in its place (where one can be had), or remove it. */
function KeptLinks({ again, onAgain, onForget, forget }: { again: string; onAgain?: () => void; onForget: () => void; forget?: string }) {
  return (
    <div className="mt-2 flex items-center gap-3 text-meta">
      {onAgain ? (
        <button type="button" className="min-h-8 text-ink-2 underline-offset-2 hover:text-[#EEEEF0] hover:underline focus-visible:outline-2 focus-visible:outline-brand max-md:min-h-11" onClick={onAgain}>
          {again}
        </button>
      ) : null}
      <button type="button" aria-label={forget} className="inline-flex min-h-8 items-center gap-1 text-ink-3 hover:text-[#EEEEF0] focus-visible:outline-2 focus-visible:outline-brand max-md:min-h-11 [&_svg]:size-3.5" onClick={onForget}>
        <Trash2 aria-hidden />
        Remove it
      </button>
    </div>
  )
}

/** A backdrop's picture, drawn the first time the picker shows it. */
function BackdropThumb({ id, draw }: { id: BackdropId; draw: (id: BackdropId) => Promise<string> }) {
  const [url, setUrl] = React.useState<string | null>(null)
  React.useEffect(() => {
    let live = true
    draw(id)
      .then((u) => live && setUrl(u))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [id, draw])
  // eslint-disable-next-line @next/next/no-img-element -- drawn on this device as a blob, never optimised
  return url ? <img src={url} alt="" className="absolute inset-0 size-full object-cover" /> : <span aria-hidden className="absolute inset-0 animate-pulse bg-white/[0.04]" />
}
