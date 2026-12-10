"use client"

/**
 * AiModelPicker — lets a member choose which admin-authorized model their AI
 * assistant uses. The choice is persisted server-side as a per-user
 * preference, so the next message automatically runs on it (the backend
 * resolves the model per request). "Workspace default" clears the preference.
 *
 * Renders nothing when the admin has not authorized any extra models, so the
 * UI stays clean for the common single-model setup.
 */

import React, { useEffect, useState } from "react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { UserModelOption } from "@/services/aiModelService"
import { withAI } from "@/components/common/withFeature"

const DEFAULT_VALUE = "__default__"

/**
 * What the picker reads and saves with, handed by its opener: the app's own (components/ai/aiModelClient) or one
 * fetched when first asked (the board's AI panel, a chunk that reaches no shared core: V-1254).
 */
export interface AiModelClient {
  /** The models the member may choose, and their choice ("" or none: the workspace's). */
  models: () => Promise<{ models: UserModelOption[]; selected_model_id?: string }>
  /** Saves the member's choice ("" clears it). */
  choose: (modelId: string) => Promise<unknown>
  /** Says a change that didn't save. */
  failed: (error: unknown) => void
}

const AiModelPicker: React.FC<{ client: AiModelClient }> = ({ client }) => {
  const [models, setModels] = useState<UserModelOption[]>([])
  const [selected, setSelected] = useState<string>(DEFAULT_VALUE)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    client
      .models()
      .then((res) => {
        if (cancelled) return
        setModels(res.models)
        setSelected(res.selected_model_id || DEFAULT_VALUE)
      })
      .catch(() => {
        /* non-fatal: hide the picker */
      })
    return () => {
      cancelled = true
    }
  }, [client])

  // Nothing to choose from -> don't render anything.
  if (models.length === 0) return null

  const handleChange = async (value: string) => {
    const prev = selected
    setSelected(value)
    setSaving(true)
    try {
      await client.choose(value === DEFAULT_VALUE ? "" : value)
    } catch (error) {
      setSelected(prev) // revert on failure
      client.failed(error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Select value={selected} onValueChange={handleChange} disabled={saving}>
      <SelectTrigger dense
        // Ghost chip (hub.md AI1: 12/510 ink-2), visible focus ring;
        // a finger's reach 44px (F3, V-1296).
        className="h-6 w-auto max-w-[160px] gap-1 rounded-sm border-none bg-transparent px-2 text-meta font-medium text-ink-2 shadow-none hover:bg-hover hover:text-foreground focus:ring-0 focus-visible:ring-2 focus-visible:ring-ring/70 [&>span]:truncate"
        aria-label="AI model"
        data-touch-target=""
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="start">
        <SelectItem value={DEFAULT_VALUE} className="text-xs">
          Workspace model
        </SelectItem>
        {models.map((m) => (
          <SelectItem key={m.id} value={m.id} className="text-xs">
            {m.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

// Gated on the AI subsystem: hidden entirely on the AI-free v1 edition, whose backend
// serves no AI routes, and on v2 whenever an admin has switched AI off. Wrapping the
// export covers every place this is rendered, desktop and mobile, rather than asking
// each of them to remember.
export default withAI(AiModelPicker)