"use client"

import { Suspense } from "react"
import { PageFrameHeader } from "@/components/ui/settingsPage"
import { SETTINGS_STACK, SettingsSection } from "@/components/ui/settingsSection"
import { profileSections } from "@/components/profile/profileSections"
import { ProfileIdentityBand } from "@/components/profile/ProfileIdentityBand"
import { AppearOnlineCard, ProfileFieldsCard } from "@/components/profile/ProfileFieldsCard"
import { PROFILE_HREF, SETTINGS_PLACES } from "@/lib/adminSections"
import { lazyPiece } from "@/lib/lazy/lazyPiece"
import { AfterPaint } from "@/lib/ui/afterPaint"

// Its own chunk: it draws nothing until its setting is read.
const WhoKnowsSettingCard = lazyPiece(() => import("@/components/whoKnows/WhoKnowsSettingCard"))

const place = SETTINGS_PLACES.find((p) => p.href === PROFILE_HREF)!

/**
 * The room the sections below Details take while the page's top paints: Presence, Who knows and the three cards
 * of profileSections' own room, so the page is as tall from its first frame and nothing jumps when they come.
 */
function BelowDetailsRoom() {
  return <div aria-hidden="true" data-profile-below-room="" className="min-h-[860px]" />
}

/**
 * Every id below Details a link lands on: the sections Search settings opens (lib/adminSections' cards, and Who
 * knows, which the profile menu's jumps open too) and the rows it lands on in them (lib/settingsFields, which this
 * page can't load: it comes with the search). A link to one draws them with the page (AfterPaint's holds). The page's
 * test holds this list to both.
 */
const BELOW_DETAILS_IDS = [
  "profile-presence", "appear-online",
  "profile-who-knows", "who-knows-listed",
  "profile-appearance",
  "profile-calendar", "set-put-task-due-dates-on-my-calendar", "set-show-when-you-re-busy", "profile-time", "profile-hours",
  "profile-security",
] as const

/**
 * Your profile (design v3, admin D1, mock M7b): "You › Profile" in the
 * settings shell, and the phone's own profile page, one page for both. The
 * identity band in your own hue, your details in one batched card, then the
 * parts that save the moment they change: Appear online, Who knows, Appearance,
 * Calendar, and Sign-in and security. The section ids are where Search
 * settings lands (lib/adminSections).
 *
 * The phone's page was a form of its own: loose fields, "Saved together when
 * you press Save profile" and a full-width Save, a design behind the page a
 * computer showed.
 *
 * Drawn in two passes (fluid-14): the press on Settings drew the whole page in
 * the navigation's one commit, most of it below the first screen (the theme
 * cards, the calendar, sign-in and security), and Settings' heading waited for
 * all of it. The header, the identity band and Details come in that commit;
 * the sections below them once it has painted (AfterPaint), in the room kept
 * for them, so nothing drawn first moves or draws again. A jump to one of them
 * waits for it (hooks/useJumpFlash).
 *
 * A link that names one of them (BELOW_DETAILS_IDS) draws them in that first
 * commit instead, for that open: the jump lands as the heading appears, as it
 * did when the page drew whole (fluid-14 deep-link round).
 *
 * `data-drawn-in-passes` tells the settings page frame around it to fade it in
 * where it stands, without the 6px rise (app/styles/admin/core.css): the rise
 * moved what the first pass drew while the second came.
 */
export function ProfilePage() {
  return (
    <div data-drawn-in-passes="" className={SETTINGS_STACK}>
      <div><PageFrameHeader hue={place.hue} icon={place.icon} title={place.label} description={place.description} className="!mb-0" /></div>
      <ProfileIdentityBand />
      <SettingsSection id="profile-details" title="Details" description="How people here see you.">
        <ProfileFieldsCard />
      </SettingsSection>
      <AfterPaint room={<BelowDetailsRoom />} holds={BELOW_DETAILS_IDS}>
        <SettingsSection id="profile-presence" title="Presence" description="Saved as soon as you switch it.">
          <AppearOnlineCard />
        </SettingsSection>
        <SettingsSection id="profile-who-knows" title="Who knows" description="Whether you can be suggested when someone asks who knows about something.">
          <Suspense fallback={null}><WhoKnowsSettingCard /></Suspense>
        </SettingsSection>
        {/* Appearance, Calendar, and Sign-in and security: a chunk of their own (fluid-14). */}
        <profileSections.Part />
      </AfterPaint>
    </div>
  )
}
