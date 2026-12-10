"use client"

import { cn } from "@/lib/utils/helpers/cn"
import { useState } from "react"
import { Github, GitBranch, GitPullRequest, CircleDot, RefreshCw, Download, Copy, AlertCircle, CheckCircle2, Sparkles, Loader2 } from "@/lib/icons";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button"
import type { TaskInfoInterface } from "@/types/task"
import { lazyPart } from "@/lib/lazy/lazyPart"
import { analyzeCodeIssue, type CodeAnalysisResult } from "@/services/aiCodeAnalysisService"
import { useToast } from "@/hooks/use-toast"
import { useConfirm } from "@/hooks/useConfirm"
import { saysWriteFailure } from "@/lib/http/writeSaid";

// An analysis's answer through the text renderer the command bar loads when an answer is in (GlobalCommandHost): its
// charts and query plans stay off the task page's first load, and the answer reads as plain text until it's in.
const Plain = ({ content }: { content: string }) => <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{content}</p>
const answer = lazyPart<{ content: string }>(() => import("@/components/ai/MarkdownMessage").then((m) => m.default), { placeholder: Plain, failed: Plain })

/** "onemana/app#42" from a GitHub address, or "#42" when it names no repository. Pure. */
function refOf(url: string, n: number | undefined, kind: "pull" | "issues"): string {
  const m = url.match(new RegExp(`^https://github\\.com/([^/]+/[^/]+)/${kind}/\\d+`))
  return m ? `${m[1]}#${n ?? ""}` : `#${n ?? ""}`
}

/** A pull request's state in a word. Pure. */
function prStateWord(task: Pick<TaskInfoInterface, "task_github_pr_state" | "task_github_pr_is_draft">): string {
  const state = task.task_github_pr_state || (task.task_github_pr_is_draft ? "draft" : "open")
  return state === "draft" ? "Draft" : state === "merged" ? "Merged" : state === "closed" ? "Closed" : "Open"
}

export type ChecksTone = "ok" | "bad" | "busy" | "quiet"
/** A short phrase and the tone it reads in: the checks, the review. */
export type ToneWords = { text: string; tone: ChecksTone }

/** What a pull request's checks are doing, in words and a tone; null with no checks. Pure. */
export function checksInWords(status?: string | null): ToneWords | null {
  switch (status) {
    case "success":
      return { text: "Checks passing", tone: "ok" }
    case "failure":
      return { text: "Checks failing", tone: "bad" }
    case "action_required":
      return { text: "Action required", tone: "bad" }
    case "timed_out":
      return { text: "Checks timed out", tone: "bad" }
    case "in_progress":
    case "queued":
    case "pending":
      return { text: "Checks running", tone: "busy" }
    case "cancelled":
      return { text: "Checks cancelled", tone: "quiet" }
    case "skipped":
      return { text: "Checks skipped", tone: "quiet" }
    case "neutral":
      return { text: "Checks neutral", tone: "quiet" }
    default:
      return null
  }
}

const CHECKS_INK: Record<ChecksTone, string> = { ok: "text-success-ink", bad: "text-danger-ink", busy: "text-warning-ink", quiet: "text-ink-3" }
const CHECKS_DOT: Record<ChecksTone, string> = { ok: "bg-success", bad: "bg-destructive", busy: "bg-warning", quiet: "bg-ink-4" }

/**
 * How a pull request was reviewed, in words and a tone. The server stores
 * only these three, as GitHub decides (V-986, domain/GitHubPRReview Decision):
 * each reviewer's latest decisive review stands, so a later comment never
 * replaces their approval or request for changes, and a dismissal clears it.
 * Then "changes_requested" while any standing review asks for changes, else
 * "approved" while any approves, else "commented" when reviewers have only
 * commented. Anything else, or none, is null and shows nothing. Pure.
 */
export function reviewInWords(state?: string | null): ToneWords | null {
  switch (state) {
    case "approved":
      return { text: "Approved", tone: "ok" }
    case "changes_requested":
      return { text: "Changes requested", tone: "bad" }
    case "commented":
      return { text: "Reviewed", tone: "quiet" }
    default:
      return null
  }
}

/** A dot and words in their tone (the checks, the review): visible words on a phone too; the dot is decoration. */
function DotWords({ words }: { words: ToneWords | null }) {
  if (!words) return null
  return (
    <span data-dot-words={words.tone} className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn("size-2 rounded-full", CHECKS_DOT[words.tone], words.tone === "busy" && "motion-safe:animate-pulse")} />
      <span className={cn("text-2xs font-medium", CHECKS_INK[words.tone])}>{words.text}</span>
    </span>
  )
}

interface TaskGitHubSectionProps {
  task: TaskInfoInterface
  isAdmin: boolean
  taskUUID: string
  syncStatus?: {
    status: string
    error?: string
  }
  githubConnected: boolean
  onRetrySync: () => void
  onRefresh: () => void
  onBackfill: () => void
  onUnlink: () => void
  onCreatePR: () => void
  onLinkGitHub: () => void
}

