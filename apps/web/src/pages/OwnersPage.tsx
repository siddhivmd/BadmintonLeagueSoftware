import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { CopyLink } from '../components/CopyLink'
import { OrgLogo } from '../components/Logo'
import { PhotoUpload } from '../components/PhotoUpload'
import { Alert, Avatar, Badge, Button, Card, Checkbox, ConfirmDialog, EmptyState, ErrorState, Input, LoadingState, Modal, PageHeader, Select, Textarea } from '../components/ui'
import { useToast } from '../components/toast'
import { api, ApiError, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { dateTime, money, TSHIRT_SIZES } from '../lib/format'
import type { Owner, TshirtSize } from '../lib/types'
import { useAuction } from '../lib/useAuction'

export function OwnersPage() {
  const { isAdmin, isStaff, user } = useAuth()
  const { auctionId, auction } = useAuction()
  const qc = useQueryClient()
  const toast = useToast()
  const [editing, setEditing] = useState<Owner | 'new' | null>(null)
  const [removing, setRemoving] = useState<Owner | null>(null)
  const [link, setLink] = useState<{ name: string; url: string } | null>(null)
  const inSetup = auction?.stage === 'SETUP'

  const owners = useQuery({ queryKey: ['owners', auctionId], queryFn: () => api.get<Owner[]>(`/auctions/${auctionId}/owners`) })
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['owners', auctionId] })
    void qc.invalidateQueries({ queryKey: ['readiness', auctionId] })
  }

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/auctions/${auctionId}/owners/${id}`),
    onSuccess: () => {
      toast.success('Owner removed')
      setRemoving(null)
      refresh()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const setupLink = useMutation({
    mutationFn: (o: Owner) => api.post<{ setupUrl: string }>(`/auctions/${auctionId}/owners/${o.id}/setup-link`),
    onSuccess: (res, o) => setLink({ name: o.user.name, url: res.setupUrl }),
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <div>
      <PageHeader
        title="Owners"
        description={auction ? `${owners.data?.length ?? 0} of ${auction.expectedOwners} owners added. Each owner gets their own login.${inSetup ? "" : " Owners can't be added or removed after the auction has started."}` : undefined}
        actions={isStaff && inSetup && <Button onClick={() => setEditing('new')}>Add owner</Button>}
      />
      {owners.isLoading ? (
        <LoadingState />
      ) : owners.error ? (
        <ErrorState message={errorMessage(owners.error)} onRetry={() => owners.refetch()} />
      ) : !owners.data?.length ? (
        <Card>
          <EmptyState title="No owners yet" description="Add the team owners who will bid in this auction." action={isStaff && inSetup && <Button onClick={() => setEditing('new')}>Add owner</Button>} />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {owners.data.map((o) => {
            const full = o.mobile !== undefined
            return (
              <Card key={o.id} className="flex flex-col p-5">
                <div className="flex items-center gap-3">
                  <OrgLogo src={o.logoUrl} name={o.teamName} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{o.teamName}</p>
                    <p className="truncate text-sm text-slate-500">{o.user.name}</p>
                  </div>
                  <Avatar name={o.user.name} src={o.photoUrl} />
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Purse</dt>
                    <dd className="font-semibold tabular-nums">{money(o.purse)}</dd>
                  </div>
                  {full && (
                    <>
                      <div>
                        <dt className="text-xs text-slate-500">T-shirt</dt>
                        <dd className="font-medium">{o.tshirtSize ? `${o.tshirtSize} × ${o.tshirtQty}` : <span className="text-amber-600">Not set</span>}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500">Mobile</dt>
                        <dd>{o.mobile ?? '—'}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-slate-500">Email</dt>
                        <dd className="truncate">{o.user.email}</dd>
                      </div>
                    </>
                  )}
                </dl>
                {isStaff && (
                  <>
                    <div className="mt-3">
                      {o.user.lastLoginAt ? <Badge tone="green">Last sign-in {dateTime(o.user.lastLoginAt)}</Badge> : <Badge tone="amber">Has not signed in yet</Badge>}
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                      <Button variant="secondary" size="sm" onClick={() => setEditing(o)}>
                        Edit
                      </Button>
                      <PhotoUpload
                        label="Photo"
                        onUpload={async (file) => {
                          await api.upload(`/auctions/${auctionId}/owners/${o.id}/photo`, file)
                          refresh()
                        }}
                      />
                      <Button variant="ghost" size="sm" loading={setupLink.isPending && setupLink.variables?.id === o.id} onClick={() => setupLink.mutate(o)}>
                        Login link
                      </Button>
                      {isAdmin && inSetup && (
                        <Button variant="ghost" size="sm" className="text-red-600 dark:text-red-400" onClick={() => setRemoving(o)}>
                          Remove
                        </Button>
                      )}
                    </div>
                  </>
                )}
                {!isStaff && o.userId === user?.id && <Badge tone="green">You</Badge>}
              </Card>
            )
          })}
        </div>
      )}

      {editing && auction && (
        <OwnerForm
          auctionId={auctionId}
          owner={editing === 'new' ? null : editing}
          takenEmails={(owners.data ?? []).map((o) => o.user.email ?? '')}
          defaultPurse={auction.defaultPurse}
          purseLocked={!inSetup}
          onClose={() => setEditing(null)}
          onSaved={(setupUrl, name) => {
            refresh()
            setEditing(null)
            if (setupUrl) setLink({ name, url: setupUrl })
          }}
        />
      )}

      <Modal open={!!link} title={`Login link for ${link?.name ?? ''}`} onClose={() => setLink(null)} footer={<Button onClick={() => setLink(null)}>Done</Button>}>
        {link && <CopyLink url={link.url} />}
      </Modal>

      <ConfirmDialog
        open={!!removing}
        title="Remove owner?"
        message={`${removing?.teamName} (${removing?.user.name}) will be removed from this auction.`}
        confirmLabel="Remove"
        danger
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
        onCancel={() => setRemoving(null)}
      />
    </div>
  )
}

interface OwnerAccount {
  id: string
  name: string
  email: string
  auctions: number
  latest: { teamName: string; mobile: string | null; tshirtSize: TshirtSize | null; tshirtQty: number } | null
}

interface OwnerFormProps {
  auctionId: string
  owner: Owner | null
  /** Logins already in this auction, left out of the existing-owner list. */
  takenEmails: string[]
  defaultPurse: number
  purseLocked: boolean
  onClose(): void
  onSaved(setupUrl: string | null, name: string): void
}

function OwnerForm({ auctionId, owner, takenEmails, defaultPurse, purseLocked, onClose, onSaved }: OwnerFormProps) {
  const toast = useToast()
  const [form, setForm] = useState({
    name: owner?.user.name ?? '',
    email: owner?.user.email ?? '',
    teamName: owner?.teamName ?? '',
    mobile: owner?.mobile ?? '',
    purse: String(owner?.purse ?? defaultPurse),
    tshirtSize: (owner?.tshirtSize ?? '') as TshirtSize | '',
    tshirtQty: String(owner?.tshirtQty ?? 1),
    notes: owner?.notes ?? '',
    whatsappOptIn: owner?.whatsappOptIn ?? false,
  })
  const [error, setError] = useState<string | null>(null)
  // Owners who already have a login (from another auction) can be added without a new account.
  const accounts = useQuery({ queryKey: ['owner-accounts'], queryFn: () => api.get<OwnerAccount[]>('/users/owner-accounts'), enabled: !owner })
  const available = (accounts.data ?? []).filter((a) => !takenEmails.includes(a.email))
  const [existingId, setExistingId] = useState('')
  const pickExisting = (id: string) => {
    setExistingId(id)
    const a = available.find((x) => x.id === id)
    if (!a) return setForm({ ...form, name: '', email: '' })
    setForm({
      ...form,
      name: a.name,
      email: a.email,
      teamName: form.teamName || a.latest?.teamName || '',
      mobile: form.mobile || a.latest?.mobile || '',
      tshirtSize: form.tshirtSize || a.latest?.tshirtSize || '',
      tshirtQty: a.latest ? String(a.latest.tshirtQty) : form.tshirtQty,
    })
  }
  const [saving, setSaving] = useState(false)
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value })

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    const body = {
      name: form.name,
      teamName: form.teamName,
      mobile: form.mobile,
      tshirtSize: form.tshirtSize || null,
      tshirtQty: Number(form.tshirtQty),
      notes: form.notes,
      whatsappOptIn: form.whatsappOptIn,
      ...(purseLocked ? {} : { purse: Number(form.purse) }),
    }
    try {
      if (owner) {
        await api.patch(`/auctions/${auctionId}/owners/${owner.id}`, body)
        toast.success('Owner updated')
        onSaved(null, form.name)
      } else {
        const res = await api.post<{ setupUrl: string | null }>(`/auctions/${auctionId}/owners`, { ...body, email: form.email })
        toast.success('Owner added')
        onSaved(res.setupUrl, form.name)
      }
    } catch (err) {
      setError(err instanceof ApiError && Array.isArray(err.details) ? (err.details as string[]).join('. ') : errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={owner ? 'Edit owner' : 'Add owner'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        {!owner && available.length > 0 && (
          <Select
            label="Add someone who already has an owner login"
            value={existingId}
            onChange={(e) => pickExisting(e.target.value)}
            options={[{ value: '', label: 'No — a new person (they get a login link)' }, ...available.map((a) => ({ value: a.id, label: `${a.name} · ${a.email}${a.latest ? ` · last team: ${a.latest.teamName}` : ''}` }))]}
          />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Owner name" value={form.name} onChange={set('name')} disabled={!!existingId} />
          <Input label="Team name" value={form.teamName} onChange={set('teamName')} />
          <Input label="Email (login)" type="email" value={form.email} onChange={set('email')} disabled={!!owner || !!existingId} />
          <Input label="Mobile" type="tel" value={form.mobile} onChange={set('mobile')} placeholder="+91 90000 00000" />
          <Input label="Starting purse (₹)" type="number" min={1} value={form.purse} onChange={set('purse')} disabled={purseLocked} hint={purseLocked ? 'Locked after the auction starts' : undefined} />
          <div className="grid grid-cols-2 gap-2">
            <Select label="T-shirt" value={form.tshirtSize} onChange={set('tshirtSize')} options={[{ value: '', label: '—' }, ...TSHIRT_SIZES.map((s) => ({ value: s, label: s }))]} />
            <Input label="Qty" type="number" min={0} max={20} value={form.tshirtQty} onChange={set('tshirtQty')} />
          </div>
        </div>
        <Checkbox
          label="Owner agreed to WhatsApp updates"
          hint="Tick only if the owner said yes. Owners can also change this themselves."
          checked={form.whatsappOptIn}
          onChange={(v) => setForm({ ...form, whatsappOptIn: v })}
        />
        <Textarea label="Staff notes (optional)" hint="Not shown to owners." value={form.notes} onChange={set('notes')} />
        {!owner && (
          <p className="text-xs text-slate-500">
            {existingId ? 'They sign in with their existing login and will see this auction too.' : "You'll get a one-time link for the owner to set their password."}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving} disabled={form.name.trim().length < 2 || form.teamName.trim().length < 2 || (!owner && !form.email)}>
            {owner ? 'Save' : 'Add owner'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
