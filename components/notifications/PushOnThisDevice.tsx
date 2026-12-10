"use client"

import { SettingRow } from "@/components/ui/settingsSection"
import { PushTurnOn } from "@/components/notifications/PushTurnOn"
import { usePushPermission } from "@/lib/push/askPush"
import { isFirebaseConfigured } from "@/lib/push/firebaseConfig"

const IPHONE = () => typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent)

/** Settings > Notifications' row for this device's push: Turn on, On, or how to unblock it. */
export function PushDeviceRow() {
  const permission = usePushPermission()
  // An iPhone gets push from the Home Screen, but only from a server with push set up (CR-887): no advice for one that can't come.
  if (permission === "unsupported" && (!IPHONE() || !isFirebaseConfigured)) return null
  const description =
    permission === "granted"
      ? "On. Notifications reach this device, even with OneCamp closed."
      : permission === "denied"
        ? "Allow notifications for this site in your browser's settings, then come back."
        : permission === "default"
          ? "Get notified here, even with OneCamp closed."
          : "On an iPhone, add OneCamp to your Home Screen first (Share, then Add to Home Screen), and open it from there."
  return (
    <SettingRow label="Push on this device" controlId="push_device" description={description}>
      {permission === "default" ? (
        <PushTurnOn id="push_device" label="Turn on push on this device" />
      ) : (
        <span id="push_device" className="text-ui-sm text-ink-3">
          {permission === "granted" ? "On" : permission === "denied" ? "Blocked" : "Not yet"}
        </span>
      )}
    </SettingRow>
  )
}
