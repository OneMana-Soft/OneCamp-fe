"use client"

import * as React from "react"
import { lazyPart } from "@/lib/lazy/lazyPart"
import { usePushPermission } from "@/lib/push/askPush"

/** This device's "not now" to the Inbox's push card: kept per device, as the permission is. */
export const PUSH_CARD_DISMISSED = "oc_push_card_dismissed"

// Its words and buttons come only where it shows: most devices have answered already.
const Card = lazyPart(() => import("@/components/notifications/PushCard").then((m) => m.PushCard)).Part

function readDismissed(): boolean {
  try {
    return localStorage.getItem(PUSH_CARD_DISMISSED) === "1"
  } catch {
    return false
  }
}

/**
 * At the Inbox's top while this device has neither allowed nor blocked push
 * (UX review 7 Dec, A14): the browser is asked only from its Turn on, never on
 * load. Not now hides it on this device for good; Settings > Notifications
 * keeps the row (PushDeviceRow).
 */
export function PushInboxCard() {
  const permission = usePushPermission()
  const [dismissed, setDismissed] = React.useState(true)
  React.useEffect(() => setDismissed(readDismissed()), [])
  if (permission !== "default" || dismissed) return null
  const notNow = () => {
    try {
      localStorage.setItem(PUSH_CARD_DISMISSED, "1")
    } catch {
      /* a private window keeps nothing: it hides for this visit */
    }
    setDismissed(true)
  }
  return <Card onNotNow={notNow} />
}
