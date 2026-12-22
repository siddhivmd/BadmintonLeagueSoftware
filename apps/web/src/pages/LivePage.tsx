import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { SoldSplash } from '../components/SoldMoment'
import { StageBadge } from '../components/StageBadge'
import { Alert, Avatar, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Input, LoadingState, Modal, PageHeader, Select, Spinner, cn } from '../components/ui'
import { TeamDot, TeamMark, teamColor, teamInitials } from '../components/TeamMark'
import { useToast } from '../components/toast'
import { api, ApiError, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { CATEGORY_LABELS, GRADE_LABELS, money, playerGroup, shortMoney, SKILL_LABELS, stageLabel } from '../lib/format'
import { useCountdown, useLive, useSpin, useSquads, type Connection, type Presence } from '../lib/live'
import type { LiveSnapshot, LiveTeam, Player, Readiness } from '../lib/types'
import { useAuction } from '../lib/useAuction'
import { OwnerLive } from './OwnerLive'
import { RoomDesk } from './RoomDesk'

type Action = 'start' | 'next' | 'spin' | 'choose' | 'sell' | 'undo-bid' | 'unsold' | 'cancel' | 'pause' | 'resume' | 'restart-timer' | 'advance'

export function LivePage() {
  const { auctionId } = useAuction()
  const { isStaff, ownerships } = useAuth()
  const myOwnerId = ownerships.find((o) => o.auction.id === auctionId)?.id ?? null
  const { snapshot: s, connection, presence, setSnapshot, isLoading, error, refetch } = useLive(auctionId)
  const toast = useToast()

  const act = useMutation({
    mutationFn: ({ action, body }: { action: Action | 'bid'; body?: object }) => api.post<LiveSnapshot>(`/auctions/${auctionId}/live/${action}`, body),
    onSuccess: (snap) => setSnapshot(snap),
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'BID_OUTDATED') toast.info('Someone bid first. The price has moved up.')
      else toast.error(errorMessage(e))
      void refetch()
    },
  })
  const run = (action: Action | 'bid', body?: object) => act.mutate({ action, body })

  if (isLoading) return <LoadingState label="Joining the auction…" />
  if (error || !s) return <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} />

  const myTeam = s.teams.find((t) => t.ownerId === myOwnerId) ?? null

  const started = s.stage !== 'SETUP'

  if (isStaff && started && s.stage !== 'COMPLETED' && s.roomBidding) {
    return (
      <div className="space-y-4">
        <CockpitHeader s={s} auctionId={auctionId} connection={connection} presence={null} busy={act.isPending} run={run} />
        <RoomDesk
          s={s}
          auctionId={auctionId}
          busy={act.isPending}
          run={run}
          idle={<StaffControls s={s} auctionId={auctionId} busy={act.isPending} run={run} />}
          turn={s.turn && <TurnPanel s={s} auctionId={auctionId} canChoose busy={act.isPending} onChoose={(body) => run('choose', body)} />}
        />
      </div>
    )
  }

  if (isStaff && started && s.stage !== 'COMPLETED') {
    return (
      <div className="space-y-3.5">
        <CockpitHeader s={s} auctionId={auctionId} connection={connection} presence={presence} busy={act.isPending} run={run} />
        <div className="grid gap-3.5 lg:grid-cols-[minmax(0,1fr)_19.5rem] xl:min-h-[calc(100dvh-5.75rem)] xl:grid-cols-[17.5rem_minmax(0,1fr)_20.5rem] xl:grid-rows-[1fr_auto]">
          <div className="flex min-w-0 flex-col gap-3.5 xl:order-2">
            <Block s={s} />
            {s.turn && <TurnPanel s={s} auctionId={auctionId} canChoose busy={act.isPending} onChoose={(body) => run('choose', body)} />}
          </div>
          <Card className="flex flex-col divide-y divide-slate-200 lg:row-span-3 xl:order-3 xl:row-span-2 dark:divide-slate-800">
            <Timer s={s} />
            <StaffControls s={s} auctionId={auctionId} busy={act.isPending} run={run} />
          </Card>
          <div className="min-w-0 xl:order-1">
            <Teams s={s} myOwnerId={null} />
          </div>
          <div className="min-w-0 xl:order-4 xl:col-span-2">
            <Progress s={s} auctionId={auctionId} queue />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={myTeam?.teamName ?? s.name}
        title={isStaff ? 'Live cockpit' : 'Live auction'}
        actions={
          <div className="flex items-center gap-2">
            {s.mode === 'OWNERS_CHOOSE' && <Badge tone="blue">Owners choose</Badge>}
            <StageBadge stage={s.stage} mode={s.mode} />
            <ConnectionBadge connection={connection} />
          </div>
        }
      />

      {connection !== 'live' && started && s.stage !== 'COMPLETED' && (
        <div role="status" className="flex items-center gap-3 rounded-[14px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          <Spinner />
          <span>
            <strong className="block">Reconnecting…</strong>
            What you see may be out of date until you're back.
          </span>
        </div>
      )}

      {!started ? (
        <>
          {isStaff ? (
            <StartPanel auctionId={auctionId} busy={act.isPending} onStart={(overrideErrors) => run('start', { overrideErrors })} />
          ) : (
            <Card>
              <EmptyState title="The auction has not started yet" description="This page updates by itself when the auctioneer starts." />
            </Card>
          )}
          <Teams s={s} myOwnerId={myOwnerId} />
        </>
      ) : myTeam && s.stage !== 'COMPLETED' ? (
        <OwnerLive
          s={s}
          team={myTeam}
          auctionId={auctionId}
          turn={s.turn && <TurnPanel s={s} auctionId={auctionId} canChoose={s.turn.ownerId === myOwnerId} busy={act.isPending} onChoose={(body) => run('choose', body)} />}
          bid={
            s.roomBidding ? (
              <p className="rounded-[14px] border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                Call your bids in the room. Your limit on the next player is <strong>{money(myTeam.maxBid)}</strong>.
              </p>
            ) : (
              <OwnerBid s={s} team={myTeam} busy={act.isPending} offline={connection !== 'live'} onBid={(amount) => run('bid', { amount })} />
            )
          }
        />
      ) : (
        <>
          {/* On phones the block and controls come first, the team list last. */}
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] 2xl:grid-cols-[18rem_minmax(0,1fr)_21rem]">
            <div className="space-y-4 2xl:order-2">
              <Block s={s} />
              {s.turn && (
                <TurnPanel
                  s={s}
                  auctionId={auctionId}
                  canChoose={isStaff || s.turn.ownerId === myOwnerId}
                  busy={act.isPending}
                  onChoose={(body) => run('choose', body)}
                />
              )}
              <Progress s={s} auctionId={auctionId} />
            </div>
            <Card className="divide-y divide-slate-200 2xl:order-3 dark:divide-slate-800">
              <Timer s={s} />
              {isStaff && <StaffControls s={s} auctionId={auctionId} busy={act.isPending} run={run} />}
              <Bids s={s} />
              <LastResult s={s} />
            </Card>
            <div className="lg:col-span-2 2xl:order-1 2xl:col-span-1">
              <Teams s={s} myOwnerId={myOwnerId} />
            </div>
          </div>
        </>
      )}
      {!isStaff && <SoldSplash s={s} />}
    </div>
  )
}

