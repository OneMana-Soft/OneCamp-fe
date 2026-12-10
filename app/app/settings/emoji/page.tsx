"use client"

import dynamic from "next/dynamic"
import { SETTINGS_STACK, SettingsRowsSkeleton, SettingsSection } from "@/components/ui/settingsSection"
import { useWorkspaceAdmin } from "@/hooks/useMyId"
import axiosInstance from "@/lib/axiosInstance"
import { SectionHeader } from "../SectionHeader"

// The workspace's own emoji (chat B25b) for every member: the list, Add emoji
// while they may add one (any member, unless admins keep it to themselves on
// the admin page), Delete on the ones they added, or on all of them for an
// admin. This page is the card's one home (the admin page links here from its
// admins-only switch), loaded on its own.
const CustomEmojiCard = dynamic(() => import("@/components/admin/CustomEmojiCard"), {
  ssr: false,
  loading: () => (
    <SettingsSection id="custom-emoji" title="All custom emoji">
      <SettingsRowsSkeleton rows={2} control="button" />
    </SettingsSection>
  ),
})

export default function CustomEmojiSettingsPage() {
  const admin = useWorkspaceAdmin()
  return (
    <div className={SETTINGS_STACK}>
      <SectionHeader href="/app/settings/emoji" />
      <CustomEmojiCard http={axiosInstance} admin={admin} />
    </div>
  )
}
