"use client"

// CommandActionBridge centralizes every client-side directive that slash
// commands can emit (set presence, set status, DND, open search, open a DM /
// channel, toggle media, navigate). The command runner dispatches typed
// `CustomEvent`s; mounting this once near the app root keeps all the receivers
// in one auditable place instead of scattering listeners across components.
//
// Why a single bridge: commands like /away, /status, /dnd, /search, /dm,
// /collapse are conversation-independent and need app-level capabilities
// (Redux, router, the status dialog, notification preferences). A dedicated
// bridge component is the clean home for that wiring and matches how
// GlobalCommandHost handles async reminders.

import { useEffect } from "react"
import { fromAway, useAppRouter } from "@/lib/navigation/appRouter"
import { useDispatch, useSelector } from "react-redux"
import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance"
import { GetEndpointUrl, PostEndpointUrl } from "@/services/endPoints"
import { openUI } from "@/store/slice/uiSlice"
import { updateUserStatus, updateUserConnectedDeviceCount } from "@/store/slice/userSlice"
import { useToast } from "@/hooks/use-toast"
import { useFetchOnlyOnce } from "@/hooks/useFetch"
import { USER_STATUS_ONLINE, USER_STATUS_OFFLINE } from "@/types/user"
import type { RootState } from "@/store/store"
import type { ChannelAndUserListInterfaceResp, UserProfileInterface } from "@/types/user"
import { rememberPause } from "@/lib/notifications/pause"
import { usePauseNotifications } from "@/hooks/usePauseNotifications"

/** isDndActive reports whether this device should keep pushes quiet. */
export { isPausedHere as isDndActive } from "@/lib/notifications/pause"

