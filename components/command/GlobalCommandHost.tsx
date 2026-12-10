"use client"

// GlobalCommandHost surfaces async, conversation-independent slash-command
// results — chiefly fired /remind reminders and external app callbacks that
// arrive over MQTT after the originating request returned. Per-conversation
// cards are handled by CommandSurface; this host catches the "global" ones.
//
// Mount once near the app root (inside MqttProvider so the socket is live).
// It renders a small stack of dismissible cards pinned bottom-right, each
// answer once: the card, said to a screen reader as it lands. Every answer was
// a toast AND a card with the same words in the same corner until 8 Dec 2026.

import { CornerCard } from "@/components/ui/CornerStack"
import React, { useEffect, useState, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { announce } from "@/lib/ui/announce"
import { Bell, X, Zap } from "@/lib/icons"
import type { CommandResponse } from "@/types/command"
import type { HostedCardProps } from "./HostedCard"
import { LazyMemberInviteDialog } from "@/components/invite/LazyMemberInviteDialog"
import { lazyPart } from "@/lib/lazy/lazyPart"
import store from "@/store/store"
import { dismissCard, upsertCard } from "@/store/slice/commandSlice"

// The host's rare pieces come when they are wanted: the invite dialog when it
// is asked for (LazyMemberInviteDialog), a late answer's card or text when one
// arrives. Until 17 Oct 2026 they rode in with every signed-in first screen,
// and the text renderer brings charts, query plans and the tables service with
// it (app/firstLoad.test.ts, SHELL_LAZY). Each is a lazy part
// (lib/lazy/lazyPart): an answer's text reads as plain text until its renderer
// is in, or if it can't come, and a card that can't come says so in its place.
const PlainAnswer = ({ content }: { content: string }) => <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{content}</p>
const answerText = lazyPart<{ content: string }>(() => import("@/components/ai/MarkdownMessage").then((m) => m.default), {
    placeholder: PlainAnswer,
    failed: PlainAnswer,
})
const NoCardYet = () => null
const CardUnavailable = ({ retry }: { retry: () => void }) => (
    <div className="flex flex-col items-start gap-2">
        <p className="text-sm text-ink-2">{"Couldn't show this answer. Check your connection, then try again."}</p>
        <Button type="button" variant="outline" size="sm" onClick={retry}>
            Try again
        </Button>
    </div>
)
// The card and its press (HostedCard: POST /cards/act with the card's token) come together, with the first card.
const answerCard = lazyPart<HostedCardProps>(() => import("./HostedCard").then((m) => m.default), {
    placeholder: NoCardYet,
    failed: CardUnavailable,
})

interface HostedCard {
    id: string
    response: CommandResponse
}

/**
 * A late answer's title, from what the server says it is. Every one was
 * titled "Reminder", an app's answer too (MC-BUG-8); one that doesn't say has
 * no title.
 */
function lateAnswerTitle(kind: CommandResponse["kind"]): string | undefined {
    if (kind === "reminder") return "Reminder"
    if (kind === "app") return "Reply from an app"
    return undefined
}

/** A late answer's words under its title: a reminder's "⏰ Reminder: " is the title already. */
function answerWords(resp: CommandResponse): string {
    const text = (resp.text ?? "").replace(/^⏰\s*/, "")
    return resp.kind === "reminder" ? text.replace(/^Reminder:\s*/, "") : text
}

const GlobalCommandHost: React.FC = () => {
    const [cards, setCards] = useState<HostedCard[]>([])
    const [inviteOpen, setInviteOpen] = useState(false)

    const dismiss = useCallback((id: string) => {
        setCards((prev) => prev.filter((c) => c.id !== id))
    }, [])

    // Open the member invite dialog when the command palette fires the event.
    useEffect(() => {
        const onInvite = () => setInviteOpen(true)
        window.addEventListener("open-invite-people", onInvite)
        return () => window.removeEventListener("open-invite-people", onInvite)
    }, [])

    useEffect(() => {
        const handler = (e: Event) => {
            const resp = (e as CustomEvent).detail as CommandResponse
            if (!resp) return

            // Said once, as it lands: the card is the answer, there is no toast beside it.
            const title = lateAnswerTitle(resp.kind)
            const words = answerWords(resp)
            if (title || words) announce([title, words].filter(Boolean).join(": "))

            // An app's later answer carries the trigger of the card it answers
            // (a press's, over MQTT), and takes that card's place only when it
            // says so (replace_original); anything else joins the card. An app
            // may answer five times at one response URL: "Deploy started", then
            // "Deploy finished". A card in a conversation is answered there, so
            // the card pressed doesn't stay live beside its answer (CR 4929);
            // replaced by an action alone, it goes, as useCommandRunner has it.
            const stamp = `${Date.now()}_${Math.random().toString(36).slice(2)}`
            const held = resp.trigger_id && Object.values(store.getState().command.cards).flat().find((c) => c.trigger_id === resp.trigger_id)
            if (held) {
                const shows = !!resp.blocks?.length || !!resp.text
                const card = { ...held, response: resp, created_at: Date.now() }
                if (resp.replace_original) store.dispatch(shows ? upsertCard(card) : dismissCard(held))
                else if (shows) store.dispatch(upsertCard({ ...card, trigger_id: `${held.trigger_id}~${stamp}` }))
                return
            }
            const id = resp.trigger_id || `ev_${stamp}`
            setCards((prev) =>
                resp.replace_original && prev.some((c) => c.id === id)
                    ? prev.map((c) => (c.id === id ? { id, response: resp } : c))
                    : [...prev.slice(-4), { id: prev.some((c) => c.id === id) ? `${id}~${stamp}` : id, response: resp }],
            )
        }
        window.addEventListener("command-ephemeral", handler)
        return () => window.removeEventListener("command-ephemeral", handler)
    }, [])

    const replace = useCallback((id: string, next: CommandResponse) => {
        setCards((prev) => prev.map((c) => (c.id === id ? { id, response: next } : c)))
    }, [])

    return (
        <>
            <LazyMemberInviteDialog open={inviteOpen} onOpenChange={setInviteOpen} />
            {cards.length > 0 && (
                // The right-hand corner stack places them (components/ui/CornerStack),
                // above the demo prompt and under the toasts.
                <CornerCard side="right" order={1} className="flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
                    {cards.map((card) => (
                        <div
                            key={card.id}
                            className="relative rounded-xl bg-pop p-3.5 text-ink shadow-e3"
                        >
                            <div className="flex items-start gap-2">
                                <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                                    {/* A bell for a reminder; anything else is a command's answer. */}
                                    {card.response.kind === "reminder" ? <Bell className="h-3 w-3" /> : <Zap className="h-3 w-3" />}
                                </span>
                                <div className="min-w-0 flex-1">
                                    {lateAnswerTitle(card.response.kind) ? (
                                        <p data-late-answer-title="" className="text-meta font-medium text-ink-2">
                                            {lateAnswerTitle(card.response.kind)}
                                        </p>
                                    ) : null}
                                    {card.response.blocks && card.response.blocks.length > 0 ? (
                                        <answerCard.Part response={card.response} onReplace={(next) => replace(card.id, next)} />
                                    ) : answerWords(card.response) ? (
                                        <div className="text-sm leading-relaxed text-foreground">
                                            <answerText.Part content={answerWords(card.response)} />
                                        </div>
                                    ) : null}
                                </div>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
                                    onClick={() => dismiss(card.id)}
                                    aria-label="Dismiss"
                                >
                                    <X className="h-3.5 w-3.5" />
                                </Button>
                            </div>
                        </div>
                    ))}
                </CornerCard>
            )}
        </>
    )
}

export default GlobalCommandHost
