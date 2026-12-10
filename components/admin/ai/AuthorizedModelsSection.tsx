"use client"

/**
 * AuthorizedModelsSection — admin allowlist of models members may pick from.
 *
 * The workspace has one default chat model (set above). This section lets an
 * admin authorize ADDITIONAL models, drawn from the already-configured
 * providers, that members can then choose for their personal AI assistant.
 * Revoking a model silently reverts affected members to the workspace default.
 *
 * Self-contained: it fetches and mutates /admin/ai/authorized-models directly
 * and only needs the provider list (from the parent AIConfig) to populate the
 * "add" form.
 */

import { SettingsSection } from "@/components/ui/settingsSection"
import { EmptyState } from "@/components/ui/empty-state"
import { ErrorState } from "@/components/ui/error-state"
import { Skeleton } from "@/components/ui/skeleton"
import { ADMIN_GROUP_HUE } from "@/components/admin/adminHues"
import React, { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { InstantSwitch } from "@/components/ui/instantSwitch"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { useConfirm } from "@/hooks/useConfirm"
import { Plus, Trash2, SlidersHorizontal, Sparkles } from "@/lib/icons"
import {
  AIConfig,
  AuthorizedModel,
  MODEL_LIMIT_BOUNDS,
  getAuthorizedModels,
  authorizeModel,
  setAuthorizedModelEnabled,
  setAuthorizedModelLimits,
  discoverAuthorizedModelLimits,
  revokeAuthorizedModel,
} from "@/services/aiModelService"
import { OWN_ERRORS } from "@/lib/axiosInstance"
import { apiErrorMessage } from "@/lib/utils/apiError"

/** 131072 → "128k". Windows are quoted in thousands everywhere else, so showing the raw
 *  integer in a list makes rows harder to compare at a glance. */
const formatTokens = (n: number): string =>
  n >= 1000 ? `${Math.round(n / 1000).toLocaleString()}k` : String(n)

/**
 * ModelLimitsEditor — the per-model token limits on one allowlist row.
 *
 * Collapsed by default and summarised in a word, because most models will never need
 * this: 0 means inherit the workspace window and that is the right answer until an
 * operator knows otherwise. Expanded, it says plainly what 0 does, so nobody has to guess
 * whether clearing a field disables the model or restores a default.
 */
const ModelLimitsEditor: React.FC<{
  model: AuthorizedModel
  /** The workspace window a blank field inherits, shown so the consequence of leaving it
   *  blank is visible rather than something the admin has to go and look up. */
  workspaceWindow: number
  onSaved: (limits: { context_window_tokens: number; max_output_tokens: number }) => void
  onClose: () => void
}> = ({ model, workspaceWindow, onSaved, onClose }) => {
  const { toast } = useToast()
  const [saving, setSaving] = useState(false)
  const [detecting, setDetecting] = useState(false)
  const [window_, setWindow] = useState(String(model.context_window_tokens || ""))
  const [output, setOutput] = useState(String(model.max_output_tokens || ""))

  // Ask the provider and FILL THE FORM — never save. Ollama, Anthropic and most
  // OpenAI-compatible gateways publish these; OpenAI publishes neither, and says so in
  // its note rather than leaving an empty field looking like a failure.
  const detect = async () => {
    setDetecting(true)
    try {
      // Each failure below is said once, by its own toast, in the server's
      // words: the request's own toast stays quiet. Both showed, one of them
      // reading "Request failed with status code 400".
      const found = await discoverAuthorizedModelLimits(model.id, OWN_ERRORS)
      if (found.context_window_tokens > 0) setWindow(String(found.context_window_tokens))
      if (found.max_output_tokens > 0) setOutput(String(found.max_output_tokens))
      if (found.context_window_tokens > 0 || found.max_output_tokens > 0) {
        toast({
          title: "Detected from the provider",
          description: `${found.context_window_tokens > 0 ? `${formatTokens(found.context_window_tokens)} context` : "Output limit"}${found.source ? ` (from ${found.source})` : ""}. Review and save.`,
        })
      } else {
        // Not an error: several providers genuinely do not publish this.
        toast({ title: "Nothing to detect", description: found.note || "This provider did not report limits." })
      }
    } catch (e) {
      toast({ title: "Couldn't detect the limits", description: apiErrorMessage(e, "The provider couldn't be reached."), variant: "destructive" })
    } finally {
      setDetecting(false)
    }
  }

  // An empty field means 0 means inherit — the same thing, so the form does not need a
  // separate "clear" action.
  const parse = (s: string) => (s.trim() === "" ? 0 : Number(s.trim()))

  const save = async () => {
    const w = parse(window_)
    const o = parse(output)
    const bad =
      !Number.isInteger(w) ||
      !Number.isInteger(o) ||
      (w !== 0 && (w < MODEL_LIMIT_BOUNDS.contextWindow.min || w > MODEL_LIMIT_BOUNDS.contextWindow.max)) ||
      (o !== 0 && (o < MODEL_LIMIT_BOUNDS.maxOutput.min || o > MODEL_LIMIT_BOUNDS.maxOutput.max))
    if (bad) {
      toast({
        title: "Check those numbers",
        description: `Context window: 0 or ${MODEL_LIMIT_BOUNDS.contextWindow.min}–${MODEL_LIMIT_BOUNDS.contextWindow.max}. Max output: 0 or ${MODEL_LIMIT_BOUNDS.maxOutput.min}–${MODEL_LIMIT_BOUNDS.maxOutput.max}.`,
        variant: "destructive",
      })
      return
    }
    setSaving(true)
    try {
      await setAuthorizedModelLimits(model.id, { context_window_tokens: w, max_output_tokens: o }, OWN_ERRORS)
      onSaved({ context_window_tokens: w, max_output_tokens: o })
      onClose()
      toast({
        title: "Limits saved",
        description:
          w === 0
            ? `${model.label || model.model} now uses the workspace context window.`
            : `${model.label || model.model} now uses a ${formatTokens(w)} context window.`,
      })
    } catch (e) {
      toast({ title: "Couldn't save the limits", description: apiErrorMessage(e), variant: "destructive" })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mt-3 space-y-2 border-t border-border pt-3">
      <p className="text-xs text-muted-foreground">
        Leave blank to inherit the workspace context window ({formatTokens(workspaceWindow)}). Set these when this
        model&apos;s
        window differs from that: otherwise long threads are trimmed to the wrong size, and on local models the
        model is also <em>run</em> at the wrong size.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex-1 space-y-1">
          <Label className="text-xs" htmlFor={`win-${model.id}`}>
            Context window (tokens)
          </Label>
          <Input
            id={`win-${model.id}`}
            inputMode="numeric"
            value={window_}
            onChange={(e) => setWindow(e.target.value)}
            placeholder="inherit"
          />
        </div>
        <div className="flex-1 space-y-1">
          <Label className="text-xs" htmlFor={`out-${model.id}`}>
            Max output (tokens)
          </Label>
          <Input
            id={`out-${model.id}`}
            inputMode="numeric"
            value={output}
            onChange={(e) => setOutput(e.target.value)}
            placeholder="inherit"
          />
        </div>
        <div className="flex shrink-0 gap-2">
          <Button size="sm" variant="outline" onClick={detect} disabled={saving || detecting}>
            {detecting ? "Detecting…" : "Detect"}
          </Button>
          <Button size="sm" onClick={save} disabled={detecting} busy={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={saving || detecting}
            onClick={onClose}
          >
            Cancel
          </Button>
        </div>
      </div>
    </div>
  )
}

const AuthorizedModelsSection: React.FC<{ config: AIConfig }> = ({ config }) => {
  const { toast } = useToast()
  const [models, setModels] = useState<AuthorizedModel[]>([])
  const [loading, setLoading] = useState(true)
  // A failed read, said in place with Try again: a toast and then "No other models yet" invited authorising them again.
  const [loadFailed, setLoadFailed] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Which row has its limits panel open. One at a time: these are rarely edited and two
  // open forms invite saving the wrong one.
  const [expandedId, setExpandedId] = useState<string | null>(null)

  // Add form state.
  const enabledProviders = (config.providers ?? []).filter((p) => p.enabled)
  const [providerId, setProviderId] = useState<string>(enabledProviders[0]?.id ?? "")
  const [modelName, setModelName] = useState("")
  const [label, setLabel] = useState("")

  const load = useCallback(async () => {
    setLoading(true)
    try {
      // Said in place below, once: the request's own toast stays quiet.
      setModels(await getAuthorizedModels(OWN_ERRORS))
      setLoadFailed(null)
    } catch (e) {
      setLoadFailed(apiErrorMessage(e, "Nothing has been lost. This is usually a connection problem: try again in a moment."))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const handleAdd = async () => {
    const model = modelName.trim()
    if (!providerId || !model) {
      toast({ title: "Pick a provider and enter a model", variant: "destructive" })
      return
    }
    setBusy(true)
    try {
      await authorizeModel(providerId, model, label.trim(), OWN_ERRORS)
      setModelName("")
      setLabel("")
      await load()
      toast({ title: "Model authorised", description: `${model} is now available to members` })
    } catch (e) {
      toast({ title: "Couldn't authorise the model", description: apiErrorMessage(e), variant: "destructive" })
    } finally {
      setBusy(false)
    }
  }

  // A failure says why here and rejects: the switch springs back.
  const handleToggle = async (m: AuthorizedModel, enabled: boolean) => {
    try {
      await setAuthorizedModelEnabled(m.id, enabled, OWN_ERRORS)
    } catch (e) {
      toast({ title: enabled ? "Couldn't turn the model on" : "Couldn't turn the model off", description: apiErrorMessage(e), variant: "destructive" })
      throw e
    }
    setModels((list) => list.map((x) => (x.id === m.id ? { ...x, enabled } : x)))
  }

  // Revoking moves everyone using the model to the default, so the trash asks
  // first, naming the model (UX review A20); the server still checks the admin.
  const confirm = useConfirm()
  const askRevoke = (m: AuthorizedModel) =>
    confirm({
      title: `Revoke the model ${m.label || m.model}?`,
      description: "Members can no longer pick it, and everyone using it now moves to the workspace's default model.",
      confirmText: "Revoke model",
      destructive: true,
      onConfirm: () => handleRevoke(m),
    })

  const handleRevoke = async (m: AuthorizedModel) => {
    setBusy(true)
    try {
      await revokeAuthorizedModel(m.id, OWN_ERRORS)
      setModels((list) => list.filter((x) => x.id !== m.id))
      toast({ title: "Model revoked", description: `${m.label || m.model} is no longer selectable` })
    } catch (e) {
      toast({ title: "Couldn't revoke the model", description: apiErrorMessage(e), variant: "destructive" })
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsSection
      level={3}
      title="Member-selectable models"
      description={`Models members can choose for their own AI assistant, besides the workspace default (${config.chat_model || "not set"}). Revoking one puts the members on it back on the default.`}
    >
      {/* One list: the form to add one is its first row, each model a row. */}
      <div className="divide-y divide-border rounded-lg border border-border">
      <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-end">
        <div className="flex-1 space-y-1">
          <Label className="text-xs">Provider</Label>
          <Select value={providerId} onValueChange={setProviderId}>
            <SelectTrigger>
              <SelectValue placeholder="Select a provider" />
            </SelectTrigger>
            <SelectContent>
              {enabledProviders.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex-1 space-y-1">
          <Label className="text-xs">Model</Label>
          <Input
            value={modelName}
            onChange={(e) => setModelName(e.target.value)}
            placeholder="e.g. gpt-4o-mini, llama3.2:3b"
          />
        </div>
        <div className="flex-1 space-y-1">
          <Label className="text-xs">Label (optional)</Label>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Friendly name" />
        </div>
        <Button onClick={handleAdd} disabled={!providerId} busy={busy} className="shrink-0">
          <Plus />
          Authorise
        </Button>
      </div>

      {loading ? (
        <div role="status" aria-label="Loading the member-selectable models" className="px-4 py-3">
          <Skeleton className="h-3.5 w-1/3 rounded" />
        </div>
      ) : loadFailed && models.length === 0 ? (
        <ErrorState compact subject="the authorised models" detail={loadFailed} onRetry={() => void load()} />
      ) : models.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          hue={ADMIN_GROUP_HUE.ai}
          title="No other models yet"
          description="Members use the workspace default until you authorise more."
          className="py-6"
        />
      ) : (
        <ul className="divide-y divide-border">
          {models.map((m) => (
            <li key={m.id} className="px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium">{m.label || m.model}</span>
                    <Badge variant="secondary" className="text-2xs">
                      {m.provider_label}
                    </Badge>
                    {!m.provider_enabled && (
                      <Badge variant="destructive" className="text-2xs">
                        provider disabled
                      </Badge>
                    )}
                  </div>
                  {m.label !== "" && <p className="truncate text-xs text-muted-foreground">{m.model}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {/* Shows the effective window at a glance, so a misconfigured model is
                      visible in the list rather than only after opening it. */}
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => setExpandedId(expandedId === m.id ? null : m.id)}
                    className="h-7 gap-1 px-2 text-xs text-muted-foreground"
                    aria-expanded={expandedId === m.id}
                    aria-label={`Edit token limits for ${m.label || m.model}`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    {m.context_window_tokens > 0 ? `${formatTokens(m.context_window_tokens)} context` : "Limits"}
                  </Button>
                  <InstantSwitch
                    checked={m.enabled}
                    disabled={busy}
                    onSave={(v) => handleToggle(m, v)}
                    what={(v) => `${m.label || m.model} is ${v ? "offered" : "no longer offered"}`}
                    aria-label={`Offer ${m.label || m.model}`}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={busy}
                    onClick={() => askRevoke(m)}
                    aria-label={`Revoke ${m.label || m.model}`}
                  >
                    <Trash2 className="h-4 w-4 text-danger-ink" />
                  </Button>
                </div>
              </div>
              {expandedId === m.id && (
                <ModelLimitsEditor
                  model={m}
                  workspaceWindow={config.effective_context_window}
                  onSaved={(limits) =>
                    setModels((list) => list.map((x) => (x.id === m.id ? { ...x, ...limits } : x)))
                  }
                  onClose={() => setExpandedId(null)}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      </div>
    </SettingsSection>
  )
}

export default AuthorizedModelsSection
