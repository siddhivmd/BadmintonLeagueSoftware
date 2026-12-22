import { Link } from 'react-router'
import { StageBadge } from './StageBadge'
import type { Auction } from '../lib/types'

const FORMAT = { CLASSIC: 'Open bidding', OWNERS_CHOOSE: 'Owners choose' } as const

export function AuctionTable({ auctions }: { auctions: Auction[] }) {
  return (
    <table className="w-full text-[13px]">
      <thead className="bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800/50">
        <tr>
          {['Event', 'Date', 'Format', 'Teams', 'Players', 'Status', ''].map((h) => (
            <th key={h} className="px-4 py-2.5 font-semibold">
              {h || <span className="sr-only">Open</span>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {auctions.map((a) => (
          <tr key={a.id}>
            <td className="px-4 py-3 font-semibold">
              <Link to={`/auctions/${a.id}`} className="hover:underline">
                {a.name}
              </Link>
              {a.venue && <span className="block text-xs font-normal text-slate-500">{a.venue}</span>}
            </td>
            <td className="whitespace-nowrap px-4 py-3">{a.scheduledAt ? new Date(a.scheduledAt).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : 'No date set'}</td>
            <td className="whitespace-nowrap px-4 py-3">{FORMAT[a.mode] ?? a.mode}</td>
            <td className="px-4 py-3">{a.ownerCount ?? '—'}</td>
            <td className="px-4 py-3">{a.playerCount ?? '—'}</td>
            <td className="px-4 py-3">
              <StageBadge stage={a.stage} mode={a.mode} />
            </td>
            <td className="px-4 py-3 text-right">
              <Link to={`/auctions/${a.id}`} className="font-semibold text-brand-700 hover:underline dark:text-brand-300">
                Open
              </Link>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
