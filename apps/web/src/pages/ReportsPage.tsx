import { useState } from 'react'
import { Meter, Stat } from '../components/bits'
import { teamColor } from '../components/TeamMark'
import { Alert, Badge, Button, Card, ErrorState, LoadingState, PageHeader } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { CATEGORY_LABELS, money } from '../lib/format'
import { useSquads } from '../lib/live'
import { bestLineup, TIE } from '../lib/squad'
import type { Auction } from '../lib/types'
import { useAuction } from '../lib/useAuction'

type Format = 'csv' | 'xlsx' | 'pdf'
type Audience = 'all' | 'staff' | 'admin'

interface ReportDef {
  key: string
  title: string
  staffText: string
  ownerText?: string
  audience: Audience
}

const REPORTS: ReportDef[] = [
  { key: 'results', title: 'Auction results', staffText: 'Every player with status, team and price, including mobile numbers.', ownerText: 'Every player with status, team and price.', audience: 'all' },
  { key: 'squads', title: 'Team squads', staffText: 'Each team’s players, spend and remaining purse.', audience: 'all' },
  { key: 'pairs', title: 'Doubles pairs', staffText: 'All pairs, grouped by team.', audience: 'all' },
  { key: 'ledger', title: 'Purse ledger', staffText: 'Every purse entry for all teams.', ownerText: 'Every purse entry for your team.', audience: 'all' },
  { key: 'registration', title: 'Registration fees', staffText: 'Fees paid and due for each team, with every payment.', ownerText: 'Your team’s fee and payments.', audience: 'all' },
  { key: 'tshirts', title: 'T-shirt sizes', staffText: 'Sizes and quantities to order.', audience: 'staff' },
  { key: 'activity', title: 'Activity log', staffText: 'The full audit trail of who did what.', audience: 'admin' },
]

const FORMATS: { key: Format; label: string }[] = [
  { key: 'csv', label: 'CSV' },
  { key: 'xlsx', label: 'Excel' },
  { key: 'pdf', label: 'PDF' },
]

