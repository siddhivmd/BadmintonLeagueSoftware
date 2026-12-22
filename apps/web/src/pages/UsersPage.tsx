import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { CopyLink } from '../components/CopyLink'
import { Alert, Avatar, Badge, Button, Card, EmptyState, ErrorState, Input, LoadingState, Modal, PageHeader, Pagination, Select } from '../components/ui'
import { useToast } from '../components/toast'
import { api, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { dateTime, ROLE_LABELS } from '../lib/format'
import type { StaffUser } from '../lib/types'

export function UsersPage() {
  const { user: me } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState(false)
  const [link, setLink] = useState<{ name: string; url: string } | null>(null)

  const users = useQuery({
    queryKey: ['users', page, search],
    queryFn: () => api.page<StaffUser>(`/users?page=${page}&pageSize=25${search ? `&search=${encodeURIComponent(search)}` : ''}`),
    placeholderData: keepPreviousData,
  })
  const toggleActive = useMutation({
    mutationFn: (u: StaffUser) => api.patch(`/users/${u.id}`, { isActive: !u.isActive }),
    onSuccess: () => {
      toast.success('Account updated')
      void qc.invalidateQueries({ queryKey: ['users'] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const setupLink = useMutation({
    mutationFn: (u: StaffUser) => api.post<{ setupUrl: string }>(`/users/${u.id}/setup-link`),
    onSuccess: (r, u) => setLink({ name: u.name, url: r.setupUrl }),
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <div>
      <PageHeader title="Users & roles" description="Admins, auctioneers and owners. Owners are added from an auction's Owners page." actions={<Button onClick={() => setAdding(true)}>Add staff</Button>} />
      <div className="grid items-start gap-3.5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <Card>
        <div className="border-b border-slate-200 p-4 dark:border-slate-800">
          <input
            type="search"
            placeholder="Search name or email"
            aria-label="Search accounts"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm sm:max-w-xs dark:border-slate-700 dark:bg-slate-900"
          />
        </div>
        {users.isLoading ? (
          <LoadingState />
        ) : users.error ? (
          <ErrorState message={errorMessage(users.error)} onRetry={() => users.refetch()} />
        ) : !users.data?.data.length ? (
          <EmptyState title="No accounts found" />
        ) : (
          <>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {users.data.data.map((u) => (
                <li key={u.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar name={u.name} />
                    <div className="min-w-0">
                      <p className="truncate font-medium">{u.name}</p>
                      <p className="truncate text-sm text-slate-500">
                        {u.email} · {u.lastLoginAt ? `last sign-in ${dateTime(u.lastLoginAt)}` : 'never signed in'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={u.role === 'ADMIN' ? 'green' : u.role === 'AUCTIONEER' ? 'blue' : 'neutral'}>{ROLE_LABELS[u.role]}</Badge>
                    {!u.isActive && <Badge tone="red">Deactivated</Badge>}
                    <Button variant="ghost" size="sm" onClick={() => setupLink.mutate(u)}>
                      Login link
                    </Button>
                    {u.id !== me?.id && (
                      <Button variant="ghost" size="sm" onClick={() => toggleActive.mutate(u)}>
                        {u.isActive ? 'Deactivate' : 'Activate'}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <Pagination page={page} totalPages={users.data.meta.totalPages} onChange={setPage} />
          </>
        )}
      </Card>
      <Permissions />
      </div>
      <AddStaffModal
        open={adding}
        onClose={() => setAdding(false)}
        onCreated={(name, url) => {
          setAdding(false)
          setLink({ name, url })
          void qc.invalidateQueries({ queryKey: ['users'] })
        }}
      />
      <Modal open={!!link} title={`Login link for ${link?.name ?? ''}`} onClose={() => setLink(null)} footer={<Button onClick={() => setLink(null)}>Done</Button>}>
        {link && <CopyLink url={link.url} />}
      </Modal>
    </div>
  )
}

function AddStaffModal({ open, onClose, onCreated }: { open: boolean; onClose(): void; onCreated(name: string, url: string): void }) {
  const [form, setForm] = useState({ name: '', email: '', role: 'AUCTIONEER' })
  const create = useMutation({
    mutationFn: () => api.post<{ setupUrl: string }>('/users', form),
    onSuccess: (r) => {
      onCreated(form.name, r.setupUrl)
      setForm({ name: '', email: '', role: 'AUCTIONEER' })
    },
  })
  function submit(e: FormEvent) {
    e.preventDefault()
    create.mutate()
  }
  return (
    <Modal open={open} title="Add staff account" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {create.error && <Alert>{errorMessage(create.error)}</Alert>}
        <Input label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <Input label="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <Select label="Role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} options={[{ value: 'AUCTIONEER', label: 'Auctioneer: runs the live auction' }, { value: 'ADMIN', label: 'Admin: full control' }]} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={create.isPending} disabled={form.name.trim().length < 2 || !form.email}>
            Create account
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** What the server allows each role to do. */
const PERMISSIONS: [string, string, string, string][] = [
  ['Set rules and budgets', '✓', '—', '—'],
  ['Add, import and edit players', '✓', '—', '—'],
  ['Open, pause and close bidding', '✓', '✓', '—'],
  ['Enter a floor bid for a team', '✓', '✓', '—'],
  ['Mark sold / unsold', '✓', '✓', '—'],
  ['Undo a sale (reason required)', '✓', '✓', '—'],
  ['Bid', '—', '—', 'Own team'],
  ["See other teams' purses", '✓', '✓', '✓'],
  ['Auction history', '✓', '—', '—'],
]

function Permissions() {
  return (
    <Card className="overflow-x-auto">
      <h2 className="p-4 text-sm font-bold">Permissions</h2>
      <table className="w-full text-[13px]">
        <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/50">
          <tr>
            <th className="px-4 py-2.5 text-left font-semibold">Action</th>
            {['Admin', 'Auctioneer', 'Owner'].map((r) => (
              <th key={r} className="px-2 py-2.5 font-semibold">
                {r}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {PERMISSIONS.map(([action, ...who]) => (
            <tr key={action}>
              <th scope="row" className="px-4 py-2.5 text-left font-semibold">
                {action}
              </th>
              {who.map((w, i) => (
                <td key={i} className="px-2 py-2.5 text-center">
                  {w}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}
