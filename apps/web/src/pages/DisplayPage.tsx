import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router'
import { Logo } from '../components/Logo'
import { cn } from '../components/ui'
import { errorMessage } from '../lib/api'
import { CATEGORY_LABELS, money, stageLabel } from '../lib/format'
import { useCountdown, useDisplay } from '../lib/live'
import type { LivePlayer, LiveSnapshot, Squads } from '../lib/types'

/**
 * Read-only big screen for the venue projector, opened from a secret link (no login).
 * Everything shown here is public within the auction.
 */
export function DisplayPage() {
  const { token = '' } = useParams()
  const { snapshot: s, squads, venue, connection, isLoading, error } = useDisplay(token)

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

  return (
    <Screen>
      <header className="flex items-center gap-6 border-b border-white/10 px-8 py-4">
        <Logo inverted />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-semibold">{s.name}</h1>
          {venue && <p className="truncate text-sm text-slate-400">{venue}</p>}
        </div>
        <span className="rounded-full bg-brand-500/20 px-4 py-1 text-lg font-medium text-brand-300">{stageLabel(s.stage, s.mode)}</span>
        <span className={cn('size-3 rounded-full', connection === 'live' ? 'bg-brand-400' : 'animate-pulse bg-amber-400')} title={connection} />
        <FullscreenButton />
      </header>

      <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_26rem] gap-6 p-6">
        <section className="flex min-h-0 flex-col gap-6">
          {s.lot ? <OnTheBlock s={s} /> : <Between s={s} squads={squads} />}
        </section>
        <aside className="min-h-0 overflow-hidden rounded-2xl bg-white/5 p-4">
          <h2 className="mb-3 px-2 text-sm font-medium uppercase tracking-widest text-slate-400">Teams</h2>
          <ul className="space-y-2">
            {s.teams.map((t) => {
              const leading = s.lot?.leaderOwnerId === t.ownerId
              return (
                <li key={t.ownerId} className={cn('flex items-center gap-3 rounded-xl px-3 py-3 transition-colors', leading ? 'bg-brand-500/25 ring-2 ring-brand-400' : 'bg-white/5')}>
                  <img src={t.logoUrl || '/demo/teams/default.svg'} alt="" className="size-11 shrink-0 rounded-lg object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-lg font-semibold">{t.teamName}</p>
                    <p className="text-sm text-slate-400">
                      {t.players} player{t.players === 1 ? '' : 's'} · {t.elite} Elite · {t.batchA} Batch A
                    </p>
                  </div>
                  <p className="text-right text-xl font-semibold tabular-nums">{money(t.balance)}</p>
                </li>
              )
            })}
          </ul>
        </aside>
      </main>

      <footer className="flex gap-8 border-t border-white/10 px-8 py-3 text-lg text-slate-400">
        <span>
          Sold <strong className="text-white">{s.counts.sold}</strong>
        </span>
        <span>
          Unsold <strong className="text-white">{s.counts.unsold}</strong>
        </span>
        <span>
          Waiting <strong className="text-white">{s.counts.available}</strong>
        </span>
        {squads && (
          <span className="ml-auto">
            Total spent <strong className="text-white">{money(squads.summary.spent)}</strong>
          </span>
        )}
      </footer>

      <SoldSplash s={s} />
    </Screen>
  )
}

function Screen({ children }: { children: React.ReactNode }) {
  return <div className="flex h-dvh flex-col overflow-hidden bg-slate-950 text-white">{children}</div>
}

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
      className="rounded-lg border border-white/20 px-3 py-1.5 text-sm text-slate-300 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-brand-400"
    >
      Full screen
    </button>
  )
}

function PlayerPhoto({ player, className }: { player: Pick<LivePlayer, 'name' | 'photoUrl'>; className?: string }) {
  if (player.photoUrl) return <img src={player.photoUrl} alt="" className={cn('rounded-3xl object-cover', className)} />
  const initials = player.name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
  return <div className={cn('flex items-center justify-center rounded-3xl bg-brand-900 text-7xl font-bold text-brand-200', className)}>{initials}</div>
}

