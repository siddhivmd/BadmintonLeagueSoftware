import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { TeamDot, teamColor } from '../components/TeamMark'
import { Button, Card, EmptyState, ErrorState, LoadingState, PageHeader, Pagination, cn } from '../components/ui'
import { useToast } from '../components/toast'
import { describe } from '../lib/audit'
import { api, errorMessage } from '../lib/api'
import { CATEGORY_LABELS, dateTime, money } from '../lib/format'
import { useSquads } from '../lib/live'
import type { AuditLog, Player } from '../lib/types'
import { useAuction } from '../lib/useAuction'

const TABS = [
  ['SOLD', 'Sold'],
  ['UNSOLD', 'Unsold'],
  ['AVAILABLE', 'Upcoming'],
] as const

const tone = (action: string) =>
  action === 'lot.sell' ? 'font-semibold text-green-700 dark:text-green-400' : /undo|unsold|cancel|remove/.test(action) ? 'font-semibold text-red-700 dark:text-red-400' : /start|pause|resume|stage|open|choose/.test(action) ? 'font-semibold' : ''

/** Every sale on the left, the full audit trail on the right. */
export function ActivityPage() {
  const { auctionId } = useAuction()
  const toast = useToast()
  const exportLog = () => api.download(`/auctions/${auctionId}/reports/activity?format=xlsx`, 'activity.xlsx').catch((e: unknown) => toast.error(errorMessage(e)))
  return (
    <div>
      <PageHeader
        title="Auction history"
        actions={
          <Button variant="secondary" onClick={() => void exportLog()}>
            Export audit log
          </Button>
        }
      />
      <div className="grid items-start gap-3.5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Lots auctionId={auctionId} />
        <AuditTrail auctionId={auctionId} />
      </div>
    </div>
  )
}

function Lots({ auctionId }: { auctionId: string }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('SOLD')
  const teams = useSquads(auctionId).data?.teams ?? []
  const q = useQuery({
    queryKey: ['players', auctionId, 'history', tab],
    queryFn: () => api.page<Player>(`/auctions/${auctionId}/players?status=${tab}&pageSize=100`),
    placeholderData: keepPreviousData,
  })
  const rows = [...(q.data?.data ?? [])].sort((a, b) => (b.soldAt ?? '').localeCompare(a.soldAt ?? '') || a.number - b.number)
  return (
    <Card className="overflow-x-auto">
      <div role="group" aria-label="Show" className="flex gap-5 border-b border-slate-200 px-4 dark:border-slate-800">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)} className={cn('-mb-px border-b-2 py-3 text-[13px] font-semibold', tab === key ? 'border-brand-600' : 'border-transparent text-slate-500')}>
            {label}
            {tab === key && q.data && ` ${q.data.meta.total}`}
          </button>
        ))}
      </div>
      {q.isLoading ? (
        <LoadingState />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="Nobody here yet" />
      ) : (
        <table className="w-full text-[13px]">
          <thead className="bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800/50">
            <tr>
              {['No.', 'Player', 'Category', ...(tab === 'SOLD' ? ['Team', 'Price', 'Time'] : ['Base price'])].map((h) => (
                <th key={h} className="px-4 py-2.5 font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-2.5 text-slate-500">{String(p.number).padStart(3, '0')}</td>
                <td className="px-4 py-2.5 font-semibold">
                  <Link to={`/auctions/${auctionId}/players/${p.id}`} className="hover:underline">
                    {p.name}
                  </Link>
                </td>
                <td className="px-4 py-2.5 text-slate-500">
                  {CATEGORY_LABELS[p.category]} · {p.batch}
                </td>
                {tab === 'SOLD' ? (
                  <>
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-2">
                        <TeamDot color={teamColor(teams, p.soldToOwnerId)} />
                        {p.soldTo?.teamName}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-semibold">{money(p.soldPrice)}</td>
                    <td className="px-4 py-2.5 text-slate-500">{p.soldAt && new Date(p.soldAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</td>
                  </>
                ) : (
                  <td className="px-4 py-2.5">{money(p.effectiveBasePrice)}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  )
}

function AuditTrail({ auctionId }: { auctionId: string }) {
  const [page, setPage] = useState(1)
  const logs = useQuery({
    queryKey: ['audit', auctionId, page],
    queryFn: () => api.page<AuditLog>(`/auctions/${auctionId}/audit-logs?page=${page}&pageSize=20`),
    placeholderData: keepPreviousData,
  })
  return (
    <Card>
      <div className="p-4">
        <h2 className="text-sm font-bold">Audit log</h2>
        <p className="text-[13px] text-slate-500">Every bid, sale and change, with who did it.</p>
      </div>
      {logs.isLoading ? (
        <LoadingState />
      ) : logs.error ? (
        <ErrorState message={errorMessage(logs.error)} onRetry={() => logs.refetch()} />
      ) : !logs.data?.data.length ? (
        <EmptyState title="No activity yet" />
      ) : (
        <>
          <ul className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
            {logs.data.data.map((l) => (
              <li key={l.id} className="flex gap-3 px-4 py-2 text-[13px]">
                <time className="w-16 shrink-0 text-slate-500" dateTime={l.createdAt} title={dateTime(l.createdAt)}>
                  {new Date(l.createdAt).toLocaleTimeString('en-GB')}
                </time>
                <span className="min-w-0">
                  <span className={cn('block', tone(l.action))}>{describe(l)}</span>
                  <span className="text-xs text-slate-500">{l.actorName ?? 'System'}</span>
                </span>
              </li>
            ))}
          </ul>
          <Pagination page={page} totalPages={logs.data.meta.totalPages} onChange={setPage} />
        </>
      )}
    </Card>
  )
}
