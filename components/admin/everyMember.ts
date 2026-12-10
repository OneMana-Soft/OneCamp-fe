/**
 * The admin's members list, read whole: the people picker of Add admins and the legal holds card's names and people
 * both need every member, deactivated ones included (the list keeps them so an admin can reactivate them). Pure: the
 * caller hands it its own client's get, so a lazy card that reaches no shared core can use it (app/firstLoad.test.ts).
 */
import { AdminGet } from "@/services/endpoints/admin"
import type { UserProfileDataInterface } from "@/types/user"

/** One page of /admin/getAllUsersList, as the server answers it. */
export type MembersPage = { data?: UserProfileDataInterface[]; has_more?: boolean }

/** Members are read 100 at a time; the server pages, and sets no cap. */
const PAGE_SIZE = 100

/**
 * Every member, page by page. The picker used to read the first 50 and stop,
 * so in a bigger workspace most people could never be made an admin from here.
 */
export async function loadEveryMember(get: (url: string) => Promise<MembersPage>): Promise<UserProfileDataInterface[]> {
  const out: UserProfileDataInterface[] = []
  // 100 pages of 100 is far past any workspace this runs; the bound only stops
  // a server that always says "more" from looping forever.
  for (let page = 0; page < 100; page++) {
    const res = await get(`${AdminGet.GetAdminUserList}?pageIndex=${page}&pageSize=${PAGE_SIZE}`)
    out.push(...(res.data ?? []))
    if (!res.has_more) break
  }
  return out
}
