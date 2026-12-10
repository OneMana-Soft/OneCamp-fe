"use client"

import * as React from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { watchMore } from "@/components/ui/moreMarks"

/**
 * The dialog the tables' lazy sheets open (airtable-17: the bases' sheets and
 * the record templates): ResponsiveDialog's computer layout, which on a phone
 * is already a sheet with its footer pinned (app/phone.css C5d). Built from
 * the dialog the tables pages load first, not ResponsiveDialog: that one isn't
 * in their first load, so a new chunk that imported it re-cut the chunks of
 * the other sheets that do (the list's trash and import). The body between
 * the header and the footer is the one scroller (app/overlay.css), and says
 * when it has more above or below (moreMarks). Closing it, by Escape, the
 * scrim or a button, is onClose.
 */
export function SheetDialog({
  title,
  description,
  footer,
  onClose,
  wide,
  children,
}: {
  title: string
  description?: string
  footer: React.ReactNode
  onClose(): void
  wide?: boolean
  children: React.ReactNode
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size={wide ? "lg" : "sm"} data-overlay="float" data-overlay-holds-body="" {...(description ? {} : { "aria-describedby": undefined })}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <div ref={watchMore} data-overlay-body="" className="-mx-1 min-h-0 p-1">
          {children}
        </div>
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
