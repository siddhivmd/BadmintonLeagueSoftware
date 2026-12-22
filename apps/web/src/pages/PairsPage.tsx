import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { OrgLogo } from '../components/Logo'
import { useToast } from '../components/toast'
import { Avatar, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Input, LoadingState, PageHeader, Select } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { CATEGORY_LABELS, money } from '../lib/format'
import { useSquads } from '../lib/live'
import type { Pair } from '../lib/types'
import { useAuction } from '../lib/useAuction'

/** Doubles pairs: any two players a team bought, each player in one pair, up to the team limit. */
export function PairsPage() {
  const { auctionId, auction } = useAuction()
  const { isStaff, ownerships } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const myOwnerId = ownerships.find((o) => o.auction.id === auctionId)?.id ?? ''
  const squads = useSquads(auctionId)
  const pairs = useQuery({ queryKey: ['pairs', auctionId], queryFn: () => api.get<Pair[]>(`/auctions/${auctionId}/pairs`) })
  const [picked, setPicked] = useState('')
  const [removing, setRemoving] = useState<Pair | null>(null)

  const teams = squads.data?.teams ?? []
  const teamId = picked || myOwnerId || teams[0]?.ownerId || ''
  const team = teams.find((t) => t.ownerId === teamId)
  const teamPairs = (pairs.data ?? []).filter((p) => p.ownerId === teamId)
  const max = auction?.maxPairsPerOwner ?? 0
  const canEdit = !!auction && auction.stage !== 'SETUP' && (isStaff || teamId === myOwnerId)

  const refresh = () => qc.invalidateQueries({ queryKey: ['pairs', auctionId] })
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/auctions/${auctionId}/pairs/${id}`),
    onSuccess: () => {
      toast.success('Pair removed')
      setRemoving(null)
      void refresh()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const auto = useMutation({
    mutationFn: () => api.post<{ created: number }>(`/auctions/${auctionId}/pairs/auto`, isStaff ? { ownerId: teamId } : {}),
    onSuccess: (r) => {
      toast.success(r.created ? `${r.created} pair${r.created === 1 ? '' : 's'} made` : 'Nothing to pair')
      void refresh()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  if (squads.isLoading || pairs.isLoading) return <LoadingState />
  if (squads.error || pairs.error) return <ErrorState message={errorMessage(squads.error ?? pairs.error)} onRetry={() => void refresh()} />

  const paired = new Set(teamPairs.flatMap((p) => p.players.map((x) => x.id)))
  const free = (team?.players ?? []).filter((p) => !paired.has(p.id))

  return (
    <div className="space-y-6">
      <PageHeader
        title="Doubles pairs"
        description={`Any two players from the same team. Each player can be in one pair; up to ${max} pairs per team.`}
        actions={
          canEdit && auction?.autoPairing ? (
            <Button variant="secondary" loading={auto.isPending} disabled={teamPairs.length >= max || free.length < 2} onClick={() => auto.mutate()}>
              Pair automatically
            </Button>
          ) : undefined
        }
      />

      {teams.length > 0 && (
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-64">
            <Select label="Team" value={teamId} onChange={(e) => setPicked(e.target.value)} options={teams.map((t) => ({ value: t.ownerId, label: t.teamName }))} />
          </div>
          <Badge tone={teamPairs.length >= max ? 'green' : 'neutral'}>
            {teamPairs.length} / {max} pairs
          </Badge>
          {!canEdit && auction?.stage !== 'SETUP' && <span className="text-sm text-slate-500">View only</span>}
        </div>
      )}

      {auction?.stage === 'SETUP' ? (
        <EmptyState title="Pairs come after the auction starts" description="Teams pair the players they buy." />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            {teamPairs.length === 0 ? (
              <EmptyState title="No pairs yet" description={team && team.players.length < 2 ? 'This team needs at least two players first.' : undefined} />
            ) : (
              teamPairs.map((pair, i) => (
                <Card key={pair.id} className="p-4">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <p className="font-semibold">{pair.name || `Pair ${i + 1}`}</p>
                    {canEdit && (
                      <Button variant="ghost" size="sm" className="text-red-600 dark:text-red-400" onClick={() => setRemoving(pair)}>
                        Remove
                      </Button>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {pair.players.map((pl) => (
                      <div key={pl.id} className="flex items-center gap-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
                        <Avatar name={pl.name} src={pl.photoUrl} />
                        <div className="min-w-0">
                          <p className="truncate font-medium">
                            <span className="text-slate-500">#{pl.number}</span> {pl.name}
                          </p>
                          <p className="text-xs text-slate-500">
                            {CATEGORY_LABELS[pl.category]} · Batch {pl.batch} · {money(pl.soldPrice)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              ))
            )}
          </div>

          <div className="space-y-4">
            {canEdit && team && teamPairs.length < max && <PairForm auctionId={auctionId} ownerId={isStaff ? teamId : undefined} free={free} onDone={() => void refresh()} />}
            <Card className="p-4">
              <div className="mb-2 flex items-center gap-2">
                {team && <OrgLogo src={team.logoUrl} name={team.teamName} size="sm" />}
                <h2 className="font-semibold">Not in a pair</h2>
              </div>
              {free.length === 0 ? (
                <p className="text-sm text-slate-500">Everyone is paired.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {free.map((pl) => (
                    <li key={pl.id}>
                      <span className="text-slate-500">#{pl.number}</span> {pl.name} <span className="text-xs text-slate-500">· Batch {pl.batch}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!removing}
        title="Remove pair?"
        message="Both players stay in the team and can be paired again."
        confirmLabel="Remove"
        danger
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
        onCancel={() => setRemoving(null)}
      />
    </div>
  )
}

function PairForm({ auctionId, ownerId, free, onDone }: { auctionId: string; ownerId?: string; free: { id: string; number: number; name: string }[]; onDone(): void }) {
  const toast = useToast()
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const [name, setName] = useState('')
  const create = useMutation({
    mutationFn: () => api.post(`/auctions/${auctionId}/pairs`, { ownerId, playerIds: [first, second], name }),
    onSuccess: () => {
      toast.success('Pair made')
      setFirst('')
      setSecond('')
      setName('')
      onDone()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const options = (exclude: string) => [{ value: '', label: 'Choose a player' }, ...free.filter((p) => p.id !== exclude).map((p) => ({ value: p.id, label: `#${p.number} ${p.name}` }))]
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (first && second) create.mutate()
  }
  return (
    <Card className="p-4">
      <h2 className="mb-3 font-semibold">Make a pair</h2>
      {free.length < 2 ? (
        <p className="text-sm text-slate-500">At least two unpaired players are needed.</p>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <Select label="First player" value={first} onChange={(e) => setFirst(e.target.value)} options={options(second)} />
          <Select label="Second player" value={second} onChange={(e) => setSecond(e.target.value)} options={options(first)} />
          <Input label="Pair name (optional)" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          <Button type="submit" disabled={!first || !second} loading={create.isPending}>
            Make pair
          </Button>
        </form>
      )}
    </Card>
  )
}
