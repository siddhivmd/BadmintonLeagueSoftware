import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { StageBadge } from '../components/StageBadge'
import { Alert, Avatar, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Input, LoadingState, Modal, PageHeader, Select, cn } from '../components/ui'
import { useToast } from '../components/toast'
import { api, ApiError, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { CATEGORY_LABELS, money, stageLabel } from '../lib/format'
import { useCountdown, useLive, type Connection } from '../lib/live'
import type { LiveSnapshot, LiveTeam, Player, Readiness } from '../lib/types'
import { useAuction } from '../lib/useAuction'

type Action = 'start' | 'next' | 'choose' | 'sell' | 'unsold' | 'cancel' | 'pause' | 'resume' | 'restart-timer' | 'advance'

export function LivePage() {
  const { auctionId } = useAuction()
  const { isStaff, ownerships } = useAuth()
  const myOwnerId = ownerships.find((o) => o.auction.id === auctionId)?.id ?? null
  const { snapshot: s, connection, setSnapshot, isLoading, error, refetch } = useLive(auctionId)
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Live auction"
        description={s.name}
        actions={
          <div className="flex items-center gap-2">
            <ConnectionBadge connection={connection} />
            {s.mode === 'OWNERS_CHOOSE' && <Badge tone="blue">Owners choose</Badge>}
            <StageBadge stage={s.stage} mode={s.mode} />
          </div>
        }
      />

      {s.stage === 'SETUP' ? (
        isStaff ? (
          <StartPanel auctionId={auctionId} busy={act.isPending} onStart={(overrideErrors) => run('start', { overrideErrors })} />
        ) : (
          <EmptyState title="The auction has not started yet" description="This page updates by itself when the auctioneer starts." />
        )
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="space-y-6">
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
            {myTeam && <OwnerBid s={s} team={myTeam} busy={act.isPending} onBid={(amount) => run('bid', { amount })} />}
            {isStaff && <StaffControls s={s} auctionId={auctionId} busy={act.isPending} run={run} />}
          </div>
          <div className="space-y-6">
            <LastResult s={s} />
            <Bids s={s} />
          </div>
        </div>
      )}

      <Teams s={s} myOwnerId={myOwnerId} />
    </div>
  )
}

function ConnectionBadge({ connection }: { connection: Connection }) {
  if (connection === 'live') return <Badge tone="green">● Live</Badge>
  if (connection === 'connecting') return <Badge tone="amber">Connecting…</Badge>
  return <Badge tone="red">Offline: retrying</Badge>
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
  return (
    <div className="text-center" role="timer" aria-live="off">
      <div
        className={cn(
          'font-mono text-5xl font-bold tabular-nums',
          s.paused ? 'text-slate-400' : ended ? 'text-red-600' : secs <= 5 ? 'animate-pulse text-red-600' : 'text-slate-900 dark:text-white',
        )}
      >
        {ended ? '0' : secs}
      </div>
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{s.paused ? 'Paused' : ended ? 'Time up' : 'seconds'}</div>
    </div>
  )
}

function Block({ s }: { s: LiveSnapshot }) {
  const lot = s.lot
  if (!lot) {
    return (
      <Card className="p-8 text-center">
        <p className="text-lg font-semibold">
          {s.stage === 'COMPLETED' ? 'The auction is complete' : s.turn ? `${s.turn.teamName} to choose the next lot` : 'Waiting for the next player'}
        </p>
        {s.stage !== 'COMPLETED' && (
          <p className="mt-1 text-sm text-slate-500">
            {stageLabel(s.stage, s.mode)}: {s.poolRemaining} player{s.poolRemaining === 1 ? '' : 's'} left in this round
          </p>
        )}
        <p className="mt-3 text-sm text-slate-500">
          Sold {s.counts.sold} · Unsold {s.counts.unsold} · Waiting {s.counts.available}
        </p>
      </Card>
    )
  }
  const players = lot.secondPlayer ? [lot.player, lot.secondPlayer] : [lot.player]
  return (
    <Card className="p-6">
      {lot.pickedByTeamName && (
        <p className="mb-3 text-sm text-slate-500">
          {lot.pick === 'PAIR' ? 'Doubles pair requested' : `${CATEGORY_LABELS[lot.player.category]} pick`} by <strong>{lot.pickedByTeamName}</strong>
          {lot.pick === 'PAIR' && ': the winner gets both players as one doubles pair'}
        </p>
      )}
      <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1 space-y-4">
          {players.map((p) => (
            <div key={p.id} className="flex items-center gap-4">
              <Avatar name={p.name} src={p.photoUrl} size="lg" />
              <div className="min-w-0">
                <p className="text-sm text-slate-500">#{p.number}</p>
                <h2 className="truncate text-2xl font-bold">{p.name}</h2>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Badge tone={p.category === 'ELITE' ? 'amber' : 'neutral'}>{CATEGORY_LABELS[p.category]}</Badge>
                  <Badge tone="blue">Batch {p.batch}</Badge>
                  {p.city && <Badge>{p.city}</Badge>}
                </div>
              </div>
            </div>
          ))}
          <p className="text-sm text-slate-500">Base price {money(lot.basePrice)}</p>
        </div>
        <Timer s={s} />
      </div>
      <div className="mt-6 grid grid-cols-2 gap-4 rounded-lg bg-slate-50 p-4 dark:bg-slate-800/50">
        <div>
          <p className="text-xs uppercase tracking-wide text-slate-500">Current bid</p>
          <p className="text-3xl font-bold tabular-nums">{lot.currentBid === null ? 'No bids' : money(lot.currentBid)}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-slate-500">Highest bidder</p>
          <p className="break-words text-lg font-semibold sm:text-xl">{lot.leaderTeamName ?? '—'}</p>
        </div>
      </div>
    </Card>
  )
}

