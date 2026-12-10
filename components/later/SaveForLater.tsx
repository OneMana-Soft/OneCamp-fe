"use client"

import { memo, useEffect, useRef, useState } from "react"
import { springPop } from "@/lib/spring"
import { Button } from "@/components/ui/button"
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu"
import { MenuOnDemand } from "@/components/ui/menuOnDemandLazy"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { Bookmark, CalendarClock, Check, Clock, Trash2 } from "@/lib/icons"
import { type LaterTarget, useRemindMeWith } from "@/components/later/useRemindMe"
import { useSavedEntry } from "@/hooks/useLater"
import type { LaterItem } from "@/services/laterService"
import { reminderChoices, reminderLabel } from "@/lib/utils/later"
import { cn } from "@/lib/utils/helpers/cn"

export type { LaterTarget }

interface SaveForLaterProps {
  target: LaterTarget
  /** Lets a hover toolbar stay visible while the menu is open. */
  onOpenChange?: (open: boolean) => void
  className?: string
}

/**
 * Save for later, with an optional reminder. One button: a bookmark that
 * fills in once the thing is saved, opening a short menu. Saving with a
 * reminder is one click ("Tomorrow morning"), not a form.
 *
 * Every Inbox row has one (fluid-02). This part alone hears Later's list, so
 * when /later?state=open answers, a row's button draws again only if its own
 * entry changed; and its menu joins only when it opens (MenuOnDemand): a
 * closed Radix menu was some twenty components in each row.
 */
export function SaveForLaterButton(props: SaveForLaterProps) {
  const saved = useSavedEntry(props.target.itemType, props.target.itemId)
  return <SaveForLaterControl {...props} saved={saved} />
}

const SaveForLaterControl = memo(function LaterControl({
  target,
  saved,
  onOpenChange,
  className,
}: SaveForLaterProps & { saved: LaterItem | undefined }) {
  const { saveWith: saveNow, remind, done, remove, picking, remindMe, picker } = useRemindMeWith(target, saved)
  const [menuOpen, setMenuOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const label = saved ? "Saved for later" : "Save for later"

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
    } catch {
      // The request layer has said what went wrong.
    } finally {
      setBusy(false)
    }
  }

  const saveWith = (at: Date | null) => run(() => saveNow(at))

  // Saved is the bookmark filled in the accent, and it springs the moment it
  // fills (hub.md L4). No sparks: saving is routine. A bookmark already filled
  // when the page loads stands still.
  const trigger = useRef<HTMLButtonElement>(null)
  const wasSaved = useRef<boolean | null>(null)
  useEffect(() => {
    if (wasSaved.current === false && saved) springPop(trigger.current?.querySelector("svg"))
    wasSaved.current = Boolean(saved)
  }, [saved])

  return (
    <>
      <Tooltip>
        <MenuOnDemand
          onOpenChange={(open) => {
            setMenuOpen(open)
            onOpenChange?.(open)
          }}
          modal={false}
          menu={(onDemand) => {
            const now = new Date()
            return (
              // Each choice on one line: "Tomorrow morning" wrapped to a 52px row (QA F-38). 280, not 264: its time,
              // "Thu 9:00 AM", ran 6px past the column the others end on, and a Wednesday's is wider still (D1 N2).
              <DropdownMenuContent {...onDemand} align="end" className="w-[280px]">
                <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                  {saved
                    ? saved.remind_at
                      ? `Saved. Reminder: ${reminderLabel(new Date(saved.remind_at), now).text}`
                      : "Saved for later"
                    : "Save for later"}
                </DropdownMenuLabel>
                {!saved && (
                  <DropdownMenuItem onSelect={() => saveWith(null)}>
                    <Bookmark className="h-4 w-4" />
                    Save, no reminder
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                  {saved ? "Change the reminder" : "Save and remind me"}
                </DropdownMenuLabel>
                {reminderChoices(now).map((c) => (
                  <DropdownMenuItem key={c.key} onSelect={() => saveWith(c.at)}>
                    <Clock className="h-4 w-4" />
                    <span className="flex-1 whitespace-nowrap">{c.label}</span>
                    <span className="ml-3 whitespace-nowrap text-xs tabular-nums text-muted-foreground">{c.hint}</span>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem onSelect={remindMe}>
                  <CalendarClock className="h-4 w-4" />
                  Pick a date and time…
                </DropdownMenuItem>
                {saved && (
                  <>
                    {saved.remind_at && (
                      <DropdownMenuItem onSelect={() => run(() => remind(saved.id, null))}>
                        <Clock className="h-4 w-4" />
                        Remove the reminder
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => run(() => done(saved.id, true))}>
                      <Check className="h-4 w-4" />
                      Mark done
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => run(() => remove(saved.id))}>
                      <Trash2 className="h-4 w-4" />
                      Remove from Later
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            )
          }}
        >
          <TooltipTrigger asChild>
            <Button
              ref={trigger}
              type="button"
              variant="ghost"
              size="icon"
              aria-label={label}
              aria-pressed={Boolean(saved)}
              // Its own save runs: busy (the layer's spinner, a second press blocked), not disabled, which is "not yet".
              busy={busy}
              data-saved={saved ? "" : undefined}
              // While its menu or Remind me is open, ink: not a second orange thing beside Set reminder.
              data-tone={menuOpen || picking ? "neutral" : undefined}
              className={cn(
                "h-8 w-8 rounded-md text-ink-3 hover:text-foreground",
                saved && "text-brand hover:text-brand [&_svg]:fill-current [&_svg]:!text-brand",
                className,
              )}
            >
              <Bookmark className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
        </MenuOnDemand>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      {picker}
    </>
  )
})
