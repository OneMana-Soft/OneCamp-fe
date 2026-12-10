"use client"

// A COPY of components/ui/input.tsx (Input), components/ui/inputSizing.ts,
// components/ui/label.tsx (Label) and lucide's History icon as lib/icons hands
// it out (lucide-react/dist/esm/icons/history.js), for TableVersions' name
// field and its empty state. Why a copy (MAIN 02:5x 3 Dec, W2's import-edge
// cut): the trash's chunk importing the originals put them in one more chunk
// group, and Turbopack regrouped them in the chunks the guest pages and the
// app's home share. This copy rides in the trash's own lazy chunk and keeps
// those modules off those chunk groups, and off every first load.
// versionFields.test.tsx draws each original and its copy with the same props
// and goes red when an original changes and its copy doesn't.

import * as React from "react"
import * as LabelPrimitive from "@radix-ui/react-label"
import { cva, type VariantProps } from "class-variance-authority"
import { createLucideIcon } from "lucide-react"

import { cn } from "@/lib/utils/helpers/cn"

// components/ui/inputSizing.ts: a height the caller wrote with no breakpoint: h-8, h-10, h-[30px], !h-8.
const OWN_HEIGHT = /(?:^|\s)!?h-[^\s:]+(?=\s|$)/

/**
 * components/ui/inputSizing.ts: a field's height, given the caller's classes.
 * None of its own: 44px on a phone and under a finger at any width, 32px from
 * md up with a mouse. One the caller writes holds from md up with a mouse;
 * below md, and under a finger, a standalone field keeps 44px. `dense`: the
 * caller's height at every width, or 32px.
 */
function inputSizing(className: string | undefined, dense: boolean | undefined) {
  const own = OWN_HEIGHT.test(className ?? "")
  if (dense) return own ? "" : "h-8"
  return own ? "max-md:h-11 pointer-coarse:h-11" : "h-11 md:h-8 pointer-coarse:h-11"
}

// components/ui/input.tsx: the look and the states, without a height
// (inputSizing gives that): design v3's field, 14px text from md (16px on a
// phone, so iOS does not zoom), 10px in.
const BASE =
  "field-surface flex w-full rounded-md px-2.5 py-1 text-base file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground md:text-sm"

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input"> & { dense?: boolean }>(
  ({ className, type, dense, ...props }, ref) => {
    return <input type={type} className={cn(BASE, inputSizing(className, dense), className)} ref={ref} {...props} />
  }
)
Input.displayName = "Input"

// components/ui/label.tsx.
const labelVariants = cva("text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70")

const Label = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> & VariantProps<typeof labelVariants>
>(({ className, ...props }, ref) => <LabelPrimitive.Root ref={ref} className={cn(labelVariants(), className)} {...props} />)
Label.displayName = LabelPrimitive.Root.displayName

// lucide-react/dist/esm/icons/history.js (lucide-react 0.474.0, ISC), drawn by lucide's own createLucideIcon.
const History = createLucideIcon("History", [
  ["path", { d: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8", key: "1357e3" }],
  ["path", { d: "M3 3v5h5", key: "1xhq8a" }],
  ["path", { d: "M12 7v5l4 2", key: "1fdv2h" }],
])

export { History, Input, Label }