function OnTheBlock({ s }: { s: LiveSnapshot }) {
  const lot = s.lot!
  const players = lot.secondPlayer ? [lot.player, lot.secondPlayer] : [lot.player]
  const ms = useCountdown(s)
  const secs = ms === null ? null : Math.ceil(ms / 1000)
  const ended = ms === 0 && !s.paused
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6 rounded-2xl bg-white/5 p-8">
      <div className="flex min-h-0 flex-1 items-center gap-10">
        <div className={cn('flex h-full shrink-0 gap-4', players.length > 1 && 'max-h-80 flex-col')}>
          {players.map((p) => (
            <PlayerPhoto key={p.id} player={p} className={cn('aspect-square', players.length > 1 ? 'min-h-0 flex-1' : 'h-full max-h-80')} />
          ))}
        </div>
        <div className="min-w-0 flex-1 space-y-4">
          {lot.pick === 'PAIR' && <p className="text-2xl font-semibold text-brand-300">Doubles pair · requested by {lot.pickedByTeamName}</p>}
          {players.map((p) => (
            <div key={p.id}>
              <p className="text-2xl text-slate-400">#{p.number}</p>
              <h2 className={cn('font-bold leading-tight tracking-tight', players.length > 1 ? 'text-5xl' : 'text-6xl')}>{p.name}</h2>
              <div className="mt-3 flex flex-wrap gap-3 text-xl">
                <span className={cn('rounded-full px-4 py-1 font-semibold', p.category === 'ELITE' ? 'bg-amber-400 text-amber-950' : 'bg-white/15')}>{CATEGORY_LABELS[p.category]}</span>
                <span className="rounded-full bg-sky-500/25 px-4 py-1 font-semibold text-sky-200">Batch {p.batch}</span>
                {p.city && <span className="rounded-full bg-white/10 px-4 py-1">{p.city}</span>}
              </div>
            </div>
          ))}
          <p className="text-2xl text-slate-400">Base price {money(lot.basePrice)}</p>
        </div>
        {secs !== null && (
          <div className="shrink-0 text-center" role="timer">
            <div className={cn('font-mono text-9xl font-bold tabular-nums', s.paused ? 'text-slate-500' : ended || secs <= 5 ? 'text-red-400' : 'text-white')}>{ended ? 0 : secs}</div>
            <div className="text-xl uppercase tracking-widest text-slate-400">{s.paused ? 'Paused' : ended ? 'Time up' : 'seconds'}</div>
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-6 rounded-2xl bg-black/30 p-6">
        <div>
          <p className="text-lg uppercase tracking-widest text-slate-400">Current bid</p>
          <p className="text-7xl font-bold tabular-nums text-brand-300">{lot.currentBid === null ? '—' : money(lot.currentBid)}</p>
        </div>
        <div className="min-w-0">
          <p className="text-lg uppercase tracking-widest text-slate-400">Highest bidder</p>
          <p className="truncate text-5xl font-semibold">{lot.leaderTeamName ?? 'Waiting for bids'}</p>
        </div>
      </div>
    </div>
  )
}

function Between({ s, squads }: { s: LiveSnapshot; squads: Squads | undefined }) {
  const r = s.lastResult
  return (
    <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] gap-6">
      <div className="rounded-2xl bg-white/5 p-8 text-center">
        <p className="text-5xl font-bold">
          {s.stage === 'SETUP' ? 'The auction starts soon' : s.stage === 'COMPLETED' ? 'Auction complete' : s.turn ? `${s.turn.teamName} is choosing the next lot…` : 'Next player coming up…'}
        </p>
        {r && s.stage !== 'SETUP' && (
          <p className="mt-4 text-2xl text-slate-300">
            Last: #{r.player.number} {r.player.name}
            {r.secondPlayer && ` & #${r.secondPlayer.number} ${r.secondPlayer.name}`} —{' '}
            {r.result === 'SOLD' ? (
              <>
                sold to <strong className="text-white">{r.teamName}</strong> for <strong className="text-brand-300">{money(r.price)}</strong>
              </>
            ) : (
              'unsold'
            )}
          </p>
        )}
      </div>
      {squads && squads.summary.topBuys.length > 0 && (
        <div className="min-h-0 overflow-hidden rounded-2xl bg-white/5 p-6">
          <h2 className="mb-4 text-sm font-medium uppercase tracking-widest text-slate-400">Top buys</h2>
          <ol className="space-y-3">
            {squads.summary.topBuys.map((b, i) => (
              <li key={b.playerId} className="flex items-center gap-4 text-2xl">
                <span className="w-8 text-slate-500">{i + 1}</span>
                <PlayerPhoto player={b} className="size-14 rounded-xl text-xl" />
                <span className="min-w-0 flex-1 truncate">
                  {b.name} <span className="text-slate-400">→ {b.teamName}</span>
                </span>
                <span className="font-semibold tabular-nums text-brand-300">{money(b.price)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}

/** A short full-screen "SOLD" moment after each sale made while this screen is open. */
function SoldSplash({ s }: { s: LiveSnapshot }) {
  const seen = useRef(s.lastResult?.at ?? null)
  const [show, setShow] = useState<LiveSnapshot['lastResult']>(null)
  const r = s.lastResult
  useEffect(() => {
    if (!r || r.at === seen.current) return
    seen.current = r.at
    if (r.result !== 'SOLD') return
    const open = setTimeout(() => setShow(r), 0)
    const close = setTimeout(() => setShow(null), 4500)
    return () => {
      clearTimeout(open)
      clearTimeout(close)
    }
  }, [r])
  if (!show) return null
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/90 text-center motion-safe:animate-[fadein_200ms_ease-out]" role="status" aria-live="assertive">
      <p className="text-[10rem] font-black leading-none tracking-tight text-brand-400">SOLD</p>
      <p className="mt-6 text-5xl font-semibold">{show.player.name}
        {show.secondPlayer && ` & ${show.secondPlayer.name}`}
      </p>
      <p className="mt-4 text-4xl text-slate-300">
        to <strong className="text-white">{show.teamName}</strong> for <strong className="text-brand-300">{money(show.price)}</strong>
      </p>
    </div>
  )
}