// Resolve a free-text name to a matching user or channel from the search API.
// Returns the best-scored match (preferring an exact, case-insensitive name of
// the preferred type), or null when nothing matches.
async function resolveTarget(
    target: string,
    prefer: "user" | "channel",
): Promise<ChannelAndUserListInterfaceResp | null> {
    const q = target.replace(/^[@#]/, "").trim()
    if (!q) return null
    try {
        const res = await axiosInstance.post(PostEndpointUrl.SearchUserAndChannel, { search_text: q })
        const list = (res.data as { data?: ChannelAndUserListInterfaceResp[] })?.data
            ?? (res.data as ChannelAndUserListInterfaceResp[])
        if (!Array.isArray(list) || list.length === 0) return null

        const lowered = q.toLowerCase()
        const score = (it: ChannelAndUserListInterfaceResp): number => {
            const name = (it.type === "channel" ? it.channel_name : it.user_name)?.toLowerCase() ?? ""
            let s = 0
            if (name === lowered) s += 10
            else if (name.startsWith(lowered)) s += 5
            else if (name.includes(lowered)) s += 2
            if (it.type === prefer) s += 3
            return s
        }
        const best = [...list].sort((a, b) => score(b) - score(a))[0]
        // Require at least a partial match so a single unrelated result isn't
        // wrongly used.
        if (!best || score(best) <= 0) return null
        return best
    } catch {
        return null
    }
}

export default function CommandActionBridge() {
    // Mounted once for the whole app, so this device's copy of the pause
    // follows the server even before any menu is opened.
    usePauseNotifications()
    // A way that goes anywhere from anywhere: its moves ask as a link's press does, even within the page (fromAway;
    // not lib/navigation/awayRouter, which only the palette's lazy chunks take: a module the shell and a lazy chunk
    // both take is copied into lazy chunks, lib/lazy/lazyStaticGuard V-1571).
    const router = useAppRouter()
    const dispatch = useDispatch()
    const { toast } = useToast()
    const { data: selfProfile } = useFetchOnlyOnce<UserProfileInterface>(GetEndpointUrl.SelfProfile)
    const selfUUID = selfProfile?.data?.user_uuid || ""
    // Live presence from Redux (kept current by MQTT + local updates) so the
    // idempotency check reflects the user's actual current state, not the
    // cached initial profile load.
    const liveStatus = useSelector(
        (s: RootState) => (selfUUID ? s.users.usersStatus[selfUUID]?.status : undefined),
    )

    useEffect(() => {
        // --- presence: /away, /active ---
        // The backend only accepts "online" | "offline" (there is no "away"
        // state). /away → offline, /active → online. We optimistically reflect
        // it in Redux so the user's own presence dot updates instantly; the
        // backend also fans the change out over MQTT to everyone else.
        const onPresence = (e: Event) => {
            const presence = (e as CustomEvent).detail?.presence as string
            const goOffline = presence === "away"
            const status = goOffline ? USER_STATUS_OFFLINE : USER_STATUS_ONLINE

            // Idempotency: if already in the requested state, just confirm.
            const current = liveStatus || selfProfile?.data?.user_status
            if (current === status) {
                toast({ title: goOffline ? "You're already away" : "You're already active" })
                return
            }

            axiosInstance
                .post(PostEndpointUrl.UpdateUserPresence, { user_status: status }, OWN_ERRORS)
                .then(() => {
                    if (selfUUID) {
                        dispatch(updateUserStatus({ userUUID: selfUUID, status }))
                        // Going away forces the dot off even with live devices;
                        // going active restores at least one connected device so
                        // the green dot can show immediately.
                        dispatch(
                            updateUserConnectedDeviceCount({
                                userUUID: selfUUID,
                                deviceConnected: goOffline ? 0 : Math.max(1, selfProfile?.data?.user_device_connected || 1),
                            }),
                        )
                    }
                    toast({ title: goOffline ? "You're now away" : "You're now active" })
                })
                .catch(() => toast({ title: "Couldn't update presence", variant: "destructive" }))
        }

        // --- status: /status [emoji] [text] ---
        const onSetStatus = (e: Event) => {
            const detail = (e as CustomEvent).detail as { emoji?: string; text?: string }
            // Mapping a :shortcode: to an emoji UUID requires the emoji picker,
            // so we open the status dialog prefilled — the user confirms with
            // one click. This keeps the data model correct (emoji_id) without
            // guessing. The dialog reads its prefill from the UI payload.
            dispatch(
                openUI({
                    key: "userStatusUpdate",
                    data: { userUUID: "", prefillText: detail?.text || "", prefillEmoji: detail?.emoji || "" },
                }),
            )
        }
        const onOpenStatusPicker = () => {
            dispatch(openUI({ key: "userStatusUpdate", data: { userUUID: "" } }))
        }

        // --- DND: /dnd [duration] and /dnd off ---
        // The server has already paused (or resumed) every notification by
        // the time this arrives, so phones and email go quiet too. Here this
        // device keeps its copy, the pause menus refresh, and the person hears
        // back. Quiet hours are theirs and stay untouched.
        const onSetDnd = (e: Event) => {
            const detail = (e as CustomEvent).detail as { until?: string; display?: string }
            rememberPause(detail?.until ?? null)
            window.dispatchEvent(new CustomEvent("dnd-changed", { detail: { enabled: !!detail?.until, until: detail?.until } }))
            if (!detail?.until) {
                toast({ title: "Notifications are back on" })
                return
            }
            toast({
                title: "Notifications paused",
                description: detail.display ? `Until ${detail.display}` : undefined,
            })
        }

        // --- navigation: /search, /shortcuts, /apps ---
        const onOpenSearch = (e: Event) => {
            const query = (e as CustomEvent).detail?.query as string
            fromAway(() => router.push(`/app/search?query=${encodeURIComponent(query || "")}`))
        }
        const onOpenShortcuts = () => {
            // Reuse the global command palette as the shortcuts surface.
            document.dispatchEvent(
                new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }),
            )
        }
        // "/apps <name>" searches the directory; the "/" menu's "Set up <app>"
        // opens that app (MarketplaceCard reads both).
        const onOpenApps = (e: Event) => {
            const { slug, query } = (e as CustomEvent<{ slug?: string; query?: string }>).detail ?? {}
            const params = new URLSearchParams({ tab: "apps" })
            if (slug) params.set("app", slug)
            else if (query) params.set("q", query)
            fromAway(() => router.push(`/app/admin?${params}`))
        }

        // --- display: /collapse, /expand ---
        const onToggleMedia = (e: Event) => {
            const collapsed = Boolean((e as CustomEvent).detail?.collapsed)
            try {
                document.documentElement.setAttribute("data-media-collapsed", collapsed ? "true" : "false")
                localStorage.setItem("oc_media_collapsed", collapsed ? "true" : "false")
            } catch {
                /* ignore storage failures */
            }
            toast({ title: collapsed ? "Inline media collapsed" : "Inline media expanded" })
        }

        // --- open a DM / channel by name, optionally sending a message ---
        // /dm @person message  → resolve the user, navigate to the DM, and (if
        //   a message was provided) send it via the chat API.
        // /msg #channel message → resolve the channel, navigate, and send.
        const onOpenDm = async (e: Event) => {
            const detail = (e as CustomEvent).detail as { target?: string; message?: string; target_uuid?: string }
            if (!detail?.target && !detail?.target_uuid) return

            // Prefer the exact UUID captured from the composer's @mention node.
            let userUUID = (detail.target_uuid || "").trim()
            let userName = detail.target || "user"

            if (!userUUID) {
                const match = await resolveTarget(detail.target || "", "user")
                if (!match || match.type !== "user" || !match.user_uuid) {
                    toast({ title: `Couldn't find “@${(detail.target || "").replace(/^@/, "")}”`, variant: "destructive" })
                    return
                }
                userUUID = match.user_uuid
                userName = match.user_name || userName
            }

            const msg = (detail.message || "").trim()
            if (msg) {
                try {
                    await axiosInstance.post(PostEndpointUrl.CreateChatMessage, {
                        to_uuid: userUUID,
                        text_html: `<p>${escapeHtml(msg)}</p>`,
                        media_attachments: [],
                    }, OWN_ERRORS)
                    toast({ title: `Message sent to ${userName}` })
                } catch {
                    toast({ title: "Couldn't send the message", variant: "destructive" })
                }
            }
            fromAway(() => router.push(`/app/chat/${userUUID}`))
        }
        const onOpenChannel = async (e: Event) => {
            const detail = (e as CustomEvent).detail as { target?: string; message?: string }
            if (!detail?.target) return
            const match = await resolveTarget(detail.target, "channel")
            if (!match || match.type !== "channel" || !match.channel_uuid) {
                toast({ title: `Couldn't find “#${detail.target.replace(/^#/, "")}”`, variant: "destructive" })
                return
            }
            const msg = (detail.message || "").trim()
            if (msg) {
                try {
                    await axiosInstance.post(PostEndpointUrl.CreateChannelPost, {
                        channel_id: match.channel_uuid,
                        post_text_html: `<p>${escapeHtml(msg)}</p>`,
                        post_attachments: [],
                    }, OWN_ERRORS)
                    toast({ title: `Message sent to #${match.channel_name || "channel"}` })
                } catch {
                    toast({ title: "Couldn't send the message", variant: "destructive" })
                }
            }
            fromAway(() => router.push(`/app/channel/${match.channel_uuid}`))
        }

        window.addEventListener("set-presence", onPresence)
        window.addEventListener("set-status", onSetStatus)
        window.addEventListener("open-status-picker", onOpenStatusPicker)
        window.addEventListener("set-dnd", onSetDnd)
        window.addEventListener("open-search", onOpenSearch)
        window.addEventListener("open-shortcuts-modal", onOpenShortcuts)
        window.addEventListener("open-apps", onOpenApps)
        window.addEventListener("toggle-media-collapsed", onToggleMedia)
        window.addEventListener("open-dm-with", onOpenDm)
        window.addEventListener("open-channel-by-name", onOpenChannel)

        // Restore persisted media-collapse preference on mount.
        try {
            const saved = localStorage.getItem("oc_media_collapsed")
            if (saved) document.documentElement.setAttribute("data-media-collapsed", saved)
        } catch {
            /* ignore */
        }

        return () => {
            window.removeEventListener("set-presence", onPresence)
            window.removeEventListener("set-status", onSetStatus)
            window.removeEventListener("open-status-picker", onOpenStatusPicker)
            window.removeEventListener("set-dnd", onSetDnd)
            window.removeEventListener("open-search", onOpenSearch)
            window.removeEventListener("open-shortcuts-modal", onOpenShortcuts)
            window.removeEventListener("open-apps", onOpenApps)
            window.removeEventListener("toggle-media-collapsed", onToggleMedia)
            window.removeEventListener("open-dm-with", onOpenDm)
            window.removeEventListener("open-channel-by-name", onOpenChannel)
        }
    }, [router, dispatch, toast, selfUUID, liveStatus, selfProfile?.data?.user_status, selfProfile?.data?.user_device_connected])

    return null
}

// escapeHtml minimally escapes user-supplied slash-command message text before
// wrapping it in a <p> for the chat/post API.
function escapeHtml(s: string): string {
    return s
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
}
