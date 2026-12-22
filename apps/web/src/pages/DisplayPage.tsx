import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { DriftingShuttles, useCourtMotion } from '../components/Court'
import { CrestPhoto, EliteDraw } from '../components/EliteWheel'
import { SoldSplash } from '../components/SoldMoment'
import { teamColor, teamInitials } from '../components/TeamMark'
import { cn } from '../components/ui'
import { errorMessage } from '../lib/api'
import { money, playerGroup, priceText, shortMoney, stageLabel } from '../lib/format'
import { latestSales, useCountdown, useDisplay, useSpin, type Connection } from '../lib/live'
import type { LivePlayer, LiveSnapshot, Squads } from '../lib/types'

/**
 * Read-only big screen for the venue projector, opened from a secret link (no login).
 * Everything shown here is public within the auction.
 */
export function DisplayPage() {
  const { token = '' } = useParams()
  const { snapshot: s, squads, venue, connection, isLoading, error } = useDisplay(token)
  const spin = useSpin(s?.auctionId)
  const [motion, toggleMotion] = useCourtMotion()

  if (isLoading) return <Screen><p className="m-auto text-2xl text-slate-400">Loading the auction…</p></Screen>
  if (error || !s) {
    return (
      <Screen>
        <div className="m-auto max-w-xl text-center">
          <p className="text-3xl font-semibold">Screen link not available</p>
          <p className="mt-3 text-lg text-slate-400">{errorMessage(error)}</p>
        </div>
      </Screen>
    )
  }

  if ((spin || s.wheel) && !s.lot) {
    return (
      <Screen>
        {motion && <DriftingShuttles />}
        <ScreenHeader s={s} connection={connection} motion={motion} onMotion={toggleMotion} />
        <EliteDraw s={s} squads={squads} spin={spin} motion={motion} />
        <SoldSplash s={s} />
      </Screen>
    )
  }
  if (s.roomBidding) return <SalesBoard s={s} squads={squads} connection={connection} motion={motion} onMotion={toggleMotion} />

  const max = squads?.rules.maxPlayersPerOwner
  const earlier = (squads?.teams ?? [])
    .flatMap((t) => t.players.map((p) => ({ ...p, teamName: t.teamName })))
    .filter((p) => p.id !== s.lastResult?.player.id && p.id !== s.lastResult?.secondPlayer?.id)
    .sort((a, b) => b.soldAt.localeCompare(a.soldAt))
    .slice(0, 1)

  return (
    <Screen>
      <header className="flex items-center gap-5 px-7 pb-3 pt-5">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <h1 className="truncate font-tv text-3xl font-bold uppercase">{s.name}</h1>
          <span className={cn('shrink-0 rounded-full px-3 py-1 text-sm font-bold', connection === 'live' ? 'bg-red-500/20 text-red-300' : 'animate-pulse bg-amber-500/20 text-amber-300')}>
            {connection === 'live' ? (s.stage === 'SETUP' ? 'STARTING SOON' : s.stage === 'COMPLETED' ? 'COMPLETED' : '● LIVE') : 'RECONNECTING'}
          </span>
          <span className="truncate text-sm text-indigo-200/80">{[stageLabel(s.stage, s.mode), venue].filter(Boolean).join(' · ')}</span>
        </div>
        <Count n={s.counts.sold} label="sold" />
        <Count n={s.counts.unsold} label="unsold" />
        <Count n={s.counts.available} label="to go" />
        {squads?.summary.topBuys[0] && <Count n={shortMoney(squads.summary.topBuys[0].price)} label="top buy" gold />}
        <FullscreenButton />
      </header>

      <main className="flex min-h-0 flex-1 px-7">{s.lot ? <OnTheBlock s={s} /> : <Between s={s} squads={squads} />}</main>

      <ul className="grid auto-cols-fr grid-flow-col gap-2 px-7 py-4">
        {s.teams.map((t) => {
          const leading = s.lot?.leaderOwnerId === t.ownerId
          return (
            <li
              key={t.ownerId}
              style={{ borderTopColor: leading ? 'var(--color-gold)' : teamColor(s.teams, t.ownerId) }}
              className={cn('min-w-0 rounded-xl border-t-4 bg-stage-panel px-3 py-2', leading && 'ring-2 ring-gold')}
            >
              <p className="truncate font-tv text-lg font-bold uppercase">{t.teamName}</p>
              <p className="font-tv text-2xl font-extrabold leading-tight">{shortMoney(t.balance)}</p>
              <p className="text-xs text-indigo-200/80">
                {t.players}
                {max && `/${max}`} players
              </p>
            </li>
          )
        })}
      </ul>

      <footer className="flex gap-6 border-t border-white/10 bg-black/20 px-7 py-3 text-base">
        <span className="font-bold text-gold">LATEST</span>
        {s.lastResult ? (
          <span className={cn('truncate', s.lastResult.result === 'UNSOLD' && 'text-red-300')}>
            {s.lastResult.result} {s.lastResult.player.name}
            {s.lastResult.secondPlayer && ` & ${s.lastResult.secondPlayer.name}`}
            {s.lastResult.result === 'SOLD' && ` → ${s.lastResult.teamName} ${priceText(s.lastResult.price)}`}
          </span>
        ) : (
          <span className="text-indigo-200/80">No results yet</span>
        )}
        {earlier.map((p) => (
          <span key={p.id} className="hidden truncate border-l border-white/15 pl-6 xl:inline">
            SOLD {p.name} → {p.teamName} {priceText(p.price)}
          </span>
        ))}
        {squads && <span className="ml-auto shrink-0 text-indigo-200/80">Total spent <strong className="text-white">{money(squads.summary.spent)}</strong></span>}
      </footer>

      <SoldSplash s={s} />
    </Screen>
  )
}

