"use client"

/**
 * ProviderEditor — one provider's row in the admin AI panel.
 *
 * Two modes:
 *  - Edit mode (default): shows a configured provider (built-in or
 *    custom). Lets the admin set/clear the API key, edit the base URL
 *    (custom only), enable/disable, test the connection, and — for local
 *    Ollama — install/delete models.
 *  - Create mode: a form to add a new OpenAI-compatible custom endpoint.
 *
 * API keys are write-only from the FE's perspective: we only ever show
 * whether one is set (has_api_key), never the value.
 *
 * A third key state exists and is surfaced separately: key_unreadable, meaning one IS stored but the
 * server can no longer decrypt it. See the badge and the field hint below for why it needs its own
 * treatment rather than being folded into has_api_key.
 */

import { useSecretReentry } from "@/hooks/useSecretReentry"
import React, { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { StatusWord } from "@/components/ui/statusWord"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Plug, Save, Trash2, X, KeyRound, CheckCircle2, XCircle, Loader2, Settings2, ChevronDown } from "lucide-react"
import { saidHere } from "@/lib/http/saidHere"
import {
  ModelView,
  ProviderView,
  SystemStats,
  createProvider,
  updateProvider,
  deleteProvider,
  testConnection,
  formatBytes,
} from "@/services/aiModelService"
import { ModelInstaller } from "@/components/admin/ai/ModelInstaller"
import { ModelCatalog } from "@/components/admin/ai/ModelCatalog"
import { useToast } from "@/hooks/use-toast"
import { useConfirm } from "@/hooks/useConfirm"

interface CommonProps {
  onChanged: () => Promise<unknown> | void
}

interface EditProps extends CommonProps {
  createMode?: false
  provider: ProviderView
  models: ModelView[]
  modelsLoading: boolean
  stats: SystemStats | null
  onEnsureModels: (providerId: string, refresh?: boolean) => Promise<void>
  onDeleteModel: (model: string) => Promise<void>
  onClose?: never
}

interface CreateProps extends CommonProps {
  createMode: true
  onClose: () => void
  provider?: never
  models?: never
  modelsLoading?: never
  stats?: never
  onEnsureModels?: never
  onDeleteModel?: never
}

type Props = EditProps | CreateProps

const kindBadge = (kind: string) => {
  switch (kind) {
    case "ollama":
      return <Badge variant="secondary">local · Ollama</Badge>
    case "openai":
      return <Badge variant="secondary">OpenAI</Badge>
    case "anthropic":
      return <Badge variant="secondary">Anthropic</Badge>
    default:
      return <Badge variant="outline">custom · OpenAI-compatible</Badge>
  }
}

export const ProviderEditor: React.FC<Props> = (props) => {
  // Pure dispatcher — no hooks here, so the early branch can't violate
  // rules-of-hooks. Each branch renders a component that owns its hooks.
  if (props.createMode) {
    return <CreateProviderForm onClose={props.onClose} onChanged={props.onChanged} />
  }
  return <EditProviderRow {...props} />
}

