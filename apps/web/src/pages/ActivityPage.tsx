import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Card, EmptyState, ErrorState, LoadingState, PageHeader, Pagination } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import { dateTime } from '../lib/format'
import type { AuditLog } from '../lib/types'
import { useAuction } from '../lib/useAuction'

const LABELS: Record<string, string> = {
  'auction.create': 'created the auction',
  'auction.update': 'changed auction settings',
  'owner.create': 'added an owner',
  'owner.update': 'edited an owner',
  'owner.remove': 'removed an owner',
  'owner.photo': "uploaded an owner's photo",
  'owner.setup_link': 'issued an owner login link',
  'player.create': 'added a player',
  'player.update': 'edited a player',
  'player.bulk_update': 'bulk-edited players',
  'player.remove': 'removed a player',
  'player.photo': "uploaded a player's photo",
  'player.import': 'imported players from CSV',
}

function describe(l: AuditLog) {
  const m = (l.metadata ?? {}) as Record<string, unknown>
  const detail = (m.name ?? m.teamName ?? (m.count !== undefined ? `${String(m.count)} players` : null)) as string | null
  return detail ? `${LABELS[l.action] ?? l.action}: ${detail}` : (LABELS[l.action] ?? l.action)
}

export function ActivityPage() {
  const { auctionId } = useAuction()
  const [page, setPage] = useState(1)
  const logs = useQuery({
    queryKey: ['audit', auctionId, page],
    queryFn: () => api.page<AuditLog>(`/auctions/${auctionId}/audit-logs?page=${page}&pageSize=30`),
    placeholderData: keepPreviousData,
  })
  return (
    <div>
      <PageHeader title="Activity log" description="Every important change in this auction, newest first." />
      <Card>
        {logs.isLoading ? (
          <LoadingState />
        ) : logs.error ? (
          <ErrorState message={errorMessage(logs.error)} onRetry={() => logs.refetch()} />
        ) : !logs.data?.data.length ? (
          <EmptyState title="No activity yet" />
        ) : (
          <>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {logs.data.data.map((l) => (
                <li key={l.id} className="flex flex-col gap-1 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm">
                    <span className="font-medium">{l.actorName ?? 'System'}</span> <span className="text-slate-600 dark:text-slate-300">{describe(l)}</span>
                  </p>
                  <time className="text-xs text-slate-500" dateTime={l.createdAt}>
                    {dateTime(l.createdAt)}
                  </time>
                </li>
              ))}
            </ul>
            <Pagination page={page} totalPages={logs.data.meta.totalPages} onChange={setPage} />
          </>
        )}
      </Card>
    </div>
  )
}
