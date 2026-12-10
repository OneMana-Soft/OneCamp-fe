"use client"

import { createContext } from "react"
import type { desktopUnread } from "@/components/conversation/desktopUnread"

/** A computer's Mark unread for messageContent, from a conversation's thread panel (DesktopUnread); task and doc comments have none and reach none of its code. */
export const UnreadSlot = createContext<typeof desktopUnread | null>(null)
