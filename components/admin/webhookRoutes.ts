/**
 * Admin › Webhooks' server routes: the card's and its deliveries', in one
 * place. Every one is under /admin, which a workspace admin's session reaches
 * and nobody else's (router/testdata/route-access.tsv).
 *
 * The feature's own, not services/endpoints/admin: the card is cut twice, for
 * the admin page's import() and for the settings nav's preload
 * (components/admin/adminPreload), and each cut leaves out what its importer
 * already holds. The page holds services/endpoints/admin and the nav doesn't,
 * so a card that imported it shipped as two different files of 40 KB
 * (app/adminLayout.test.ts).
 */

const hook = (webhookId: string) => `/admin/webhooks/${webhookId}`

export const webhookRoutes = {
  /** Every webhook of the workspace (GET). */
  list: "/admin/webhooks",
  /** One webhook's fields (PUT, the edit dialog's fields). */
  update: hook,
  /** A page of its recent deliveries' log (GET). */
  logs: (webhookId: string, page: number, pageSize: number) => `${hook(webhookId)}/logs?page=${page}&page_size=${pageSize}`,
  test: (webhookId: string) => `${hook(webhookId)}/test`,
  regenerateToken: (webhookId: string) => `${hook(webhookId)}/regenerate-token`,
  regenerateSecret: (webhookId: string) => `${hook(webhookId)}/regenerate-secret`,
  pause: (webhookId: string) => `${hook(webhookId)}/pause`,
  resume: (webhookId: string) => `${hook(webhookId)}/resume`,
  /** Its waiting and failed deliveries (GET ?state=pending|dead&limit&cursor). */
  deliveries: (webhookId: string) => `${hook(webhookId)}/deliveries`,
  replay: (webhookId: string, deliveryId: number) => `${hook(webhookId)}/deliveries/${deliveryId}/replay`,
  replayFailed: (webhookId: string) => `${hook(webhookId)}/deliveries/replay-failed`,
}
