// The workspace's policies for its admins: their path and their save. A
// module of its own, not in services/workAccessService: the app shell loads
// that service on every route for its notices, and only the lazy admin cards
// (and the docs policies card's own service) read or save these, so an edge
// from a card or the admin page into the service re-cut the shared chunks
// (app/readReceiptsLazy.test).

import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance"
import { appMutate } from "@/lib/swrMutate"
import type { PolicyInfo } from "@/services/workAccessService"

/** The workspace's policies, for its admins. */
export const ADMIN_POLICIES_KEY = "/admin/policies"

/**
 * Sets a workspace policy (an admin's), and puts the server's answer into
 * the admins' list, so every card showing it shows what the server holds.
 */
export async function setWorkspacePolicy(key: string, value: unknown): Promise<PolicyInfo> {
  const res = await axiosInstance.put<{ data: PolicyInfo }>(`${ADMIN_POLICIES_KEY}/${key}`, { value }, OWN_ERRORS)
  const after = res.data.data
  await appMutate<{ data: PolicyInfo[] }>(ADMIN_POLICIES_KEY, (d) => (d ? { ...d, data: d.data.map((p) => (p.key === key ? after : p)) } : d), { revalidate: false })
  return after
}
