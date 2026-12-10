"use client"

import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"
import { Copy, FileJson, ListChecks, Terminal } from "@/lib/icons"
import { NeutralChip, StateWord } from "@/components/admin/connectParts"
import { maskSecrets } from "@/components/admin/webhookSecrets"
import { shortDateTime } from "@/lib/utils/date/shortDate"
import { fieldLabel, fieldRow } from "@/lib/ui/fieldRow"
import { cn } from "@/lib/utils/helpers/cn"

/** One try of a webhook's delivery, as its log keeps it (a row of Recent deliveries). */
export interface WebhookLog {
  id: string
  webhook_id: string
  event_type: string
  request_body?: string
  response_status?: number
  response_body?: string
  success: boolean
  duration_ms?: number
  error_message?: string
  created_at: string
}

/**
 * The first row under a delivery's tabs, the same on all three, so switching
 * tabs moves nothing but the content: Request and Response opened with this
 * row and Overview did not, so its first line sat 40px higher.
 */
function DeliveryToolbar({ icon: Icon, label, action }: { icon: React.ComponentType<{ className?: string }>; label: string; action: React.ReactNode }) {
  return (
    <div data-delivery-toolbar="" className="mb-2 flex h-8 shrink-0 items-center justify-between gap-2">
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon className="h-3.5 w-3.5" /> {label}
      </span>
      {action}
    </div>
  )
}

const hiddenWords = (n: number) => (n === 0 ? "" : ` · ${n} ${n === 1 ? "secret" : "secrets"} hidden`)

/**
 * A try of a delivery (Admin › Webhooks, a row of Recent deliveries): how it
 * went, and its request and answer, pretty and with what looks like a
 * credential hidden, the webhook's own signing secret too should the far end
 * echo it (webhookSecrets.ts). Copy copies what is shown.
 *
 * A chunk of its own, fetched the first time a try is opened or pointed at
 * (WebhooksCard's lazyDialog): its tabs are the admin page's and not the
 * settings nav's, so a card that drew them was cut twice (webhookRoutes.ts).
 */
export function WebhookDeliverySheet({
  open,
  onOpenChange,
  log,
  secret,
  onCopy,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  log: WebhookLog | null
  /** The webhook's signing secret, if it has one. */
  secret?: string
  onCopy: (text: string) => void
}) {
  const requestShown = maskSecrets(log?.request_body, [secret])
  const responseShown = maskSecrets(log?.response_body, [secret])
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-lg w-full flex flex-col">
        <SheetHeader className="flex-shrink-0">
          <SheetTitle className="flex items-center gap-2.5 text-base">
            <Terminal className="size-4 text-ink-3" aria-hidden="true" />
            Delivery
          </SheetTitle>
          <SheetDescription asChild>
            <div>
              {log && (
                <span className="flex flex-wrap items-center gap-2">
                  <NeutralChip className="font-mono">{log.event_type}</NeutralChip>
                  <span className="text-muted-foreground">{shortDateTime(new Date(log.created_at))}</span>
                  <StateWord tone={log.success ? "success" : "danger"}>{log.success ? "Delivered" : "Failed"}</StateWord>
                </span>
              )}
            </div>
          </SheetDescription>
        </SheetHeader>

        {log && (
          <Tabs defaultValue="overview" className="flex-1 min-h-0 flex flex-col mt-4">
            <TabsList className="grid w-full grid-cols-3 flex-shrink-0">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="request">Request</TabsTrigger>
              <TabsTrigger value="response">Response</TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="flex-1 min-h-0 overflow-y-auto mt-3 data-[state=active]:flex data-[state=active]:flex-col">
              <DeliveryToolbar
                icon={ListChecks}
                label="Summary"
                action={
                  <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => onCopy(log.id)}>
                    <Copy className="mr-1 h-3 w-3" /> Copy ID
                  </Button>
                }
              />
              <dl className="space-y-2">
                <div className={fieldRow("center", "mb-0 min-h-8")}>
                  <dt className={fieldLabel}>Answer</dt>
                  <dd className={cn("font-mono text-sm font-medium", log.response_status && log.response_status >= 200 && log.response_status < 300 ? "text-success-ink" : "text-danger-ink")}>
                    {log.response_status ?? "Not recorded"}
                  </dd>
                </div>
                <div className={fieldRow("center", "mb-0 min-h-8")}>
                  <dt className={fieldLabel}>Took</dt>
                  <dd className="text-sm tabular-nums">{log.duration_ms !== undefined ? `${log.duration_ms} ms` : "Not recorded"}</dd>
                </div>
                <div className={fieldRow("center", "mb-0 min-h-8")}>
                  <dt className={fieldLabel}>Event</dt>
                  <dd className="text-sm">{log.event_type}</dd>
                </div>
                <div className={fieldRow("center", "mb-0 min-h-8")}>
                  <dt className={fieldLabel}>Delivery ID</dt>
                  <dd className="truncate font-mono text-xs" translate="no">{log.id}</dd>
                </div>
              </dl>
              {log.error_message && (
                <div className="cx-wh-code mt-3 px-3 py-2.5 font-sans text-xs text-danger-ink">
                  <span className="mb-0.5 block font-medium">What went wrong</span>
                  {maskSecrets(log.error_message, [secret]).text}
                </div>
              )}
            </TabsContent>

            <TabsContent value="request" className="flex-1 min-h-0 overflow-y-auto mt-3 data-[state=active]:flex data-[state=active]:flex-col">
              <DeliveryToolbar
                icon={FileJson}
                label={`Request body${hiddenWords(requestShown.hidden)}`}
                action={
                  <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => onCopy(requestShown.text)}>
                    <Copy className="mr-1 h-3 w-3" /> Copy
                  </Button>
                }
              />
              <pre className="cx-wh-code cx-wh-pre p-3 overflow-x-auto font-mono whitespace-pre-wrap flex-1">
                {requestShown.text || "No request body was recorded."}
              </pre>
            </TabsContent>

            <TabsContent value="response" className="flex-1 min-h-0 overflow-y-auto mt-3 data-[state=active]:flex data-[state=active]:flex-col">
              <DeliveryToolbar
                icon={FileJson}
                label={`Response body${hiddenWords(responseShown.hidden)}`}
                action={
                  <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => onCopy(responseShown.text)}>
                    <Copy className="mr-1 h-3 w-3" /> Copy
                  </Button>
                }
              />
              <pre className="cx-wh-code cx-wh-pre p-3 overflow-x-auto font-mono whitespace-pre-wrap flex-1">
                {responseShown.text || "No response body was recorded."}
              </pre>
            </TabsContent>
          </Tabs>
        )}
      </SheetContent>
    </Sheet>
  )
}
