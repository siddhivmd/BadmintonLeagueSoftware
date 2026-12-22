import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { AuctionTable } from '../components/AuctionTable'
import { Stat } from '../components/bits'
import { teamColor } from '../components/TeamMark'
import { OrgLogo } from '../components/Logo'
import { PhotoUpload } from '../components/PhotoUpload'
import { SquadCard } from '../components/Squads'
import { StageBadge } from '../components/StageBadge'
import { useToast } from '../components/toast'
import { Avatar, Button, Card, Checkbox, ConfirmDialog, ErrorState, Input, LoadingState, Modal, PageHeader, Select, cn } from '../components/ui'
import { describe } from '../lib/audit'
import { api, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { CATEGORY_LABELS, dateTime, money, TSHIRT_SIZES } from '../lib/format'
import { useLive, useSquads } from '../lib/live'
import type { Auction, AuditLog, Check, Owner, Readiness, TshirtSize } from '../lib/types'
import { useAuction } from '../lib/useAuction'

export function AuctionOverviewPage() {
  const { isStaff } = useAuth()
  const { auction, isLoading, error, refetch } = useAuction()
  if (isLoading) return <LoadingState />
  if (error || !auction) return <ErrorState message={errorMessage(error)} onRetry={() => refetch()} />

  return (
    <div className="space-y-6">
      <PageHeader
        title={auction.name}
        description={[auction.venue, auction.scheduledAt && dateTime(auction.scheduledAt)].filter(Boolean).join(' · ') || 'No date set'}
        actions={
          <>
            <span className="self-center">
              <StageBadge stage={auction.stage} />
            </span>
            {isStaff && (
              <Link to={`/auctions/${auction.id}/live`} className={cn(linkButton, 'bg-brand-600 text-white hover:bg-brand-700')}>
                Open live cockpit
              </Link>
            )}
          </>
        }
      />
      {isStaff ? (
        <>
          {auction.stage === 'SETUP' ? <StaffOverview auctionId={auction.id} scheduledAt={auction.scheduledAt} /> : <AuctionDashboard auction={auction} />}
          <DisplayLinkCard auctionId={auction.id} />
        </>
      ) : (
        <OwnerDashboard auction={auction} />
      )}
    </div>
  )
}

/** Header button styled as a link. */
const linkButton = 'inline-flex min-h-10 items-center gap-2 rounded-[10px] px-4 text-sm font-semibold'

function RecentActivity({ auctionId, version }: { auctionId: string; version?: number }) {
  const q = useQuery({ queryKey: ['activity-recent', auctionId, version], queryFn: () => api.page<AuditLog>(`/auctions/${auctionId}/audit-logs?pageSize=6`) })
  return (
    <Card className="p-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-bold">Recent activity</h2>
        <Link to={`/auctions/${auctionId}/activity`} className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">
          Auction history →
        </Link>
      </div>
      {!q.data ? (
        <p className="text-[13px] text-slate-500">{q.error ? 'Could not load.' : 'Loading…'}</p>
      ) : q.data.data.length === 0 ? (
        <p className="text-[13px] text-slate-500">Nothing yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100 text-[13px] dark:divide-slate-800">
          {q.data.data.map((l) => (
            <li key={l.id} className="flex gap-3 py-2">
              <time className="w-14 shrink-0 text-slate-500" dateTime={l.createdAt} title={dateTime(l.createdAt)}>
                {new Date(l.createdAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
              </time>
              <span className="min-w-0 truncate">{describe(l)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function EventsTable() {
  const q = useQuery({ queryKey: ['auctions'], queryFn: () => api.get<Auction[]>('/auctions') })
  if (!q.data?.length) return null
  return (
    <Card className="overflow-x-auto">
      <div className="flex items-center justify-between p-4">
        <h2 className="text-sm font-bold">Auction events</h2>
        <Link to="/auctions" className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">
          All tournaments →
        </Link>
      </div>
      <AuctionTable auctions={q.data.slice(0, 5)} />
    </Card>
  )
}

function StaffOverview({ auctionId, scheduledAt }: { auctionId: string; scheduledAt: string | null }) {
  const [now] = useState(() => Date.now())
  const days = scheduledAt ? Math.max(0, Math.ceil((new Date(scheduledAt).getTime() - now) / 86_400_000)) : null
  const { isAdmin } = useAuth()
  const r = useQuery({ queryKey: ['readiness', auctionId], queryFn: () => api.get<Readiness>(`/auctions/${auctionId}/readiness`) })
  if (r.isLoading) return <LoadingState />
  if (r.error || !r.data) return <ErrorState message={errorMessage(r.error)} onRetry={() => r.refetch()} />
  const { counts, checks, ready } = r.data
  const problems = checks.filter((c) => c.level !== 'ok')
  const passed = checks.filter((c) => c.level === 'ok')

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Players registered" value={counts.players} sub={`${counts.elite} Elite · ${counts.normal} Normal · ${counts.playersWithoutPhoto} without photo`} />
        <Stat label="Teams" value={counts.owners} sub={`Batch A ${counts.batchA} · Batch B ${counts.batchB}`} />
        <Stat label="Total purse" value={money(counts.totalPurse)} sub="across all teams" />
        <Stat label="Days to auction" value={days ?? '—'} sub={scheduledAt ? dateTime(scheduledAt) : 'No date set'} />
      </div>

      <div className="grid items-start gap-3.5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <Card className="p-6">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-semibold">Ready to start?</h2>
          <span className={cn('text-sm font-medium', ready ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400')}>
            {ready ? 'All required checks pass' : `${problems.filter((c) => c.level === 'error').length} problem(s) block the start`}
          </span>
        </div>
        <p className="mt-1 text-sm text-slate-500">
          Counts are compared with the targets in Rules & settings. Nothing is corrected automatically.
          {isAdmin && (
            <>
              {' '}
              <Link to={`/auctions/${auctionId}/settings`} className="font-medium text-brand-700 hover:underline dark:text-brand-400">
                Change targets
              </Link>
            </>
          )}
        </p>
        <ul className="mt-4 space-y-2">
          {[...problems, ...passed].map((c) => (
            <CheckRow key={c.key} check={c} />
          ))}
        </ul>
      </Card>
      {isAdmin && <RecentActivity auctionId={auctionId} />}
      </div>
      <EventsTable />
    </>
  )
}

function CheckRow({ check }: { check: Check }) {
  const styles = {
    error: ['✕', 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'],
    warning: ['!', 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'],
    ok: ['✓', 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300'],
  }[check.level]
  return (
    <li className="flex items-start gap-3 text-sm">
      <span className={cn('mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-bold', styles[1])} aria-label={check.level}>
        {styles[0]}
      </span>
      <span className={check.level === 'ok' ? 'text-slate-500' : ''}>{check.message}</span>
    </li>
  )
}

function LiveLink({ auction }: { auction: Auction }) {
  if (auction.stage === 'SETUP' || auction.stage === 'COMPLETED') return null
  return (
    <Link
      to={`/auctions/${auction.id}/live`}
      className="inline-flex items-center gap-2 rounded-[10px] bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
    >
      <span className="size-2 animate-pulse rounded-full bg-white" aria-hidden="true" /> Go to live auction
    </Link>
  )
}

/** Staff view once the auction is running or done: progress, money and every team at a glance. */
function AuctionDashboard({ auction }: { auction: Auction }) {
  const { isAdmin } = useAuth()
  const { snapshot: s } = useLive(auction.id)
  const squads = useSquads(auction.id)
  if (!s || squads.isLoading) return <LoadingState />
  if (squads.error || !squads.data) return <ErrorState message={errorMessage(squads.error)} onRetry={() => squads.refetch()} />
  const { summary, teams, rules } = squads.data
  const pct = s.counts.total ? Math.round((s.counts.sold / s.counts.total) * 100) : 0

  return (
    <>
      <Card className="p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm text-slate-500">
              {s.lot ? (
                <>
                  On the block: <strong className="text-slate-900 dark:text-white">{s.lot.player.name}</strong>
                  {s.lot.currentBid !== null && ` · ${money(s.lot.currentBid)} by ${s.lot.leaderTeamName}`}
                </>
              ) : s.stage === 'COMPLETED' ? (
                'The auction is complete.'
              ) : (
                `Waiting for the next player · ${s.poolRemaining} left in this round`
              )}
            </p>
            <p className="mt-1 text-2xl font-semibold">
              {s.counts.sold} of {s.counts.total} players sold
            </p>
          </div>
        </div>
        <div className="mt-4 h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Players sold">
          <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-2 text-xs text-slate-500">
          {s.counts.unsold} unsold · {s.counts.available} still to come{s.counts.withdrawn > 0 && ` · ${s.counts.withdrawn} withdrawn`}
        </p>
      </Card>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Total spent" value={money(summary.spent)} sub={`of ${money(teams.reduce((n, t) => n + t.purse, 0))} in purses`} />
        <Stat label="Average Elite" value={money(summary.avgElite)} />
        <Stat label="Average Normal" value={money(summary.avgNormal)} />
        <Stat label="Squads complete" value={`${teams.filter((t) => t.needs.places === 0).length} / ${teams.length}`} sub={`${rules.maxPlayersPerOwner} players each`} />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="overflow-x-auto xl:col-span-2">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500 dark:bg-slate-800/50">
              <tr className="border-b border-slate-200 dark:border-slate-800">
                <th className="px-4 py-3">Team</th>
                <th className="px-4 py-3 text-right">Left</th>
                <th className="px-4 py-3 text-right">Spent</th>
                <th className="px-4 py-3 text-right">Players</th>
                <th className="px-4 py-3">Still needs</th>
              </tr>
            </thead>
            <tbody>
              {teams.map((t) => (
                <tr key={t.ownerId} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <OrgLogo src={t.logoUrl} name={t.teamName} size="sm" color={teamColor(teams, t.ownerId)} />
                      <span className="truncate font-medium">{t.teamName}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{money(t.balance)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{money(t.spent)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {t.counts.players}/{rules.maxPlayersPerOwner}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {t.needs.places === 0
                      ? 'Complete'
                      : [`${t.needs.places} place${t.needs.places === 1 ? '' : 's'}`, t.needs.batchA > 0 && `${t.needs.batchA} Batch A`].filter(Boolean).join(' · ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="border-t border-slate-100 px-4 py-3 text-right dark:border-slate-800">
            <Link to={`/auctions/${auction.id}/squads`} className="text-sm font-medium text-brand-700 hover:underline dark:text-brand-400">
              See every squad →
            </Link>
          </div>
        </Card>

        <Card className="p-4">
          <h2 className="mb-3 font-semibold">Top buys</h2>
          {summary.topBuys.length === 0 ? (
            <p className="text-sm text-slate-500">No players sold yet.</p>
          ) : (
            <ol className="space-y-3">
              {summary.topBuys.map((b) => (
                <li key={b.playerId} className="flex items-center gap-3">
                  <Avatar name={b.name} src={b.photoUrl} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{b.name}</p>
                    <p className="truncate text-xs text-slate-500">
                      {CATEGORY_LABELS[b.category]} · {b.teamName}
                    </p>
                  </div>
                  <span className="text-sm font-semibold tabular-nums">{money(b.price)}</span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>

      {isAdmin && <RecentActivity auctionId={auction.id} version={s.version} />}
    </>
  )
}

/** The secret link for the venue projector. Admins create, change or remove it. */
function DisplayLinkCard({ auctionId }: { auctionId: string }) {
  const { isAdmin } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const [confirm, setConfirm] = useState<null | 'rotate' | 'remove'>(null)
  const link = useQuery({ queryKey: ['display-link', auctionId], queryFn: () => api.get<{ url: string | null }>(`/auctions/${auctionId}/display-link`) })
  const change = useMutation({
    mutationFn: (kind: 'rotate' | 'remove') =>
      kind === 'remove' ? api.del<{ url: string | null }>(`/auctions/${auctionId}/display-link`) : api.post<{ url: string | null }>(`/auctions/${auctionId}/display-link`),
    onSuccess: (data, kind) => {
      qc.setQueryData(['display-link', auctionId], data)
      toast.success(kind === 'remove' ? 'Screen link turned off' : 'New screen link ready')
      setConfirm(null)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const url = link.data?.url ?? null

  return (
    <Card className="p-6">
      <h2 className="font-semibold">Big screen</h2>
      <p className="mt-1 text-sm text-slate-500">
        Open this link on the projector or TV. It needs no login, so share it only with the people running the screen.
      </p>
      {link.isLoading ? (
        <LoadingState />
      ) : url ? (
        <div className="mt-4 space-y-3">
          <div className="flex gap-2">
            <input
              readOnly
              value={url}
              aria-label="Big screen link"
              onFocus={(e) => e.target.select()}
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <Button variant="secondary" onClick={() => navigator.clipboard.writeText(url).then(() => toast.success('Link copied'), () => toast.error('Copy failed'))}>
              Copy
            </Button>
            <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center rounded-lg border border-slate-200 px-3 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
              Open
            </a>
          </div>
          {isAdmin && (
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setConfirm('rotate')}>
                Make a new link
              </Button>
              <Button variant="ghost" size="sm" className="text-red-600 dark:text-red-400" onClick={() => setConfirm('remove')}>
                Turn off
              </Button>
            </div>
          )}
        </div>
      ) : isAdmin ? (
        <Button className="mt-4" loading={change.isPending} onClick={() => change.mutate('rotate')}>
          Create screen link
        </Button>
      ) : (
        <p className="mt-4 text-sm text-slate-500">No screen link yet. An admin can create one.</p>
      )}
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'remove' ? 'Turn off the screen link?' : 'Make a new screen link?'}
        message="Screens using the current link stop updating straight away."
        confirmLabel={confirm === 'remove' ? 'Turn off' : 'Make new link'}
        danger={confirm === 'remove'}
        loading={change.isPending}
        onConfirm={() => confirm && change.mutate(confirm)}
        onCancel={() => setConfirm(null)}
      />
    </Card>
  )
}

/** Owner home: my purse, what I still need, my squad and my profile. */
function OwnerDashboard({ auction }: { auction: Auction }) {
  const { user } = useAuth()
  const owners = useQuery({ queryKey: ['owners', auction.id], queryFn: () => api.get<Owner[]>(`/auctions/${auction.id}/owners`) })
  const { snapshot: s } = useLive(auction.id)
  const squads = useSquads(auction.id)
  if (owners.isLoading || squads.isLoading) return <LoadingState />
  if (owners.error) return <ErrorState message={errorMessage(owners.error)} onRetry={() => owners.refetch()} />
  const me = owners.data?.find((o) => o.userId === user?.id)
  if (!me) return null
  const team = squads.data?.teams.find((t) => t.ownerId === me.id)
  const live = s?.teams.find((t) => t.ownerId === me.id)
  const rules = squads.data?.rules
  const started = auction.stage !== 'SETUP'

  return (
    <div className="space-y-6">
      <Card className="p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <OrgLogo src={me.logoUrl} name={me.teamName} size="lg" color={teamColor(squads.data?.teams ?? [], me.id)} />
          <div className="flex-1">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">My team</p>
            <h2 className="text-xl font-semibold">{me.teamName}</h2>
          </div>
          <LiveLink auction={auction} />
        </div>
        {s?.lot && (
          <p className="mt-4 rounded-lg bg-brand-50 px-4 py-2 text-sm text-brand-900 dark:bg-brand-900/30 dark:text-brand-200">
            Now: <strong>{s.lot.player.name}</strong> · {s.lot.currentBid === null ? `opens at ${money(s.lot.nextBid)}` : `${money(s.lot.currentBid)} by ${s.lot.leaderTeamName}`}
          </p>
        )}
      </Card>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label={started ? 'Purse left' : 'Starting purse'} value={money(started ? (live?.balance ?? me.balance) : me.purse)} sub={started ? `of ${money(me.purse)}` : undefined} />
        <Stat label="Spent" value={money(team?.spent ?? 0)} />
        <Stat label="Max bid now" value={started && live ? money(live.maxBid) : '—'} sub="keeps money for the places left" />
        <Stat
          label="Squad"
          value={`${team?.counts.players ?? 0} / ${rules?.maxPlayersPerOwner ?? '—'}`}
          sub={team ? (team.needs.batchA > 0 ? `${team.needs.batchA} more Batch A needed` : squads.data?.rules.batchAPerOwner ? 'Batch A done' : undefined) : undefined}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">{team && rules ? <SquadCard team={team} rules={rules} /> : null}</div>
        <ProfileCard owner={me} auctionId={auction.id} />
      </div>
    </div>
  )
}

function ProfileCard({ owner, auctionId }: { owner: Owner; auctionId: string }) {
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const refresh = () => qc.invalidateQueries({ queryKey: ['owners', auctionId] })
  return (
    <Card className="p-6">
      <div className="flex items-center gap-4">
        <Avatar name={owner.user.name} src={owner.photoUrl} size="lg" />
        <div className="min-w-0">
          <p className="truncate font-semibold">{owner.user.name}</p>
          <p className="truncate text-sm text-slate-500">{owner.user.email}</p>
        </div>
      </div>
      <dl className="mt-4 space-y-2 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-slate-500">Mobile</dt>
          <dd>{owner.mobile ?? '—'}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-slate-500">T-shirt</dt>
          <dd>{owner.tshirtSize ? `${owner.tshirtSize} × ${owner.tshirtQty}` : 'Not set'}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-slate-500">WhatsApp updates</dt>
          <dd>{owner.whatsappOptIn ? 'On' : 'Off'}</dd>
        </div>
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
          Edit details
        </Button>
        <PhotoUpload label="Change photo" onUpload={(f) => api.upload(`/auctions/${auctionId}/owners/me/photo`, f).then(refresh)} />
      </div>
      <p className="mt-3 text-xs text-slate-500">Team name and purse are set by the organiser.</p>
      {editing && <ProfileForm owner={owner} auctionId={auctionId} onClose={() => setEditing(false)} onSaved={refresh} />}
    </Card>
  )
}

function ProfileForm({ owner, auctionId, onClose, onSaved }: { owner: Owner; auctionId: string; onClose(): void; onSaved(): void }) {
  const toast = useToast()
  const [mobile, setMobile] = useState(owner.mobile ?? '')
  const [size, setSize] = useState<TshirtSize | ''>(owner.tshirtSize ?? '')
  const [qty, setQty] = useState(String(owner.tshirtQty ?? 1))
  const [whatsapp, setWhatsapp] = useState(owner.whatsappOptIn ?? false)
  const save = useMutation({
    mutationFn: () => api.patch(`/auctions/${auctionId}/owners/me`, { mobile, tshirtSize: size || null, tshirtQty: Number(qty), whatsappOptIn: whatsapp }),
    onSuccess: () => {
      toast.success('Details saved')
      onSaved()
      onClose()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate()
  }
  return (
    <Modal
      open
      title="My details"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="profile-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="profile-form" onSubmit={submit} className="space-y-4">
        <Input label="Mobile" type="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} autoComplete="tel" />
        <div className="grid grid-cols-2 gap-4">
          <Select
            label="T-shirt size"
            value={size}
            onChange={(e) => setSize(e.target.value as TshirtSize | '')}
            options={[{ value: '', label: 'Not set' }, ...TSHIRT_SIZES.map((t) => ({ value: t, label: t }))]}
          />
          <Input label="Quantity" type="number" min={0} max={20} value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        <Checkbox
          label="Send me WhatsApp updates"
          hint="Players you buy and payments received, to the mobile above. Turn off any time."
          checked={whatsapp}
          onChange={setWhatsapp}
        />
      </form>
    </Modal>
  )
}
