import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { OrgLogo } from '../components/Logo'
import { useToast } from '../components/toast'
import { Alert, Badge, Button, Card, ErrorState, Input, LoadingState, Modal, PageHeader, Select, Textarea, cn } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { dateTime, money } from '../lib/format'
import type { FeeStatus, PaymentMethod, Registration, RegistrationPayment } from '../lib/types'
import { useAuction } from '../lib/useAuction'

const STATUS: Record<FeeStatus, { label: string; tone: 'green' | 'amber' | 'red' | 'blue' }> = {
  PAID: { label: 'Paid', tone: 'green' },
  PARTIAL: { label: 'Part paid', tone: 'amber' },
  UNPAID: { label: 'Not paid', tone: 'red' },
  OVERPAID: { label: 'Paid too much', tone: 'blue' },
}
const METHODS: Record<PaymentMethod, string> = { CASH: 'Cash', UPI: 'UPI', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', OTHER: 'Other' }

/** Owner registration fees, recorded by hand. Owners see only their own team. */
export function RegistrationPage() {
  const { auctionId } = useAuction()
  const { isStaff, isAdmin } = useAuth()
  const [recording, setRecording] = useState<string | null>(null)
  const [voiding, setVoiding] = useState<RegistrationPayment | null>(null)
  const reg = useQuery({ queryKey: ['registration', auctionId], queryFn: () => api.get<Registration>(`/auctions/${auctionId}/registration`) })

  if (reg.isLoading) return <LoadingState />
  if (reg.error || !reg.data) return <ErrorState message={errorMessage(reg.error)} onRetry={() => reg.refetch()} />
  const { fee, teams, totals } = reg.data

  return (
    <div className="space-y-6">
      <PageHeader
        title="Registration fees"
        description={`Fee per team: ${money(fee)}. Payments are recorded by hand${isStaff ? '' : ' by the organiser. Only you and the organisers can see this'}.`}
        actions={isAdmin ? <Button onClick={() => setRecording('')}>Record a payment</Button> : undefined}
      />

      {isStaff && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Tile label="Expected" value={money(totals.expected)} />
          <Tile label="Collected" value={money(totals.collected)} />
          <Tile label="Still due" value={money(totals.due)} />
          <Tile label="Teams fully paid" value={`${totals.paidTeams} / ${teams.length}`} />
        </div>
      )}

      <div className="space-y-4">
        {teams.map((t) => (
          <Card key={t.ownerId}>
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
              <OrgLogo src={t.logoUrl} name={t.teamName} size="sm" />
              <div className="min-w-[10rem] flex-1">
                <p className="truncate font-semibold">{t.teamName}</p>
                <p className="truncate text-xs text-slate-500">{t.ownerName}</p>
              </div>
              <Badge tone={STATUS[t.status].tone}>{STATUS[t.status].label}</Badge>
              <p className="text-sm tabular-nums">
                {money(t.paid)} paid{t.due > 0 && <span className="text-slate-500"> · {money(t.due)} due</span>}
              </p>
              {isAdmin && (
                <Button variant="secondary" size="sm" onClick={() => setRecording(t.ownerId)}>
                  Record
                </Button>
              )}
            </div>
            {t.payments.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">No payments recorded.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {t.payments.map((p) => (
                  <li key={p.id} className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm', p.voidedAt && 'text-slate-400')}>
                    <span className="w-36 shrink-0">{dateTime(p.paidAt)}</span>
                    <span className="w-28 shrink-0">{METHODS[p.method]}</span>
                    <span className="min-w-[8rem] flex-1 break-all">
                      {p.reference && <span className="font-mono text-xs">{p.reference}</span>}
                      {p.note && <span className="block text-xs text-slate-500">{p.note}</span>}
                      {p.voidedAt && <span className="block text-xs">Void: {p.voidReason}</span>}
                    </span>
                    <span className={cn('font-medium tabular-nums', p.voidedAt && 'line-through')}>{money(p.amount)}</span>
                    {isAdmin && !p.voidedAt && (
                      <Button variant="ghost" size="sm" onClick={() => setVoiding(p)}>
                        Void
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ))}
      </div>

      {recording !== null && (
        <RecordModal auctionId={auctionId} fee={fee} teams={teams} initialOwnerId={recording} onClose={() => setRecording(null)} />
      )}
      {voiding && <VoidModal auctionId={auctionId} payment={voiding} onClose={() => setVoiding(null)} />}
    </div>
  )
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </Card>
  )
}

function RecordModal({ auctionId, fee, teams, initialOwnerId, onClose }: { auctionId: string; fee: number; teams: Registration['teams']; initialOwnerId: string; onClose(): void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [ownerId, setOwnerId] = useState(initialOwnerId)
  const due = teams.find((t) => t.ownerId === ownerId)?.due
  const [amount, setAmount] = useState(String(due || fee))
  const [method, setMethod] = useState<PaymentMethod>('UPI')
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const save = useMutation({
    mutationFn: () => api.post(`/auctions/${auctionId}/registration/payments`, { ownerId, amount: Number(amount), method, reference, note }),
    onSuccess: () => {
      toast.success('Payment recorded')
      void qc.invalidateQueries({ queryKey: ['registration', auctionId] })
      onClose()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const valid = ownerId && Number.isInteger(Number(amount)) && Number(amount) > 0
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (valid) save.mutate()
  }
  return (
    <Modal
      open
      title="Record a payment"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="payment-form" disabled={!valid} loading={save.isPending}>
            Save payment
          </Button>
        </>
      }
    >
      <form id="payment-form" onSubmit={submit} className="space-y-4">
        <Select
          label="Team"
          value={ownerId}
          onChange={(e) => setOwnerId(e.target.value)}
          options={[{ value: '', label: 'Choose a team' }, ...teams.map((t) => ({ value: t.ownerId, label: `${t.teamName}${t.due ? ` (${money(t.due)} due)` : ''}` }))]}
        />
        <div className="grid grid-cols-2 gap-4">
          <Input label="Amount (₹)" type="number" min={1} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Select label="Method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} options={Object.entries(METHODS).map(([value, label]) => ({ value, label }))} />
        </div>
        <Input label="Receipt or UPI reference" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} hint="Never enter card numbers." />
        <Textarea label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        <Alert tone="blue">This only records a payment received outside the app. No money is taken here.</Alert>
      </form>
    </Modal>
  )
}

function VoidModal({ auctionId, payment, onClose }: { auctionId: string; payment: RegistrationPayment; onClose(): void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [reason, setReason] = useState('')
  const save = useMutation({
    mutationFn: () => api.post(`/auctions/${auctionId}/registration/payments/${payment.id}/void`, { reason }),
    onSuccess: () => {
      toast.success('Payment voided')
      void qc.invalidateQueries({ queryKey: ['registration', auctionId] })
      onClose()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  return (
    <Modal
      open
      title="Void payment?"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep
          </Button>
          <Button variant="danger" disabled={reason.trim().length < 3} loading={save.isPending} onClick={() => save.mutate()}>
            Void payment
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm">
          {money(payment.amount)} by {METHODS[payment.method]} on {dateTime(payment.paidAt)} will no longer count. It stays in the history, marked void.
        </p>
        <Textarea label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
      </div>
    </Modal>
  )
}
