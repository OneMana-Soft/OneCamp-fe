"use client"

import * as React from "react"

import { DropdownMenu, DropdownMenuTrigger, pressHandlers } from "@/components/ui/dropdown-menu"
import type { MenuHeld, MenuOnDemandProps } from "@/components/ui/menuOnDemand"
import { lazyChunk } from "@/lib/loadChunk"
import { cn } from "@/lib/utils/helpers/cn"

export type { MenuOnDemandProps, OnDemandContentProps } from "@/components/ui/menuOnDemand"

type Code = typeof import("@/components/ui/menuOnDemand")

const chunk = lazyChunk<Code>(() => import("@/components/ui/menuOnDemand"))
let code: Code | null = null
const PARTS = { DropdownMenu, DropdownMenuTrigger, pressHandlers }

/** Asks for the code (again after a failure), and tells `landed` once it is in. */
function ask(landed: () => void): void {
  if (code) return
  void chunk
    .use((cause) => console.warn("[MenuOnDemand] its code didn't load; the button opens its menu once it does:", cause))
    .then((m) => {
      if (!m) return
      code = m
      landed()
    })
}

/** MenuOnDemand's code, loaded: tests wait on it. */
export const loadMenuOnDemand = (): Promise<void> => new Promise((done) => (code ? done() : ask(done)))

/**
 * A dropdown menu in the tree only while it is open (F-1 #2: MenuProvider
 * ×120 on a board). It joins on a press, Enter, Space or ↓, anchored on the
 * button, and leaves after it closes, focus back on the button.
 *
 * `onOpenChange` hears it open and close (a hover toolbar stays while it is
 * open), `modal` is Radix's (false keeps the page under it live), and
 * `className` goes on the box round the button (a control hidden at a width
 * hides its box too, or the box keeps its gap in a row).
 *
 * Its handlers and its menu are code of their own (components/ui/menuOnDemand),
 * one lazy chunk for every caller, asked for when the first button draws.
 * Imported by each caller, that code was a copy in every chunk that drew one
 * (twelve, once Save for later and the Inbox's options drew it). This part
 * keeps the state and the box. Until the code is in, the button is drawn as it
 * will be, and a press or a key that opens the menu is kept: the menu draws
 * open when the code lands, on the same button.
 */
export function MenuOnDemand(props: MenuOnDemandProps) {
  const [open, setOpen] = React.useState(false)
  const [mounted, setMounted] = React.useState(false)
  const [, landed] = React.useReducer((n: number) => n + 1, 0)
  const button = React.useRef<HTMLButtonElement | null>(null)
  const outside = React.useRef(false)
  const viaKeys = React.useRef(false)
  const held = React.useRef(false)
  const leave = React.useRef<number | undefined>(undefined)
  const menuId = React.useId()
  React.useEffect(() => ask(landed), [])
  React.useEffect(() => () => window.clearTimeout(leave.current), [])

  const set = (next: boolean) => {
    window.clearTimeout(leave.current)
    if (next) {
      outside.current = false
      setMounted(true)
    } else {
      // Its way out first.
      leave.current = window.setTimeout(() => setMounted(false), 200)
    }
    setOpen(next)
    props.onOpenChange?.(next)
  }

  const m: MenuHeld = { props, open, set, button, outside, viaKeys, held, menuId, parts: PARTS }
  const own = props.children.props
  return (
    <span className={cn("relative inline-flex shrink-0", props.className)}>
      {code
        ? code.wireButton(m)
        : React.cloneElement(props.children, {
            "aria-haspopup": "menu",
            "aria-expanded": own["aria-expanded"] ?? open,
            onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
              own.onClick?.(e)
              if (e.defaultPrevented) return
              set(!open)
              ask(landed)
            },
            onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => {
              own.onKeyDown?.(e)
              if (e.defaultPrevented || !["Enter", " ", "ArrowDown"].includes(e.key)) return
              e.preventDefault()
              viaKeys.current = true
              set(true)
              ask(landed)
            },
          })}
      {mounted && code && code.drawMenu(m)}
    </span>
  )
}
