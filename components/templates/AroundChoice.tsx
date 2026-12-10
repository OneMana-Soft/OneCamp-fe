import { NO_PROJECT_TEAM } from "@/hooks/useProjectTeams"

/**
 * A table template can also make the project and the channel around its
 * tables (gsheets-structure-05, item 2), in a team the member may make
 * projects in (the workspace's "Who can make projects", as New project asks
 * it: GET /team/forNewProject, read by the Templates page while a table
 * template's preview is open). Off by default; a member who may make none
 * sees it disabled with the reason, never a box that does nothing. Loaded
 * only when such a preview opens, so the gallery's first load carries none
 * of it.
 */
export default function AroundChoice({
  teams,
  failed,
  team,
  onTeam,
}: {
  // undefined while the teams are read
  teams?: { team_uuid: string; team_name: string }[]
  failed: boolean
  team: string
  onTeam: (team: string) => void
}) {
  const none = !teams?.length
  const reason = failed ? "Your teams didn't load; try again later." : teams && none ? NO_PROJECT_TEAM : ""
  return (
    <div data-template-around>
      <label className={`flex min-h-11 items-center gap-2 text-ui-sm${none ? " text-muted-foreground" : ""}`}>
        <input
          type="checkbox"
          className="h-4 w-4 accent-primary"
          checked={!!team}
          disabled={none}
          onChange={(e) => onTeam(e.target.checked && teams ? teams[0].team_uuid : "")}
        />
        Also make a project and a channel
      </label>
      {reason && <p className="text-ui-sm text-muted-foreground">{reason}</p>}
      {!!team && teams && teams.length > 1 && (
        <label className="flex items-center gap-3 text-ui-sm text-muted-foreground">
          Team
          <select value={team} onChange={(e) => onTeam(e.target.value)} className="h-11 min-w-0 flex-1 rounded-md border bg-background px-2 text-ink">
            {teams.map((t) => (
              <option key={t.team_uuid} value={t.team_uuid}>
                {t.team_name}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  )
}
