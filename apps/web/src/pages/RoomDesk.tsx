import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Gavel } from '../components/SoldMoment'
import { TeamDot, teamColor, teamInitials } from '../components/TeamMark'
import { Badge, Button, Card, ConfirmDialog, cn } from '../components/ui'
import { GRADE_LABELS, money, playerGroup, shortMoney } from '../lib/format'
import { latestSales, useSquads } from '../lib/live'
import type { LiveSnapshot } from '../lib/types'

type DeskAction = 'bid' | 'sell' | 'unsold' | 'undo-bid' | 'cancel'

const LABEL = 'text-xs font-semibold uppercase tracking-wide text-slate-500'

/**
 * The operator's screen when owners bid aloud in the room: type or tap the amount, tap the team,
 * then SOLD. `idle` is shown between players, `turn` when an owner has to choose the next lot.
 */
export function RoomDesk({ s, auctionId, busy, run, idle, turn }: { s: LiveSnapshot; auctionId: string; busy: boolean; run(a: DeskAction, body?: object): void; idle: ReactNode; turn: ReactNode }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
      {s.lot ? (
        <Card className="divide-y divide-slate-200 dark:divide-slate-800">
          <OnTheBlock s={s} />
          {/* A new price starts a fresh entry at the next valid bid. */}
          <BidEntry key={`${s.lot.id}:${s.lot.currentBid}`} s={s} busy={busy} run={run} />
          <Finish s={s} busy={busy} run={run} />
        </Card>
      ) : (
        <div className="space-y-4">
          <Card className="px-6 py-8 text-center">
            <LastSale s={s} />
            <p className="text-xl font-extrabold tracking-tight">{s.turn ? `${s.turn.teamName} to choose the next lot` : s.wheel ? 'Elite draw' : 'Ready for the next player'}</p>
            <p className="mt-1 text-sm text-slate-500">{s.group ? `Now: category ${GRADE_LABELS[s.group.grade]}, ${s.group.remaining} left · ` : ''}
              {s.poolRemaining} left in this round</p>
            <div className="mx-auto mt-2 max-w-sm text-left">{idle}</div>
          </Card>
          {turn}
        </div>
      )}
      <Sales s={s} auctionId={auctionId} />
    </div>
  )
}

/** What just happened, so the operator can check it before calling the next player. */
function LastSale({ s }: { s: LiveSnapshot }) {
  const r = s.lastResult
  if (!r) return null
  const name = [r.player.name, r.secondPlayer?.name].filter(Boolean).join(' & ')
  return (
    <div className="mb-7 border-b border-slate-200 pb-7 dark:border-slate-800">
      {r.result === 'SOLD' ? (
        <>
          <Gavel key={r.at} className="mx-auto h-24" />
          <p className="mt-4 text-2xl font-extrabold tracking-tight">{name}</p>
          <p className="mt-1 font-semibold text-green-700 dark:text-green-400">
            {r.wheelOwnerIds ? `Joins ${r.teamName}` : `Sold to ${r.teamName} for ${money(r.price)}`}
          </p>
        </>
      ) : (
        <>
          <p className="text-2xl font-extrabold tracking-tight">{name}</p>
          <p className="mt-1 font-semibold text-slate-500">Unsold</p>
        </>
      )}
    </div>
  )
}

