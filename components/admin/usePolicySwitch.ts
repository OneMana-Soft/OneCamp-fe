"use client"

// One workspace policy switch, for every admin card that shows one (calendar
// permissions, join and leave lines): saves on change, says "Saved" beside
// its label, and offers the save back on the toast. Its own module, not in
// services/workAccessService: that file is on first screens, and only these
// lazy admin cards use the hook. It saves through components/admin/adminPolicies
// and takes the service's types alone (app/readReceiptsLazy.test).

import { useState } from "react"
import { switchOffer, useSaveStatus } from "@/components/ui/saveStatus"
import type { PolicyInfo } from "@/services/workAccessService"
import { setWorkspacePolicy } from "@/components/admin/adminPolicies"

/** One workspace switch: what it shows (the value being saved, at once), and its save, offered back on the toast. */
export function usePolicySwitch(key: string, label: string, info: PolicyInfo | undefined) {
  // The value being saved, shown at once; null once the server has answered.
  const [pending, setPending] = useState<boolean | null>(null)
  const { status, run } = useSaveStatus()
  const toggle = async (next: boolean): Promise<boolean> => {
    setPending(next)
    const held = await run(() => setWorkspacePolicy(key, next), switchOffer(label, next, toggle))
    setPending(null)
    return held
  }
  return { checked: pending ?? info?.value !== false, disabled: status.state === "saving", status, onChange: (v: boolean) => void toggle(v) }
}
