// A COPY of components/ui/graphics/Faces.tsx, as TableVersions draws it, with
// what it reaches of components/ui/graphics/IdentityMark.tsx (its avatar),
// lib/utils/getNameInitials.ts and lib/utils/getAvatarColor.ts (avatarSeed, of
// a name). Why a copy (MAIN 02:5x 3 Dec, W2's import-edge cut): the trash's
// chunk importing the originals put them in one more chunk group, and
// Turbopack regrouped IdentityMark, getNameInitials and getAvatarColor, which
// moved the app layout's chunks on every route. This copy rides in the trash's
// own lazy chunk and keeps those modules off the layout's chunk groups, and off
// every first load. versionFaces.test.tsx draws the original and this copy with
// the same people and goes red when the original changes and the copy doesn't.
//
// No ui/avatar.tsx either (MAIN 19:3x 3 Dec): the original avatar is
// ui/avatar's Avatar and AvatarFallback, and importing them here made the
// trash's lazy group reach avatar.tsx, a shared-core module the app layout's
// chunk groups hold. One group more re-keyed its bucket and re-cut the layout
// (W2G2's probe), with no byte copied. Lazy chunks never import the shared
// core, so AvatarMark writes those two spans out itself, with the classes and
// attributes they render, as it does Faces; the parity test compares them.

import type { CSSProperties } from "react"

import { hueFor } from "@/lib/campHue"
import { avatarHueClass } from "@/components/ui/graphics/hues"

// lib/utils/getNameInitials.ts: up to two uppercase initials for a display name.
const getNameInitials = (userName: string | undefined | null): string => {
  if (!userName) return ""

  const parts = userName.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return ""

  const firstInitial = (parts[0]?.[0] ?? "").toUpperCase()
  const lastInitial = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "").toUpperCase() : ""

  return firstInitial + lastInitial
}

// lib/utils/getAvatarColor.ts's avatarSeed, given a name (all Faces gives it):
// the display name, the seed every avatar keys a person by.
const avatarSeed = (name: string): string => name.trim()

/**
 * components/ui/graphics/IdentityMark.tsx's avatar, as Faces asks for it: no
 * photo, no colour picked, decorative (the face's tooltip names the person).
 * Exported for app/personHue.test.ts, which scans every <AvatarMark> by this
 * name, as it does every <IdentityMark>: a face is keyed by avatarSeed.
 *
 * The two spans are ui/avatar.tsx's Avatar and AvatarFallback as
 * IdentityMark renders them, their classes already merged by its cn: Avatar's
 * shrink-0 moves to the end, and the hue's text-white drops the fallback's
 * text-muted-foreground. No photo, so no AvatarImage, and nothing ever marks
 * the root data-avatar-loaded; the fallback keeps the class that would hide it.
 */
export function AvatarMark({ id, size, label }: { variant: "avatar"; id: string; size: number; label: string }) {
  const h = hueFor(id)
  const style: CSSProperties = { width: size, height: size }
  return (
    <span className="relative flex h-10 w-10 overflow-hidden rounded-full shrink-0" aria-hidden style={style} data-hue={h}>
      <span
        className={`flex h-full w-full items-center justify-center rounded-full bg-sidebar-accent [[data-avatar-loaded]>&]:hidden ${avatarHueClass(h)} leading-none`}
        style={{ fontSize: Math.max(9, Math.round(size * 0.375)) }}
      >
        {/* Two initials from 28px, one below 24 (design v3). */}
        {size < 24 ? getNameInitials(label).slice(0, 1) : getNameInitials(label)}
      </span>
    </span>
  )
}

/**
 * People as a row of faces (design v3): up to max of them, 20px unless said,
 * overlapping on a ring of the surface, each named by its tooltip.
 */
export function Faces({ people, size = 20, max = 3 }: { people: { user_uuid: string; name: string }[]; size?: number; max?: number }) {
  if (people.length === 0) return null
  return (
    <span className="flex -space-x-1.5">
      {people.slice(0, max).map((p) => (
        <span key={p.user_uuid} className="rounded-full ring-2 ring-background" title={p.name}>
          <AvatarMark variant="avatar" size={size} id={avatarSeed(p.name)} label={p.name} />
        </span>
      ))}
    </span>
  )
}