function OwnerBid({ s, team, busy, onBid }: { s: LiveSnapshot; team: LiveTeam; busy: boolean; onBid(amount: number): void }) {
  const ms = useCountdown(s)
  const lot = s.lot
  const leading = !!lot && lot.leaderOwnerId === team.ownerId
  const reason = !lot
    ? 'Waiting for the next player'
    : s.paused
      ? 'Bidding is paused'
      : ms === 0
        ? 'Time is up'
        : leading
          ? 'You have the highest bid'
          : (team.blocker?.message ?? null)
  return (
    <Card className="p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm text-slate-500">{team.teamName}</p>
          <p className="text-sm">
            Balance <strong>{money(team.balance)}</strong> · Max bid <strong>{money(team.maxBid)}</strong>
          </p>
          <p className="text-xs text-slate-500">
            {team.players} player{team.players === 1 ? '' : 's'} · {team.elite} Elite · {team.batchA} Batch A
          </p>
        </div>
        <div className="text-center sm:text-right">
          <Button
            className={cn('h-14 w-full px-8 text-lg sm:w-auto', leading && 'bg-brand-700')}
            disabled={!!reason || busy}
            loading={busy}
            onClick={() => lot && onBid(lot.nextBid)}
          >
            {lot ? `Bid ${money(lot.nextBid)}` : 'Bid'}
          </Button>
          {reason && <p className={cn('mt-2 text-sm', leading ? 'font-medium text-brand-700 dark:text-brand-300' : 'text-slate-500')}>{reason}</p>}
        </div>
      </div>
    </Card>
  )
}

function StaffControls({ s, auctionId, busy, run }: { s: LiveSnapshot; auctionId: string; busy: boolean; run(a: Action | 'bid', body?: object): void }) {
  const ms = useCountdown(s)
  const [confirm, setConfirm] = useState<null | 'sell' | 'advance' | 'cancel'>(null)
  const [pick, setPick] = useState('')
  const lot = s.lot
  const elitePool = useQuery({
    queryKey: ['elite-pool', auctionId, s.version],
    queryFn: () => api.page<Player>(`/auctions/${auctionId}/players?category=ELITE&status=AVAILABLE&pageSize=100`),
    enabled: s.stage === 'ELITE' && !lot,
  })
  const live = s.stage !== 'COMPLETED'
  const nextStageLabel = s.stage === 'ELITE' ? 'Normal auction' : s.stage === 'NORMAL' ? 'Unsold round (or finish)' : 'Finish auction'
  // In an owners-choose main round the owners pick the lots, not the auctioneer.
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
    <Card className="space-y-4 p-6">
      <h2 className="font-semibold">Auctioneer controls</h2>
      {!lot && live && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          {s.stage === 'ELITE' && (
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
          {!ownersPick && (
            <Button
              disabled={s.poolRemaining === 0}
              loading={busy}
              onClick={() => {
                run('next', pick ? { playerId: pick } : {})
                setPick('')
              }}
            >
              {s.stage === 'ELITE' ? 'Bring up player' : 'Draw random player'}
            </Button>
          )}
          <Button variant="secondary" disabled={busy} onClick={() => setConfirm('advance')}>
            Next stage: {nextStageLabel}
          </Button>
        </div>
      )}
      {!lot && live && s.poolRemaining === 0 && <p className="text-sm text-slate-500">No players left in this round. Move to the next stage.</p>}

      {lot && (
        <>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || lot.currentBid === null} onClick={() => setConfirm('sell')}>
              Sold to {lot.leaderTeamName ?? '…'}
            </Button>
            <Button variant="secondary" disabled={busy || lot.currentBid !== null} onClick={() => run('unsold')}>
              Unsold
            </Button>
            {s.paused ? (
              <Button variant="secondary" disabled={busy} onClick={() => run('resume')}>
                Resume
              </Button>
            ) : (
              <Button variant="secondary" disabled={busy} onClick={() => run('pause')}>
                Pause
              </Button>
            )}
            <Button variant="secondary" disabled={busy} onClick={() => run('restart-timer')}>
              Restart clock
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setConfirm('cancel')}>
              Cancel player
            </Button>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">Bid {money(lot.nextBid)} for a team (floor bids)</p>
            <div className="flex flex-wrap gap-2">
              {s.teams.map((t) => (
                <Button
                  key={t.ownerId}
                  size="sm"
                  variant="secondary"
                  disabled={busy || !!t.blocker || s.paused}
                  title={t.blocker?.message}
                  onClick={() => run('bid', { amount: lot.nextBid, ownerId: t.ownerId })}
                >
                  {t.teamName}
                </Button>
              ))}
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'sell' ? 'Confirm sale' : confirm === 'advance' ? 'Next stage' : 'Cancel player'}
        message={confirm ? confirmText[confirm] : null}
        confirmLabel={confirm === 'sell' ? 'Sell' : confirm === 'advance' ? 'Move on' : 'Cancel player'}
        danger={confirm === 'cancel'}
        loading={busy}
        onConfirm={() => {
          if (confirm) run(confirm)
          setConfirm(null)
        }}
        onCancel={() => setConfirm(null)}
      />
    </Card>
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
                    <Badge tone="blue">Batch {p.batch}</Badge>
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
    <Card className="p-4">
      <p className="text-xs uppercase tracking-wide text-slate-500">Last result</p>
      <div className="mt-2 flex items-center gap-3">
        <Avatar name={r.player.name} src={r.player.photoUrl} size="sm" />
        <div className="min-w-0">
          <p className="truncate font-medium">
            #{r.player.number} {r.player.name}
            {r.secondPlayer && ` & #${r.secondPlayer.number} ${r.secondPlayer.name}`}
          </p>
          <p className="text-sm text-slate-500">{r.result === 'SOLD' ? `Sold to ${r.teamName} for ${money(r.price)}` : 'Unsold'}</p>
        </div>
      </div>
    </Card>
  )
}

