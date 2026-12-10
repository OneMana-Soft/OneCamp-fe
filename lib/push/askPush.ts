"use client"

import { useEffect, useState } from "react"
import { isFirebaseConfigured, PUSH_GRANTED_EVENT } from "@/lib/push/firebaseConfig"
import { isDesktopApp } from "@/lib/desktopApp"

/**
 * Web push's permission on this device, and the one place the browser is asked
 * for it (UX review 7 Dec, A14).
 *
 * The app asked on every load and on every return to the tab. Safari and
 * Firefox refuse a prompt that no press asked for, and Chrome quiets one, so
 * an iPhone never got push. Now it is asked only from a person's press: the
 * Inbox's "Get notified on this device" and Settings > Notifications' "Push on
 * this device" (lib/push/pushAskGuard.test.ts keeps it so). Once it's granted
 * the app registers the device at once (components/fcm/FCMHandler, on
 * PUSH_GRANTED_EVENT), and on later visits as before.
 *
 * Only those two load it: the shell's FCMHandler reads the browser's answer
 * and hears PUSH_GRANTED_EVENT from lib/push/firebaseConfig, so this file stays
 * out of the shell (lib/lazy/lazyStaticGuard, V-1571). The desktop app's ask is
 * its own (lib/desktopNotices' askDesktopNotices).
 */
export type PushPermission = "unsupported" | NotificationPermission

const ANSWERED = "onecamp:push-answered"

/** "unsupported" where web push can't be had: no Notification (an iPhone's Safari outside a Home Screen app), no service worker, no Firebase, the desktop app. */
export function pushPermission(): PushPermission {
  if (typeof window === "undefined" || typeof Notification === "undefined" || !("serviceWorker" in navigator)) return "unsupported"
  if (!isFirebaseConfigured || isDesktopApp()) return "unsupported"
  return Notification.permission
}

/** Asks the browser for push. Call it in a press's own handler, before anything is awaited, or the browser refuses. */
export async function askPush(): Promise<PushPermission> {
  if (pushPermission() === "unsupported") return "unsupported"
  let answer: PushPermission
  try {
    answer = await Notification.requestPermission()
  } catch {
    answer = pushPermission()
  }
  window.dispatchEvent(new Event(ANSWERED))
  if (answer === "granted") window.dispatchEvent(new Event(PUSH_GRANTED_EVENT))
  return answer
}

/** This device's push permission, read again after an ask and when the page comes back (the browser's settings may have changed it). */
export function usePushPermission(): PushPermission {
  const [now, setNow] = useState<PushPermission>("unsupported")
  useEffect(() => {
    const read = () => setNow(pushPermission())
    read()
    window.addEventListener(ANSWERED, read)
    document.addEventListener("visibilitychange", read)
    return () => {
      window.removeEventListener(ANSWERED, read)
      document.removeEventListener("visibilitychange", read)
    }
  }, [])
  return now
}
