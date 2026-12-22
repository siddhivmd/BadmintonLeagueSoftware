import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Alert, Button, Card, ErrorState, Input, LoadingState, PageHeader, Select } from '../components/ui'
import { useToast } from '../components/toast'
import { api, ApiError, errorMessage } from '../lib/api'
import { money } from '../lib/format'
import type { Auction, AuctionMode, AuctionSettings, IncrementTier } from '../lib/types'
import { useAuction } from '../lib/useAuction'

type NumKey = { [K in keyof AuctionSettings]: AuctionSettings[K] extends number ? K : never }[keyof AuctionSettings]
type BoolKey = { [K in keyof AuctionSettings]: AuctionSettings[K] extends boolean ? K : never }[keyof AuctionSettings]

const toLocalInput = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '')

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card className="p-6">
      <h2 className="font-semibold">{title}</h2>
      {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </Card>
  )
}

export function SettingsPage() {
  const { auction, isLoading, error, refetch } = useAuction()
  if (isLoading) return <LoadingState />
  if (error || !auction) return <ErrorState message={errorMessage(error)} onRetry={() => refetch()} />
  // Re-mount the form when the saved auction changes so it starts from the stored values.
  return <SettingsForm key={auction.updatedAt} auction={auction} />
}

function SettingsForm({ auction }: { auction: Auction }) {
  const auctionId = auction.id
  const qc = useQueryClient()
  const toast = useToast()
  const [form, setForm] = useState<AuctionSettings>(() => pickSettings(auction))
  const [errors, setErrors] = useState<string[]>([])

  const save = useMutation({
    mutationFn: (body: Partial<AuctionSettings>) => api.patch<Auction>(`/auctions/${auctionId}`, body),
    onSuccess: (a) => {
      toast.success('Settings saved')
      setErrors([])
      qc.setQueryData(['auction', auctionId], a)
      void qc.invalidateQueries({ queryKey: ['readiness', auctionId] })
      void qc.invalidateQueries({ queryKey: ['auctions'] })
    },
    onError: (e) => setErrors(e instanceof ApiError && Array.isArray(e.details) ? (e.details as string[]) : [errorMessage(e)]),
  })

  const locked = auction.stage !== 'SETUP'
  const num = (k: NumKey, label: string, hint?: string, min = 0) => (
    <Input label={label} type="number" min={min} value={String(form[k])} hint={hint} disabled={locked} onChange={(e) => setForm({ ...form, [k]: e.target.value === '' ? 0 : Number(e.target.value) })} />
  )
  const toggle = (k: BoolKey, label: string, hint: string) => (
    <label className="flex items-start gap-3 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800">
      <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={form[k]} disabled={locked} onChange={(e) => setForm({ ...form, [k]: e.target.checked })} />
      <span>
        <span className="font-medium">{label}</span>
        <span className="block text-xs text-slate-500">{hint}</span>
      </span>
    </label>
  )
  const sumCat = form.expectedElite + form.expectedNormal
  const sumBatch = form.expectedBatchA + form.expectedBatchB

  function submit(e: FormEvent) {
    e.preventDefault()
    const event = { name: form.name, venue: form.venue || null, scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : null }
    save.mutate(locked ? event : { ...form, ...event })
  }

  return (
    <form onSubmit={submit} className="space-y-6 pb-20" noValidate>
      <PageHeader title="Rules & settings" description="Everything the auction needs before it can start." />
      {locked && <Alert tone="blue">The auction has started, so rules, prices and purses are locked. You can still edit the event details.</Alert>}
      {errors.length > 0 && (
        <Alert>
          <ul className="list-inside list-disc">
            {errors.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </Alert>
      )}

      <Section title="Event">
        <Input label="Auction name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <Input label="Venue" value={form.venue ?? ''} onChange={(e) => setForm({ ...form, venue: e.target.value })} />
        <Input label="Date and time" type="datetime-local" value={toLocalInput(form.scheduledAt)} onChange={(e) => setForm({ ...form, scheduledAt: e.target.value ? new Date(e.target.value).toISOString() : null })} />
      </Section>

      <Section title="Expected counts" description="Targets for the readiness check. Mismatches are reported, never auto-corrected.">
        {num('expectedOwners', 'Owners', undefined, 1)}
        {num('expectedPlayers', 'Players in total', undefined, 1)}
        {num('expectedElite', 'Elite players')}
        {num('expectedNormal', 'Normal players', sumCat !== form.expectedPlayers ? `⚠ Elite + Normal = ${sumCat}, not ${form.expectedPlayers}` : undefined)}
        {num('expectedBatchA', 'Batch A players')}
        {num('expectedBatchB', 'Batch B players', sumBatch !== form.expectedPlayers ? `⚠ Batch A + B = ${sumBatch}, not ${form.expectedPlayers}` : undefined)}
      </Section>

      <Section title="Purse and base prices" description="Players without their own base price use the category default.">
        {num('defaultPurse', 'Default purse per owner (₹)', money(form.defaultPurse), 1)}
        {num('eliteBasePrice', 'Elite base price (₹)', money(form.eliteBasePrice), 1)}
        {num('normalBasePrice', 'Normal base price (₹)', money(form.normalBasePrice), 1)}
        {num('registrationFee', 'Owner registration fee (₹)', 'Kept separate from the purse')}
      </Section>

      <Card className="p-6">
        <h2 className="font-semibold">Bid increments</h2>
        <p className="mt-1 text-sm text-slate-500">How much each new bid must add, depending on the current bid.</p>
        <IncrementEditor tiers={form.bidIncrements} disabled={locked} onChange={(bidIncrements) => setForm({ ...form, bidIncrements })} />
      </Card>

      <Section title="Bidding">
        <Select
          label="How owners bid"
          value={form.roomBidding ? 'ROOM' : 'ONLINE'}
          disabled={locked}
          onChange={(e) => setForm({ ...form, roomBidding: e.target.value === 'ROOM' })}
          options={[
            { value: 'ROOM', label: 'In the room: an operator enters the bids' },
            { value: 'ONLINE', label: 'Online: owners bid on their own phones' },
          ]}
        />
        {!form.roomBidding && num('countdownSeconds', 'Countdown per player (seconds)', undefined, 5)}
        {!form.roomBidding && num('extensionSeconds', 'Extra time after a late bid (seconds)')}
      </Section>

      <Section title="Team rules">
        <Select
          label="Who picks the next lot"
          value={form.mode}
          disabled={locked}
          onChange={(e) => setForm({ ...form, mode: e.target.value as AuctionMode })}
          options={[
            { value: 'CLASSIC', label: 'Classic: Elite first, then random Normal players' },
            { value: 'OWNERS_CHOOSE', label: 'Owners take turns: Elite, Normal or a doubles pair' },
          ]}
        />
        {num('maxElitePerOwner', 'Max Elite players per owner')}
        {num('batchAPerOwner', 'Batch A players each owner must buy (0 = no rule)')}
        {num('maxPlayersPerOwner', 'Max players per owner', undefined, 1)}
        {num('maxPairsPerOwner', 'Max doubles pairs per owner', form.maxPairsPerOwner * 2 > form.maxPlayersPerOwner ? `⚠ Needs ${form.maxPairsPerOwner * 2} players` : undefined, 1)}
        {form.mode === 'CLASSIC' && toggle('eliteWheel', 'Elite players by spinning wheel', 'No bidding and no cost: each team gets a random Elite player. A player who owns a team goes to that team.')}
        {toggle('enforcePurseReserve', 'Keep purse for remaining slots', 'A bid is refused if the owner could no longer fill their squad at base price')}
        {toggle('unsoldSecondRound', 'Second round for unsold players', 'Unsold players come back at the end')}
        {toggle('autoPairing', 'Automatic doubles pairing', 'Off: the admin creates pairs after the auction')}
      </Section>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white px-4 py-3 sm:px-6 lg:left-56 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setForm(pickSettings(auction))}>
            Discard changes
          </Button>
          <Button type="submit" loading={save.isPending}>
            Save settings
          </Button>
        </div>
      </div>
    </form>
  )
}

