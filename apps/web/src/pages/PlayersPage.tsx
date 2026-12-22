import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { PhotoUpload } from '../components/PhotoUpload'
import { Alert, Avatar, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Input, LoadingState, Modal, PageHeader, Pagination, Select, Textarea, cn } from '../components/ui'
import { useToast } from '../components/toast'
import { api, ApiError, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { CATEGORY_LABELS, money, playerGroup, SKILL_LABELS, STATUS_LABELS } from '../lib/format'
import { playCodes } from '../lib/squad'
import type { Batch, Category, Gender, Grade, Owner, Player, PlayerStatus, SkillLevel } from '../lib/types'
import { useAuction } from '../lib/useAuction'

const STATUS_TONE: Record<PlayerStatus, 'green' | 'neutral' | 'amber' | 'red'> = { AVAILABLE: 'neutral', SOLD: 'green', UNSOLD: 'amber', WITHDRAWN: 'red' }
const opts = <T extends string>(labels: Record<T, string>, all: string) => [{ value: '', label: all }, ...Object.entries<string>(labels).map(([value, label]) => ({ value, label }))]
const CHIPS: { label: string; set?: Record<string, string> }[] = [
  { label: 'All' },
  { label: 'Available', set: { status: 'AVAILABLE' } },
  { label: 'Sold', set: { status: 'SOLD' } },
  { label: 'Unsold', set: { status: 'UNSOLD' } },
  { label: 'Withdrawn', set: { status: 'WITHDRAWN' } },
  { label: 'No photo', set: { missingPhoto: 'true' } },
]

export function PlayersPage() {
  const { isAdmin, isStaff } = useAuth()
  const { auctionId, auction } = useAuction()
  const qc = useQueryClient()
  const toast = useToast()
  const [filters, setFilters] = useState({ search: '', category: '', batch: '', status: '', missingPhoto: '' })
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editing, setEditing] = useState<Player | 'new' | null>(null)
  const [removing, setRemoving] = useState<Player | null>(null)
  const [undoing, setUndoing] = useState<Player | null>(null)
  const [importOpen, setImportOpen] = useState(false)

  const qs = new URLSearchParams({ page: String(page), pageSize: '50' })
  Object.entries(filters).forEach(([k, v]) => v && qs.set(k, v))
  const players = useQuery({
    queryKey: ['players', auctionId, qs.toString()],
    queryFn: () => api.page<Player>(`/auctions/${auctionId}/players?${qs}`),
    placeholderData: keepPreviousData,
  })
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['players', auctionId] })
    void qc.invalidateQueries({ queryKey: ['readiness', auctionId] })
  }
  const setFilter = (k: keyof typeof filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFilters({ ...filters, [k]: e.target.value })
    setPage(1)
    setSelected(new Set())
  }

  const bulk = useMutation({
    mutationFn: (change: { category?: Category; batch?: Batch }) => api.post<{ updated: number }>(`/auctions/${auctionId}/players/bulk-update`, { ids: [...selected], ...change }),
    onSuccess: (r) => {
      toast.success(`${r.updated} player(s) updated`)
      setSelected(new Set())
      refresh()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/auctions/${auctionId}/players/${id}`),
    onSuccess: () => {
      toast.success('Player removed')
      setRemoving(null)
      refresh()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const rows = players.data?.data ?? []
  const allSelected = rows.length > 0 && rows.every((p) => selected.has(p.id))
  const toggle = (id: string) => setSelected((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set(s).add(id)))
  const inSetup = auction?.stage === 'SETUP'

  return (
    <div>
      <PageHeader
        title="Players"
        description={auction ? `Target: ${auction.expectedPlayers} players · ${auction.expectedElite} Elite · Batch A ${auction.expectedBatchA} · Batch B ${auction.expectedBatchB}` : undefined}
        actions={
          isAdmin && (
            <>
              {inSetup && (
                <Button variant="secondary" onClick={() => setImportOpen(true)}>
                  Import CSV
                </Button>
              )}
              <Button onClick={() => setEditing('new')}>Add player</Button>
            </>
          )
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-200 p-4 dark:border-slate-800">
          <input
            type="search"
            placeholder="Search name, city or #"
            aria-label="Search players"
            value={filters.search}
            onChange={setFilter('search')}
            className="w-full rounded-[10px] border border-slate-200 bg-white px-3 py-2 text-sm sm:w-56 dark:border-slate-700 dark:bg-slate-900"
          />
          <Select aria-label="Category" className="w-auto!" value={filters.category} onChange={setFilter('category')} options={opts(CATEGORY_LABELS, 'Elite and Normal')} />
          <Select aria-label="Batch" className="w-auto!" value={filters.batch} onChange={setFilter('batch')} options={opts({ A: 'Batch A', B: 'Batch B' }, 'Both batches')} />
          <div className="flex flex-wrap gap-1.5 xl:ml-auto" role="group" aria-label="Status">
            {CHIPS.map(({ label, set }) => {
              const on = set ? Object.entries(set).every(([k, v]) => filters[k as keyof typeof filters] === v) : !filters.status && !filters.missingPhoto
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    const off = set && Object.fromEntries(Object.keys(set).map((k) => [k, '']))
                    setFilters(set ? { ...filters, ...(on ? off : set) } : { ...filters, status: '', missingPhoto: '' })
                    setPage(1)
                    setSelected(new Set())
                  }}
                  className={cn('min-h-9 rounded-full border px-3 text-[13px] font-semibold', on ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900' : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900')}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </div>

        {isAdmin && selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-brand-50 px-4 py-3 text-sm dark:border-slate-800 dark:bg-brand-950/40">
            <span className="font-medium">{selected.size} selected</span>
            <span className="text-slate-500">Set:</span>
            <Button size="sm" variant="secondary" onClick={() => bulk.mutate({ category: 'ELITE' })}>Elite</Button>
            <Button size="sm" variant="secondary" onClick={() => bulk.mutate({ category: 'NORMAL' })}>Normal</Button>
            <Button size="sm" variant="secondary" onClick={() => bulk.mutate({ batch: 'A' })}>Batch A</Button>
            <Button size="sm" variant="secondary" onClick={() => bulk.mutate({ batch: 'B' })}>Batch B</Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
          </div>
        )}

        {players.isLoading ? (
          <LoadingState />
        ) : players.error ? (
          <ErrorState message={errorMessage(players.error)} onRetry={() => players.refetch()} />
        ) : !rows.length ? (
          <EmptyState title="No players match" description={Object.values(filters).some(Boolean) ? 'Try clearing the filters.' : 'Add players one by one or import a CSV.'} />
        ) : (
          <>
            <div className="relative overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500 dark:bg-slate-800/50">
                  <tr>
                    {isAdmin && (
                      <th scope="col" className="w-10 px-4 py-3">
                        <input type="checkbox" aria-label="Select all on this page" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((p) => p.id)))} />
                      </th>
                    )}
                    <th scope="col" className="px-4 py-3 font-medium">Player</th>
                    <th scope="col" className="hidden px-4 py-3 font-medium lg:table-cell">Age</th>
                    <th scope="col" className="hidden px-4 py-3 font-medium lg:table-cell">Plays</th>
                    <th scope="col" className="px-4 py-3 font-medium">Category</th>
                    <th scope="col" className="whitespace-nowrap px-4 py-3 text-right font-medium">Base price</th>
                    <th scope="col" className="px-4 py-3 font-medium">Status</th>
                    {isStaff && <th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rows.map((p) => (
                    <tr key={p.id} className={cn(selected.has(p.id) && 'bg-brand-50/50 dark:bg-brand-950/20')}>
                      {isAdmin && (
                        <td className="px-4 py-3">
                          <input type="checkbox" aria-label={`Select ${p.name}`} checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                        </td>
                      )}
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar name={p.name} src={p.photoUrl} />
                          <div className="min-w-0">
                            <p className="whitespace-nowrap font-medium">
                              <span className="text-slate-400">#{p.number}</span>{' '}
                              <Link to={`/auctions/${auctionId}/players/${p.id}`} className="font-semibold hover:underline">
                                {p.name}
                              </Link>
                            </p>
                            <p className="truncate text-xs text-slate-500">{p.profile?.club ?? p.city}</p>
                          </div>
                        </div>
                      </td>
                      <td className="hidden px-4 py-3 lg:table-cell">{p.profile?.age ?? '—'}</td>
                      <td className="hidden whitespace-nowrap px-4 py-3 lg:table-cell">{playCodes(p).join(', ') || '—'}</td>
                      <td className="px-4 py-3">
                        <span className={cn('whitespace-nowrap', p.category === 'ELITE' && 'font-semibold')}>
                          {p.grade ? playerGroup(p) : `${CATEGORY_LABELS[p.category]} · ${p.batch}`}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {money(p.effectiveBasePrice)}
                        {p.basePrice !== null && <span className="block text-xs text-slate-500">custom</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {p.status === 'SOLD' && p.soldTo ? (
                          <>
                            <span className="block font-semibold text-green-700 dark:text-green-400">{p.soldPrice === 0 ? 'Elite draw' : `Sold ${money(p.soldPrice)}`}</span>
                            <span className="block text-xs text-slate-500">{p.soldTo.teamName}</span>
                          </>
                        ) : (
                          <Badge tone={STATUS_TONE[p.status]}>{STATUS_LABELS[p.status]}</Badge>
                        )}
                      </td>
                      {isStaff && (
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          {isAdmin && (
                            <Button variant="ghost" size="sm" onClick={() => setEditing(p)}>
                              Edit
                            </Button>
                          )}
                          {p.status === 'SOLD' && (
                            <Button variant="ghost" size="sm" className="text-amber-700 dark:text-amber-400" onClick={() => setUndoing(p)}>
                              Undo sale
                            </Button>
                          )}
                          {inSetup && (
                            <Button variant="ghost" size="sm" className="text-red-600 dark:text-red-400" onClick={() => setRemoving(p)}>
                              Remove
                            </Button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} totalPages={players.data?.meta.totalPages ?? 1} onChange={setPage} />
          </>
        )}
      </Card>

      {editing && auction && (
        <PlayerForm
          auctionId={auctionId}
          player={editing === 'new' ? null : editing}
          defaults={{ ELITE: auction.eliteBasePrice, NORMAL: auction.normalBasePrice }}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
      <ImportModal open={importOpen} auctionId={auctionId} onClose={() => setImportOpen(false)} onImported={refresh} />
      {undoing && <UndoSaleModal auctionId={auctionId} player={undoing} onClose={() => setUndoing(null)} onDone={refresh} />}
      <ConfirmDialog
        open={!!removing}
        title="Remove player?"
        message={`#${removing?.number} ${removing?.name} will be deleted from this auction.`}
        confirmLabel="Remove"
        danger
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
        onCancel={() => setRemoving(null)}
      />
    </div>
  )
}

interface PlayerFormProps {
  auctionId: string
  player: Player | null
  defaults: Record<Category, number>
  onClose(): void
  onSaved(): void
}

function PlayerForm({ auctionId, player, defaults, onClose, onSaved }: PlayerFormProps) {
  const toast = useToast()
  const [current, setCurrent] = useState(player)
  const [form, setForm] = useState({
    name: player?.name ?? '',
    category: (player?.category ?? 'NORMAL') as Category,
    batch: (player?.batch ?? 'A') as Batch,
    grade: (player?.grade ?? '') as Grade | '',
    ownTeamId: player?.ownTeamId ?? '',
    basePrice: player?.basePrice != null ? String(player.basePrice) : '',
    mobile: player?.mobile ?? '',
    gender: (player?.gender ?? '') as Gender | '',
    skillLevel: (player?.skillLevel ?? '') as SkillLevel | '',
    city: player?.city ?? '',
    notes: player?.notes ?? '',
    status: (player?.status === 'WITHDRAWN' ? 'WITHDRAWN' : 'AVAILABLE') as 'AVAILABLE' | 'WITHDRAWN',
  })
  const teams = useQuery({ queryKey: ['owners', auctionId], queryFn: () => api.get<Owner[]>(`/auctions/${auctionId}/owners`) })
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value })
  const sold = current?.status === 'SOLD'
  const lockedStatus = current?.status === 'SOLD' || current?.status === 'UNSOLD'

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    const body = {
      name: form.name,
      mobile: form.mobile,
      gender: form.gender || null,
      skillLevel: form.skillLevel || null,
      city: form.city,
      notes: form.notes,
      ...(sold ? {} : { category: form.category, batch: form.batch, grade: form.grade || null, ownTeamId: form.ownTeamId || null, basePrice: form.basePrice ? Number(form.basePrice) : null }),
      ...(lockedStatus ? {} : { status: form.status }),
    }
    try {
      if (current) await api.patch(`/auctions/${auctionId}/players/${current.id}`, body)
      else await api.post(`/auctions/${auctionId}/players`, body)
      toast.success(current ? 'Player updated' : 'Player added')
      onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof ApiError && Array.isArray(err.details) ? (err.details as string[]).join('. ') : errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={current ? `Edit #${current.number} ${current.name}` : 'Add player'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        {current && (
          <div className="flex items-center gap-3">
            <Avatar name={current.name} src={current.photoUrl} size="lg" />
            <PhotoUpload
              label={current.photoUrl ? 'Replace photo' : 'Upload photo'}
              onUpload={async (file) => {
                setCurrent(await api.upload<Player>(`/auctions/${auctionId}/players/${current.id}/photo`, file))
                onSaved()
              }}
            />
          </div>
        )}
        {sold && <Alert tone="blue">This player is sold. Category, batch and price are locked until the sale is reversed.</Alert>}
        <Input label="Name" value={form.name} onChange={set('name')} />
        <div className="grid grid-cols-2 gap-4">
          <Select label="Category" value={form.category} onChange={set('category')} disabled={sold} options={[{ value: 'ELITE', label: 'Elite' }, { value: 'NORMAL', label: 'Normal' }]} />
          <Select label="Batch" value={form.batch} onChange={set('batch')} disabled={sold} options={[{ value: 'A', label: 'Batch A' }, { value: 'B', label: 'Batch B' }]} />
          <Select label="Bidding order" value={form.grade} onChange={set('grade')} disabled={sold} options={[{ value: '', label: 'None (random)' }, { value: 'A_PLUS', label: 'A+ (first)' }, { value: 'A', label: 'A (second)' }, { value: 'B', label: 'B (third)' }]} />
          <Select label="Owner of team" value={form.ownTeamId} onChange={set('ownTeamId')} disabled={sold || !teams.data} options={[{ value: '', label: 'Not an owner' }, ...(teams.data ?? []).map((t) => ({ value: t.id, label: t.teamName }))]} />
          <Input
            label="Base price (₹)"
            type="number"
            min={1}
            value={form.basePrice}
            onChange={set('basePrice')}
            disabled={sold}
            placeholder={`Default ${money(defaults[form.category])}`}
            hint="Leave empty for the category default"
          />
          <Input label="Mobile" type="tel" value={form.mobile} onChange={set('mobile')} />
          <Select label="Gender" value={form.gender} onChange={set('gender')} options={[{ value: '', label: '—' }, { value: 'MALE', label: 'Male' }, { value: 'FEMALE', label: 'Female' }, { value: 'OTHER', label: 'Other' }]} />
          <Select label="Skill level" value={form.skillLevel} onChange={set('skillLevel')} options={opts(SKILL_LABELS, '—')} />
          <Input label="City" value={form.city} onChange={set('city')} />
          {!lockedStatus && <Select label="Availability" value={form.status} onChange={set('status')} options={[{ value: 'AVAILABLE', label: 'Available' }, { value: 'WITHDRAWN', label: 'Withdrawn' }]} />}
        </div>
        <Textarea label="Notes / previous performance" value={form.notes} onChange={set('notes')} />
        {!current && <p className="text-xs text-slate-500">You can upload the photo after saving.</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving} disabled={form.name.trim().length < 2}>
            {current ? 'Save' : 'Add player'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

const CSV_TEMPLATE = 'name,category,batch,mobile,gender,skillLevel,city,basePrice\nDemo Player One,NORMAL,A,+91 90000 00001,MALE,INTERMEDIATE,Pune,\nDemo Player Two,ELITE,B,,FEMALE,PROFESSIONAL,Mumbai,12000\n'

function ImportModal({ open, auctionId, onClose, onImported }: { open: boolean; auctionId: string; onClose(): void; onImported(): void }) {
  const toast = useToast()
  const [csv, setCsv] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const close = () => {
    setCsv('')
    setErrors([])
    setMessage(null)
    onClose()
  }

  async function submit() {
    setBusy(true)
    setErrors([])
    setMessage(null)
    try {
      const res = await api.post<{ imported: number }>(`/auctions/${auctionId}/players/import`, { csv })
      toast.success(`${res.imported} players imported`)
      onImported()
      close()
    } catch (e) {
      setMessage(errorMessage(e))
      if (e instanceof ApiError && Array.isArray(e.details)) setErrors(e.details as string[])
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} title="Import players from CSV" onClose={close}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Required columns: <code>name</code>, <code>category</code> (ELITE/NORMAL), <code>batch</code> (A/B). Optional: mobile, gender, skillLevel, city, basePrice. If any row is wrong, nothing is imported.
        </p>
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex cursor-pointer items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800">
            Choose file
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={async (e) => setCsv((await e.target.files?.[0]?.text()) ?? '')} />
          </label>
          <Button variant="ghost" size="sm" onClick={() => setCsv(CSV_TEMPLATE)}>
            Insert example
          </Button>
        </div>
        <Textarea label="CSV content" value={csv} onChange={(e) => setCsv(e.target.value)} rows={8} className="font-mono text-xs" />
        {message && (
          <Alert>
            <p>{message}</p>
            {errors.length > 0 && (
              <ul className="mt-2 max-h-40 list-inside list-disc overflow-y-auto text-xs">
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            )}
          </Alert>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button loading={busy} disabled={!csv.trim()} onClick={submit}>
            Import
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/** Reverses a sale: the team is refunded in the purse ledger and the player goes back into the auction. */
function UndoSaleModal({ auctionId, player, onClose, onDone }: { auctionId: string; player: Player; onClose(): void; onDone(): void }) {
  const toast = useToast()
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const undo = useMutation({
    mutationFn: () => api.post(`/auctions/${auctionId}/players/${player.id}/undo-sale`, { reason }),
    onSuccess: () => {
      toast.success(`Sale of ${player.name} undone`)
      void qc.invalidateQueries({ queryKey: ['live', auctionId] })
      onDone()
      onClose()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  return (
    <Modal
      open
      title="Undo sale?"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep sale
          </Button>
          <Button variant="danger" disabled={reason.trim().length < 3} loading={undo.isPending} onClick={() => undo.mutate()}>
            Undo sale
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm">
          <strong>
            #{player.number} {player.name}
          </strong>{' '}
          was sold to <strong>{player.soldTo?.teamName}</strong> for <strong>{money(player.soldPrice)}</strong>. The team gets the money back and the player
          returns to the auction.
        </p>
        <Textarea label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} hint="Recorded in the ledger and the activity log." />
      </div>
    </Modal>
  )
}
