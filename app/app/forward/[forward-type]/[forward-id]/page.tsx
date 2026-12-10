"use client";


import {useLayoutEffect, useRef} from "react";
import {useParams, usePathname, useRouter} from "next/navigation";
import {forwardSourceOf} from "@/lib/chat/forwardSource";
import {Button} from "@/components/ui/button";
import {ForwardFields} from "@/components/dialog/forwardFields";
import {useForwardDraft} from "@/components/dialog/useForwardDraft";
import {goBack} from "@/lib/navigation/back";

export default function Page() {


    const params = useParams()
    const fwdType = params?.["forward-type"] as string
    const fwdId = params?.["forward-id"] as string

    // The message by its kind (lib/chat/forwardSource): a DM's or a group's by
    // its id, or a channel post with its channel.
    const source = forwardSourceOf(fwdType, fwdId)

    // The page's own draft, as the computer's dialog has (components/dialog/useForwardDraft):
    // empty on every visit, kept after a failure, and never sent without a place chosen.
    const router = useRouter()
    const pathname = usePathname()
    // Where the phone is now. A forward goes back once it is sent, only from
    // the page it was sent from: answered after the person went somewhere
    // else, it took them back from there (CODE-REVIEWER-886 N3). The draft
    // does nothing at all once the page is gone.
    const now = useRef(pathname)
    useLayoutEffect(() => {
        now.current = pathname
    }, [pathname])
    const draft = useForwardDraft(source, () => {
        if (now.current === pathname) goBack(router, pathname)
    })


    // The page's gutter: the chip field, the message box and the preview sit
    // 16px in from the screen's edges. Forward is the page's one action, in
    // a footer pinned to the thumb's edge, and the form stays while it sends.
    return (
        <div className='flex h-full flex-col'>
            <div className='min-h-0 flex-1 overflow-y-auto flex flex-col gap-4 px-4 pt-4 pb-4'>
                <ForwardFields draft={draft}/>
            </div>
            <div className='shrink-0 border-t bg-background px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]'>
                <Button className='h-11 w-full' onClick={() => draft.send()} disabled={draft.recipients.length == 0 || draft.previewLoading} busy={draft.sending}>
                    Forward
                </Button>
            </div>
        </div>
    );
}