export function TaskGitHubSection({
  task,
  isAdmin,
  syncStatus,
  githubConnected,
  onRetrySync,
  onRefresh,
  onBackfill,
  onUnlink,
  onCreatePR,
  onLinkGitHub,
}: TaskGitHubSectionProps) {
  const { toast } = useToast()
  const confirm = useConfirm()
  // One tap unlinked the task for everyone (UX review A20): it asks, saying
  // what stays on GitHub. The server checks the editor (NeedEditTask).
  const askUnlink = () =>
    confirm({
      title: "Unlink this task from GitHub?",
      description: "Its issue, pull request and branch stay on GitHub. The task stops syncing with them, and nobody sees them on it here.",
      confirmText: "Unlink from GitHub",
      destructive: true,
      onConfirm: onUnlink,
    })

  const hasAnyLink = task.task_github_issue_url || task.task_github_pr_url || task.task_github_branch
  const canCreatePR = isAdmin && githubConnected && task.task_github_branch && !task.task_github_pr_url
  const canLink = isAdmin && githubConnected && !hasAnyLink

  return (
    <div className="space-y-3">
      {hasAnyLink && (
        // The Development card (step 3, part 3): what is being built for
        // the task, in the order it happens (its branch, its pull request
        // with its state and checks in words, the issue it answers), on the
        // panel's raised card. The checks were a dot with a tooltip, hidden
        // on a phone.
        <section aria-labelledby={`dev-${task.task_uuid}`} className="rounded-lg bg-raised p-3 shadow-e1" data-dev-card="">
          <div className="mb-1.5 flex flex-col gap-2 px-1 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h3 id={`dev-${task.task_uuid}`} className="text-ui-sm font-[590] text-foreground">
                Development
              </h3>
              {syncStatus?.status === "failed" && (
                <span className="flex items-center gap-1 text-2xs font-medium text-danger-ink" title={syncStatus.error || "Sync failed"}>
                  <AlertCircle className="size-3.5" />
                  Sync failed
                </span>
              )}
              {syncStatus?.status === "pending" && (
                <span className="flex items-center gap-1 text-2xs font-medium text-warning-ink">
                  <span aria-hidden className="size-2 rounded-full bg-warning motion-safe:animate-pulse" />
                  Syncing…
                </span>
              )}
              {syncStatus?.status === "synced" && (
                <span className="flex items-center gap-1 text-2xs font-medium text-success-ink" title="Synced with GitHub">
                  <CheckCircle2 className="size-3.5" />
                  Synced
                </span>
              )}
            </div>
            {isAdmin ? (
              <div className="-mx-1 flex flex-wrap items-center gap-1 sm:mx-0">
                {syncStatus?.status === "failed" && (
                  <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={onRetrySync}>
                    <RefreshCw className="size-3" /> Retry
                  </Button>
                )}
                <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" title="Pull latest state from GitHub" onClick={onRefresh}>
                  <RefreshCw className="size-3" /> Refresh
                </Button>
                <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" title="Pull any GitHub comments that haven't been synced into OneCamp yet" onClick={onBackfill}>
                  <Download className="size-3" /> Backfill
                </Button>
                <Button variant="ghost" size="sm" className="h-7 text-xs text-danger-ink hover:text-danger-ink" onClick={askUnlink}>
                  Unlink
                </Button>
              </div>
            ) : null}
          </div>
          <dl className="space-y-0.5">
            {task.task_github_branch && (
              <div data-dev-row="branch" className="group flex min-h-9 min-w-0 items-center gap-3 rounded-md px-1">
                <dt className="flex w-28 shrink-0 items-center gap-2 text-ui-sm text-ink-3">
                  <GitBranch className="size-3.5 shrink-0" />
                  Branch
                </dt>
                <dd className="flex min-w-0 flex-1 items-center justify-between gap-2">
                  <span className="truncate font-mono text-xs text-foreground">{task.task_github_branch}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="pointer-events-none h-7 shrink-0 gap-1 text-2xs transition-opacity group-focus-within:pointer-events-auto group-hover:pointer-events-auto sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100"
                    onClick={(e) => {
                      e.preventDefault()
                      navigator.clipboard.writeText(task.task_github_branch || "")
                      toast({ title: "Copied branch name" })
                    }}
                  >
                    <Copy className="size-3" /> <span className="hidden sm:inline">Copy</span>
                  </Button>
                </dd>
              </div>
            )}
            {task.task_github_pr_url && (
              <div data-dev-row="pr" className="flex min-h-9 min-w-0 items-center gap-3 rounded-md px-1">
                <dt className="flex w-28 shrink-0 items-center gap-2 text-ui-sm text-ink-3">
                  <GitPullRequest className="size-3.5 shrink-0" />
                  Pull request
                </dt>
                <dd className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                  <a href={task.task_github_pr_url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 font-mono text-xs text-foreground underline-offset-2 hover:underline">
                    <span className="truncate">{refOf(task.task_github_pr_url, task.task_github_pr_number, "pull")}</span>
                    <ExternalLink aria-hidden className="size-3 shrink-0 text-ink-3" />
                  </a>
                  <span className="text-2xs font-medium text-ink-2">{prStateWord(task)}</span>
                  <DotWords words={reviewInWords(task.task_github_pr_review_state)} />
                  <DotWords words={checksInWords(task.task_github_pr_check_status)} />
                </dd>
              </div>
            )}
            {task.task_github_issue_url && (
              <div data-dev-row="issue" className="flex min-h-9 min-w-0 items-center gap-3 rounded-md px-1">
                <dt className="flex w-28 shrink-0 items-center gap-2 text-ui-sm text-ink-3">
                  <CircleDot className="size-3.5 shrink-0" />
                  Issue
                </dt>
                <dd className="min-w-0 flex-1">
                  <a href={task.task_github_issue_url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 font-mono text-xs text-foreground underline-offset-2 hover:underline">
                    <span className="truncate">{refOf(task.task_github_issue_url, task.task_github_issue_number, "issues")}</span>
                    <ExternalLink aria-hidden className="size-3 shrink-0 text-ink-3" />
                  </a>
                </dd>
              </div>
            )}
          </dl>
        </section>
      )}
      {task.task_github_issue_url && githubConnected && (
        <CodeAnalysisPanel issueUrl={task.task_github_issue_url} title={task.task_name} body={task.task_description} />
      )}

      {canCreatePR && (
        <div
          className="p-3 border border-dashed border-border/60 rounded-lg bg-card/20 hover:bg-card/40 transition-colors cursor-pointer"
          onClick={onCreatePR}
        >
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <GitBranch className="h-4 w-4" />
            <span>Create draft PR from branch</span>
          </div>
        </div>
      )}

      {canLink && (
        <div
          className="p-3 border border-dashed border-border/60 rounded-lg bg-card/20 hover:bg-card/40 transition-colors cursor-pointer"
          onClick={onLinkGitHub}
        >
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Github className="h-4 w-4" />
            <span>Link to GitHub issue or PR</span>
          </div>
        </div>
      )}
    </div>
  )
}

// CodeAnalysisPanel lets a member run the code-aware bug agent on the linked
// GitHub issue: it retrieves the relevant repo files and shows a proposed
// root-cause + fix (a diff) for review. Read-only against GitHub. When the
// repo was too large to see fully, it offers a one-click "Analyze deeper".
function parseOwnerRepo(issueUrl: string): { owner: string; repo: string } | null {
  const m = issueUrl.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/issues\/\d+/)
  if (!m) return null
  return { owner: m[1], repo: m[2] }
}

const CodeAnalysisPanel: React.FC<{ issueUrl: string; title: string; body: string }> = ({
  issueUrl,
  title,
  body,
}) => {
  const { toast } = useToast()
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<CodeAnalysisResult | null>(null)

  const run = async (deep: boolean) => {
    const or = parseOwnerRepo(issueUrl)
    if (!or) {
      toast({ title: "Could not read the repo from this issue link", variant: "destructive" })
      return
    }
    setLoading(true)
    try {
      const res = await analyzeCodeIssue({ owner: or.owner, repo: or.repo, title, body, deep })
      setResult(res)
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Analysis failed"
      saysWriteFailure(e)
      toast({ title: "Couldn't analyse", description: msg, variant: "destructive" })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="rounded-lg border border-border/50 bg-card/30 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="h-4 w-4 text-muted-foreground shrink-0" />
          <span className="text-sm font-medium truncate">AI bug analysis</span>
        </div>
        {!result && (
          <Button size="sm" variant="ghost" className="h-7 text-xs gap-1 shrink-0" disabled={loading} onClick={() => run(false)}>
            {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
            {loading ? "Analysing…" : "Analyse with AI"}
          </Button>
        )}
      </div>

      {!result && !loading && (
        <p className="text-xs text-muted-foreground">
          Review the linked issue against the repo code and propose a root cause and a fix to review. Read-only:
          nothing is pushed to GitHub.
        </p>
      )}

      {result && (
        <div className="space-y-2 min-w-0">
          <div className="rounded-md bg-background/60 p-2 max-h-[28rem] overflow-y-auto overflow-x-hidden custom-scrollbar min-w-0">
            <answer.Part content={result.answer} />
          </div>

          {result.files_considered?.length > 0 && (
            <p className="text-2xs text-muted-foreground [overflow-wrap:anywhere]">
              Looked at: {result.files_considered.join(", ")}
            </p>
          )}

          {result.partial && (
            <div className="flex flex-col gap-1.5 rounded-md border border-warning/30 bg-warning/10 p-2">
              <div className="flex items-center gap-1.5 text-2xs text-warning-ink">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                This is a large repo, so the agent could only see part of it. The fix may be incomplete.
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs self-start"
                disabled={loading}
                onClick={() => run(true)}
              >
                {loading ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
                Analyse deeper
              </Button>
            </div>
          )}

          <div className="flex gap-2">
            <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={loading} onClick={() => run(false)}>
              {loading ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <RefreshCw className="h-3 w-3 mr-1" />}
              Re-run
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
