"use client"

// Quiet channels (slack-02 B2): the workspace's rule that archives a channel
// nobody has written in for a number of days, softly, so its admins or a
// workspace admin can restore it. Off until an admin turns it on; free on
// every plan. #general and the channels new members join are always kept,
// and an admin keeps any other channel they can read from its details
// ("Keep active"); the card lists those, and counts the kept private ones the
// admin isn't in without naming them (the server never sends their names).
//
// Design v3 (admin A7): the switch saves on change; the days save when the
// field is left or Enter is pressed, and say "Saved" beside the label; a
// refusal leaves the server's reason under the field. Before the days are
// saved, the card says what the next daily run would archive at them (the
// switch's days while the rule is off, the typed days while it is on), as the
// server previews it, naming only public channels; saving stays one click.
// A lazy chunk: it takes its paths and words from components/admin/
// idleChannels, never the shared core's services.

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { NumberUnitInput } from "@/components/ui/settingsControls"
import { SettingRow, SettingsCard, SettingsCardError, SettingsRowsSkeleton, SettingsSection, SwitchRow } from "@/components/ui/settingsSection"
import { switchOffer, useSaveStatus } from "@/components/ui/saveStatus"
import { useFetch } from "@/hooks/useFetch"
import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance"
import { Hash, Lock } from "@/lib/icons"
import {
    DEFAULT_IDLE_DAYS,
    IDLE_RULE_PATH,
    idleDaysProblem,
    idleExemptPath,
    idlePreviewPath,
    idlePreviewWords,
    type IdleExemptChannel,
    type IdlePreview,
    type IdleRule,
} from "@/components/admin/idleChannels"