const EditProviderRow: React.FC<EditProps> = (props) => {
  const { toast } = useToast()
  const confirm = useConfirm()
  // `stats` was declared on EditProps and passed by AIModelsCard but never destructured here, so the
  // server-resources payload arrived and was dropped. It carries the newest published engine version,
  // which is exactly what the two install surfaces below need to name a target when a pull reports the
  // engine is too old — they have no other source for it.
  const { provider, models, modelsLoading, stats, onEnsureModels, onDeleteModel, onChanged } = props
  const isOllama = provider.kind === "ollama"
  const isCustom = provider.kind === "openai_compatible"
  // Only the hosted built-ins always need a key; custom OpenAI-compatible
  // endpoints (vLLM, LM Studio, ...) and local Ollama can run keyless.
  const requiresKey = provider.kind === "openai" || provider.kind === "anthropic"
  // A stored key the server cannot decrypt. Its own state, not a flavour of "missing":
  // has_api_key is false for both, but only this one has a cause and a specific remedy.
  const keyUnreadable = provider.key_unreadable === true
  // Generated, not a literal: several provider rows render on this page, and a repeated id would
  // point every field's aria-describedby at the first row's hint.
  const keyUnreadableHintId = `${React.useId()}-key-unreadable`
  // "Needs a key" and "has an unreadable key" are mutually exclusive as far as the UI is concerned.
  // Both would otherwise render, since an unreadable key reports has_api_key=false, and the pair
  // reads as a contradiction: "key required" next to "key unreadable" invites the admin to wonder
  // which is true. The unreadable badge is strictly more informative, so it wins.
  const needsKey = requiresKey && !provider.has_api_key && !keyUnreadable

  const [baseURL, setBaseURL] = useState(provider.base_url)
  const [apiKey, setApiKey] = useState("") // empty = unchanged
  const [enabled, setEnabled] = useState(provider.enabled)
  const [insecureTLS, setInsecureTLS] = useState(provider.insecure_tls)
  const [busy, setBusy] = useState(false)
  const [testState, setTestState] = useState<null | { ok: boolean; msg: string }>(null)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  // Opens itself when the key is unreadable, so the field that fixes it is on screen with the
  // message that reports it. The alternative is a badge that says something is wrong and a Configure
  // button the admin has to think to press.
  const [expanded, setExpanded] = useState(isOllama || keyUnreadable)

  const dirty =
    baseURL !== provider.base_url || apiKey !== "" || insecureTLS !== provider.insecure_tls

  // A custom endpoint's stored key stays with the address it was given for.
  const keyReentry = useSecretReentry({
    stored: isCustom && (!!provider.has_api_key || keyUnreadable),
    entered: apiKey,
    from: { url: provider.base_url || "" },
    to: { url: baseURL.trim() },
    noun: "API key",
  })

  // Enable/disable persists immediately (optimistic) — a toggle that only
  // saved via the form was the source of "the toggle does nothing". Enabling a
  // key-required provider with no key would just create a broken "on" state, so
  // in that one case we open configure and prompt for the key instead.
  const toggleEnabled = async (next: boolean) => {
    if (next && needsKey) {
      setExpanded(true)
      toast({
        title: "API key required",
        description: `Add an API key to enable ${provider.label}.`,
      })
      return
    }
    const prev = enabled
    setEnabled(next)
    setBusy(true)
    try {
      await updateProvider(provider.id, { enabled: next })
      toast({ title: next ? `${provider.label} enabled` : `${provider.label} disabled` })
      await onChanged()
    } catch (e: unknown) {
      setEnabled(prev) // roll back on failure
      toast({ title: "Failed", description: saidHere(e), variant: "destructive" })
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    if (!keyReentry.check()) return
    setBusy(true)
    try {
      await updateProvider(provider.id, {
        base_url: isCustom ? baseURL : undefined,
        enabled,
        api_key: apiKey === "" ? undefined : apiKey,
        insecure_tls: insecureTLS,
      })
      toast({ title: "Provider updated", description: provider.label })
      setApiKey("")
      await onChanged()
    } catch (e: unknown) {
      toast({ title: "Failed", description: saidHere(e), variant: "destructive" })
    } finally {
      setBusy(false)
    }
  }

  const test = async () => {
    setBusy(true)
    setTestState(null)
    try {
      // Sends the key currently in the box, not just the provider id.
      //
      // This used to send only the id, so Test connection checked whatever was already saved and
      // ignored what the admin had typed. That is wrong at the one moment the button matters: you
      // paste a new key and press Test to check it BEFORE saving. It was also actively misleading
      // when the stored key could not be decrypted — the server sends no Authorization header at
      // all in that state, the provider replies "Invalid API Key", and the message reads as a
      // verdict on the key you just pasted rather than on the one that was never sent.
      //
      // `|| undefined` so an untouched field means "test what is stored" rather than "test with an
      // empty key", which would clear the header and produce the same misleading 401.
      const res = await testConnection({ provider_id: provider.id, api_key: apiKey || undefined })
      setTestState({ ok: res.ok, msg: res.message })
      if (res.ok) onEnsureModels(provider.id, true)
    } catch (e: unknown) {
      setTestState({ ok: false, msg: saidHere(e, "failed") })
    } finally {
      setBusy(false)
    }
  }

  // Clearing deletes the stored key, and every model on this provider stops
  // working until a new one is saved, so it asks first (UX review A20).
  const askClearKey = () =>
    confirm({
      title: `Clear the API key for ${provider.label}?`,
      description: "The stored key is deleted, and every model that uses this provider stops working until a new key is saved.",
      confirmText: "Clear API key",
      destructive: true,
      onConfirm: () => clearKey(),
    })

  const clearKey = async () => {
    setBusy(true)
    try {
      await updateProvider(provider.id, { api_key: "" })
      toast({ title: "API key cleared" })
      await onChanged()
    } catch (e: unknown) {
      toast({ title: "Failed", description: saidHere(e), variant: "destructive" })
    } finally {
      setBusy(false)
    }
  }

  // Confirmed, and the description says what is actually lost: removing a provider
  // also discards its stored API key, so this is not just a list entry going away.
  // Every model currently pointed at it stops working, which is the consequence an
  // admin needs told BEFORE the click, not discovered afterwards.
  const confirmRemoveProvider = () => {
    confirm({
      title: `Remove the provider ${provider.label}?`,
      description:
        "Its stored API key is deleted and any model using it stops working until you point that model somewhere else.",
      confirmText: "Remove provider",
      destructive: true,
      onConfirm: () => {
        void removeProvider()
      },
    })
  }

  const removeProvider = async () => {
    setBusy(true)
    try {
      await deleteProvider(provider.id)
      toast({ title: "Provider removed", description: provider.label })
      await onChanged()
    } catch (e: unknown) {
      toast({ title: "Failed", description: saidHere(e), variant: "destructive" })
    } finally {
      setBusy(false)
    }
  }

  // A row of the providers list (AIModelsCard draws the list's box and its
  // hairlines); each provider was a bordered box of its own.
  return (
    <div data-provider-row="" data-settings-card="" className="set-card space-y-3 px-4 py-3">
      {/* The provider's card head (design v3, admin §A15): its mark on the
          sunken surface, its name, its address in mono, its state as a dot
          and a word, and Configure. */}
      <div className="flex items-center justify-between gap-3">
        <span aria-hidden="true" className="ai-sunken-note grid size-8 shrink-0 place-items-center rounded-[9px] text-ink-3">
          <Plug className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="font-medium text-sm truncate">{provider.label}</span>
          <StatusWord tone={enabled ? "success" : "neutral"} className="text-xs">{enabled ? "On" : "Off"}</StatusWord>
          {kindBadge(provider.kind)}
          {provider.has_api_key && <Badge variant="outline" className="gap-1"><KeyRound className="h-3 w-3" /> key set</Badge>}
          {needsKey && (
            <Badge variant="outline" className="gap-1 border-warning/40 text-warning-ink">
              <KeyRound className="h-3 w-3" /> key required
            </Badge>
          )}
          {/*
            A PERSISTENT badge, not a toast, because the condition is persistent. It survives
            restarts and every page load until a key is re-entered, so anything transient reports it
            once and then leaves a broken provider looking healthy.

            In the header rather than inside the collapsed section, because this is the state the
            admin is scanning the list for. Before this existed a custom openai_compatible provider
            with an undecryptable key rendered with no key badge of any kind — "key set" was false
            and "key required" only applies to the hosted built-ins — so it looked identical to a
            healthy keyless endpoint while every request through it failed.
          */}
          {keyUnreadable && (
            <Badge variant="outline" className="gap-1 border-destructive/40 text-danger-ink">
              <KeyRound className="h-3 w-3" /> key unreadable
            </Badge>
          )}
        </div>
        <p data-provider-url="" className="mt-0.5 truncate font-mono text-2xs text-ink-3">{provider.base_url || "Built in"}</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Switch
            checked={enabled}
            disabled={busy}
            onCheckedChange={toggleEnabled}
            aria-label={`Enable ${provider.label}`}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="gap-1.5 text-muted-foreground hover:text-foreground"
          >
            <Settings2 className="h-3.5 w-3.5" />
            Configure
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} />
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-3 pt-1">
          {/* Base URL — editable only for custom endpoints; shown read-only otherwise. */}
          <div className="grid gap-1.5">
            <Label className="text-xs">Base URL</Label>
            <Input
              value={baseURL}
              disabled={!isCustom || busy}
              placeholder={isOllama ? "http://ollama:11434" : "https://api.example.com/v1"}
              onChange={(e) => setBaseURL(e.target.value)}
              className="h-9 font-mono text-xs"
            />
            {!isCustom && (
              <p className="text-xs text-muted-foreground">
                {isOllama ? "Set by OLLAMA_HOST on the server." : "The built-in provider's own address."}
              </p>
            )}
          </div>

          {/* API key — write-only. Ollama usually needs none. */}
          {!isOllama && (
            <div className="grid gap-1.5">
              <Label className="text-xs">API key</Label>
              <div className="flex gap-2">
                <Input
                  ref={keyReentry.inputProps.ref}
                  required={keyReentry.required}
                  type="password"
                  value={apiKey}
                  disabled={busy}
                  placeholder={
                    keyReentry.placeholder ??
                    (keyUnreadable
                      ? "paste the key again to replace it"
                      : provider.has_api_key
                        ? "•••••••• (unchanged)"
                        : "paste key to set")
                  }
                  onChange={(e) => setApiKey(e.target.value)}
                  className={`h-9 font-mono text-xs ${keyUnreadable ? "border-destructive/50" : ""}`}
                  aria-invalid={keyUnreadable || keyReentry.inputProps["aria-invalid"] || undefined}
                  aria-describedby={
                    [keyUnreadable ? keyUnreadableHintId : "", keyReentry.inputProps["aria-describedby"] || ""].filter(Boolean).join(" ") ||
                    undefined
                  }
                />
                {(provider.has_api_key || keyUnreadable) && (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={askClearKey}>
                    clear
                  </Button>
                )}
              </div>
              {keyReentry.note}
              {/*
                The cause and the remedy, next to the field that applies the remedy.

                Named as a cause the admin can act on: an AI_CONFIG_KEK change is an operator action,
                so the sentence points at a decision someone made rather than implying the key was
                mistyped. The server says the same thing in its own message; this exists because the
                server only gets to say it when something asks it to use the provider, and the admin
                arriving at this page to fix things deserves to see it first.
              */}
              {keyUnreadable && (
                <p id={keyUnreadableHintId} className="text-xs text-danger-ink">
                  A key is stored but the server can no longer decrypt it, so this provider is
                  unusable. This normally means AI_CONFIG_KEK changed since the key was saved. Paste
                  the key again to fix it.
                </p>
              )}
            </div>
          )}

          {/* Self-signed TLS opt-in — custom HTTPS endpoints only. */}
          {isCustom && baseURL.startsWith("https://") && (
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <Switch checked={insecureTLS} disabled={busy} onCheckedChange={setInsecureTLS} />
              Skip TLS verification (self-signed cert on a trusted network)
            </label>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={save} disabled={!dirty} busy={busy}>
              <Save className="h-4 w-4 mr-1" /> Save
            </Button>
            <Button size="sm" variant="secondary" onClick={test} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Plug className="h-4 w-4 mr-1" />}
              Test connection
            </Button>
            {!provider.is_builtin && (
              <Button size="sm" variant="ghost" className="text-danger-ink" disabled={busy} onClick={confirmRemoveProvider}>
                <Trash2 className="h-4 w-4 mr-1" /> Remove
              </Button>
            )}
            {testState && (
              <span className={`text-xs flex items-center gap-1 ${testState.ok ? "text-success-ink" : "text-danger-ink"}`}>
                {testState.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                {testState.msg}
              </span>
            )}
          </div>

          {/* Local model management (Ollama only). */}
          {isOllama && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-medium">Installed models</Label>
                <button
                  type="button"
                  onClick={() => onEnsureModels(provider.id, true)}
                  className="text-xs text-muted-foreground hover:text-foreground"
                >
                  refresh
                </button>
              </div>
              {modelsLoading ? (
                <p className="text-xs text-muted-foreground">loading…</p>
              ) : models.length === 0 ? (
                <p className="text-xs text-muted-foreground">No models installed yet.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {models.map((m) => (
                    <span
                      key={m.id}
                      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-xs"
                    >
                      {m.id}
                      {m.size_bytes ? <span className="text-muted-foreground">{formatBytes(m.size_bytes)}</span> : null}
                      <button
                        type="button"
                        aria-label={`Delete ${m.id}`}
                        className="text-muted-foreground hover:text-danger-ink"
                        onClick={() => setDeleteTarget(m.id)}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <ModelInstaller
                providerId={provider.id}
                onInstalled={() => onEnsureModels(provider.id, true)}
                ollamaLatestVersion={stats?.ollama_latest_version}
              />

              {/* Browse & install from the curated, server-driven catalog. */}
              <div className="pt-1">
                <Label className="text-xs font-medium">Browse models</Label>
                <p className="mb-2 text-xs text-muted-foreground">
                  Popular models, kept current. Anything not listed can still be installed by tag above.
                </p>
                <ModelCatalog
                  providerId={provider.id}
                  onInstalled={() => onEnsureModels(provider.id, true)}
                  ollamaLatestVersion={stats?.ollama_latest_version}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Delete-model confirm */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete model?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes <span className="font-mono">{deleteTarget}</span> from the Ollama server and frees its
              disk space. If it&apos;s the active model, switch to another first.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="dangerSolid"
              onClick={async () => {
                const target = deleteTarget
                setDeleteTarget(null)
                if (target) await onDeleteModel(target)
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// ─── Create custom OpenAI-compatible endpoint ─────────────────────────

const CreateProviderForm: React.FC<{ onClose: () => void; onChanged: () => Promise<unknown> | void }> = ({
  onClose,
  onChanged,
}) => {
  const { toast } = useToast()
  const [label, setLabel] = useState("")
  const [baseURL, setBaseURL] = useState("")
  const [apiKey, setApiKey] = useState("")
  const [insecureTLS, setInsecureTLS] = useState(false)
  const [busy, setBusy] = useState(false)
  const [testState, setTestState] = useState<null | { ok: boolean; msg: string }>(null)

  const test = async () => {
    if (!baseURL) return
    setBusy(true)
    setTestState(null)
    try {
      const res = await testConnection({
        kind: "openai_compatible",
        base_url: baseURL,
        api_key: apiKey || undefined,
        insecure_tls: insecureTLS,
      })
      setTestState({ ok: res.ok, msg: res.message })
    } catch (e: unknown) {
      setTestState({ ok: false, msg: saidHere(e, "failed") })
    } finally {
      setBusy(false)
    }
  }

  const create = async () => {
    if (!label || !baseURL) {
      toast({ title: "Label and base URL are required", variant: "destructive" })
      return
    }
    setBusy(true)
    try {
      await createProvider({ label, base_url: baseURL, api_key: apiKey || undefined, insecure_tls: insecureTLS })
      toast({ title: "Endpoint added", description: label })
      await onChanged()
      onClose()
    } catch (e: unknown) {
      toast({ title: "Failed", description: saidHere(e), variant: "destructive" })
    } finally {
      setBusy(false)
    }
  }

  return (
    // One box, in the line colour: the orange border said "act here" about a
    // whole form, where the accent is for the one action in it.
    <div className="space-y-3 rounded-lg border border-border p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">Add an OpenAI-compatible endpoint</p>
        <Button type="button" variant="ghost" size="icon" aria-label="Close" onClick={onClose} className="h-8 w-8 text-muted-foreground hover:text-foreground">
          <X className="h-4 w-4" />
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Works with vLLM, LM Studio, OpenRouter, llama.cpp server, Together, Groq, xAI (Grok), or any gateway
        that speaks the OpenAI /v1 API. A hosted assistant is not the same thing as its model: this is how you
        run an agent on a vendor&apos;s model, and the agent stays yours.
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label className="text-xs">Label</Label>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Our vLLM" className="h-9" />
        </div>
        <div className="grid gap-1.5">
          <Label className="text-xs">Base URL</Label>
          <Input
            value={baseURL}
            onChange={(e) => setBaseURL(e.target.value)}
            placeholder="http://vllm:8000/v1"
            className="h-9 font-mono text-xs"
          />
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label className="text-xs">API key (optional)</Label>
        <Input
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder="leave blank if not required"
          className="h-9 font-mono text-xs"
        />
      </div>

      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <Switch checked={insecureTLS} onCheckedChange={setInsecureTLS} />
        Skip TLS verification (only for self-signed certs on a trusted internal network)
      </label>

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={create} disabled={!label || !baseURL} busy={busy}>
          <Save className="h-4 w-4 mr-1" /> Add endpoint
        </Button>
        <Button size="sm" variant="secondary" onClick={test} disabled={busy || !baseURL}>
          {busy ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Plug className="h-4 w-4 mr-1" />}
          Test
        </Button>
        {testState && (
          <span className={`text-xs flex items-center gap-1 ${testState.ok ? "text-success-ink" : "text-danger-ink"}`}>
            {testState.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
            {testState.msg}
          </span>
        )}
      </div>
    </div>
  )
}