function IncrementEditor({ tiers, disabled, onChange }: { tiers: IncrementTier[]; disabled: boolean; onChange(t: IncrementTier[]): void }) {
  const update = (i: number, patch: Partial<IncrementTier>) => onChange(tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)))
  const addTier = () => {
    const prevLimit = tiers.length > 1 ? (tiers[tiers.length - 2].upTo ?? 0) : 0
    const last = tiers[tiers.length - 1]
    onChange([...tiers.slice(0, -1), { upTo: prevLimit + 10000, step: last.step }, { upTo: null, step: last.step * 2 }])
  }
  return (
    <div className="mt-4 space-y-2">
      {tiers.map((t, i) => {
        const from = i === 0 ? 0 : (tiers[i - 1].upTo ?? 0)
        const last = i === tiers.length - 1
        return (
          <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-40 text-slate-500">{last ? `From ${money(from)} up` : `${money(from)} to`}</span>
            {!last && (
              <input type="number" aria-label={`Tier ${i + 1} upper limit`} className="w-32 rounded-lg border border-slate-200 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-900" value={t.upTo ?? ''} disabled={disabled} onChange={(e) => update(i, { upTo: Number(e.target.value) })} />
            )}
            <span className="text-slate-500">add</span>
            <input type="number" aria-label={`Tier ${i + 1} increment`} className="w-28 rounded-lg border border-slate-200 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-900" value={t.step} disabled={disabled} onChange={(e) => update(i, { step: Number(e.target.value) })} />
            {tiers.length > 1 && !disabled && (
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Remove tier ${i + 1}`}
                onClick={() => {
                  const next = tiers.filter((_, j) => j !== i)
                  next[next.length - 1] = { ...next[next.length - 1], upTo: null }
                  onChange(next)
                }}
              >
                ✕
              </Button>
            )}
          </div>
        )
      })}
      {!disabled && (
        <Button variant="ghost" size="sm" onClick={addTier}>
          + Add tier
        </Button>
      )}
    </div>
  )
}

function pickSettings(a: Auction): AuctionSettings {
  const { id: _id, stage: _stage, currency: _c, createdAt: _ca, ownerCount: _oc, playerCount: _pc, ...rest } = a as Auction & Record<string, unknown>
  const keys: (keyof AuctionSettings)[] = [
    'name', 'venue', 'scheduledAt', 'expectedOwners', 'expectedPlayers', 'expectedElite', 'expectedNormal', 'expectedBatchA', 'expectedBatchB',
    'defaultPurse', 'eliteBasePrice', 'normalBasePrice', 'bidIncrements', 'countdownSeconds', 'extensionSeconds', 'maxElitePerOwner',
    'batchAPerOwner', 'maxPlayersPerOwner', 'maxPairsPerOwner', 'enforcePurseReserve', 'unsoldSecondRound', 'mode', 'roomBidding', 'eliteWheel', 'autoPairing', 'registrationFee',
  ]
  return Object.fromEntries(keys.map((k) => [k, (rest as Record<string, unknown>)[k]])) as unknown as AuctionSettings
}
