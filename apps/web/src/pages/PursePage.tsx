import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Badge, Button, Card, EmptyState, ErrorState, Input, LoadingState, Modal, PageHeader, Select, cn } from '../components/ui'
import { useToast } from '../components/toast'
import { api, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { dateTime, money } from '../lib/format'
import type { Owner, PurseTransaction, PurseTxType } from '../lib/types'
import { useAuction } from '../lib/useAuction'

const TYPE_LABELS: Record<PurseTxType, { label: string; tone: 'neutral' | 'green' | 'amber' | 'blue' }> = {
  OPENING: { label: 'Opening purse', tone: 'blue' },
  PURCHASE: { label: 'Player bought', tone: 'neutral' },
  REFUND: { label: 'Sale undone', tone: 'amber' },
  ADJUSTMENT: { label: 'Adjustment', tone: 'green' },
}

export function PursePage() {
  const { auctionId, auction } = useAuction()
  const { isStaff, isAdmin } = useAuth()
  const [ownerId, setOwnerId] = useState('')
  const [adjusting, setAdjusting] = useState(false)

  const owners = useQuery({
    queryKey: ['owners', auctionId],
    queryFn: () => api.get<Owner[]>(`/auctions/${auctionId}/owners`),
    enabled: isStaff,
  })
  const ledger = useQuery({
    queryKey: ['ledger', auctionId, ownerId],
    queryFn: () => api.get<PurseTransaction[]>(`/auctions/${auctionId}/purse/ledger${ownerId ? `?ownerId=${ownerId}` : ''}`),
  })

  const started = auction && auction.stage !== 'SETUP'

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purse ledger"
        description={isStaff ? 'Every change to every team purse, in order.' : 'Every change to your team purse, in order. Only you and the organisers can see this.'}
        actions={isAdmin && started ? <Button onClick={() => setAdjusting(true)}>Adjust a purse</Button> : undefined}
      />

      {isStaff && (
        <div className="max-w-xs">
          <Select
            label="Team"
            value={ownerId}
            onChange={(e) => setOwnerId(e.target.value)}
            options={[{ value: '', label: 'All teams' }, ...(owners.data ?? []).map((o) => ({ value: o.id, label: o.teamName }))]}
          />
        </div>
      )}

      {ledger.isLoading ? (
        <LoadingState />
      ) : ledger.error ? (
        <ErrorState message={errorMessage(ledger.error)} onRetry={() => void ledger.refetch()} />
      ) : !ledger.data?.length ? (
        <EmptyState title="No purse entries yet" description="Opening balances are recorded when the auction starts." />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500 dark:bg-slate-800/50">
              <tr className="border-b border-slate-200 dark:border-slate-800">
                <th className="px-4 py-3">When</th>
                {isStaff && <th className="px-4 py-3">Team</th>}
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Details</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right">Balance</th>
              </tr>
            </thead>
            <tbody>
              {ledger.data.map((t) => (
                <tr key={t.id} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                  <td className="whitespace-nowrap px-4 py-3 text-slate-500">{dateTime(t.createdAt)}</td>
                  {isStaff && <td className="px-4 py-3">{t.owner.teamName}</td>}
                  <td className="px-4 py-3">
                    <Badge tone={TYPE_LABELS[t.type].tone}>{TYPE_LABELS[t.type].label}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    {t.player && (
                      <span>
                        #{t.player.number} {t.player.name}
                      </span>
                    )}
                    {t.reason && t.type !== 'OPENING' && <span className="block text-xs text-slate-500">{t.reason}</span>}
                  </td>
                  <td className={cn('px-4 py-3 text-right tabular-nums', t.amount < 0 ? 'text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-300')}>
                    {t.amount > 0 ? '+' : '−'}
                    {money(Math.abs(t.amount))}
                  </td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums">{money(t.balanceAfter)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {isAdmin && <AdjustModal open={adjusting} onClose={() => setAdjusting(false)} auctionId={auctionId} owners={owners.data ?? []} />}
    </div>
  )
}

function AdjustModal({ open, onClose, auctionId, owners }: { open: boolean; onClose(): void; auctionId: string; owners: Owner[] }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [ownerId, setOwnerId] = useState('')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const save = useMutation({
    mutationFn: () => api.post(`/auctions/${auctionId}/purse/adjust`, { ownerId, amount: Number(amount), reason }),
    onSuccess: () => {
      toast.success('Purse adjusted')
      void qc.invalidateQueries({ queryKey: ['ledger', auctionId] })
      setAmount('')
      setReason('')
      onClose()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const valid = ownerId && Number.isInteger(Number(amount)) && Number(amount) !== 0 && reason.trim().length >= 3
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (valid) save.mutate()
  }
  return (
    <Modal
      open={open}
      title="Adjust a purse"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="adjust-form" disabled={!valid} loading={save.isPending}>
            Save adjustment
          </Button>
        </>
      }
    >
      <form id="adjust-form" onSubmit={submit} className="space-y-4">
        <Select
          label="Team"
          value={ownerId}
          onChange={(e) => setOwnerId(e.target.value)}
          options={[{ value: '', label: 'Choose a team' }, ...owners.map((o) => ({ value: o.id, label: `${o.teamName} (${money(o.balance)} left)` }))]}
        />
        <Input
          label="Amount (₹)"
          type="number"
          step={1}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          hint="Positive adds money, negative removes it."
        />
        <Input label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} hint="Shown in the ledger and the activity log." />
      </form>
    </Modal>
  )
}
