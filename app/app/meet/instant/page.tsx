"use client";

import { FEATURE_AI, useFeature } from "@/hooks/useClientConfig";
import { displayNameOf } from "@/lib/personName"
import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { goBack } from "@/lib/navigation/back";
import { PreJoin } from "@/components/livekit/PreJoin";
import { JoinByCode } from "@/components/livekit/JoinByCode";
import { joinLanguage } from "@/components/livekit/callState";
import { handOffMeeting, meetingPagePath, rememberGuestLink } from "@/components/livekit/instantMeeting";
import { useFetchOnlyOnce } from "@/hooks/useFetch";
import { UserProfileInterface } from "@/types/user";
import { GetEndpointUrl } from "@/services/endPoints";
import { guestMeetingLink } from "@/services/guestService";
import { createInstantMeetingAs, meetingIdOf } from "@/services/callService";
import { apiErrorMessage } from "@/lib/utils/apiError";
import { Loader2 } from "@/lib/icons";

/**
 * Starting an instant meeting (⌘K › Start a meeting). Once the server has
 * made it, the meeting moves to its own page, /app/meet/m/<id>, which its
 * creator can come back to (CALL-BUG-17): the host's token and the guest link
 * used to live only in this page's state, and leaving or reloading lost both.
 */
export default function InstantMeetingPage() {
    const router = useRouter();
    const pathname = usePathname();
    const [starting, setStarting] = useState(false);
    const [startError, setStartError] = useState<string | undefined>();

    const selfProfile = useFetchOnlyOnce<UserProfileInterface>(GetEndpointUrl.SelfProfile);
    // A background made from words, through the workspace's model (meet-09): offered to a member where AI is on.
    const madeBackgrounds = useFeature(FEATURE_AI);

    const handlePreJoin = async (values: { audioEnabled: boolean; videoEnabled: boolean }) => {
        setStarting(true);
        setStartError(undefined);
        try {
            const res = await createInstantMeetingAs(joinLanguage());
            const id = meetingIdOf(res);
            handOffMeeting(id, { hostToken: res.host_token, audio: values.audioEnabled, video: values.videoEnabled });
            rememberGuestLink(id, guestMeetingLink(res.guest_token));
            router.replace(meetingPagePath(id));
        } catch (e) {
            // Said under the button, in the server's words when it has them
            // (guest access off names itself); never a guessed cause.
            setStartError(apiErrorMessage(e, "Couldn't start the meeting. Try again in a moment."));
            setStarting(false);
        }
    };

    // Back in the app, or up to Home when this is where they came in (lib/navigation/back): never out of the app.
    const handleCancel = () => goBack(router, pathname ?? "");

    return (
        <div className="relative">
            <PreJoin
                onJoin={handlePreJoin}
                username={displayNameOf(selfProfile.data?.data) || ""}
                hueId={selfProfile.data?.data.user_uuid}
                madeBackgrounds={madeBackgrounds}
                joinLabel="Start meeting"
                joining={starting}
                joinError={startError}
                // A new meeting: nobody is in it yet.
                inCall={[]}
                onCancel={handleCancel}
                extra={<JoinByCode />}
            />
            {starting && (
                <div className="absolute inset-0 flex items-center justify-center bg-background/60">
                    <Loader2 className="h-6 w-6 text-muted-foreground motion-safe:animate-spin" />
                </div>
            )}
        </div>
    );
}