export function ReportsPage() {
  const { auctionId, auction } = useAuction()
  const { isStaff, isAdmin } = useAuth()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const visible = REPORTS.filter((r) => r.audience === 'all' || (r.audience === 'staff' && isStaff) || (r.audience === 'admin' && isAdmin))

  async function download(report: string, format: Format) {
    const id = `${report}.${format}`
    setBusy(id)
    setError(null)
    try {
      await api.download(`/auctions/${auctionId}/reports/${report}?format=${format}`, `${report}.${format}`)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="Results & reports"
        actions={
          <>
            <Button variant="secondary" loading={busy === 'squads.pdf'} onClick={() => download('squads', 'pdf')}>
              Team sheets (PDF)
            </Button>
            <Button loading={busy === 'results.xlsx'} onClick={() => download('results', 'xlsx')}>
              Export Excel
            </Button>
          </>
        }
      />
      {error && <Alert tone="red">{error}</Alert>}
      {auction && <Results auction={auction} />}
      <h2 className="text-sm font-bold">Downloads</h2>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {visible.map((r) => (
          <Card key={r.key} className="flex flex-col gap-3 p-4">
            <div>
              <h2 className="font-semibold">{r.title}</h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{isStaff ? r.staffText : (r.ownerText ?? r.staffText)}</p>
            </div>
            <div className="mt-auto flex flex-wrap gap-2">
              {FORMATS.map((f) => (
                <Button
                  key={f.key}
                  variant="secondary"
                  size="sm"
                  loading={busy === `${r.key}.${f.key}`}
                  disabled={busy !== null && busy !== `${r.key}.${f.key}`}
                  onClick={() => download(r.key, f.key)}
                  aria-label={`Download ${r.title} as ${f.label}`}
                >
                  {f.label}
                </Button>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  )
}

/** The numbers people ask for after an auction. Works during it too. */
function Results({ auction }: { auction: Auction }) {
  const q = useSquads(auction.id)
  if (q.isLoading) return <LoadingState />
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
  const { teams, summary, rules } = q.data
  if (summary.sold === 0) return <Alert tone="blue">Results appear here after the first sale.</Alert>
  const purses = teams.reduce((n, t) => n + t.purse, 0)
  const top = summary.topBuys[0]
  const bars = [
    { label: 'Elite', avg: summary.avgElite, base: auction.eliteBasePrice },
    { label: 'Normal', avg: summary.avgNormal, base: auction.normalBasePrice },
  ].map((b) => ({ ...b, x: b.avg && b.base ? b.avg / b.base : 0 }))
  const tallest = Math.max(...bars.map((b) => b.x), 1)
  const checks = [
    { label: `Every team has ${rules.maxPlayersPerOwner} players`, ok: teams.filter((t) => t.needs.places === 0).length },
    ...(rules.batchAPerOwner > 0 ? [{ label: `Every team has ${rules.batchAPerOwner} Batch A players`, ok: teams.filter((t) => t.needs.batchA === 0).length }] : []),
    // Only meaningful when the players' match types are known.
    ...(teams.some((t) => t.players.some((p) => p.profile?.plays?.length)) ? [{ label: `Every team can field a full tie (${TIE.map((m) => m.key).join(', ')})`, ok: teams.filter((t) => bestLineup(t.players).covered === TIE.length).length }] : []),
  ]
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Players sold" value={`${summary.sold} / ${auction.playerCount ?? auction.expectedPlayers}`} />
        <Stat label="Total spent" value={money(summary.spent)} sub={`${purses ? Math.round((summary.spent / purses) * 100) : 0}% of all purses`} />
        <Stat label="Highest buy" value={money(top?.price)} sub={top && `${top.name} · ${top.teamName}`} />
        <Stat label="Average price" value={money(Math.round(summary.spent / summary.sold))} />
      </div>
      <div className="grid gap-3.5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card className="p-4">
          <h2 className="text-sm font-bold">Budget used by team</h2>
          <ul className="mt-3 space-y-2.5">
            {[...teams]
              .sort((a, b) => b.spent - a.spent)
              .map((t) => {
                const pct = t.purse ? Math.round((t.spent / t.purse) * 100) : 0
                return (
                  <li key={t.ownerId} className="grid grid-cols-[8.5rem_minmax(0,1fr)_7.5rem] items-center gap-3 text-[13px]">
                    <span className="truncate font-semibold">{t.teamName}</span>
                    <Meter pct={pct} color={teamColor(teams, t.ownerId)} className="h-3 rounded-[4px]" />
                    <span className="text-right text-slate-600 dark:text-slate-300">
                      {money(t.spent)} · {pct}%
                    </span>
                  </li>
                )
              })}
          </ul>
        </Card>
        <Card className="p-4">
          <h2 className="text-sm font-bold">Top buys</h2>
          <ol className="mt-1 divide-y divide-slate-100 dark:divide-slate-800">
            {summary.topBuys.slice(0, 5).map((b, i) => (
              <li key={b.playerId} className="flex items-center gap-3 py-2 text-[13px]">
                <span className="w-4 text-slate-500">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{b.name}</span>
                  <span className="text-xs text-slate-500">
                    {CATEGORY_LABELS[b.category]} → {b.teamName}
                  </span>
                </span>
                <span className="font-bold">{money(b.price)}</span>
              </li>
            ))}
          </ol>
        </Card>
        <Card className="p-4">
          <h2 className="text-sm font-bold">Average price vs base, by category</h2>
          <div className="mt-4 flex items-end justify-around gap-6">
            {bars.map((b) => (
              <div key={b.label} className="text-center text-[13px]">
                <p className="font-bold">{b.x ? `${b.x.toFixed(1)}×` : '—'}</p>
                <div className="mx-auto mt-1 w-12 rounded-t-md bg-brand-600" style={{ height: `${(b.x / tallest) * 96}px` }} />
                <p className="mt-1 text-slate-500">{b.label}</p>
                <p className="text-xs text-slate-500">{money(b.avg)}</p>
              </div>
            ))}
          </div>
        </Card>
        <Card className="p-4">
          <h2 className="text-sm font-bold">Squad rule check</h2>
          <ul className="mt-1 divide-y divide-slate-100 text-[13px] dark:divide-slate-800">
            {checks.map((c) => (
              <li key={c.label} className="flex items-center justify-between gap-3 py-2.5">
                {c.label}
                <Badge tone={c.ok === teams.length ? 'green' : 'amber'}>
                  {c.ok} of {teams.length}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  )
}
