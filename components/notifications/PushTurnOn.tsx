"use client"

import { Button } from "@/components/ui/button"
import { toast } from "@/hooks/use-toast"
import { askPush } from "@/lib/push/askPush"

const said = (answer: string) => {
  if (answer === "denied")
    toast({ title: "Notifications are blocked here", description: "Allow them for this site in your browser's settings, then come back.", variant: "destructive" })
  else if (answer === "granted") toast({ title: "Push is on for this device" })
}

/**
 * The press that asks for push: askPush runs in the press itself, as Safari and
 * Firefox ask. Shared by the Inbox's card (PushCard, loaded lazily) and Settings'
 * row (PushOnThisDevice), so neither file is loaded both ways (lib/lazy/lazyStaticGuard).
 */
export function PushTurnOn({ id, label }: { id?: string; label: string }) {
  return (
    <Button id={id} type="button" size="sm" aria-label={label} onClick={() => void askPush().then(said)}>
      Turn on
    </Button>
  )
}
