import { useQuery } from '@tanstack/react-query'
import { Star } from '../components/bits'
import { Avatar, Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { money, playerGroup, STATUS_LABELS } from '../lib/format'
import { playCodes } from '../lib/squad'
import type { Player } from '../lib/types'
import { useAuction } from '../lib/useAuction'
import { useWatchlist } from '../lib/watchlist'

export function WatchlistPage() {
  const { auctionId } = useAuction()
  const { user } = useAuth()
  const watch = useWatchlist(auctionId, user?.id)
  const players = useQuery({ queryKey: ['players', auctionId, 'watchlist'], queryFn: () => api.page<Player>(`/auctions/${auctionId}/players?pageSize=100`) })
  const list = [...(players.data?.data ?? [])].sort((a, b) => Number(watch.ids.includes(b.id)) - Number(watch.ids.includes(a.id)) || Number(b.status === 'AVAILABLE') - Number(a.status === 'AVAILABLE') || a.number - b.number)
  return (
    <div>
      <PageHeader title="Watchlist" actions={<Badge tone="amber">{watch.ids.length} starred</Badge>} />
      <p className="mb-3 text-[13px] text-slate-500">Star the players you want. Only you see this list, and it is saved in this browser.</p>
      <Card>
        {players.isLoading ? (
          <LoadingState />
        ) : players.error ? (
          <ErrorState message={errorMessage(players.error)} onRetry={() => players.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState title="No players yet" />
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <Star on={watch.ids.includes(p.id)} name={p.name} onClick={() => watch.toggle(p.id)} />
                <Avatar name={p.name} src={p.photoUrl} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{p.name}</span>
                  <span className="text-xs text-slate-500">{[playCodes(p).join(', '), playerGroup(p), p.profile?.club].filter(Boolean).join(' · ')}</span>
                </span>
                <span>{money(p.soldPrice ?? p.effectiveBasePrice)}</span>
                <Badge tone={p.status === 'SOLD' ? 'green' : p.status === 'AVAILABLE' ? 'neutral' : 'amber'}>{STATUS_LABELS[p.status]}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