function CockpitHeader({
  s,
  auctionId,
  connection,
  presence,
  busy,
  run,
}: {
  s: LiveSnapshot
  auctionId: string
  connection: Connection
  presence: Presence | null
  busy: boolean
  run(a: Action, body?: object): void
}) {
  const [confirm, setConfirm] = useState(false)
  return (
    <header className="-mx-4 -mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-200 bg-white px-4 py-2 sm:-mx-6 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
      <Link to={`/auctions/${auctionId}`} title="Back to dashboard" aria-label="Back to dashboard" className="shrink-0 rounded-lg">
        <img src="/favicon.svg" alt="" className="size-8" />
      </Link>
      <div className="min-w-0">
        <h1 className="truncate text-sm font-bold">{s.name}</h1>
        <p className="truncate text-xs text-slate-500">
          {s.wheel ? 'Elite draw' : stageLabel(s.stage, s.mode)} · {s.poolRemaining} left in this round
        </p>
      </div>
      <ConnectionBadge connection={connection} />
      <div className="ml-auto flex flex-wrap items-center gap-3 text-[13px] text-slate-600 dark:text-slate-300">
        {presence && (
          <>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className={cn('size-1.5 rounded-full', presence.ownersOnline > 0 ? 'bg-green-600' : 'bg-slate-400')} />
              {presence.ownersOnline} of {s.teams.length} owners online
            </span>
            <span>{presence.watching} watching</span>
          </>
        )}
        <Link to={`/auctions/${auctionId}`} className="font-semibold text-brand-700 hover:underline dark:text-brand-300">
          Dashboard
        </Link>
        {!s.roomBidding && (
          <Button variant="secondary" disabled={busy || !s.lot} onClick={() => run(s.paused ? 'resume' : 'pause')}>
            {s.paused ? 'Resume auction' : 'Pause auction'}
          </Button>
        )}
        <Button variant="secondary" className="text-red-700 dark:text-red-400" disabled={busy || !!s.lot} title={s.lot ? 'Finish the player on the block first' : undefined} onClick={() => setConfirm(true)}>
          End round
        </Button>
      </div>
      <ConfirmDialog
        open={confirm}
        title="End this round?"
        message={s.stage === 'UNSOLD_ROUND' ? 'This finishes the auction.' : `The auction moves to the next stage. ${s.poolRemaining} player(s) still waiting in this round will be marked unsold.`}
        confirmLabel="End round"
        danger
        loading={busy}
        onConfirm={() => {
          run('advance')
          setConfirm(false)
        }}
        onCancel={() => setConfirm(false)}
      />
    </header>
  )
}

const LABEL = 'text-xs font-semibold uppercase tracking-wide text-slate-500'

