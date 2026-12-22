import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Meter, Stat, Star } from '../components/bits'
import { TeamDot, teamColor } from '../components/TeamMark'
import { Avatar, Card, cn } from '../components/ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { GRADE_LABELS, money, playerGroup, shortMoney } from '../lib/format'
import { useCountdown, useSquads } from '../lib/live'
import { bestLineup, fills, pairsFor, playCodes, TIE } from '../lib/squad'
import type { LiveSnapshot, LiveTeam, Player } from '../lib/types'
import { useWatchlist } from '../lib/watchlist'

const GREEN = '#15803d'
const AMBER = '#d97706'
const RED = '#dc2626'

/** The owner's live screen: my numbers, the player on the block, my squad balance, rivals and who is waiting. */
export function OwnerLive({ s, team, auctionId, bid, turn }: { s: LiveSnapshot; team: LiveTeam; auctionId: string; bid: ReactNode; turn: ReactNode }) {
  const { user } = useAuth()
  const squads = useSquads(auctionId).data
  const watch = useWatchlist(auctionId, user?.id)
  const mine = squads?.teams.find((t) => t.ownerId === team.ownerId)?.players ?? []
  const max = squads?.rules.maxPlayersPerOwner
  const women = mine.filter((p) => p.gender === 'FEMALE').length
  const waiting = useQuery({
    queryKey: ['coming-up', auctionId, s.counts.available, s.lot?.id],
    queryFn: () => api.page<Player>(`/auctions/${auctionId}/players?status=AVAILABLE&pageSize=100`),
  })
  const onBlock = [s.lot?.player.id, s.lot?.secondPlayer?.id]
  const pool = (waiting.data?.data ?? []).filter((p) => !onBlock.includes(p.id))
  const upcoming = [...pool.filter((p) => watch.ids.includes(p.id)), ...pool.filter((p) => !watch.ids.includes(p.id))].slice(0, 7)

  return (
    <div className="space-y-3.5">
      <div className="grid grid-cols-3 gap-2 sm:gap-3 xl:grid-cols-6">
        <Stat label="Purse left" value={<Money n={team.balance} />} />
        <Stat label="Max bid now" value={<Money n={team.maxBid} />} tone="text-green-700 dark:text-green-400" />
        <Stat label="Squad" value={`${team.players}${max ? ` / ${max}` : ''}`} />
        <Stat label="Starting purse" value={<Money n={team.purse} />} />
        <Stat label="Spent" value={<Money n={team.spent} />} />
        <Stat label="Men / women" value={`${mine.length - women} / ${women}`} />
      </div>
      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="space-y-3.5">
          <Lot s={s} squad={mine} watched={watch.ids} onWatch={watch.toggle} />
          {turn}
          {bid}
        </div>
        <Balance squad={mine} auctionId={auctionId} />
        <Card className="overflow-x-auto">
          <h2 className="px-4 pt-3.5 text-sm font-bold">Other teams</h2>
          <table className="mt-2 w-full text-[13px]">
            <thead className="text-left text-xs text-slate-500">
              <tr className="border-b border-slate-100 dark:border-slate-800">
                <th className="px-4 py-2 font-medium">Team</th>
                <th className="px-2 py-2 text-right font-medium">Purse left</th>
                <th className="px-2 py-2 text-right font-medium">Max bid</th>
                <th className="px-4 py-2 text-right font-medium">Squad</th>
              </tr>
            </thead>
            <tbody>
              {s.teams
                .filter((t) => t.ownerId !== team.ownerId)
                .map((t) => {
                  const blocked = !!s.lot && !!t.blocker && s.lot.leaderOwnerId !== t.ownerId
                  return (
                    <tr key={t.ownerId} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                      <td className="px-4 py-2 font-semibold">
                        <span className="flex items-center gap-2">
                          <TeamDot color={teamColor(s.teams, t.ownerId)} />
                          {t.teamName}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-right">{shortMoney(t.balance)}</td>
                      <td className={cn('px-2 py-2 text-right', blocked && 'text-red-700 dark:text-red-400')}>{blocked ? 'Blocked' : shortMoney(t.maxBid)}</td>
                      <td className="px-4 py-2 text-right text-slate-500">
                        {t.players}
                        {max && `/${max}`}
                      </td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </Card>
        <Card className="p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-bold">Still to come</h2>
            <Link to={`/auctions/${auctionId}/watchlist`} className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">
              Watchlist ({watch.ids.length})
            </Link>
          </div>
          {upcoming.length === 0 ? (
            <p className="mt-3 text-[13px] text-slate-500">{waiting.isLoading ? 'Loading…' : waiting.error ? 'Could not load.' : 'Nobody waiting.'}</p>
          ) : (
            <ul className="mt-1 divide-y divide-slate-100 dark:divide-slate-800">
              {upcoming.map((p) => (
                <li key={p.id} className="flex items-center gap-2 text-[13px]">
                  <Star on={watch.ids.includes(p.id)} name={p.name} onClick={() => watch.toggle(p.id)} />
                  <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
                  <span className="text-slate-500">{[playCodes(p).join('/'), p.grade ? GRADE_LABELS[p.grade] : p.batch].filter(Boolean).join(' · ')}</span>
                  <span className="w-12 text-right">{shortMoney(p.effectiveBasePrice)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}

/** Full amount where there is room, short on phones. */
function Money({ n }: { n: number }) {
  return (
    <>
      <span className="sm:hidden">{shortMoney(n)}</span>
      <span className="hidden sm:inline">{money(n)}</span>
    </>
  )
}

function Lot({ s, squad, watched, onWatch }: { s: LiveSnapshot; squad: Parameters<typeof bestLineup>[0]; watched: string[]; onWatch(id: string): void }) {
  const ms = useCountdown(s)
  const lot = s.lot
  if (!lot) {
    return (
      <Card className="px-6 py-12 text-center">
        <p className="text-xl font-extrabold">{s.turn ? `${s.turn.teamName} to choose the next lot` : 'Waiting for the next player'}</p>
        <p className="mt-1 text-sm text-slate-500">{s.poolRemaining} left in this round</p>
      </Card>
    )
  }
  const secs = Math.ceil((ms ?? 0) / 1000)
  const status = s.paused ? 'Paused' : ms === 0 ? 'Time up' : secs <= 5 ? 'Going twice' : secs <= 10 && lot.leaderOwnerId ? 'Going once' : 'Bidding open'
  const players = lot.secondPlayer ? [lot.player, lot.secondPlayer] : [lot.player]
  return (
    <Card className="p-4">
      {players.map((p) => {
        const why = players.length === 1 ? fills(squad, p) : null
        return (
          <div key={p.id} className="mb-3 flex gap-3.5">
            {p.photoUrl ? <img src={p.photoUrl} alt="" className="h-24 w-20 shrink-0 rounded-[10px] object-cover" /> : <Avatar name={p.name} size="lg" />}
            <div className="min-w-0 flex-1">
              <p className="text-[13px] text-slate-500">{[`Player #${p.number}`, playerGroup(p), `Base ${money(lot.basePrice)}`].join(' · ')}</p>
              <h2 className="text-2xl font-extrabold leading-tight tracking-tight">{p.name}</h2>
              <p className="text-[13px] text-slate-600 dark:text-slate-300">
                {[p.profile?.age && `Age ${p.profile.age}`, p.profile?.rank && `State rank #${p.profile.rank}`, p.profile?.record && `${p.profile.record} W–L`, p.profile?.plays?.join(', ')].filter(Boolean).join(' · ')}
              </p>
              {why && <p className="mt-2 rounded-lg bg-green-50 px-3 py-1.5 text-[13px] font-semibold text-green-700 dark:bg-green-900/40 dark:text-green-300">Fits your team: {why}</p>}
            </div>
            <Star on={watched.includes(p.id)} name={p.name} onClick={() => onWatch(p.id)} />
          </div>
        )
      })}
      <div className="flex items-end justify-between gap-4 border-t border-slate-200 pt-3 dark:border-slate-800">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Highest bid</p>
          <p className="text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">{lot.currentBid === null ? 'No bids' : money(lot.currentBid)}</p>
          <p className="truncate text-sm font-bold" style={{ color: lot.leaderOwnerId ? teamColor(s.teams, lot.leaderOwnerId) : undefined }}>
            <span className="dark:text-white">{lot.leaderTeamName ?? `Opens at ${money(lot.nextBid)}`}</span>
          </p>
        </div>
        {ms !== null && (
          <div className="shrink-0 text-right" role="timer">
            <p className={cn('text-3xl font-extrabold', s.paused ? 'text-slate-400' : secs <= 5 ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400')}>
              {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
            </p>
            <p className="text-[13px] text-slate-500">{status}</p>
          </div>
        )}
      </div>
      {lot.bids.length > 0 && (
        <p className="mt-3 text-[13px] text-slate-500">
          Last bids:{' '}
          {lot.bids
            .slice(0, 3)
            .map((b) => `${b.teamName} ${shortMoney(b.amount)}`)
            .join(' · ')}
        </p>
      )}
    </Card>
  )
}

function Balance({ squad, auctionId }: { squad: Parameters<typeof bestLineup>[0]; auctionId: string }) {
  const single = (type: string, need: number) => {
    const n = squad.filter((p) => playCodes(p).includes(type)).length
    return { text: n >= need ? `${n} ready` : `${n} of ${need}`, pct: (n / need) * 100 }
  }
  const pair = (type: string) => {
    const n = pairsFor(squad, type).length
    return { text: n ? `${n} pair${n === 1 ? '' : 's'} possible` : 'No pair yet', pct: n ? 100 : squad.some((p) => playCodes(p).includes(type)) ? 50 : 0 }
  }
  const rows = [
    { label: "Men's singles", ...single('MS', 2) },
    { label: "Women's singles", ...single('WS', 1) },
    { label: "Men's doubles", ...pair('MD') },
    { label: "Women's doubles", ...pair('WD') },
    { label: 'Mixed doubles', ...pair('XD') },
  ]
  const lineup = bestLineup(squad)
  const vacant = TIE.filter((_, i) => lineup.players[i].length === 0)
  return (
    <Card className="p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold">Squad balance</h2>
        <Link to={`/auctions/${auctionId}/combinations`} className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">
          Combination builder →
        </Link>
      </div>
      <ul className="mt-3 space-y-3">
        {rows.map((r) => {
          const color = r.pct >= 100 ? GREEN : r.pct > 0 ? AMBER : RED
          return (
            <li key={r.label}>
              <div className="flex justify-between text-[13px]">
                <span className="font-semibold">{r.label}</span>
                <span className={r.pct >= 100 ? 'text-green-700 dark:text-green-400' : r.pct > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-red-700 dark:text-red-400'}>{r.text}</span>
              </div>
              <Meter pct={Math.max(4, r.pct)} color={color} className="mt-1" />
            </li>
          )
        })}
      </ul>
      <p className="mt-4 rounded-[10px] bg-amber-50 px-3 py-2.5 text-[13px] text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
        {vacant.length ? (
          <>
            <strong>Target next:</strong> {vacant.map((v) => `${v.label.toLowerCase()} (${v.key})`).join(', ')}
          </>
        ) : (
          'You can field a full tie. Buy backups next.'
        )}
      </p>
    </Card>
  )
}
