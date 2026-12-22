import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { Stat } from '../components/bits'
import { teamInitials } from '../components/TeamMark'
import { Badge, Card, ErrorState, LoadingState, PageHeader, cn } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import { CATEGORY_LABELS, dateTime, money, SKILL_LABELS, STATUS_LABELS } from '../lib/format'
import { playCodes } from '../lib/squad'
import type { Player } from '../lib/types'

const TYPES = [['MS', "Men's singles"], ['WS', "Women's singles"], ['MD', "Men's doubles"], ['WD', "Women's doubles"], ['XD', 'Mixed doubles']] as const

export function PlayerPage() {
  const { auctionId = '', playerId = '' } = useParams()
  const q = useQuery({ queryKey: ['players', auctionId, 'one', playerId], queryFn: () => api.get<Player>(`/auctions/${auctionId}/players/${playerId}`) })
  if (q.isLoading) return <LoadingState />
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
  const p = q.data
  const f = p.profile ?? {}
  const codes = playCodes(p)
  const rows: [string, string | number | null | undefined][] = [
    ['Gender', p.gender && p.gender[0] + p.gender.slice(1).toLowerCase()],
    ['Age', f.age],
    ['Hand', f.hand],
    ['Club', f.club],
    ['City', p.city],
    ['Level', p.skillLevel && SKILL_LABELS[p.skillLevel]],
    ['Mobile', p.mobile],
    ['Base price', money(p.effectiveBasePrice)],
  ]
  return (
    <div>
      <PageHeader
        eyebrow={`Players / #${p.number}`}
        title={p.name}
        actions={
          <Link to={`/auctions/${auctionId}/players`} className="inline-flex min-h-10 items-center rounded-[10px] border border-slate-200 px-4 text-sm font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
            All players
          </Link>
        }
      />
      <div className="grid items-start gap-3.5 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <Card className="p-4">
          {p.photoUrl ? (
            <img src={p.photoUrl} alt="" className="aspect-[4/5] w-full rounded-xl object-cover" />
          ) : (
            <div aria-hidden="true" className="flex aspect-[4/5] w-full items-center justify-center rounded-xl bg-slate-100 text-5xl font-bold text-slate-400 dark:bg-slate-800">
              {teamInitials(p.name)}
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-1.5">
            <Badge tone="blue">{CATEGORY_LABELS[p.category]}</Badge>
            <Badge>Batch {p.batch}</Badge>
            <Badge tone={p.status === 'SOLD' ? 'green' : p.status === 'AVAILABLE' ? 'neutral' : 'amber'}>{STATUS_LABELS[p.status]}</Badge>
          </div>
          <dl className="mt-2 divide-y divide-slate-100 text-[13px] dark:divide-slate-800">
            {rows
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 py-2.5">
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="text-right font-semibold">{v}</dd>
                </div>
              ))}
          </dl>
        </Card>
        <div className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Stat label="State rank" value={f.rank ? `#${f.rank}` : '—'} />
            <Stat label="Win–loss" value={f.record ?? '—'} sub="Last 2 seasons" />
            <Stat label="Last price" value={money(f.lastPrice)} />
            <Stat label={p.status === 'SOLD' ? 'Sold for' : 'Base price'} value={money(p.soldPrice ?? p.effectiveBasePrice)} sub={p.soldTo ? `${p.soldTo.teamName} · ${dateTime(p.soldAt)}` : undefined} />
          </div>
          <Card className="p-4">
            <h2 className="text-sm font-bold">Plays</h2>
            <ul className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              {TYPES.map(([code, label]) => (
                <li key={code} className={cn('rounded-[10px] border px-3 py-2', codes.includes(code) ? 'border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-800 dark:bg-brand-900/40 dark:text-brand-300' : 'border-slate-200 text-slate-500 dark:border-slate-800')}>
                  <p className="font-bold">{code}</p>
                  <p className="text-xs">{codes.includes(code) ? label : 'Not registered'}</p>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="p-4">
            <h2 className="text-sm font-bold">Last season</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{f.season ?? 'Nothing recorded.'}</p>
          </Card>
        </div>
      </div>
    </div>
  )
}
