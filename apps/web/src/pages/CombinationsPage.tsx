import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader, Select, cn } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { money, shortMoney } from '../lib/format'
import { useLive, useSquads } from '../lib/live'
import { bestLineup, pairsFor, playCodes, targets, TIE } from '../lib/squad'
import type { Player } from '../lib/types'
import { useAuction } from '../lib/useAuction'

/** My squad, the best line-up it can field, possible pairs and who would fill the gaps. */
export function CombinationsPage() {
  const { auctionId, auction } = useAuction()
  const { ownerships } = useAuth()
  const squads = useSquads(auctionId)
  const { snapshot } = useLive(auctionId)
  const mine = ownerships.find((o) => o.auction.id === auctionId)?.id
  const [picked, setPicked] = useState('')
  const team = squads.data?.teams.find((t) => t.ownerId === (mine ?? (picked || squads.data!.teams[0]?.ownerId)))
  const pool = useQuery({
    queryKey: ['coming-up', auctionId, snapshot?.counts.available, 'all'],
    queryFn: () => api.page<Player>(`/auctions/${auctionId}/players?status=AVAILABLE&pageSize=100`),
  })
  const lineup = useMemo(() => bestLineup(team?.players ?? []), [team])
  const live = snapshot?.teams.find((t) => t.ownerId === team?.ownerId)
  const maxBid = live?.maxBid ?? 0
  const next = useMemo(() => targets(team?.players ?? [], pool.data?.data ?? [], maxBid), [team, pool.data, maxBid])

  if (squads.isLoading) return <LoadingState />
  if (squads.error || !squads.data) return <ErrorState message={errorMessage(squads.error)} onRetry={() => squads.refetch()} />
  if (!team) return <EmptyState title="No teams yet" />
  const max = squads.data.rules.maxPlayersPerOwner
  const women = team.players.filter((p) => p.gender === 'FEMALE').length
  const matches = new Map<string, number>()

  return (
    <div>
      <PageHeader
        eyebrow={mine ? team.teamName : auction?.name}
        title="Squad & combinations"
        actions={
          <>
            {!mine && <Select aria-label="Team" value={team.ownerId} onChange={(e) => setPicked(e.target.value)} options={squads.data.teams.map((t) => ({ value: t.ownerId, label: t.teamName }))} />}
            <span className="hidden items-center gap-1.5 md:flex">
              {TIE.map((m) => (
                <Badge key={m.key}>{m.key}</Badge>
              ))}
              <Badge tone="blue">Max 2 matches per player</Badge>
            </span>
          </>
        }
      />
      <div className="grid items-start gap-3.5 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)_minmax(0,1fr)]">
        <Card className="lg:order-2 xl:order-none">
          <div className="border-b border-slate-200 p-4 dark:border-slate-800">
            <div className="flex justify-between">
              <h2 className="text-sm font-bold">{mine ? 'My squad' : team.teamName}</h2>
              <span className="text-[13px] text-slate-500">
                {team.players.length} of {max}
              </span>
            </div>
            <p className="text-[13px] text-slate-500">
              {team.players.length - women} men · {women} women · {money(team.spent)} spent
            </p>
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {team.players.map((p) => (
              <li key={p.id} className="px-4 py-2.5">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="font-semibold">{p.name}</span>
                  <span className="text-slate-500">{money(p.price)}</span>
                </div>
                <div className="mt-1 flex gap-1.5">
                  {p.gender && <Badge tone={p.gender === 'FEMALE' ? 'pink' : 'blue'}>{p.gender === 'FEMALE' ? 'Female' : p.gender === 'MALE' ? 'Male' : 'Other'}</Badge>}
                  {playCodes(p).map((c) => (
                    <Badge key={c}>{c}</Badge>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          {team.players.length < max && (
            <p className="m-3 rounded-[10px] border border-dashed border-slate-300 px-3 py-2 text-[13px] text-slate-500 dark:border-slate-700">
              {max - team.players.length} open slot{max - team.players.length === 1 ? '' : 's'}
            </p>
          )}
        </Card>

        <Card className="p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold">Best line-up for a tie</h2>
              <p className="text-[13px] text-slate-500">Updates by itself after every purchase</p>
            </div>
            <Badge tone={lineup.covered === TIE.length ? 'green' : 'amber'}>
              {lineup.covered} of {TIE.length} matches covered
            </Badge>
          </div>
          <ul className="mt-3 space-y-2.5">
            {TIE.map((m, i) => {
              const who = lineup.players[i]
              const second = who.some((p) => (matches.get(p.id) ?? 0) > 0)
              who.forEach((p) => matches.set(p.id, (matches.get(p.id) ?? 0) + 1))
              return (
                <li key={m.key} className={cn('flex items-center gap-3 rounded-xl border px-3.5 py-3', who.length === 0 ? 'border-red-200 dark:border-red-900' : second ? 'border-amber-200 dark:border-amber-900' : 'border-slate-200 dark:border-slate-800')}>
                  <div className="w-20 shrink-0">
                    <p className="font-bold">{m.key}</p>
                    <p className="text-xs leading-tight text-slate-500">{m.label}</p>
                  </div>
                  <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                    {who.length === 0 ? (
                      <span className="text-[13px] font-semibold text-red-700 dark:text-red-400">Nobody free to play this</span>
                    ) : (
                      who.map((p) => (
                        <span key={p.id} className="rounded-[10px] border border-slate-200 bg-slate-50 px-2.5 py-1 text-[13px] font-semibold dark:border-slate-700 dark:bg-slate-800">
                          {p.name}
                        </span>
                      ))
                    )}
                  </div>
                  <Badge tone={who.length === 0 ? 'red' : second ? 'amber' : 'green'}>{who.length === 0 ? 'Vacant' : second ? 'Uses 2nd match' : 'Ready'}</Badge>
                </li>
              )
            })}
          </ul>
        </Card>

        <div className="space-y-3.5 lg:order-3 xl:order-none">
          <Card className="p-4">
            <h2 className="text-sm font-bold">Possible pairs</h2>
            {(
              [
                ['MD', "Men's doubles"],
                ['WD', "Women's doubles"],
                ['XD', 'Mixed doubles'],
              ] as const
            ).map(([type, label]) => {
              const pairs = pairsFor(team.players, type)
              return (
                <div key={type} className="mt-3 text-[13px]">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
                  {pairs.length ? (
                    <p>
                      {pairs
                        .slice(0, 4)
                        .map(([a, b]) => `${a.name.split(' ')[0]} + ${b.name.split(' ')[0]}`)
                        .join(' · ')}
                      {pairs.length > 4 && ` · ${pairs.length - 4} more`}
                    </p>
                  ) : (
                    <p className="text-red-700 dark:text-red-400">No pair yet</p>
                  )}
                </div>
              )
            })}
          </Card>
          <Card className="p-4">
            <h2 className="text-sm font-bold">Who to target next</h2>
            <p className="text-[13px] text-slate-500">Still waiting and within the max bid</p>
            {next.length === 0 ? (
              <p className="mt-3 text-[13px] text-slate-500">{pool.isLoading ? 'Loading…' : pool.error ? 'Could not load.' : lineup.covered === TIE.length ? 'The line-up is complete.' : 'Nobody waiting fills a gap within the budget.'}</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                {next.map(({ p, why }) => (
                  <li key={p.id} className="py-2 text-[13px]">
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold">
                        {p.name} · {playCodes(p).join('/')}
                      </span>
                      <span className="text-slate-500">Base {shortMoney(p.effectiveBasePrice)}</span>
                    </div>
                    <p className="text-green-700 dark:text-green-400">{why}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