function OnTheBlock({ s }: { s: LiveSnapshot }) {
  const lot = s.lot!
  const players = lot.secondPlayer ? [lot.player, lot.secondPlayer] : [lot.player]
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 p-5">
      <div className="min-w-0 space-y-3">
        {players.map((p) => (
          <div key={p.id} className="flex items-center gap-4">
            {p.photoUrl ? (
              <img src={p.photoUrl} alt="" className="size-20 shrink-0 rounded-xl object-cover" />
            ) : (
              <div aria-hidden="true" className="flex size-20 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-2xl font-bold text-slate-400 dark:bg-slate-800">
                {teamInitials(p.name)}
              </div>
            )}
            <div className="min-w-0">
              <h2 className="break-words text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl">{p.name}</h2>
              <p className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <Badge>#{p.number}</Badge>
                <Badge tone="blue">{playerGroup(p)}</Badge>
                <span className="text-sm text-slate-500">Base {money(lot.basePrice)}</span>
              </p>
            </div>
          </div>
        ))}
      </div>
      <div className="sm:text-right">
        <p className={LABEL}>Highest bid</p>
        <p className="text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">{lot.currentBid === null ? 'No bids' : money(lot.currentBid)}</p>
        <p className="mt-0.5 flex items-center gap-2 font-semibold sm:justify-end">
          {lot.leaderTeamName ? (
            <>
              <TeamDot color={teamColor(s.teams, lot.leaderOwnerId)} />
              {lot.leaderTeamName}
            </>
          ) : (
            <span className="font-normal text-slate-500">Opens at {money(lot.nextBid)}</span>
          )}
        </p>
      </div>
    </div>
  )
}