const SHOW_BIDS_KEY = 'shuttlex.display.showBids'
const readShowBids = () => {
  try {
    return localStorage.getItem(SHOW_BIDS_KEY) !== 'off'
  } catch {
    return true
  }
}

/** Room bidding: the player being bid on (can be hidden on this screen), what has been sold and what each team has left. */
function SalesBoard({ s, squads, connection, motion, onMotion }: { s: LiveSnapshot; squads: Squads | undefined; connection: Connection; motion: boolean; onMotion(): void }) {
  const [showBids, setShowBids] = useState(readShowBids)
  const bidding = showBids && !!s.lot
  const sales = latestSales(squads).slice(0, 6)
  const toggleBids = () => {
    setShowBids(!showBids)
    try {
      localStorage.setItem(SHOW_BIDS_KEY, showBids ? 'off' : 'on')
    } catch {
      // Private mode: the choice lasts until the page is reloaded.
    }
  }
  const many = s.teams.length > 8
  if (bidding) {
    return (
      <Screen>
        {motion && <DriftingShuttles />}
        <ScreenHeader s={s} connection={connection} motion={motion} onMotion={onMotion}>
          <button type="button" onClick={toggleBids} className={SCREEN_BUTTON}>
            Hide bids
          </button>
        </ScreenHeader>
        <NowBidding s={s} motion={motion} />
        <ul aria-label="Purse left" className={cn('relative grid shrink-0 gap-2 px-8 py-5', many ? 'grid-cols-6' : 'auto-cols-fr grid-flow-col')}>
          {s.teams.map((t) => {
            const leading = s.lot?.leaderOwnerId === t.ownerId
            return (
              <li key={t.ownerId} style={{ borderTopColor: leading ? 'var(--color-gold)' : teamColor(s.teams, t.ownerId) }} className={cn('min-w-0 rounded-xl border-t-[6px] bg-stage-panel px-4 py-2.5', leading && 'ring-2 ring-gold')}>
                <p className="truncate font-tv text-[clamp(1rem,1.3vw,1.8rem)] font-bold uppercase leading-tight">{t.teamName}</p>
                <p className="font-tv text-[clamp(1.4rem,2vw,2.8rem)] font-extrabold leading-tight">{money(t.balance)}</p>
              </li>
            )
          })}
        </ul>
        <SoldSplash s={s} />
      </Screen>
    )
  }
  return (
    <Screen>
      {motion && <DriftingShuttles />}
      <ScreenHeader s={s} connection={connection} motion={motion} onMotion={onMotion}>
        <button type="button" onClick={toggleBids} className={SCREEN_BUTTON}>
          {showBids ? 'Hide bids' : 'Show bids'}
        </button>
      </ScreenHeader>
      <main className="relative grid min-h-0 flex-1 grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-8 px-8 pb-8">
        <section className="flex min-h-0 flex-col">
          <h2 className="mb-3 font-tv text-2xl font-bold uppercase text-gold">Latest sales</h2>
          {sales.length === 0 ? (
            <p className="flex flex-1 items-center justify-center rounded-[18px] bg-stage-panel font-tv text-4xl font-bold uppercase text-indigo-200/80">{s.stage === 'SETUP' ? 'The auction starts soon' : 'No sales yet'}</p>
          ) : (
            <ol className="grid min-h-0 flex-1 grid-rows-[2fr_repeat(5,minmax(0,1fr))] gap-2">
              {sales.map((p, i) =>
                i === 0 ? (
                  <li key={p.id} className="sale-new flex min-h-0 items-center gap-6 rounded-2xl bg-gold p-4 pr-7 text-stage">
                    {p.photoUrl && <img src={p.photoUrl} alt="" className="aspect-square h-full rounded-xl object-cover" />}
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 font-tv text-[clamp(2rem,3.4vw,4.75rem)] font-extrabold uppercase leading-[0.95]">{p.name}</p>
                      <p className="mt-2 truncate text-[clamp(1.1rem,1.5vw,2.1rem)] font-bold leading-tight">{p.teamName}</p>
                    </div>
                    <p className="shrink-0 font-tv text-[clamp(2.5rem,4vw,5.75rem)] font-extrabold leading-none">{priceText(p.price)}</p>
                  </li>
                ) : (
                  <li key={p.id} className="flex min-h-0 items-center gap-6 rounded-xl bg-stage-panel px-7">
                    <p className="min-w-0 flex-1 truncate font-tv text-[clamp(1.35rem,2vw,2.8rem)] font-bold uppercase leading-tight">{p.name}</p>
                    <p className="min-w-0 max-w-[34%] truncate text-[clamp(0.9rem,1.1vw,1.6rem)] text-indigo-200/80">{p.teamName}</p>
                    <p className="w-[21%] shrink-0 text-right font-tv text-[clamp(1.5rem,2.2vw,3.1rem)] font-extrabold leading-none">{priceText(p.price)}</p>
                  </li>
                ),
              )}
            </ol>
          )}
        </section>
        <section className="flex min-h-0 flex-col">
          <h2 className="mb-3 font-tv text-2xl font-bold uppercase text-gold">Purse left</h2>
          <ul className={cn('grid min-h-0 flex-1 auto-rows-fr gap-2', many && 'grid-cols-2')}>
            {s.teams.map((t) => (
              <li key={t.ownerId} style={{ borderLeftColor: teamColor(s.teams, t.ownerId) }} className={cn('flex min-h-0 min-w-0 rounded-xl border-l-[6px] bg-stage-panel px-5', many ? 'flex-col justify-center' : 'items-center justify-between gap-4')}>
                <span className="truncate font-tv text-[clamp(1.25rem,1.8vw,2.5rem)] font-bold uppercase leading-tight">{t.teamName}</span>
                <span className="shrink-0 font-tv text-[clamp(1.5rem,2.3vw,3.25rem)] font-extrabold leading-none">{money(t.balance)}</span>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <SoldSplash s={s} />
    </Screen>
  )
}

/** The player on the block in the middle of the screen, with the highest bid so far beside them. */
function NowBidding({ s, motion }: { s: LiveSnapshot; motion: boolean }) {
  const lot = s.lot!
  const players = lot.secondPlayer ? [lot.player, lot.secondPlayer] : [lot.player]
  return (
    <section aria-label="Now bidding" className="relative grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-8 px-8">
      <div className="min-w-0">
        <p className="font-tv text-[clamp(1.25rem,1.7vw,2.4rem)] font-bold uppercase text-gold">Now bidding</p>
        <h2 className="mt-1 break-words font-tv text-[clamp(2.25rem,4.6vw,6.25rem)] font-extrabold uppercase leading-[0.95]">{players.map((p) => p.name).join(' & ')}</h2>
        <p className="mt-4 text-[clamp(1.1rem,1.4vw,2rem)] text-indigo-200/80">{playerGroup(lot.player)}</p>
        <p className="text-[clamp(1.1rem,1.4vw,2rem)] text-indigo-200/80">Base price {money(lot.basePrice)}</p>
      </div>
      <div className="flex justify-center gap-4">
        {players.map((p) => (
          <CrestPhoto key={p.id} player={p} motion={motion} hitKey={`${lot.id}:${lot.currentBid}`} className={players.length > 1 ? 'h-[38vh] max-w-[20vw]' : 'h-[62vh] max-w-[36vw]'} />
        ))}
      </div>
      <div key={lot.currentBid} className="sale-new min-w-0">
        <p className="font-tv text-[clamp(1.25rem,1.7vw,2.4rem)] font-bold uppercase text-gold">Highest bid</p>
        <p className="font-tv text-[clamp(3rem,6.2vw,8.5rem)] font-extrabold leading-none text-gold">{lot.currentBid === null ? 'No bids' : money(lot.currentBid)}</p>
        {lot.leaderTeamName && (
          <p className="mt-3 flex items-baseline gap-3 font-tv text-[clamp(1.6rem,2.9vw,4rem)] font-bold uppercase leading-none">
            <span aria-hidden="true" style={{ backgroundColor: teamColor(s.teams, lot.leaderOwnerId) }} className="size-[0.6em] shrink-0 rounded-[3px]" />
            <span className="min-w-0 break-words">{lot.leaderTeamName}</span>
          </p>
        )}
      </div>
    </section>
  )
}

function ScreenHeader({ s, connection, motion, onMotion, children }: { s: LiveSnapshot; connection: Connection; motion: boolean; onMotion(): void; children?: React.ReactNode }) {
  return (
    <header className="relative flex items-center gap-5 px-8 pb-5 pt-6">
      <h1 className="min-w-0 flex-1 truncate font-tv text-4xl font-bold uppercase">{s.name}</h1>
      {connection !== 'live' && <span className="shrink-0 animate-pulse rounded-full bg-amber-500/20 px-3 py-1 text-sm font-bold text-amber-300">RECONNECTING</span>}
      {children}
      <button type="button" onClick={onMotion} className={SCREEN_BUTTON}>
        {motion ? 'Stop animation' : 'Play animation'}
      </button>
      <FullscreenButton />
    </header>
  )
}

function Count({ n, label, gold }: { n: string | number; label: string; gold?: boolean }) {
  return (
    <span className="shrink-0 text-sm text-indigo-200/80">
      <strong className={cn('font-tv text-2xl font-extrabold', gold ? 'text-gold' : 'text-white')}>{n}</strong> {label}
    </span>
  )
}

function Screen({ children }: { children: React.ReactNode }) {
  return <div className="relative flex h-dvh flex-col overflow-hidden bg-stage text-white">{children}</div>
}

const SCREEN_BUTTON = 'shrink-0 rounded-lg border border-white/20 px-3 py-1.5 text-sm text-slate-300 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-gold'

function FullscreenButton() {
  const [full, setFull] = useState(false)
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])
  if (full || !document.fullscreenEnabled) return null
  return (
    <button
      type="button"
      onClick={() => void document.documentElement.requestFullscreen()}
      className={SCREEN_BUTTON}
    >
      Full screen
    </button>
  )
}

function PlayerPhoto({ player, className }: { player: Pick<LivePlayer, 'name' | 'photoUrl'>; className?: string }) {
  if (player.photoUrl) return <img src={player.photoUrl} alt="" className={cn('rounded-[18px] object-cover', className)} />
  return <div className={cn('flex items-center justify-center rounded-[18px] bg-stage-panel font-tv text-7xl font-extrabold text-indigo-200/60', className)}>{teamInitials(player.name)}</div>
}

function OnTheBlock({ s }: { s: LiveSnapshot }) {
  const lot = s.lot!
  const players = lot.secondPlayer ? [lot.player, lot.secondPlayer] : [lot.player]
  const ms = useCountdown(s)
  const secs = ms === null ? null : Math.ceil(ms / 1000)
  const ended = ms === 0 && !s.paused
  const urgent = !s.paused && secs !== null && secs <= 5
  const pair = players.length > 1
  return (
    <div className="grid min-h-0 w-full grid-cols-[21%_minmax(0,1fr)_33%] gap-5">
      <div className="flex min-h-0 flex-col gap-4">
        {players.map((p) => (
          <PlayerPhoto key={p.id} player={p} className="min-h-0 w-full flex-1" />
        ))}
      </div>
      <div className="flex min-h-0 min-w-0 flex-col gap-6 overflow-hidden">
        {players.map((p) => (
          <div key={p.id}>
            <div className="flex flex-wrap gap-2 text-sm font-bold uppercase">
              <span className="rounded-full bg-gold px-3 py-1 text-stage">Player {p.number}</span>
              <span className="rounded-full border border-white/25 px-3 py-1">
                {playerGroup(p)}
              </span>
              {(p.profile?.plays ?? [p.city]).filter(Boolean).map((x) => (
                <span key={x} className="rounded-full border border-white/25 px-3 py-1">
                  {x}
                </span>
              ))}
            </div>
            <h2 className={cn('mt-4 break-words font-tv font-extrabold uppercase leading-[0.95]', pair ? 'text-[clamp(2.5rem,4.5vw,5rem)]' : 'text-[clamp(3rem,6vw,7.5rem)]')}>{p.name}</h2>
          </div>
        ))}
        <dl className="flex flex-wrap gap-x-10 gap-y-3">
          {(
            [
              ['Age', !pair && lot.player.profile?.age],
              ['State rank', !pair && lot.player.profile?.rank && `#${lot.player.profile.rank}`],
              ['Win–loss', !pair && lot.player.profile?.record],
              ['Base price', shortMoney(lot.basePrice)],
            ] as const
          )
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="flex flex-col-reverse">
                <dt className="text-indigo-200/80">{k}</dt>
                <dd className="font-tv text-4xl font-extrabold">{v}</dd>
              </div>
            ))}
        </dl>
        {!pair && lot.player.profile?.season && (
          <p className="mt-auto rounded-[18px] bg-stage-panel px-5 py-4 text-lg">
            <strong>Last season:</strong> {lot.player.profile.season}
          </p>
        )}
        {lot.pick === 'PAIR' && <p className="mt-auto rounded-[18px] bg-stage-panel px-5 py-4 text-lg">Doubles pair · requested by {lot.pickedByTeamName}</p>}
      </div>
      <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[18px] bg-stage-panel p-6">
        <p className="text-sm uppercase tracking-widest text-indigo-200/80">Current bid</p>
        <p className="font-tv text-[clamp(3.5rem,7vw,8.5rem)] font-extrabold leading-none text-gold">{lot.currentBid === null ? '—' : money(lot.currentBid)}</p>
        <p className="mt-2 break-words font-tv text-4xl font-bold uppercase">{lot.leaderTeamName ?? 'Waiting for bids'}</p>
        <div className="mt-auto pt-4">
          {secs !== null && (
            <div role="timer" className={s.paused ? 'text-indigo-200/80' : urgent ? 'text-red-400' : 'text-gold'}>
              <div className="flex items-end justify-between font-tv font-bold uppercase">
                <span className="text-2xl">{s.paused ? 'Paused' : ended ? 'Time up' : urgent && lot.leaderOwnerId ? 'Going twice' : secs <= 10 && lot.leaderOwnerId ? 'Going once' : 'Bidding open'}</span>
                <span className="text-6xl leading-none">
                  {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
                </span>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-current" style={{ width: `${Math.min(100, ((ms ?? 0) / (s.countdownSeconds * 1000)) * 100)}%` }} />
              </div>
            </div>
          )}
          {lot.bids.length > 1 && (
            <p className="mt-3 line-clamp-2 text-sm text-indigo-200/80">
              Last bids:{' '}
              {lot.bids
                .slice(1, 4)
                .map((b) => `${b.teamName} ${shortMoney(b.amount)}`)
                .join(' · ')}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

function Between({ s, squads }: { s: LiveSnapshot; squads: Squads | undefined }) {
  const r = s.lastResult
  return (
    <div className="grid min-h-0 w-full flex-1 grid-rows-[auto_minmax(0,1fr)] gap-6">
      <div className="rounded-[18px] bg-stage-panel p-8 text-center">
        <p className="font-tv text-6xl font-extrabold uppercase">
          {s.stage === 'SETUP' ? 'The auction starts soon' : s.stage === 'COMPLETED' ? 'Auction complete' : s.turn ? `${s.turn.teamName} is choosing the next lot…` : 'Next player coming up…'}
        </p>
        {r && s.stage !== 'SETUP' && (
          <p className="mt-4 text-2xl text-slate-300">
            Last: #{r.player.number} {r.player.name}
            {r.secondPlayer && ` & #${r.secondPlayer.number} ${r.secondPlayer.name}`} —{' '}
            {r.result === 'SOLD' ? (
              <>
                sold to <strong className="text-white">{r.teamName}</strong> for <strong className="text-gold">{money(r.price)}</strong>
              </>
            ) : (
              'unsold'
            )}
          </p>
        )}
      </div>
      {squads && squads.summary.topBuys.length > 0 && (
        <div className="min-h-0 overflow-hidden rounded-[18px] bg-stage-panel p-6">
          <h2 className="mb-4 text-sm font-medium uppercase tracking-widest text-slate-400">Top buys</h2>
          <ol className="space-y-3">
            {squads.summary.topBuys.map((b, i) => (
              <li key={b.playerId} className="flex items-center gap-4 text-2xl">
                <span className="w-8 text-slate-500">{i + 1}</span>
                <PlayerPhoto player={b} className="size-14 text-xl" />
                <span className="min-w-0 flex-1 truncate">
                  {b.name} <span className="text-slate-400">→ {b.teamName}</span>
                </span>
                <span className="font-semibold tabular-nums text-gold">{money(b.price)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}
