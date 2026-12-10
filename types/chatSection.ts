/** One of a person's own sidebar sections, as the sidebar's read sends it (slack-02 B1; lib/nav/chatSections lays them out). */
export type ChatSectionRule = "" | "unread" | "external" | "agents" | "starred"

export interface ChatSection {
  chat_section_uuid: string
  chat_section_name: string
  chat_section_position?: string
  chat_section_rule: ChatSectionRule
  chat_section_only_here: boolean
  chat_section_collapsed: boolean
  chat_section_channels?: { ch_uuid: string }[]
  chat_section_dms?: { dm_grouping_id: string }[]
}
