import { useState } from 'react'
import { Alert, Button, Card, PageHeader } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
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
  const { auctionId } = useAuction()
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
    <div className="space-y-6">
      <PageHeader title="Reports & exports" description="Download as CSV, Excel or PDF. Files show the data at the moment you download them." />
      {error && <Alert tone="red">{error}</Alert>}
      <div className="grid gap-4 md:grid-cols-2">
        {visible.map((r) => (
          <Card key={r.key} className="flex flex-col gap-4 p-5">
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
