// A press on a card, alone (the corner host's lazy card takes this and nothing of the command service; the
// conversation's command runner takes it too).

import axiosInstance from "@/lib/axiosInstance"
import { CardRoutes } from "@/services/endpoints/chat.cards"
import type { CommandResponse } from "@/types/command"

// pressCard sends a press on a card: the card's sealed token (card_token, as
// the server sent the answer) and the action pressed. The server checks the
// press (business/Cards Act: the token is one it sealed and current, the
// action is one of the card's, the presser is the one it was shown to) before
// the card's owner, a built-in or an app, hears of it. Its answer: a card to
// show instead, a note or a client action, or null when an app answers later,
// over MQTT. Every press went to /command/interact until 8 Dec 2026, which has
// run nothing since the server sealed its cards on 18 Oct.
export async function pressCard(token: string, actionId: string, value?: string): Promise<CommandResponse | null> {
    const res = await axiosInstance.post(CardRoutes.PressCard, { token, action_id: actionId, value: value ?? "" })
    return (res.data as { data?: CommandResponse | null })?.data ?? null
}
