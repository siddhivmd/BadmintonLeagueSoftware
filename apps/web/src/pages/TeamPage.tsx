import { useParams } from 'react-router'
import { Stat } from '../components/bits'
import { SoldSplash } from '../components/SoldMoment'
import { TeamDot, TeamMark, teamColor } from '../components/TeamMark'
import { Avatar, Badge, Card, cn, LoadingState } from '../components/ui'
import { errorMessage } from '../lib/api'
import { CATEGORY_LABELS, money, stageLabel } from '../lib/format'
import { latestSales, useDisplay } from '../lib/live'
import type { LiveSnapshot } from '../lib/types'

/** An owner's own view of the auction, opened from a secret link (no login). View only. */
export function TeamPage() {
  const { token = '' } = useParams()
  const { snapshot: s, squads, ownerId, connection, isLoading, error } = useDisplay(token, 'team')
  if (isLoading) return <LoadingState label="Loading your team…" />
  const team = s?.teams.find((t) => t.ownerId === ownerId)
  if (error || !s || !team) {
    return (
      <main className="mx-auto max-w-md px-6 py-24 text-center">
        <h1 className="text-xl font-bold">Team link not available</h1>
        <p className="mt-2 text-slate-500">{error ? errorMessage(error) : 'Ask the organiser for the current link.'}</p>
      </main>
    )
  }
  const max = squads?.rules.maxPlayersPerOwner
  const mine = latestSales(squads).filter((p) => p.ownerId === ownerId)
  const running = s.stage !== 'SETUP' && s.stage !== 'COMPLETED'

  return (
    <div className="min-h-dvh">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3">
          {team.logoUrl ? <img src={team.logoUrl} alt="" className="size-10 rounded-lg object-cover" /> : <TeamMark name={team.teamName} color={teamColor(s.teams, team.ownerId)} />}
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-extrabold leading-tight">{team.teamName}</h1>
            <p className="truncate text-[13px] text-slate-500">{s.name}</p>
          </div>
          {connection !== 'live' ? <Badge tone="amber">Reconnecting…</Badge> : running ? <Badge tone="red">● LIVE</Badge> : <Badge>{stageLabel(s.stage, s.mode)}</Badge>}
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-4 px-4 py-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Purse left" value={money(team.balance)} />
          <Stat label="You can bid up to" value={money(team.maxBid)} tone="text-green-700 dark:text-green-400" />
          <Stat label="Players bought" value={`${team.players}${max ? ` / ${max}` : ''}`} />
          <Stat label="Spent" value={money(team.spent)} />
        </div>
        <Now s={s} ownerId={team.ownerId} />
        <div className="grid items-start gap-4 md:grid-cols-2">
          <Card className="p-4">
            <h2 className="text-sm font-bold">My players</h2>
            {mine.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No players bought yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                {mine.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 py-2">
                    <Avatar name={p.name} src={p.photoUrl} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{p.name}</span>
                      <span className="text-[13px] text-slate-500">
                        {CATEGORY_LABELS[p.category]} · Batch {p.batch}
                      </span>
                    </span>
                    <span className="text-sm font-bold">{money(p.price)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="p-4">
            <h2 className="text-sm font-bold">All teams: purse left</h2>
            <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
              {s.teams.map((t) => (
                <li key={t.ownerId} className={cn('flex items-center gap-2.5 py-2.5 text-sm', t.ownerId === ownerId && 'font-bold')}>
                  <TeamDot color={teamColor(s.teams, t.ownerId)} />
                  <span className="min-w-0 flex-1 truncate">
                    {t.teamName}
                    {t.ownerId === ownerId && ' (you)'}
                  </span>
                  <span className="text-[13px] font-normal text-slate-500">
                    {t.players}
                    {max && `/${max}`}
                  </span>
                  <span className="w-24 text-right font-semibold">{money(t.balance)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </main>
      <SoldSplash s={s} />
    </div>
  )
}

function Now({ s, ownerId }: { s: LiveSnapshot; ownerId: string }) {
  const lot = s.lot
  if (!lot) {
    return (
      <Card className="px-6 py-8 text-center">
        <p className="text-lg font-extrabold">
          {s.stage === 'SETUP' ? 'The auction has not started yet' : s.stage === 'COMPLETED' ? 'The auction is complete' : s.turn ? `${s.turn.teamName} to choose the next lot` : 'Waiting for the next player'}
        </p>
      </Card>
    )
  }
  const leading = lot.leaderOwnerId === ownerId
  const players = lot.secondPlayer ? [lot.player, lot.secondPlayer] : [lot.player]
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 p-4">
      <div className="min-w-0 space-y-3">
        {players.map((p) => (
          <div key={p.id} className="flex items-center gap-3">
            <Avatar name={p.name} src={p.photoUrl} size="lg" />
            <div className="min-w-0">
              <h2 className="text-xl font-extrabold leading-tight">{p.name}</h2>
              <p className="text-[13px] text-slate-500">
                #{p.number} · {CATEGORY_LABELS[p.category]} · Batch {p.batch} · Base {money(lot.basePrice)}
              </p>
            </div>
          </div>
        ))}
      </div>
      <div className="sm:text-right">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Highest bid</p>
        <p className="text-3xl font-extrabold leading-tight">{lot.currentBid === null ? 'No bids' : money(lot.currentBid)}</p>
        <p className={cn('text-sm font-semibold', leading ? 'text-green-700 dark:text-green-400' : 'text-slate-600 dark:text-slate-300')}>{leading ? 'Your team is leading' : (lot.leaderTeamName ?? `Opens at ${money(lot.nextBid)}`)}</p>
      </div>
    </Card>
  )
}
