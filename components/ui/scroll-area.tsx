"use client"

import * as React from "react"
import * as ScrollAreaPrimitive from "@radix-ui/react-scroll-area"

import { cn } from "@/lib/utils/helpers/cn"

// What the caller draws in the scroll area, handed past its frame (fluid-13,
// V-1828): Radix's Root composes its ref with a callback it makes as it
// renders, so every render of it let the old ref go and took the new one in
// the commit (its node set to null, then back), and React drew once more for
// nothing. The search page draws its body in a ScrollArea, so each key cost
// an empty commit (12 of the phone's 58 for "launch email"). Now new children
// draw in the body alone, through this context; the frame (Root, Viewport,
// scrollbar) draws again only when its own props change.
const ScrollAreaBody = React.createContext<React.ReactNode>(null)

function ScrollAreaBodyView() {
  return <>{React.useContext(ScrollAreaBody)}</>
}

type ScrollAreaProps = React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.Root>

const ScrollAreaFrame = React.memo(
  React.forwardRef<React.ElementRef<typeof ScrollAreaPrimitive.Root>, Omit<ScrollAreaProps, "children">>(({ className, ...props }, ref) => (
    <ScrollAreaPrimitive.Root
      ref={ref}
      className={cn("relative overflow-hidden", className)}
      {...props}
    >
      <ScrollAreaPrimitive.Viewport className="h-full w-full rounded-[inherit]">
        <ScrollAreaBodyView />
      </ScrollAreaPrimitive.Viewport>
      <ScrollBar />
      <ScrollAreaPrimitive.Corner />
    </ScrollAreaPrimitive.Root>
  )),
)
ScrollAreaFrame.displayName = "ScrollAreaFrame"

const ScrollArea = React.forwardRef<React.ElementRef<typeof ScrollAreaPrimitive.Root>, ScrollAreaProps>(({ children, ...props }, ref) => (
  <ScrollAreaBody.Provider value={children}>
    <ScrollAreaFrame ref={ref} {...props} />
  </ScrollAreaBody.Provider>
))
ScrollArea.displayName = ScrollAreaPrimitive.Root.displayName

const ScrollBar = React.forwardRef<
  React.ElementRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>,
  React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>
>(({ className, orientation = "vertical", ...props }, ref) => (
  <ScrollAreaPrimitive.ScrollAreaScrollbar
    ref={ref}
    orientation={orientation}
    className={cn(
      "flex touch-none select-none transition-colors",
      orientation === "vertical" &&
        "h-full w-2.5 border-l border-l-transparent p-[1px]",
      orientation === "horizontal" &&
        "h-2.5 flex-col border-t border-t-transparent p-[1px]",
      className
    )}
    {...props}
  >
    <ScrollAreaPrimitive.ScrollAreaThumb className="relative flex-1 rounded-full bg-border" />
  </ScrollAreaPrimitive.ScrollAreaScrollbar>
))
ScrollBar.displayName = ScrollAreaPrimitive.ScrollAreaScrollbar.displayName

export { ScrollArea, ScrollBar }
