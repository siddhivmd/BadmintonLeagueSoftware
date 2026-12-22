import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { AuctionTable } from '../components/AuctionTable'
import { Alert, Button, Card, EmptyState, ErrorState, Input, LoadingState, Modal, PageHeader } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import type { Auction } from '../lib/types'

export function AuctionsPage() {
  const { isAdmin } = useAuth()
  const [open, setOpen] = useState(false)
  const auctions = useQuery({ queryKey: ['auctions'], queryFn: () => api.get<Auction[]>('/auctions') })

  return (
    <div>
      <PageHeader title="Tournaments" description="Each auction has its own owners, players, purses and rules." actions={isAdmin && <Button onClick={() => setOpen(true)}>New auction</Button>} />
      {auctions.isLoading ? (
        <LoadingState />
      ) : auctions.error ? (
        <ErrorState message={errorMessage(auctions.error)} onRetry={() => auctions.refetch()} />
      ) : !auctions.data?.length ? (
        <Card>
          <EmptyState
            title="No auctions yet"
            description={isAdmin ? 'Create the first auction to start adding owners and players.' : 'You have not been added to an auction yet.'}
            action={isAdmin && <Button onClick={() => setOpen(true)}>New auction</Button>}
          />
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <AuctionTable auctions={auctions.data} />
        </Card>
      )}
      <NewAuctionModal open={open} onClose={() => setOpen(false)} />
    </div>
  )
}

function NewAuctionModal({ open, onClose }: { open: boolean; onClose(): void }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [form, setForm] = useState({ name: '', venue: '', scheduledAt: '' })
  const create = useMutation({
    mutationFn: () =>
      api.post<Auction>('/auctions', {
        name: form.name,
        venue: form.venue || undefined,
        scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : undefined,
      }),
    onSuccess: (a) => {
      void qc.invalidateQueries({ queryKey: ['auctions'] })
      onClose()
      navigate(`/auctions/${a.id}/settings`)
    },
  })
  function submit(e: FormEvent) {
    e.preventDefault()
    create.mutate()
  }
  return (
    <Modal open={open} title="New auction" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {create.error && <Alert>{errorMessage(create.error)}</Alert>}
        <Input label="Auction name" placeholder="e.g. Demo Shuttle Premier Auction 2027" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <Input label="Venue (optional)" value={form.venue} onChange={(e) => setForm({ ...form, venue: e.target.value })} />
        <Input label="Date and time (optional)" type="datetime-local" value={form.scheduledAt} onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })} />
        <p className="text-xs text-slate-500">Starts with the standard rules (6 owners, 66 players, ₹1,00,000 purse, max 5 pairs). You can change them next.</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={create.isPending} disabled={form.name.trim().length < 2}>
            Create
          </Button>
        </div>
      </form>
    </Modal>
  )
}
