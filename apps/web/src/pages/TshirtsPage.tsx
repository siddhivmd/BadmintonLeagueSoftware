import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Alert, Card, ErrorState, LoadingState, PageHeader } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import type { TshirtReport } from '../lib/types'
import { useAuction } from '../lib/useAuction'

/** What to order: quantities per size, plus owners who have not given a size. */
export function TshirtsPage() {
  const { auctionId } = useAuction()
  const report = useQuery({ queryKey: ['tshirts', auctionId], queryFn: () => api.get<TshirtReport>(`/auctions/${auctionId}/owners/tshirt-report`) })
  if (report.isLoading) return <LoadingState />
  if (report.error || !report.data) return <ErrorState message={errorMessage(report.error)} onRetry={() => report.refetch()} />
  const { bySize, totalQuantity, owners, missing } = report.data

  return (
    <div className="space-y-6">
      <PageHeader title="T-shirts" description={`${totalQuantity} T-shirts to order for ${owners.length - missing.length} of ${owners.length} owners.`} />

      {missing.length > 0 && (
        <Alert tone="red">
          No size yet for {missing.map((m) => m.teamName).join(', ')}. Owners can add it on their overview page, or{' '}
          <Link to={`/auctions/${auctionId}/owners`} className="font-medium underline">
            set it on Owners
          </Link>
          .
        </Alert>
      )}

      <div className="grid grid-cols-3 gap-4 sm:grid-cols-4 lg:grid-cols-7">
        {bySize.map((s) => (
          <Card key={s.size} className="p-4 text-center">
            <p className="text-sm font-medium text-slate-500">{s.size}</p>
            <p className="text-3xl font-semibold tabular-nums">{s.quantity}</p>
            <p className="text-xs text-slate-500">
              {s.owners} owner{s.owners === 1 ? '' : 's'}
            </p>
          </Card>
        ))}
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500 dark:bg-slate-800/50">
            <tr className="border-b border-slate-200 dark:border-slate-800">
              <th className="px-4 py-3">Team</th>
              <th className="px-4 py-3">Owner</th>
              <th className="px-4 py-3">Size</th>
              <th className="px-4 py-3 text-right">Quantity</th>
            </tr>
          </thead>
          <tbody>
            {owners.map((o) => (
              <tr key={o.ownerId} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                <td className="px-4 py-3 font-medium">{o.teamName}</td>
                <td className="px-4 py-3">{o.ownerName}</td>
                <td className="px-4 py-3">{o.size ?? <span className="text-red-600 dark:text-red-400">Not set</span>}</td>
                <td className="px-4 py-3 text-right tabular-nums">{o.size ? o.quantity : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  )
}