export default function IdleChannelsCard() {
    const rule = useFetch<{ data: IdleRule }>(IDLE_RULE_PATH, undefined, undefined, OWN_ERRORS)
    const r = rule.data?.data
    const { status, run } = useSaveStatus()
    const days = useDaysField(r)
    const [releasing, setReleasing] = useState<string | null>(null)
    const on = !!r && r.days > 0
    // The days the preview is for: those the switch would save while the rule
    // is off, those typed while it is on (none while they can't be saved),
    // asked once typing pauses (a timer of its own: the shared debounce hook
    // would be one more module copied into this lazy chunk).
    const previewDays = !r ? 0 : !on ? DEFAULT_IDLE_DAYS : idleDaysProblem(days.value, r.min_days, r.max_days) ? 0 : Number(days.value)
    const [asked, setAsked] = useState(previewDays)
    useEffect(() => {
        const timer = setTimeout(() => setAsked(previewDays), 400)
        return () => clearTimeout(timer)
    }, [previewDays])
    const preview = useFetch<{ data: IdlePreview }>(asked > 0 ? idlePreviewPath(asked) : "", undefined, undefined, OWN_ERRORS)
    const previewed = preview.data?.data
    const words = previewed ? idlePreviewWords(previewed) : null

    /** Saves the days (0 off) and puts the answer in the cache. */
    const saveDays = async (next: number) => {
        const res = await axiosInstance.post(IDLE_RULE_PATH, { days: next }, OWN_ERRORS)
        await rule.mutate(res.data as { data: IdleRule }, { revalidate: false })
    }
    const toggle = async (on: boolean): Promise<boolean> =>
        run(() => saveDays(on ? DEFAULT_IDLE_DAYS : 0), switchOffer("Archive quiet channels", on, toggle))

    const commitDays = async () => {
        if (!r) return
        const problem = idleDaysProblem(days.value, r.min_days, r.max_days)
        days.setProblem(problem)
        if (problem || Number(days.value) === r.days) return
        await setDays(Number(days.value), r.days)
    }
    /** Saves the days, offered back as the days before. */
    const setDays = (next: number, before: number): Promise<boolean> =>
        run(() => saveDays(next), { what: `Days without a message: ${next.toLocaleString("en")}`, undo: () => setDays(before, next) })

    /** Keeps a channel active, or stops, and reads the list again. */
    const keep = async (channelUUID: string, exempt: boolean) => {
        await axiosInstance.post(idleExemptPath(channelUUID), { exempt }, OWN_ERRORS)
        await rule.mutate()
    }
    const release = async (ch: IdleExemptChannel) => {
        setReleasing(ch.ch_uuid)
        try {
            await run(() => keep(ch.ch_uuid, false), { what: `Stopped keeping #${ch.ch_name} active`, undo: () => keep(ch.ch_uuid, true) })
        } finally {
            setReleasing(null)
        }
    }

    const kept = r?.exempt ?? []

    return (
        <SettingsSection
            id="general-quiet-channels"
            title="Quiet channels"
            description="Archive channels nobody has written in for a while. Their admins or a workspace admin can restore them. #general and the channels new members join are never archived."
        >
            <SettingsCard>
                {rule.isError && !r ? (
                    <SettingsCardError what="the rule for quiet channels" onRetry={() => void rule.mutate()} />
                ) : !r ? (
                    <div aria-label="Loading the rule for quiet channels" className="contents">
                        <SettingsRowsSkeleton rows={2} />
                    </div>
                ) : (
                    <>
                        <SwitchRow
                            id="quiet-channels"
                            label="Archive quiet channels"
                            description={on ? `After ${r.days} days without a message, checked once a day.` : "Off: no channel is archived for being quiet."}
                            checked={on}
                            disabled={status.state === "saving"}
                            status={status}
                            onChange={(v) => void toggle(v)}
                        />
                        {on && (
                            <SettingRow
                                label="Days without a message"
                                description={days.problem ?? `Between ${r.min_days} and ${r.max_days.toLocaleString("en")}.`}
                                controlId="quiet-channels-days"
                            >
                                <NumberUnitInput
                                    id="quiet-channels-days"
                                    unit="days"
                                    min={r.min_days}
                                    max={r.max_days}
                                    aria-describedby="quiet-channels-days-desc"
                                    invalid={!!days.problem}
                                    value={days.value}
                                    onChange={(e) => days.setValue(e.target.value)}
                                    onBlur={() => void commitDays()}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") void commitDays()
                                    }}
                                />
                            </SettingRow>
                        )}
                        {previewDays > 0 && (
                            <div role="status" aria-label="What the next daily run would archive" className="px-4 py-3">
                                {words ? (
                                    <>
                                        <p className="text-ui text-ink">{words.count}</p>
                                        {words.names && <p className="mt-0.5 break-words text-meta text-ink-3">{words.names}</p>}
                                    </>
                                ) : (
                                    <p className="text-meta text-ink-3">
                                        {preview.isError
                                            ? "Couldn't count the channels the next daily run would archive."
                                            : "Counting the channels the next daily run would archive…"}
                                    </p>
                                )}
                            </div>
                        )}
                        <div className="px-4 py-3">
                            <p className="text-ui font-medium text-ink">Kept active</p>
                            <p className="text-meta text-ink-3">
                                {kept.length === 0 && r.hidden === 0
                                    ? "None yet. Keep a channel from its details: Keep active."
                                    : "Never archived for being quiet. Keep another from its details."}
                            </p>
                            {kept.length > 0 && (
                                <ul aria-label="Channels kept active" className="mt-2 divide-y divide-line">
                                    {kept.map((ch) => (
                                        <li key={ch.ch_uuid} className="flex min-h-10 items-center gap-2 py-1">
                                            {ch.ch_private ? <Lock aria-hidden className="size-4 text-ink-3" /> : <Hash aria-hidden className="size-4 text-ink-3" />}
                                            <span className="min-w-0 flex-1 truncate text-ui text-ink">{ch.ch_name}</span>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="h-11 md:h-8"
                                                busy={releasing === ch.ch_uuid}
                                                aria-label={`Stop keeping #${ch.ch_name} active`}
                                                onClick={() => void release(ch)}
                                            >
                                                Stop keeping
                                            </Button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {r.hidden > 0 && (
                                <p className="mt-2 text-meta text-ink-3">
                                    And {r.hidden} private {r.hidden === 1 ? "channel" : "channels"} you aren&apos;t in.
                                </p>
                            )}
                        </div>
                    </>
                )}
            </SettingsCard>
        </SettingsSection>
    )
}

/** The days field: what is typed, and why it can't be saved; back to the server's days whenever they change. */
function useDaysField(r: IdleRule | undefined) {
    const [value, setValue] = useState("")
    const [problem, setProblem] = useState<string | null>(null)
    const saved = r?.days ?? 0
    useEffect(() => {
        setValue(saved > 0 ? String(saved) : String(DEFAULT_IDLE_DAYS))
        setProblem(null)
    }, [saved])
    return { value, setValue, problem, setProblem }
}
