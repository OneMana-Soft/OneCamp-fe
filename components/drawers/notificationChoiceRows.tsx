"use client"

import { AtSign, Bell, BellOff } from "@/lib/icons"
import { SheetGroup } from "@/components/ui/sheet-menu"
import { DrawerItem } from "@/components/drawers/drawerItem"
import { NOTIFICATION_CHOICES } from "@/lib/conversation/notificationChoices"
import { NotificationType } from "@/types/channel"

const ICONS = { [NotificationType.NotificationAll]: Bell, [NotificationType.NotificationMention]: AtSign, [NotificationType.NotificationBlock]: BellOff } as Record<string, typeof Bell>

/**
 * A phone options sheet's notification levels (UX review 7 Dec, A29): the
 * three choices as rows, the one in force ticked, one tap choosing one level
 * with one write (a tap while a write is on its way is let go). The sheets' single Notifications row moved to the NEXT
 * level on a tap, without saying where it went, and in a DM's and a group's
 * sheet its bell was a second button inside the row, so one tap on the bell
 * wrote twice. The header's menu is the same choice (NotificationSubmenu).
 * The group is named on screen by a caption over its card, as the house's
 * other captioned sheet groups are (Move to, My calendars): "Everything" alone
 * didn't say what it was (DESIGN-REVIEWER-1, 9 Dec). The group's own name says
 * it to a screen reader, so the caption is hidden from one.
 */
export function NotificationChoiceRows({ level, busy, onChoose }: { level: string; busy?: boolean; onChoose: (level: string) => void }) {
    return (
        <>
            <p aria-hidden="true" className="px-5 pb-1.5 pt-3 text-meta font-medium text-ink-3">
                Notifications
            </p>
            <SheetGroup label="Notifications">
                {NOTIFICATION_CHOICES.map((c) => (
                    <DrawerItem
                        key={c.value}
                        icon={ICONS[c.value]}
                        label={c.label}
                        current={c.value === level}
                        onClick={() => {
                            if (!busy && c.value !== level) onChoose(c.value)
                        }}
                    />
                ))}
            </SheetGroup>
        </>
    )
}
