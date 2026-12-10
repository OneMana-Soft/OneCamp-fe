"use client"

import { useEffect, useMemo, useState } from 'react'

import {
    ReactionCategoryType,
    ReactionDataInterface,
    ReactionsCategory,
    ReactionsData,
} from '@/types/reaction'

import { useEmojiMartData } from '@/hooks/reactions/useEmojiMartData'
import type { Catalogue, Get } from '@/lib/emoji/customEmoji'

/** The workspace's own emoji as the pickers take them: their names in order, and each as a reaction. */
export interface CustomReactions {
    ids: string[]
    reactions: { [id: string]: ReactionDataInterface }
    /** The reader may add one (GET /emoji's may_add): the Custom group ends with a way to. */
    mayAdd: boolean
}

const NO_CUSTOM: CustomReactions = { ids: [], reactions: {}, mayAdd: false }

function customReactionsOf(c: Catalogue, pictureOf: (name: string) => string): CustomReactions {
    const reactions: CustomReactions['reactions'] = {}
    for (const e of c.list) {
        reactions[e.name] = { id: e.name, name: `:${e.name}:`, keywords: e.aliases, emoticons: [], skins: [{ file_url: pictureOf(e.name), created_at: e.created_at }] }
    }
    return { ids: c.list.map((e) => e.name), reactions, mayAdd: c.mayAdd }
}

/**
 * The workspace's own emoji (chat B25b, lib/emoji/customEmoji): read with get
 * when it is given (a picker that offers them), and otherwise whatever this
 * page has read of them already, kept current. The catalogue comes by
 * import(), so a picker's chunk never holds it.
 */
export function useCustomReactions(get?: Get): CustomReactions {
    const [custom, setCustom] = useState<CustomReactions>(NO_CUSTOM)
    useEffect(() => {
        let live = true
        let stop = () => {}
        void import('@/lib/emoji/customEmoji').then((m) => {
            if (!live) return
            const take = (c: Catalogue) => live && setCustom(customReactionsOf(c, m.pictureOf))
            const now = m.known()
            if (now) take(now)
            stop = m.listen(take)
            if (get) void m.catalogue(get).then(take)
        }, () => {})
        return () => {
            live = false
            stop()
        }
    }, [get])
    return custom
}

/**
 * The emoji the pickers offer: emoji-mart's, by its categories, and the
 * workspace's own in a Custom group first after the frequent ones (chat
 * B25b) once this page has read them (useCustomReactions): a reader who may
 * add one has the group even before there are any, for its way to add one.
 */
/** The pickers' emoji, and whether the reader may add a custom one (chat B25b): the Custom group then ends with a way to. */
export type PickerReactions = ReactionsData & { mayAddCustom: boolean }

export function useReactionsData(get?: Get): PickerReactions | null {
    const { data: emojiMartData } = useEmojiMartData()
    const custom = useCustomReactions(get)

    const aliases = useMemo(() => emojiMartData?.aliases ?? {}, [emojiMartData?.aliases])

    const categories: ReactionsCategory[] = useMemo(
        () => [
            ...(custom.ids.length || custom.mayAdd ? [{ id: 'custom' as const, reactionIds: custom.ids }] : []),
            ...(emojiMartData?.categories ?? []).map((category) => ({
                id: category.id as unknown as ReactionCategoryType,
                reactionIds: category.emojis
            })),
        ],
        [emojiMartData?.categories, custom.ids, custom.mayAdd]
    )
    const { reactions, emoticons } = useMemo(() => {
        const reactions: ReactionsData['reactions'] = {}
        const emoticons: ReactionsData['emoticons'] = {}

        Object.values(emojiMartData?.emojis ?? {}).forEach((emoji) => {
            reactions[emoji.id] = {
                id: emoji.id,
                name: emoji.name,
                keywords: emoji.keywords,
                emoticons: emoji.emoticons ?? [],
                skins: emoji.skins
            }

            emoji.emoticons?.forEach((emoticon) => (emoticons[emoticon] = emoji.id))
        })

        // Never under a standard emoji's id: the server refuses such a name.
        for (const id of custom.ids) reactions[id] ??= custom.reactions[id]
        return { reactions, emoticons }
    }, [emojiMartData?.emojis, custom])

    if (!emojiMartData) return null

    return { aliases, categories, reactions, emoticons, mayAddCustom: custom.mayAdd }
}
