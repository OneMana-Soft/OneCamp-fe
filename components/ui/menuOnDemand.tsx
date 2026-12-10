"use client"

import * as React from "react"

import type { DropdownMenu, DropdownMenuTrigger, pressHandlers } from "@/components/ui/dropdown-menu"

/** What the menu's content takes: focus on its first item when keys opened it, and back to the button after. */
export interface OnDemandContentProps {
  /**
   * The menu's id, which the button names in aria-controls while it is open, as
   * Radix's own trigger does: the button a person and a screen reader meet is
   * the caller's, not Radix's (a hidden box here), and what opens a menu from
   * its button and reads it (the message keys' A, through Save for later) finds
   * it by that name.
   */
  id: string
  onOpenAutoFocus: (event: Event) => void
  onCloseAutoFocus: (event: Event) => void
  onInteractOutside: () => void
}

type Button = React.ReactElement<React.ButtonHTMLAttributes<HTMLButtonElement> & { ref?: React.Ref<HTMLButtonElement> }>

/** What MenuOnDemand takes (components/ui/menuOnDemandLazy, the part every caller draws). */
export interface MenuOnDemandProps {
  children: Button
  menu: (props: OnDemandContentProps) => React.ReactNode
  onOpenChange?: (open: boolean) => void
  modal?: boolean
  className?: string
}

/**
 * The dropdown's parts, handed in by the button's side, which every caller's
 * chunk holds already. Imported here, this lazy chunk reached Radix's menu
 * code, and the bundler cut the shared chunks again round that new reach.
 */
export interface MenuParts {
  DropdownMenu: typeof DropdownMenu
  DropdownMenuTrigger: typeof DropdownMenuTrigger
  pressHandlers: typeof pressHandlers
}

/** One menu's state, kept by the button's side (components/ui/menuOnDemandLazy) and read here. */
export interface MenuHeld {
  props: MenuOnDemandProps
  open: boolean
  set: (next: boolean) => void
  button: React.MutableRefObject<HTMLButtonElement | null>
  outside: React.MutableRefObject<boolean>
  viaKeys: React.MutableRefObject<boolean>
  held: React.MutableRefObject<boolean>
  /** The open menu's id (OnDemandContentProps.id). */
  menuId: string
  parts: MenuParts
}

/**
 * MenuOnDemand's code, loaded once for every caller (a lazy chunk): the
 * button's handlers and the menu. Functions, not components, so a menu is the
 * one component it was in each row, and its hooks stay with the button's side.
 */
export function wireButton({ props: { children }, open, set, button, viaKeys, held, menuId, parts }: MenuHeld): React.ReactElement {
  const own = children.props
  // Opens as every menu does (Press): on the press, or on a phone on the tap's
  // click, so the sheet that rises under the finger isn't chosen by its lift.
  // Its handlers go on the button cloned here, after the button's own, as
  // Press's Slot put them: Press, Slot and SlotClone were three components more in each task row.
  const press = parts.pressHandlers<HTMLButtonElement>(held, open, {
    onPointerDown: (e) => {
      viaKeys.current = false
      if (e.defaultPrevented || e.button !== 0 || e.ctrlKey) return
      if (!open) e.preventDefault()
      set(!open)
    },
  })
  return React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
    ref: (el: HTMLButtonElement | null) => {
      button.current = el
      const r = own.ref
      if (typeof r === "function") r(el)
      else if (r) (r as React.MutableRefObject<HTMLButtonElement | null>).current = el
    },
    "aria-haspopup": "menu",
    // The button's own wins, as over Press's Slot.
    "aria-expanded": own["aria-expanded"] ?? open,
    "aria-controls": own["aria-controls"] ?? (open ? menuId : undefined),
    "data-state": open ? "open" : "closed",
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      own.onPointerDown?.(e)
      press.onPointerDown(e)
    },
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
      own.onClick?.(e)
      press.onClick(e)
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => {
      own.onKeyDown?.(e)
      if (e.defaultPrevented || !["Enter", " ", "ArrowDown"].includes(e.key)) return
      e.preventDefault()
      viaKeys.current = true
      set(true)
    },
  })
}

/** The menu while it is in the tree: Radix's root on the button's box, and the caller's content. */
export function drawMenu({ props: { menu, modal }, open, set, button, outside, viaKeys, menuId, parts: { DropdownMenu, DropdownMenuTrigger } }: MenuHeld): React.ReactNode {
  return (
    <DropdownMenu open={open} onOpenChange={set} modal={modal}>
      {/* Radix's trigger names the menu by the same id as the button, so no name points at nothing. */}
      <DropdownMenuTrigger asChild aria-controls={open ? menuId : undefined}>
        <span aria-hidden="true" tabIndex={-1} className="pointer-events-none absolute inset-0" />
      </DropdownMenuTrigger>
      {menu({
        id: menuId,
        // It mounts on the opening key, so Radix never hears that key and focuses no item.
        // An item of any kind: a reminder's choices are menuitemradio.
        onOpenAutoFocus: (event) => {
          if (!viaKeys.current) return
          event.preventDefault()
          ;(event.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('[role^="menuitem"]:not([data-disabled])')?.focus()
        },
        onInteractOutside: () => void (outside.current = true),
        onCloseAutoFocus: (event) => {
          event.preventDefault()
          if (!outside.current) button.current?.focus()
        },
      })}
    </DropdownMenu>
  )
}
