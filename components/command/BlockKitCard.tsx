"use client"

// BlockKitCard renders a Slack-compatible Block Kit subset into React, with
// interactive buttons/selects wired to the command interaction round-trip.
// It mirrors the design language of ActionConfirmation (the AI action card)
// so command output feels native. XSS-safe: text is rendered as plain React
// children (mrkdwn gets a minimal, safe inline transform), never innerHTML.

import React from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils/helpers/cn"
import type { Block, BlockElement, BlockText } from "@/types/command"

interface BlockKitCardProps {
    blocks: Block[]
    /**
     * A press on a button or a pick in a select. Absent where the card can't
     * be pressed (the server sealed nothing on it): its buttons and selects
     * are then drawn disabled and say why, never live with nothing behind
     * them (the corner host drew every late answer's buttons dead until
     * 8 Dec 2026). A link button opens its address either way.
     */
    onAction?: (el: BlockElement) => void
    /**
     * The control a press was made on. While it is on its way, and after it
     * until the card is replaced, none of the card's controls can be used: an
     * app's press answers nothing at once, and a second press, on that button
     * or another, posted again (CR 4929).
     */
    busyActionId?: string | null
    /** The press went, and its answer comes later (an app's, over MQTT): the pressed button says Sent. */
    sent?: boolean
    className?: string
}

// renderMrkdwn applies a tiny, safe subset of Slack mrkdwn (*bold*, _italic_,
// `code`) as React nodes — no innerHTML, so there is no injection surface.
function renderMrkdwn(text: string): React.ReactNode[] {
    const out: React.ReactNode[] = []
    const re = /(\*[^*]+\*)|(_[^_]+_)|(`[^`]+`)/g
    let last = 0
    let m: RegExpExecArray | null
    let key = 0
    while ((m = re.exec(text)) !== null) {
        if (m.index > last) out.push(text.slice(last, m.index))
        const tok = m[0]
        if (tok.startsWith("*")) {
            out.push(<strong key={key++} className="font-semibold">{tok.slice(1, -1)}</strong>)
        } else if (tok.startsWith("_")) {
            out.push(<em key={key++} className="italic">{tok.slice(1, -1)}</em>)
        } else {
            out.push(
                <code key={key++} className="px-1 py-0.5 rounded bg-foreground/10 font-mono text-[0.85em]">
                    {tok.slice(1, -1)}
                </code>,
            )
        }
        last = m.index + tok.length
    }
    if (last < text.length) out.push(text.slice(last))
    return out
}

function renderText(t?: BlockText): React.ReactNode {
    if (!t) return null
    if (t.type === "mrkdwn") return <span className="whitespace-pre-wrap">{renderMrkdwn(t.text)}</span>
    return <span className="whitespace-pre-wrap">{t.text}</span>
}

/** Why a card's control can't be used, where nothing can press it. */
const NOT_PRESSABLE = "This card can't be used here. Run the command again for a fresh one."
const SENT = "Sent. The answer takes this card's place."

const BlockKitCard: React.FC<BlockKitCardProps> = ({ blocks, onAction, busyActionId, sent, className }) => {
    if (!blocks || blocks.length === 0) return null

    return (
        <div className={cn("flex flex-col gap-2 rounded-xl border border-border bg-card p-3 shadow-e1", className)}>
            {blocks.map((block, i) => {
                switch (block.type) {
                    case "header":
                        return (
                            <div key={i} className="text-sm font-semibold text-foreground">
                                {renderText(block.text)}
                            </div>
                        )
                    case "section":
                        return (
                            <div key={i} className="text-sm leading-relaxed text-foreground/90">
                                {renderText(block.text)}
                                {block.fields && block.fields.length > 0 && (
                                    <div className="mt-1.5 grid grid-cols-2 gap-2">
                                        {block.fields.map((f, fi) => (
                                            <div key={fi} className="text-xs text-muted-foreground">
                                                {renderText(f)}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )
                    case "context":
                        return (
                            <div key={i} className="text-2xs text-muted-foreground">
                                {renderText(block.text)}
                            </div>
                        )
                    case "divider":
                        return <hr key={i} className="border-border/60" />
                    case "image":
                        return (
                            // At its own size, never wider than the card: a GIF
                            // stretched to the card's width sat letterboxed in a
                            // 685px well at 1280. At most 200px tall on a phone,
                            // so the card, the box and some of the conversation
                            // fit above the keyboard.
                            <div key={i} className="w-fit max-w-full overflow-hidden rounded-lg bg-muted/40">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                    src={block.image_url}
                                    alt={block.alt_text || "image"}
                                    className="block h-auto max-h-[200px] w-auto max-w-full transition-opacity duration-150 md:max-h-80 md:max-w-[400px]"
                                    loading="eager"
                                />
                            </div>
                        )
                    case "actions":
                        return (
                            <div key={i} className="flex flex-wrap gap-2">
                                {(block.elements || []).map((el, ei) => {
                                    // The pressed button while its press is on its way: busy, and still focused.
                                    const waiting = !sent && busyActionId === el.action_id
                                    const locked = !onAction || (busyActionId != null && !waiting)
                                    const why = onAction ? (sent ? SENT : undefined) : NOT_PRESSABLE
                                    if (el.type === "button") {
                                        const variant: "default" | "destructive" | "outline" =
                                            el.style === "primary" ? "default"
                                            : el.style === "danger" ? "destructive"
                                            : "outline"
                                        if (el.url) {
                                            return (
                                                <a
                                                    key={ei}
                                                    href={el.url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex"
                                                >
                                                    <Button size="sm" variant={variant} className="h-8">
                                                        {el.text?.text || "Open"}
                                                    </Button>
                                                </a>
                                            )
                                        }
                                        return (
                                            <Button
                                                key={ei}
                                                size="sm"
                                                variant={variant}
                                                className="h-8"
                                                busy={waiting}
                                                disabled={locked}
                                                disabledReason={why}
                                                onClick={() => onAction?.(el)}
                                            >
                                                {/* Busy, it keeps its label (Button spins beside it, app/interaction.css): "…" said
                                                    nothing of which was pressed, and its width moved its neighbours (DESIGN-REVIEWER-1, 9 Dec). */}
                                                {sent && busyActionId === el.action_id ? "Sent" : el.text?.text || el.action_id}
                                            </Button>
                                        )
                                    }
                                    if (el.type === "select") {
                                        return (
                                            <select
                                                key={ei}
                                                className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                                                disabled={!onAction || busyActionId != null}
                                                title={why}
                                                onChange={(e) => onAction?.({ ...el, value: e.target.value })}
                                                defaultValue=""
                                            >
                                                <option value="" disabled>
                                                    {el.text?.text || "Select…"}
                                                </option>
                                                {(el.options || []).map((o, oi) => (
                                                    <option key={oi} value={o.value}>
                                                        {o.text}
                                                    </option>
                                                ))}
                                            </select>
                                        )
                                    }
                                    return null
                                })}
                            </div>
                        )
                    default:
                        return null
                }
            })}
        </div>
    )
}

export default BlockKitCard
