"use client"

import { memo, useMemo } from "react"
import { IntentLink } from "@/components/navigationBar/desktop/IntentLink"
import { useFetchOnlyOnce } from "@/hooks/useFetch"
import { GetEndpointUrl } from "@/services/endPoints"
import { htmlToPreviewText } from "@/lib/utils/htmlToPreviewText"
import { PERSON_AWAY, readSystemLine, systemLineLink } from "@/lib/conversation/systemLine"
import { awayWords } from "@/lib/calendar/awayWords"
import { displayNameOf } from "@/lib/personName"
import { useComposerTarget } from "@/components/conversation/ComposerHost"
import { isThread } from "@/lib/conversation/types"
import type { UserProfileInterface } from "@/types/user"

/**
 * A line the server wrote about the conversation ("Maya added Priya"), drawn
 * as a line across the conversation rather than as someone's message: no
 * avatar, no actions, nothing to reply to. Its words are the server's, which
 * named everyone when it wrote them; where it leads (the group it continues
 * in, the one it came from, the channel it became) is a link beside them
 * (lib/conversation/systemLine). A person-away line is said by the web, by
 * the actor's first name, from the profile the DM already read, and the day
 * they're back in the calendar's words.
 */
export const SystemLineRow = memo(function SystemLineRow({ html, facts }: { html: string; facts?: string }) {
    const me = useFetchOnlyOnce<UserProfileInterface>(GetEndpointUrl.SelfProfile).data?.data
    const self = me?.user_uuid
    const read = useMemo(() => readSystemLine(facts), [facts])
    // Who is away: the reader, or (in a DM) the other person, whose profile the DM read already.
    const away = read?.kind === PERSON_AWAY ? read : null
    const actor = away?.actor && away.actor !== self ? away.actor : ""
    const other = useFetchOnlyOnce<UserProfileInterface>(actor && self ? `${GetEndpointUrl.SelfProfile}/${actor}` : "").data?.data
    const name = away ? displayNameOf(away.actor === self ? me : other) : ""
    const words = useMemo(() => (away ? awayWords(name, away.back) : htmlToPreviewText(html, 400)), [away, name, html])
    // The conversation the line is in, for a line that leads into it (a pin).
    const target = useComposerTarget()
    const here = target && isThread(target) ? target.in : target
    const link = useMemo(() => systemLineLink(read, self, here), [read, self, here])
    return (
        <div data-system-line="" className="flex justify-center px-5 py-2">
            <p className="max-w-[640px] text-center text-meta text-ink-2 [overflow-wrap:anywhere]">
                {words}
                {link && (
                    <>
                        {" "}
                        <IntentLink
                            href={link.href}
                            data-interactive="link"
                            data-touch-target=""
                            className="relative rounded-sm font-medium text-brand-text underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                            {link.label}
                        </IntentLink>
                    </>
                )}
            </p>
        </div>
    )
})