/** Progress, latest sales and the unsold list, along the bottom of the cockpit. */
function Progress({ s, auctionId, queue }: { s: LiveSnapshot; auctionId: string; queue?: boolean }) {
  const squads = useSquads(auctionId)
  const unsold = useQuery({
    queryKey: ['unsold', auctionId, s.counts.unsold, s.lastResult?.at],
    queryFn: () => api.page<Player>(`/auctions/${auctionId}/players?status=UNSOLD&pageSize=4`),
    enabled: s.counts.unsold > 0,
  })
  // Only the Elite round runs in number order; later rounds are drawn at random.
  const inOrder = s.stage === 'ELITE'
  const category = s.stage === 'ELITE' ? '&category=ELITE' : s.mode === 'CLASSIC' ? '&category=NORMAL' : ''
  const waiting = useQuery({
    queryKey: ['waiting', auctionId, s.stage, s.poolRemaining, s.lot?.id],
    queryFn: () => api.page<Player>(`/auctions/${auctionId}/players?status=AVAILABLE${category}&pageSize=5`),
    enabled: !!queue && s.stage !== 'UNSOLD_ROUND',
  })
  const next = (waiting.data?.data ?? []).filter((p) => p.id !== s.lot?.player.id && p.id !== s.lot?.secondPlayer?.id).slice(0, 4)
  const done = s.counts.sold + s.counts.unsold
  const total = done + s.counts.available
  const pct = total ? Math.round((done / total) * 100) : 0
  const recent = (squads.data?.teams ?? [])
    .flatMap((t) => t.players.map((p) => ({ ...p, teamName: t.teamName })))
    .sort((a, b) => b.soldAt.localeCompare(a.soldAt))
    .slice(0, 4)
  return (
    <Card className={cn('grid divide-y divide-slate-200 md:divide-x md:divide-y-0 dark:divide-slate-800', queue ? 'md:grid-cols-4' : 'md:grid-cols-3')}>
      <div className="p-4">
        <h2 className={LABEL}>Auction progress</h2>
        <p className="mt-1 text-2xl font-extrabold">{pct}%</p>
        <Bar pct={pct} color="bg-brand-600" className="my-2" />
        <dl className="grid grid-cols-2 gap-y-1 text-[13px] text-slate-600 dark:text-slate-300">
          <div>Auctioned <strong>{done}</strong></div>
          <div>Remaining <strong>{s.counts.available}</strong></div>
          <div>Sold <strong className="text-green-700 dark:text-green-400">{s.counts.sold}</strong></div>
          <div>Unsold <strong className="text-red-700 dark:text-red-400">{s.counts.unsold}</strong></div>
        </dl>
      </div>
      {queue && (
        <div className="min-w-0 p-4">
          <StripTitle title={inOrder ? 'Up next' : 'In the draw'} link={`Queue (${s.poolRemaining})`} to={`/auctions/${auctionId}/players`} />
          {next.length === 0 ? (
            <p className="mt-2 text-[13px] text-slate-500">{waiting.isLoading ? 'Loading…' : waiting.error ? 'Could not load.' : 'Nobody waiting.'}</p>
          ) : (
            <ul className="mt-1 divide-y divide-slate-100 dark:divide-slate-800">
              {next.map((p) => (
                <li key={p.id} className="flex justify-between gap-3 py-1.5 text-[13px]">
                  <span className="truncate">{p.name} · {p.grade ? GRADE_LABELS[p.grade] : p.batch}</span>
                  <span className="text-slate-500">{shortMoney(p.effectiveBasePrice)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="min-w-0 p-4">
        <StripTitle title="Recently sold" link={`All sold (${s.counts.sold})`} to={`/auctions/${auctionId}/squads`} />
        {recent.length === 0 ? (
          <p className="mt-2 text-[13px] text-slate-500">{squads.isLoading ? 'Loading…' : squads.error ? 'Could not load.' : 'No players sold yet.'}</p>
        ) : (
          <ul className="mt-1 divide-y divide-slate-100 dark:divide-slate-800">
            {recent.map((b) => (
              <li key={b.id} className="flex justify-between gap-3 py-1.5 text-[13px]">
                <span className="truncate">{b.name} → {b.teamName}</span>
                <span className="font-medium text-green-700 dark:text-green-400">{money(b.price)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="min-w-0 p-4">
        <StripTitle title="Unsold" link={`Re-auction list (${s.counts.unsold})`} to={`/auctions/${auctionId}/players`} />
        {s.counts.unsold === 0 ? (
          <p className="mt-2 text-[13px] text-slate-500">Nobody unsold.</p>
        ) : !unsold.data ? (
          <p className="mt-2 text-[13px] text-slate-500">{unsold.error ? 'Could not load.' : 'Loading…'}</p>
        ) : (
          <ul className="mt-1 divide-y divide-slate-100 dark:divide-slate-800">
            {unsold.data.data.slice(0, 4).map((p) => (
              <li key={p.id} className="flex justify-between gap-3 py-1.5 text-[13px]">
                <span className="truncate">{p.name}</span>
                <span className="text-red-700 dark:text-red-400">Base {shortMoney(p.effectiveBasePrice)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}

function StripTitle({ title, link, to }: { title: string; link: string; to: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <h2 className={LABEL}>{title}</h2>
      <Link to={to} className="whitespace-nowrap text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">
        {link}
      </Link>
    </div>
  )
}

function Bar({ pct, color, className }: { pct: number; color: string; className?: string }) {
  return (
    <div className={cn('h-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800', className)} aria-hidden="true">
      <div className={cn('h-full rounded-full', color)} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  )
}

function ConnectionBadge({ connection }: { connection: Connection }) {
  if (connection === 'live') return <Badge tone="red">● LIVE</Badge>
  if (connection === 'connecting') return <Badge tone="amber">Connecting…</Badge>
  return <Badge tone="amber">Offline: retrying</Badge>
}

function StartPanel({ auctionId, busy, onStart }: { auctionId: string; busy: boolean; onStart(override: boolean): void }) {
  const { isAdmin } = useAuth()
  const [override, setOverride] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const { data, isLoading } = useQuery({
    queryKey: ['readiness', auctionId],
    queryFn: () => api.get<Readiness>(`/auctions/${auctionId}/readiness`),
  })
  if (isLoading || !data) return <LoadingState label="Checking readiness…" />
  const errors = data.checks.filter((c) => c.level === 'error')
  const warnings = data.checks.filter((c) => c.level === 'warning')
  const canStart = errors.length === 0 || (isAdmin && override)

  return (
    <Card className="space-y-4 p-6">
      <div>
        <h2 className="text-lg font-semibold">Start the auction</h2>
        <p className="text-sm text-slate-500">
          {data.counts.owners} owners · {data.counts.players} players ({data.counts.elite} Elite, {data.counts.normal} Normal). Starting locks the rules, purses
          and player list, and sets every team's purse balance.
        </p>
      </div>
      {errors.length > 0 && (
        <Alert>
          <p className="font-medium">{errors.length} readiness error{errors.length > 1 ? 's' : ''}:</p>
          <ul className="mt-1 list-disc pl-5">
            {errors.map((c) => (
              <li key={c.key}>{c.message}</li>
            ))}
          </ul>
        </Alert>
      )}
      {warnings.length > 0 && (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/30 dark:text-amber-200">
          <p className="font-medium">Warnings (do not block the start):</p>
          <ul className="mt-1 list-disc pl-5">
            {warnings.map((c) => (
              <li key={c.key}>{c.message}</li>
            ))}
          </ul>
        </div>
      )}
      {errors.length > 0 &&
        (isAdmin ? (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={override} onChange={(e) => setOverride(e.target.checked)} />
            <span>Start anyway. The errors above are recorded in the activity log; nothing is corrected automatically.</span>
          </label>
        ) : (
          <p className="text-sm text-slate-500">An admin must fix these or start the auction anyway.</p>
        ))}
      <Button disabled={!canStart} loading={busy} onClick={() => setConfirm(true)}>
        Start auction
      </Button>
      <ConfirmDialog
        open={confirm}
        title="Start the auction?"
        message="Rules, purses and the player list lock. This cannot be undone."
        confirmLabel="Start"
        loading={busy}
        onConfirm={() => {
          setConfirm(false)
          onStart(override)
        }}
        onCancel={() => setConfirm(false)}
      />
    </Card>
  )
}

function Timer({ s }: { s: LiveSnapshot }) {
  const ms = useCountdown(s)
  if (ms === null) return null
  const secs = Math.ceil(ms / 1000)
  const ended = ms === 0 && !s.paused
  const urgent = !s.paused && secs <= 5
  return (
    <div className="p-4" role="timer" aria-live="off">
      <div className="flex justify-between text-xs text-slate-500">
        <span className={LABEL}>Timer</span>
        <span>{s.paused ? 'Paused' : ended ? 'Time up' : s.extensionSeconds > 0 ? `At least ${s.extensionSeconds} s after each bid` : ''}</span>
      </div>
      <div className="mt-1 flex items-center gap-4">
        <span className={cn('text-4xl font-extrabold', s.paused ? 'text-slate-400' : urgent ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400')}>{clock(secs)}</span>
        <Bar pct={(ms / (s.countdownSeconds * 1000)) * 100} color={urgent ? 'bg-red-600' : 'bg-amber-600'} className="flex-1" />
      </div>
    </div>
  )
}

const clock = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`

function LotStatus({ s }: { s: LiveSnapshot }) {
  const ms = useCountdown(s)
  const [text, tone] = s.paused
    ? ['PAUSED', 'text-slate-500']
    : ms === 0
      ? ['TIME UP', 'text-red-700 dark:text-red-400']
      : ms !== null && ms <= 10_000 && s.lot?.leaderOwnerId
        ? [ms <= 5000 ? 'GOING TWICE' : 'GOING ONCE', 'text-amber-700 dark:text-amber-400']
        : ['BIDDING OPEN', 'text-green-700 dark:text-green-400']
  return (
    <div className="rounded-[10px] border border-slate-200 bg-slate-50 px-4 py-2 text-center dark:border-slate-700 dark:bg-slate-800/50">
      <p className={LABEL}>Status</p>
      <p className={cn('text-base font-bold', tone)}>
        {text}
        {/* Below lg the timer panel is further down the page, so show the clock here too. */}
        {ms !== null && <span className="lg:hidden"> · {clock(Math.ceil(ms / 1000))}</span>}
      </p>
    </div>
  )
}

function Block({ s }: { s: LiveSnapshot }) {
  const lot = s.lot
  if (!lot) {
    return (
      <Card className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
        <p className="text-2xl font-extrabold tracking-tight">
          {s.stage === 'COMPLETED' ? 'The auction is complete' : s.turn ? `${s.turn.teamName} to choose the next lot` : 'Waiting for the next player'}
        </p>
        {s.stage !== 'COMPLETED' && (
          <p className="mt-1 text-sm text-slate-500">
            {stageLabel(s.stage, s.mode)}: {s.poolRemaining} player{s.poolRemaining === 1 ? '' : 's'} left in this round
          </p>
        )}
      </Card>
    )
  }
  const players = lot.secondPlayer ? [lot.player, lot.secondPlayer] : [lot.player]
  const pair = players.length > 1
  // Bids arrive newest first, so the first one seen for a team is its highest.
  const bidders = new Map<string, { name: string; count: number; top: number }>()
  for (const b of lot.bids) {
    const seen = bidders.get(b.ownerId)
    if (seen) seen.count++
    else bidders.set(b.ownerId, { name: b.teamName, count: 1, top: b.amount })
  }
  return (
    <Card className="flex flex-1 flex-col p-4">
      {lot.pickedByTeamName && (
        <p className="mb-3 text-sm text-slate-500">
          {lot.pick === 'PAIR' ? 'Doubles pair requested' : `${CATEGORY_LABELS[lot.player.category]} pick`} by <strong>{lot.pickedByTeamName}</strong>
          {lot.pick === 'PAIR' && ': the winner gets both players as one doubles pair'}
        </p>
      )}
      <div className={cn('grid gap-4', pair && 'xl:grid-cols-2')}>
        {players.map((p) => (
          <div key={p.id} className="flex gap-4">
            {p.photoUrl ? (
              <img src={p.photoUrl} alt="" className={cn('shrink-0 rounded-xl object-cover', pair ? 'h-32 w-24' : 'h-32 w-24 sm:h-56 sm:w-44')} />
            ) : (
              <div aria-hidden="true" className={cn('flex shrink-0 items-center justify-center rounded-xl bg-slate-100 text-3xl font-bold text-slate-400 dark:bg-slate-800', pair ? 'h-32 w-24' : 'h-32 w-24 sm:h-56 sm:w-44')}>
                {teamInitials(p.name)}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap gap-1.5">
                <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-xs font-bold text-white dark:bg-white dark:text-slate-900">PLAYER #{p.number}</span>
                <Badge tone="blue">{playerGroup(p)}</Badge>
                {p.profile?.plays?.map((x) => <Badge key={x}>{x}</Badge>)}
              </div>
              <h2 className={cn('mt-1.5 break-words font-extrabold leading-tight tracking-tight', pair ? 'text-2xl' : 'text-2xl sm:text-3xl')}>{p.name}</h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{[p.profile?.age && `Age ${p.profile.age}`, p.profile?.hand && `${p.profile.hand}-handed`, p.skillLevel && SKILL_LABELS[p.skillLevel], p.profile?.club ?? p.city].filter(Boolean).join(' · ')}</p>
              {!pair && (
                <dl className="mt-3 grid grid-cols-2 gap-2 2xl:grid-cols-4">
                  {(
                    [
                      ['State rank', p.profile?.rank && `#${p.profile.rank}`],
                      ['W–L, 2 seasons', p.profile?.record],
                      ['Last price', p.profile?.lastPrice && shortMoney(p.profile.lastPrice)],
                      ['Base price', shortMoney(lot.basePrice)],
                    ] as const
                  )
                    .filter(([, v]) => v)
                    .map(([label, v]) => (
                      <div key={label} className="flex flex-col-reverse rounded-[10px] border border-slate-200 px-2.5 py-1.5 dark:border-slate-700">
                        <dt className="text-xs text-slate-500">{label}</dt>
                        <dd className="font-bold">{v}</dd>
                      </div>
                    ))}
                </dl>
              )}
              {!pair && p.profile?.season && (
                <p className="mt-2.5 text-[13px] text-slate-600 dark:text-slate-300">
                  <strong className="text-slate-900 dark:text-white">Last season:</strong> {p.profile.season}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 border-y border-slate-200 py-3 dark:border-slate-800">
        <h3 className={LABEL}>Bidding on this {pair ? 'pair' : 'player'}</h3>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {[...bidders].map(([id, b]) => (
            <span key={id} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold dark:bg-slate-800">
              <TeamDot color={teamColor(s.teams, id)} />
              {b.name} · {b.count} bid{b.count === 1 ? '' : 's'} · {shortMoney(b.top)}
            </span>
          ))}
          {bidders.size > 0 && bidders.size < s.teams.length && (
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {s.teams.length - bidders.size} team{s.teams.length - bidders.size === 1 ? '' : 's'} haven't bid
            </span>
          )}
          {bidders.size === 0 && <span className="text-[13px] text-slate-500">No bids yet</span>}
        </div>
      </div>
      <div className="my-auto flex flex-wrap items-center justify-between gap-4 pt-4">
        <div className="min-w-0">
          <p className={LABEL}>Current highest bid</p>
          <p className="text-4xl font-extrabold leading-tight tracking-tight sm:text-[56px]">{lot.currentBid === null ? 'No bids' : money(lot.currentBid)}</p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
            {lot.leaderTeamName ? (
              <>
                <TeamDot color={teamColor(s.teams, lot.leaderOwnerId)} />
                <strong className="text-base text-slate-900 dark:text-white">{lot.leaderTeamName}</strong>
                {lot.currentBid !== null && lot.basePrice > 0 && `· ${+(lot.currentBid / lot.basePrice).toFixed(1)}× base · ${lot.bids.length === 10 ? '10+' : lot.bids.length} bids`}
              </>
            ) : (
              `Opens at ${money(lot.nextBid)}`
            )}
          </p>
        </div>
        <LotStatus s={s} />
      </div>
    </Card>
  )
}

function OwnerBid({ s, team, busy, offline, onBid }: { s: LiveSnapshot; team: LiveTeam; busy: boolean; offline: boolean; onBid(amount: number): void }) {
  const ms = useCountdown(s)
  const lot = s.lot
  const leading = !!lot && lot.leaderOwnerId === team.ownerId
  const reason = offline
    ? "Bidding is off until you're back online"
    : !lot
    ? 'Waiting for the next player'
    : s.paused
      ? 'Bidding is paused'
      : ms === 0
        ? 'Time is up'
        : leading
          ? 'You have the highest bid'
          : (team.blocker?.message ?? null)
  return (
    <Card className="sticky bottom-16 z-20 p-3 lg:static lg:p-4">
      <Button className="h-14 w-full text-lg font-bold" disabled={!!reason || busy} loading={busy} onClick={() => lot && onBid(lot.nextBid)}>
        {lot ? `Bid ${money(lot.nextBid)}` : 'Bid'}
      </Button>
      <p className={cn('mt-2 text-center text-[13px] sm:text-left', leading && !offline ? 'font-semibold text-green-700 dark:text-green-400' : 'text-slate-500')}>
        {reason ?? `Your limit is ${money(team.maxBid)}. You have ${money(team.balance)} left.`}
      </p>
    </Card>
  )
}

function StaffControls({ s, auctionId, busy, run }: { s: LiveSnapshot; auctionId: string; busy: boolean; run(a: Action | 'bid', body?: object): void }) {
  const ms = useCountdown(s)
  const [confirm, setConfirm] = useState<null | 'sell' | 'advance' | 'cancel'>(null)
  const [pick, setPick] = useState('')
  const [raise, setRaise] = useState<number | null>(null)
  const [custom, setCustom] = useState<string | null>(null)
  const lot = s.lot
  const elitePool = useQuery({
    queryKey: ['elite-pool', auctionId, s.version],
    queryFn: () => api.page<Player>(`/auctions/${auctionId}/players?category=ELITE&status=AVAILABLE&pageSize=100`),
    enabled: s.stage === 'ELITE' && !lot,
  })
  const live = s.stage !== 'COMPLETED'
  // A raise is added to the current price. If it no longer beats the next step, the next step is used.
  const priceNow = lot ? (lot.currentBid ?? lot.basePrice) : 0
  const amount = lot ? Math.max(lot.nextBid, raise === null ? 0 : priceNow + raise) : 0
  const bidFor = (ownerId: string) => {
    if (!lot) return
    run('bid', { amount, ownerId, ...(amount > lot.nextBid ? { jump: true } : {}) })
    setRaise(null)
  }
  const nextStageLabel = s.stage === 'ELITE' ? 'Normal auction' : s.stage === 'NORMAL' ? 'Unsold round (or finish)' : 'Finish auction'
  // In an owners-choose main round the owners pick the lots, not the auctioneer.
  const spinning = useSpin(auctionId)
  const wheel = s.wheel
  const wheelOwn = s.teams.find((t) => t.ownerId === wheel?.next?.ownTeamId)
  const ownersPick = s.mode === 'OWNERS_CHOOSE' && s.stage === 'NORMAL'

  const confirmText = {
    sell: lot && (
      <>
        Sell <strong>{lotName(lot)}</strong> to <strong>{lot.leaderTeamName}</strong> for <strong>{money(lot.currentBid)}</strong>?
        {ms !== null && ms > 0 && !s.paused && ' The clock is still running.'}
      </>
    ),
    advance: (
      <>
        Move to <strong>{nextStageLabel}</strong>?
        {s.poolRemaining > 0 && s.stage !== 'UNSOLD_ROUND' && ` ${s.poolRemaining} player(s) still waiting in this round will be marked unsold.`}
      </>
    ),
    cancel: lot && (
      <>
        Take <strong>{lotName(lot)}</strong> off the block without a result? Bids so far are discarded and the player stays in the pool.
      </>
    ),
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-4">
      <h2 className="sr-only">Auctioneer controls</h2>
      {!lot && live && (
        <div className="flex flex-col gap-3">
          {wheel?.next && (
            <>
              <p className="text-center text-sm" role="status">
                {spinning ? (
                  <>The wheel is turning for <strong>{spinning.player.name}</strong>…</>
                ) : (
                  <>
                    Next: <strong>{wheel.next.name}</strong>
                    {wheelOwn ? ` owns ${wheelOwn.teamName}, so goes to their own team` : ` · ${wheel.ownerIds.length} team${wheel.ownerIds.length === 1 ? '' : 's'} on the wheel`}
                  </>
                )}
              </p>
              <Button className="min-h-14 text-base" disabled={!!spinning || (!wheelOwn && wheel.ownerIds.length === 0)} loading={busy} onClick={() => run('spin')}>
                {spinning ? 'Spinning…' : wheelOwn ? `Send to ${wheelOwn.teamName}` : wheel.ownerIds.length === 1 ? 'Give to the last team' : 'Spin the wheel'}
              </Button>
            </>
          )}
          {s.stage === 'ELITE' && !wheel && (
            <Select
              label="Elite player"
              value={pick}
              onChange={(e) => setPick(e.target.value)}
              options={[
                { value: '', label: 'Next by number' },
                ...(elitePool.data?.data ?? []).map((p) => ({ value: p.id, label: `#${p.number} ${p.name}` })),
              ]}
            />
          )}
          {!ownersPick && !wheel && (
            <Button
              disabled={s.poolRemaining === 0}
              loading={busy}
              onClick={() => {
                run('next', pick ? { playerId: pick } : {})
                setPick('')
              }}
            >
              Next player →
            </Button>
          )}
          {/* On the room desk "End round" is in the header, so only offer this when it is the next thing to do. */}
          {(!s.roomBidding || s.poolRemaining === 0) && (
            <Button variant="secondary" disabled={busy || !!spinning} onClick={() => setConfirm('advance')}>
              Next stage: {nextStageLabel}
            </Button>
          )}
        </div>
      )}
      {!lot && live && s.poolRemaining === 0 && <p className="text-sm text-slate-500">No players left in this round. Move to the next stage.</p>}

      {lot && (
        <>
          <div>
            <div className="flex justify-between text-xs text-slate-500">
              <span>{amount > lot.nextBid ? 'Jump bid' : 'Next valid bid'}</span>
              {lot.currentBid !== null && <span>Step +{money(lot.nextBid - lot.currentBid)}</span>}
            </div>
            <p className={cn('text-xl font-extrabold', amount > lot.nextBid && 'text-brand-700 dark:text-brand-300')}>{money(amount)}</p>
            <p className="sr-only">Enter this bid for a team (floor bids)</p>
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {s.teams.map((t) => {
                const leading = lot.leaderOwnerId === t.ownerId
                return (
                  <button
                    key={t.ownerId}
                    type="button"
                    disabled={busy || leading || !!t.blocker || s.paused}
                    title={leading ? `${t.teamName} is leading` : (t.blocker?.message ?? t.teamName)}
                    aria-label={`Bid ${money(amount)} for ${t.teamName}`}
                    onClick={() => bidFor(t.ownerId)}
                    style={leading || t.blocker ? undefined : { borderTopColor: teamColor(s.teams, t.ownerId), borderTopWidth: 3 }}
                    className={cn(
                      'min-h-11 rounded-[10px] border border-slate-200 text-xs font-bold leading-tight hover:bg-slate-50 disabled:cursor-not-allowed dark:border-slate-700 dark:hover:bg-slate-800',
                      leading ? 'border-brand-200 bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300' : t.blocker && 'bg-slate-50 text-slate-400 dark:bg-slate-800/50',
                    )}
                  >
                    {teamInitials(t.teamName)}
                    <span className="block text-[11px] font-medium">{leading ? 'leading' : t.blocker ? 'blocked' : 'bid'}</span>
                  </button>
                )
              })}
              {[2000, 5000, 10_000].map((n) => (
                <Button key={n} size="sm" variant="secondary" aria-pressed={raise === n} className={cn('px-1!', raise === n && 'border-brand-600! text-brand-700!')} disabled={busy || priceNow + n < lot.nextBid} onClick={() => setRaise(raise === n ? null : n)}>
                  +{shortMoney(n)}
                </Button>
              ))}
              <Button size="sm" variant="secondary" className="px-1!" disabled={busy} onClick={() => setCustom(String(lot.nextBid))}>
                Custom
              </Button>
            </div>
            {amount > lot.nextBid && <p className="mt-2 text-xs text-slate-500">Now press the team that bid {money(amount)}.</p>}
          </div>
          <div className="-mx-4 flex-1 border-t border-slate-200 dark:border-slate-800">
            <Bids s={s} />
          </div>
          <div className="-mx-4 -mb-4 space-y-2 rounded-b-[14px] border-t border-slate-200 bg-white p-3 xl:sticky xl:bottom-0 dark:border-slate-800 dark:bg-slate-900">
          <Button variant="success" className="min-h-12 w-full" disabled={busy || lot.currentBid === null} onClick={() => setConfirm('sell')}>
            {lot.currentBid === null ? 'SOLD' : `SOLD to ${lot.leaderTeamName} · ${money(lot.currentBid)}`}
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" disabled={busy || lot.currentBid !== null} onClick={() => run('unsold')}>
              Mark unsold
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => run(s.paused ? 'resume' : 'pause')}>
              {s.paused ? 'Resume bidding' : 'Pause bidding'}
            </Button>
            <Button variant="secondary" disabled={busy || lot.currentBid === null} onClick={() => run('undo-bid')}>
              Undo last bid
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => run('restart-timer')}>
              Restart clock
            </Button>
            <Button variant="ghost" size="sm" className="col-span-2" disabled={busy} onClick={() => setConfirm('cancel')}>
              Cancel player
            </Button>
          </div>
          </div>
        </>
      )}

      {!lot && !s.roomBidding && <LastResult s={s} />}

      <Modal
        open={custom !== null}
        title="Custom bid"
        onClose={() => setCustom(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCustom(null)}>
              Cancel
            </Button>
            <Button
              disabled={!lot || !Number.isInteger(Number(custom)) || Number(custom) < lot.nextBid}
              onClick={() => {
                setRaise(Number(custom) - priceNow)
                setCustom(null)
              }}
            >
              Use this amount
            </Button>
          </>
        }
      >
        <Input label="Bid amount (₹)" type="number" min={lot?.nextBid} value={custom ?? ''} onChange={(e) => setCustom(e.target.value)} hint={lot ? `At least ${money(lot.nextBid)}. Then press the team that bid.` : undefined} />
      </Modal>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'sell' ? `Sell ${lot ? lotName(lot) : 'player'}?` : confirm === 'advance' ? 'Next stage' : 'Cancel player'}
        message={confirm ? confirmText[confirm] : null}
        confirmLabel={confirm === 'sell' ? 'Confirm sale' : confirm === 'advance' ? 'Move on' : 'Cancel player'}
        danger={confirm === 'cancel'}
        success={confirm === 'sell'}
        loading={busy}
        onConfirm={() => {
          if (confirm) run(confirm)
          setConfirm(null)
        }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  )
}

const lotName = (lot: NonNullable<LiveSnapshot['lot']>) => (lot.secondPlayer ? `${lot.player.name} & ${lot.secondPlayer.name}` : lot.player.name)

/** Owners-choose: the team whose turn it is picks Elite, Normal (random) or names a doubles pair. */
function TurnPanel({
  s,
  auctionId,
  canChoose,
  busy,
  onChoose,
}: {
  s: LiveSnapshot
  auctionId: string
  canChoose: boolean
  busy: boolean
  onChoose(body: { pick: 'ELITE' | 'NORMAL' | 'PAIR'; playerIds?: string[] }): void
}) {
  const [pairOpen, setPairOpen] = useState(false)
  const [chosen, setChosen] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const pool = useQuery({
    queryKey: ['pair-pool', auctionId, s.version],
    queryFn: () => api.page<Player>(`/auctions/${auctionId}/players?status=AVAILABLE&pageSize=100`),
    enabled: pairOpen,
  })
  const turn = s.turn!
  const { elite, normal } = s.availableByCategory
  const players = (pool.data?.data ?? []).filter((p) => p.name.toLowerCase().includes(search.toLowerCase()))
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length < 2 ? [...c, id] : c))
  const close = () => {
    setPairOpen(false)
    setChosen([])
    setSearch('')
  }

  return (
    <Card className="space-y-4 p-6">
      <div>
        <h2 className="font-semibold">{canChoose ? `${turn.teamName}: choose the next lot` : `Waiting for ${turn.teamName} to choose`}</h2>
        <p className="text-sm text-slate-500">Elite and Normal bring up a random player from that pool. A pair puts two players up together; the winner gets both as a doubles pair.</p>
      </div>
      {canChoose && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || elite === 0} onClick={() => onChoose({ pick: 'ELITE' })}>
            Elite ({elite} left)
          </Button>
          <Button disabled={busy || normal === 0} onClick={() => onChoose({ pick: 'NORMAL' })}>
            Normal ({normal} left)
          </Button>
          <Button variant="secondary" disabled={busy || elite + normal < 2} onClick={() => setPairOpen(true)}>
            Doubles pair…
          </Button>
        </div>
      )}
      <Modal
        open={pairOpen}
        title="Choose two players for a pair"
        onClose={close}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button
              disabled={chosen.length !== 2}
              loading={busy}
              onClick={() => {
                onChoose({ pick: 'PAIR', playerIds: chosen })
                close()
              }}
            >
              Put pair up
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Player name" />
          {pool.isLoading ? (
            <LoadingState label="Loading players…" />
          ) : pool.error ? (
            <ErrorState message={errorMessage(pool.error)} onRetry={() => void pool.refetch()} />
          ) : players.length === 0 ? (
            <p className="text-sm text-slate-500">No players waiting.</p>
          ) : (
            <ul className="max-h-80 space-y-1 overflow-y-auto">
              {players.map((p) => (
                <li key={p.id}>
                  <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800">
                    <input type="checkbox" checked={chosen.includes(p.id)} disabled={!chosen.includes(p.id) && chosen.length === 2} onChange={() => toggle(p.id)} />
                    <span className="flex-1 truncate">
                      #{p.number} {p.name}
                    </span>
                    <Badge tone={p.category === 'ELITE' ? 'amber' : 'neutral'}>{CATEGORY_LABELS[p.category]}</Badge>
                    <Badge tone="blue">{p.grade ? GRADE_LABELS[p.grade] : `Batch ${p.batch}`}</Badge>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm text-slate-500">{chosen.length}/2 chosen. Base price is the two base prices added together.</p>
        </div>
      </Modal>
    </Card>
  )
}

function LastResult({ s }: { s: LiveSnapshot }) {
  const r = s.lastResult
  if (!r) return null
  return (
    <div className="p-4">
      <h2 className={LABEL}>Last result</h2>
      <div className="mt-2 flex items-center gap-3">
        <Avatar name={r.player.name} src={r.player.photoUrl} size="sm" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">
            {r.player.name}
            {r.secondPlayer && ` & ${r.secondPlayer.name}`}
          </p>
          <p className={cn('text-[13px]', r.result === 'SOLD' ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400')}>
            {r.result === 'SOLD' ? (r.wheelOwnerIds ? `Joins ${r.teamName}` : `Sold to ${r.teamName} for ${money(r.price)}`) : 'Unsold'}
          </p>
        </div>
      </div>
    </div>
  )
}

function Bids({ s }: { s: LiveSnapshot }) {
  if (!s.lot) return null
  return (
    <div className="p-4">
      <h2 className={LABEL}>Bid history</h2>
      {s.lot.bids.length === 0 ? (
        <p className="mt-2 text-[13px] text-slate-500">No bids yet. Opening bid is {money(s.lot.nextBid)}.</p>
      ) : (
        <ol className="mt-1 max-h-60 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
          {s.lot.bids.map((b, i) => (
            <li key={b.id} className={cn('flex items-center gap-2.5 py-1.5 text-[13px]', i === 0 && 'font-bold')}>
              <TeamDot color={teamColor(s.teams, b.ownerId)} />
              <span className="min-w-0 flex-1 truncate">{b.teamName}</span>
              <span>{money(b.amount)}</span>
              <span className="font-normal text-slate-500">{new Date(b.createdAt).toLocaleTimeString('en-GB')}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function teamStatus(s: LiveSnapshot, t: LiveTeam, max: number | undefined): [string, 'green' | 'red' | 'amber' | 'blue' | 'neutral'] {
  if (s.lot?.leaderOwnerId === t.ownerId) return ['Leading', 'green']
  if (s.lot && t.blocker) {
    if (t.blocker.code === 'SQUAD_FULL') return ['Squad full', 'red']
    return t.blocker.code.startsWith('PURSE') ? ["Can't afford", 'red'] : ['Blocked', 'red']
  }
  if (max && max - t.players <= 5 && t.players / max > 0.5) return ['Squad filling up', 'amber']
  const left = t.purse ? t.balance / t.purse : 0
  if (left < 0.25) return ['Low budget', 'amber']
  return left > 0.5 ? ['High budget', 'blue'] : ['Can bid', 'neutral']
}

function Teams({ s, myOwnerId }: { s: LiveSnapshot; myOwnerId: string | null }) {
  const squads = useSquads(s.auctionId).data
  const max = squads?.rules.maxPlayersPerOwner
  return (
    <Card className="h-full p-2.5">
      <div className="flex items-center justify-between px-1.5 pb-2">
        <h2 className="text-sm font-bold">Teams</h2>
        <span className="text-xs text-slate-500">Purse left{max ? ` · Squad ${max}` : ''}</span>
      </div>
      <ul className={cn('grid gap-1.5 sm:grid-cols-2', myOwnerId ? '2xl:grid-cols-1' : 'xl:grid-cols-1')}>
        {s.teams.map((t) => {
          const leading = s.lot?.leaderOwnerId === t.ownerId
          const color = teamColor(s.teams, t.ownerId)
          const [status, tone] = teamStatus(s, t, max)
          const ownerName = squads?.teams.find((x) => x.ownerId === t.ownerId)?.ownerName
          const pct = t.purse ? (t.balance / t.purse) * 100 : 0
          return (
            <li
              key={t.ownerId}
              style={leading ? { borderLeftColor: color, borderLeftWidth: 3 } : undefined}
              className={cn('rounded-[10px] border px-2.5 py-1', leading ? 'border-brand-200 bg-brand-50/50 dark:border-brand-800 dark:bg-brand-900/20' : 'border-slate-200 dark:border-slate-800')}
            >
              <div className="flex items-center gap-2.5">
                {t.logoUrl ? <img src={t.logoUrl} alt="" className="size-7 rounded-lg object-cover" /> : <TeamMark name={t.teamName} color={color} />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-bold">
                    {t.teamName}
                    {t.ownerId === myOwnerId && ' (you)'}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {t.players}
                    {max && `/${max}`} players
                    {ownerName && ` · ${ownerName.replace(/^Demo Owner /, '')}`}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold leading-tight" title={money(t.balance)}>{shortMoney(s.stage === 'SETUP' ? t.purse : t.balance)}</p>
                  <p className="text-[11px] text-slate-500">of {shortMoney(t.purse)}</p>
                </div>
              </div>
              {s.stage !== 'SETUP' && (
                <div className="flex items-center gap-2.5">
                  <Bar pct={pct} color={pct > 33 ? 'bg-green-600' : pct > 16 ? 'bg-amber-600' : 'bg-red-600'} className="flex-1" />
                  <span title={t.blocker?.message ?? `Max bid ${money(t.maxBid)}`}>
                    <Badge tone={tone}>{status}</Badge>
                  </span>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