function Bids({ s }: { s: LiveSnapshot }) {
  if (!s.lot) return null
  return (
    <Card className="p-4">
      <p className="text-xs uppercase tracking-wide text-slate-500">Bids</p>
      {s.lot.bids.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">No bids yet. Opening bid is {money(s.lot.nextBid)}.</p>
      ) : (
        <ol className="mt-2 space-y-1">
          {s.lot.bids.map((b, i) => (
            <li key={b.id} className={cn('flex justify-between text-sm', i === 0 && 'font-semibold')}>
              <span className="truncate">{b.teamName}</span>
              <span className="tabular-nums">{money(b.amount)}</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  )
}

function Teams({ s, myOwnerId }: { s: LiveSnapshot; myOwnerId: string | null }) {
  return (
    <Card className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
          <tr className="border-b border-slate-200 dark:border-slate-800">
            <th className="px-4 py-3">Team</th>
            <th className="px-4 py-3 text-right">Balance</th>
            <th className="px-4 py-3 text-right">Spent</th>
            <th className="px-4 py-3 text-right">Players</th>
            <th className="px-4 py-3 text-right">Elite</th>
            <th className="px-4 py-3 text-right">Batch A</th>
            <th className="px-4 py-3 text-right">Pairs</th>
            <th className="px-4 py-3 text-right">Max bid</th>
          </tr>
        </thead>
        <tbody>
          {s.teams.map((t) => (
            <tr
              key={t.ownerId}
              className={cn(
                'border-b border-slate-100 last:border-0 dark:border-slate-800',
                t.ownerId === myOwnerId && 'bg-brand-50/60 dark:bg-brand-900/20',
                s.lot?.leaderOwnerId === t.ownerId && 'font-semibold',
              )}
            >
              <td className="px-4 py-3">
                <div className="flex items-center gap-2">
                  <Avatar name={t.teamName} src={t.logoUrl} size="sm" />
                  <span className="truncate">{t.teamName}</span>
                  {s.lot?.leaderOwnerId === t.ownerId && <Badge tone="green">Leading</Badge>}
                </div>
              </td>
              <td className="px-4 py-3 text-right tabular-nums">{money(t.balance)}</td>
              <td className="px-4 py-3 text-right tabular-nums">{money(t.spent)}</td>
              <td className="px-4 py-3 text-right tabular-nums">{t.players}</td>
              <td className="px-4 py-3 text-right tabular-nums">{t.elite}</td>
              <td className="px-4 py-3 text-right tabular-nums">{t.batchA}</td>
              <td className="px-4 py-3 text-right tabular-nums">{t.pairs}</td>
              <td className="px-4 py-3 text-right tabular-nums">{s.stage === 'SETUP' ? '—' : money(t.maxBid)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}