function BidEntry({ s, busy, run }: { s: LiveSnapshot; busy: boolean; run(a: DeskAction, body?: object): void }) {
  const lot = s.lot!
  const [amount, setAmount] = useState(lot.nextBid)
  const tooLow = amount < lot.nextBid
  const from = lot.currentBid ?? lot.basePrice
  const quick = [lot.nextBid, ...[5000, 10_000, 20_000].map((n) => from + n)].filter((n, i, all) => n >= lot.nextBid && all.indexOf(n) === i)
  return (
    <div className="space-y-5 p-5">
      <div>
        <label htmlFor="bid-amount" className="text-sm font-bold">
          1. Amount called
        </label>
        <span id="bid-amount-hint" className={cn('ml-2 text-[13px]', tooLow ? 'font-semibold text-red-700 dark:text-red-400' : 'text-slate-500')}>
          at least {money(lot.nextBid)}
        </span>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div className="relative">
            <span aria-hidden="true" className="absolute inset-y-0 left-3.5 flex items-center text-xl font-bold text-slate-400">₹</span>
            <input
              id="bid-amount"
              inputMode="numeric"
              autoComplete="off"
              value={amount ? amount.toLocaleString('en-IN') : ''}
              aria-invalid={tooLow}
              aria-describedby="bid-amount-hint"
              onFocus={(e) => e.target.select()}
              onChange={(e) => setAmount(Number(e.target.value.replace(/\D/g, '').slice(0, 9)))}
              className={cn('h-12 w-44 rounded-[10px] border bg-white pl-9 pr-3 text-xl font-bold focus-visible:outline-2 focus-visible:outline-brand-600 dark:bg-slate-900', tooLow ? 'border-red-500' : 'border-slate-300 dark:border-slate-700')}
            />
          </div>
          {quick.map((n) => (
            <Button key={n} variant="secondary" className="min-h-12" aria-pressed={amount === n} disabled={busy} onClick={() => setAmount(n)}>
              {money(n)}
            </Button>
          ))}
        </div>
      </div>
      <div>
        <h3 className="text-sm font-bold">2. Team that called it</h3>
        <div className="mt-2 grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          {s.teams.map((t) => {
            const leading = lot.leaderOwnerId === t.ownerId
            const short = amount > t.maxBid || t.blocker?.code.startsWith('PURSE')
            const limit = t.maxBid > 0 ? `Can bid up to ${money(t.maxBid)}` : 'No money left to bid'
            const cannot = leading ? null : t.blocker && !t.blocker.code.startsWith('PURSE') ? t.blocker.message : short ? limit : null
            return (
              <button
                key={t.ownerId}
                type="button"
                disabled={busy || leading || !!cannot || tooLow}
                onClick={() => run('bid', { amount, ownerId: t.ownerId, ...(amount > lot.nextBid ? { jump: true } : {}) })}
                className={cn(
                  'flex min-h-[4.5rem] flex-col justify-center rounded-xl border px-3.5 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed',
                  leading
                    ? 'border-brand-600 bg-brand-50 dark:bg-brand-900/40'
                    : cannot
                      ? 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/50'
                      : 'border-slate-300 bg-white hover:border-brand-600 hover:bg-brand-50/50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800',
                )}
              >
                <span className="flex w-full items-center gap-2 font-bold">
                  <TeamDot color={teamColor(s.teams, t.ownerId)} />
                  <span className="truncate">{t.teamName}</span>
                </span>
                {/* One line under each name, so every button is the same height. */}
                <span className={cn('mt-0.5 text-[13px]', leading ? 'font-semibold text-brand-700 dark:text-brand-300' : cannot ? 'font-semibold text-red-700 dark:text-red-400' : 'text-slate-600 dark:text-slate-300')}>
                  {leading ? 'Highest bid' : (cannot ?? `${money(t.balance)} left`)}
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function Finish({ s, busy, run }: { s: LiveSnapshot; busy: boolean; run(a: DeskAction): void }) {
  const lot = s.lot!
  const [confirm, setConfirm] = useState<'sell' | 'cancel' | null>(null)
  const name = [lot.player.name, lot.secondPlayer?.name].filter(Boolean).join(' & ')
  const none = lot.currentBid === null
  return (
    <div className="flex flex-wrap items-center gap-2 p-5">
      <Button variant="success" className="min-h-14 flex-1 basis-72 text-base" disabled={busy || none} onClick={() => setConfirm('sell')}>
        {none ? 'SOLD' : `SOLD to ${lot.leaderTeamName} · ${money(lot.currentBid)}`}
      </Button>
      {none ? (
        <Button variant="secondary" className="min-h-14" disabled={busy} onClick={() => run('unsold')}>
          Mark unsold
        </Button>
      ) : (
        <Button variant="secondary" className="min-h-14" disabled={busy} onClick={() => run('undo-bid')}>
          Undo last bid
        </Button>
      )}
      <Button variant="ghost" className="min-h-14" disabled={busy} onClick={() => setConfirm('cancel')}>
        Cancel player
      </Button>
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'cancel' ? 'Cancel player?' : `Sell ${name}?`}
        message={
          confirm === 'cancel' ? (
            <>
              Take <strong>{name}</strong> off the block without a result? Bids so far are discarded and the player stays in the pool.
            </>
          ) : (
            <>
              Sell <strong>{name}</strong> to <strong>{lot.leaderTeamName}</strong> for <strong>{money(lot.currentBid)}</strong>?
            </>
          )
        }
        confirmLabel={confirm === 'cancel' ? 'Cancel player' : 'Confirm sale'}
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

function Sales({ s, auctionId }: { s: LiveSnapshot; auctionId: string }) {
  const squads = useSquads(auctionId)
  const sales = latestSales(squads.data).slice(0, 8)
  return (
    <Card className="p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold">Latest sales</h2>
        <Link to={`/auctions/${auctionId}/players`} className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">
          All players
        </Link>
      </div>
      {sales.length === 0 ? (
        <p className="mt-3 text-[13px] text-slate-500">{squads.isLoading ? 'Loading…' : squads.error ? 'Could not load.' : 'No players sold yet.'}</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
          {sales.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{p.name}</span>
                <span className="flex items-center gap-1.5 text-[13px] text-slate-500">
                  <TeamDot color={teamColor(s.teams, p.ownerId)} />
                  <span className="truncate">{p.teamName}</span>
                </span>
              </span>
              <span className="text-sm font-bold">{p.price === 0 ? 'Elite draw' : shortMoney(p.price)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 border-t border-slate-200 pt-3 text-[13px] text-slate-500 dark:border-slate-800">
        {s.counts.sold} sold · {s.counts.unsold} unsold · {s.counts.available} to go
      </p>
    </Card>
  )
}
