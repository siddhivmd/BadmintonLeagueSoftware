import { OrgLogo } from './Logo'
import { teamColor } from './TeamMark'
import { Avatar, Card, cn } from './ui'
import { CATEGORY_LABELS, money } from '../lib/format'
import type { Squads, SquadTeam } from '../lib/types'

/** One team's squad: what they spent, who they bought, and what they still need. */
export function SquadCard({ team, rules, highlight, color }: { team: SquadTeam; color?: string; rules: Squads['rules']; highlight?: boolean }) {
  const full = team.counts.players >= rules.maxPlayersPerOwner
  return (
    <Card className={cn('flex flex-col', highlight && 'ring-2 ring-brand-500')}>
      <div className="flex items-center gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
        <OrgLogo src={team.logoUrl} name={team.teamName} color={color} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{team.teamName}</p>
          <p className="truncate text-xs text-slate-500">{team.ownerName}</p>
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold tabular-nums">{money(team.balance)}</p>
          <p className="text-xs text-slate-500">left</p>
        </div>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 px-4 pt-3 text-[13px] text-slate-500">
        <span className={cn(full && 'font-semibold text-green-700 dark:text-green-400')}>
          {team.counts.players} of {rules.maxPlayersPerOwner} players
        </span>
        {rules.batchAPerOwner > 0 && (
          <span>
            {team.counts.batchA} of {rules.batchAPerOwner} Batch A
          </span>
        )}
        <span>{team.counts.elite} Elite</span>
        <span className="ml-auto">Spent {money(team.spent)}</span>
      </p>
      {team.players.length === 0 ? (
        <p className="p-4 text-sm text-slate-500">No players yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100 p-2 dark:divide-slate-800">
          {team.players.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-2 py-2">
              <Avatar name={p.name} src={p.photoUrl} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  <span className="text-slate-500">#{p.number}</span> {p.name}
                </p>
                <p className="text-xs text-slate-500">
                  {CATEGORY_LABELS[p.category]} · Batch {p.batch}
                </p>
              </div>
              <span className="text-sm font-semibold tabular-nums">{money(p.price)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export function SquadGrid({ squads, highlightOwnerId }: { squads: Squads; highlightOwnerId?: string | null }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
      {squads.teams.map((t) => (
        <SquadCard key={t.ownerId} color={teamColor(squads.teams, t.ownerId)} team={t} rules={squads.rules} highlight={t.ownerId === highlightOwnerId} />
      ))}
    </div>
  )
}
