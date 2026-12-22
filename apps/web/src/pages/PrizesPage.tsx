import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { OrgLogo } from '../components/Logo'
import { useToast } from '../components/toast'
import { Button, Card, ConfirmDialog, EmptyState, ErrorState, Input, LoadingState, Modal, PageHeader, Select, Textarea } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { money } from '../lib/format'
import type { Owner, Prize } from '../lib/types'
import { useAuction } from '../lib/useAuction'

/** Prizes go to teams. Everyone sees them; admins add, edit and award them. */
export function PrizesPage() {
  const { auctionId } = useAuction()
  const { isAdmin } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const [editing, setEditing] = useState<Prize | 'new' | null>(null)
  const [removing, setRemoving] = useState<Prize | null>(null)
  const prizes = useQuery({ queryKey: ['prizes', auctionId], queryFn: () => api.get<Prize[]>(`/auctions/${auctionId}/prizes`) })
  const owners = useQuery({ queryKey: ['owners', auctionId], queryFn: () => api.get<Owner[]>(`/auctions/${auctionId}/owners`), enabled: isAdmin })
  const refresh = () => qc.invalidateQueries({ queryKey: ['prizes', auctionId] })

  const award = useMutation({
    mutationFn: ({ id, ownerId }: { id: string; ownerId: string | null }) => api.post(`/auctions/${auctionId}/prizes/${id}/award`, { ownerId }),
    onSuccess: () => {
      toast.success('Prize updated')
      void refresh()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/auctions/${auctionId}/prizes/${id}`),
    onSuccess: () => {
      toast.success('Prize removed')
      setRemoving(null)
      void refresh()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  if (prizes.isLoading) return <LoadingState />
  if (prizes.error || !prizes.data) return <ErrorState message={errorMessage(prizes.error)} onRetry={() => prizes.refetch()} />
  const total = prizes.data.reduce((n, p) => n + (p.amount ?? 0), 0)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Prizes"
        description={prizes.data.length ? `${prizes.data.length} prizes · ${money(total)} in prize money` : 'Prizes go to teams.'}
        actions={isAdmin ? <Button onClick={() => setEditing('new')}>Add prize</Button> : undefined}
      />
      {prizes.data.length === 0 ? (
        <EmptyState title="No prizes yet" description={isAdmin ? 'Add the prizes teams can win.' : undefined} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {prizes.data.map((p) => (
            <Card key={p.id} className="flex flex-col gap-4 p-5">
              <div className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-amber-100 font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                  {p.position}
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold">{p.title}</h2>
                  {p.amount !== null && <p className="text-lg font-semibold tabular-nums">{money(p.amount)}</p>}
                  {p.description && <p className="mt-1 text-sm text-slate-500">{p.description}</p>}
                </div>
                {isAdmin && (
                  <div className="flex shrink-0 gap-1">
                    <Button variant="ghost" size="sm" onClick={() => setEditing(p)}>
                      Edit
                    </Button>
                    <Button variant="ghost" size="sm" className="text-red-600 dark:text-red-400" onClick={() => setRemoving(p)}>
                      Remove
                    </Button>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
                {p.owner ? (
                  <>
                    <OrgLogo src={p.owner.logoUrl} name={p.owner.teamName} size="sm" />
                    <span className="font-medium">{p.owner.teamName}</span>
                  </>
                ) : (
                  <span className="text-sm text-slate-500">Not awarded yet</span>
                )}
                {isAdmin && (
                  <div className="ml-auto w-48">
                    <Select
                      aria-label={`Award ${p.title} to`}
                      value={p.ownerId ?? ''}
                      disabled={award.isPending}
                      onChange={(e) => award.mutate({ id: p.id, ownerId: e.target.value || null })}
                      options={[{ value: '', label: 'Not awarded' }, ...(owners.data ?? []).map((o) => ({ value: o.id, label: o.teamName }))]}
                    />
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
      {editing && <PrizeForm auctionId={auctionId} prize={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => void refresh()} />}
      <ConfirmDialog
        open={!!removing}
        title="Remove prize?"
        message={`${removing?.title} will be deleted.`}
        confirmLabel="Remove"
        danger
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
        onCancel={() => setRemoving(null)}
      />
    </div>
  )
}

function PrizeForm({ auctionId, prize, onClose, onSaved }: { auctionId: string; prize: Prize | null; onClose(): void; onSaved(): void }) {
  const toast = useToast()
  const [title, setTitle] = useState(prize?.title ?? '')
  const [amount, setAmount] = useState(prize?.amount == null ? '' : String(prize.amount))
  const [position, setPosition] = useState(prize ? String(prize.position) : '')
  const [description, setDescription] = useState(prize?.description ?? '')
  const save = useMutation({
    mutationFn: () => {
      const body = { title, amount: amount === '' ? null : Number(amount), description, ...(position ? { position: Number(position) } : {}) }
      return prize ? api.patch(`/auctions/${auctionId}/prizes/${prize.id}`, body) : api.post(`/auctions/${auctionId}/prizes`, body)
    },
    onSuccess: () => {
      toast.success(prize ? 'Prize saved' : 'Prize added')
      onSaved()
      onClose()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (title.trim().length >= 2) save.mutate()
  }
  return (
    <Modal
      open
      title={prize ? 'Edit prize' : 'Add prize'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="prize-form" disabled={title.trim().length < 2} loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="prize-form" onSubmit={submit} className="space-y-4">
        <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="Winner" />
        <div className="grid grid-cols-2 gap-4">
          <Input label="Prize money (₹)" type="number" min={0} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} hint="Leave empty for a trophy only." />
          <Input label="Order" type="number" min={1} max={100} value={position} onChange={(e) => setPosition(e.target.value)} hint="1 = first prize" />
        </div>
        <Textarea label="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
      </form>
    </Modal>
  )
}
