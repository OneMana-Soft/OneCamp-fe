"use client"

import { useMemo } from "react"
import { useDispatch, useSelector } from "react-redux"
import type { Dispatch } from "@reduxjs/toolkit"
import axiosInstance from "@/lib/axiosInstance"
import { toast } from "@/hooks/use-toast"
import { useSidenav } from "@/hooks/useHydrateUserSidebar"
import { appMutate, cachedData, patchCached } from "@/lib/swrMutate"
import { GetEndpointUrl } from "@/services/endPoints"
import store, { type RootState } from "@/store/store"
import { toggleUserChannelFavorite } from "@/store/slice/userSlice"
import type { ChatSection } from "@/types/chatSection"
import type { UserProfileInterface } from "@/types/user"

/**
 * What the sidebar sections' changes (./sectionActions) go through: the
 * person's sections and stars, the server, a note. It sits in the lazy chunk
 * with the menus (./SectionMenus), so the always-loaded sidebar carries none
 * of it, and every module it takes (axios, the store, the sidebar's read, the
 * toasts) is one core and the lazy chunks already share
 * (lib/lazy/lazyStaticGuard.baseline.txt): no route's shared chunks are re-cut.
 *
 * The sections live where the sidebar reads them, in its own answer
 * (chat_sections on the sidebar read): a change is written there, as a
 * correction of the cached answer (lib/swrMutate patchCached), so the sidebar
 * draws it at once and the store seeded from that answer isn't seeded again.
 * The next read of the sidebar brings the server's. No Redux field: the
 * always-loaded sidebar carried one (main's size ruling, 6 Dec 2026).
 */
export interface SectionKit {
  sections: ChatSection[]
  starred: Set<string>
  set(sections: ChatSection[]): void
  star(channel: string, on: boolean): void
  send(method: "post" | "patch" | "delete", url: string, body?: object): Promise<{ data?: { data?: unknown } }>
  note(title: string, description: string): void
  reread(): void
}

type Sidebar = RootState["users"]["userSidebar"]

const SIDEBAR = GetEndpointUrl.SelfProfileSideNav

/** The sidebar's answer with these sections in it (unchanged while there is none yet). */
const withSections = (next: ChatSection[]) => (answer: UserProfileInterface) =>
  answer?.data ? { ...answer, data: { ...answer.data, chat_sections: next } } : answer

function kitOf(sections: ChatSection[] | undefined, favs: Sidebar["userFavChannels"], dispatch: Dispatch): SectionKit {
  return {
    sections: sections ?? [],
    starred: new Set((favs ?? []).map((f) => f.ch_uuid)),
    set: (next: ChatSection[]) => patchCached<UserProfileInterface>(SIDEBAR, withSections(next)),
    star: (channel: string, on: boolean) => dispatch(toggleUserChannelFavorite({ channelUUID: channel, isFavorite: on })),
    send: (method: "post" | "patch" | "delete", url: string, body?: object) => axiosInstance.request({ method, url, data: body }),
    note: (title: string, description: string) => void toast({ title, description }),
    reread: () => void appMutate(SIDEBAR),
  }
}

/** The kit an open menu draws from: it follows the person's sections and stars while it's open. */
export function useSectionKit(): SectionKit {
  const dispatch = useDispatch()
  const sections = useSidenav().data?.data?.chat_sections
  const favs = useSelector((s: RootState) => s.users.userSidebar.userFavChannels)
  return useMemo(() => kitOf(sections, favs, dispatch), [dispatch, sections, favs])
}

/** The kit as the sidebar's answer and the store have it now, for a change made outside a menu (a drop, a fold). */
export function storeKit(): SectionKit {
  return kitOf(cachedData<UserProfileInterface>(SIDEBAR)?.data?.chat_sections, store.getState().users.userSidebar.userFavChannels, store.dispatch)
}
