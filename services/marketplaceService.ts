import axiosInstance from "@/lib/axiosInstance"
import { AdminGet, AdminPost } from "@/services/endpoints/admin"
import { tablePath } from "@/lib/tables/route"
import { app_board_path } from "@/types/paths"

// Templates client: shareable templates (agents, workflows, tables, docs, boards).
// Publish something you built, browse, and install a copy. All mutations are
// POST (OneCamp router convention); reads use useFetch in components. A doc
// template's own calls (save a doc as one, use one in an empty doc) are in
// services/docHomeService.ts.

export type TemplateKind = "agent" | "workflow" | "table" | "doc" | "board"

/** The workspace's board templates, listed. */
export const boardTemplatesKey = `${AdminGet.MarketplaceTemplates}?kind=board`

export interface MarketplaceTemplate {
  id: string
  kind: TemplateKind
  name: string
  description?: string | null
  icon?: string | null
  payload: string // raw JSON
  created_by: string
  created_at: string
  updated_at: string
  author_name?: string
}

interface InstallResult {
  kind: TemplateKind
  entity_id: string
  name: string
  // Made too when a table template is used with its project and channel.
  project_name?: string
  channel_name?: string
}

/** A table template's project and channel, made around its tables in this team. */
export interface InstallAround {
  project_team_uuid: string
}

export async function publishTemplate(input: {
  kind: TemplateKind
  name: string
  description?: string
  icon?: string
  payload: unknown
}): Promise<MarketplaceTemplate> {
  const res = await axiosInstance.post(AdminPost.CreateMarketplaceTemplate, input)
  return res.data?.data as MarketplaceTemplate
}

export async function deleteTemplate(id: string): Promise<void> {
  await axiosInstance.post(`${AdminPost.DeleteMarketplaceTemplate}/${id}/delete`)
}

// No options sends no body: the install as it always was.
export async function installTemplate(id: string, around?: InstallAround): Promise<InstallResult> {
  const res = await axiosInstance.post(`${AdminPost.InstallMarketplaceTemplate}/${id}/install`, around)
  return res.data?.data as InstallResult
}

/** One template, in full. */
export async function getTemplate(id: string): Promise<MarketplaceTemplate> {
  const res = await axiosInstance.get(`${AdminGet.MarketplaceTemplates}/${encodeURIComponent(id)}`)
  return res.data?.data as MarketplaceTemplate
}

// Where an installed entity lives, for post-install navigation.
export function installedPath(res: InstallResult, templateId?: string): string {
  switch (res.kind) {
    case "table":
      return tablePath(res.entity_id)
    case "agent":
      return `/app/settings/agents`
    case "workflow":
      return `/app/settings/workflows`
    case "doc":
      // Its title ready to type over, as any new doc opens.
      return `/app/doc/${res.entity_id}?new=1`
    case "board":
      // The board lays it on itself (components/board/boardWorkbench).
      return `${app_board_path}/${res.entity_id}${templateId ? `?template=team:${encodeURIComponent(templateId)}` : ""}`
    default:
      return "/app/templates"
  }
}
