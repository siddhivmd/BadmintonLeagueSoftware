import type { CSSProperties } from 'react'
import { WHEEL_SPIN_MS, latestSales, type Sale } from '../lib/live'
import type { LivePlayer, LiveSnapshot, LiveTeam, Squads } from '../lib/types'
import { RacketCrest } from './Court'
import { teamColor, teamInitials } from './TeamMark'
import { cn } from './ui'

/** "MH 20 Bad Boys" -> two lines of about the same length. */
function twoLines(name: string) {
  const words = name.split(' ')
  let best = [name]
  let width = name.length
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')]
    const w = Math.max(...lines.map((l) => l.length))
    if (w < width) [best, width] = [lines, w]
  }
  return best
}

/**
 * The wheel itself: one slice per team still waiting for an Elite player. The server has already
 * drawn the winner, so the wheel turns to it. It always comes to rest under the pointer.
 */
function Wheel({ teams, all, winnerId, player }: { teams: LiveTeam[]; all: LiveTeam[]; winnerId: string | null; player: Pick<LivePlayer, 'name' | 'photoUrl'> }) {
  const slice = 360 / teams.length
  const point = (deg: number, r: number) => {
    const a = ((deg - 90) * Math.PI) / 180
    return `${r * Math.cos(a)} ${r * Math.sin(a)}`
  }
  const winner = teams.findIndex((t) => t.ownerId === winnerId)
  return (
    <svg viewBox="-520 -550 1040 1075" role="img" aria-label={`Wheel with ${teams.map((t) => t.teamName).join(', ')}`} className="max-h-full max-w-full">
      <defs>
        <clipPath id="wheel-logo">
          <circle r="58" />
        </clipPath>
        <clipPath id="wheel-hub">
          <circle r="165" />
        </clipPath>
      </defs>
      <circle r="515" fill="var(--color-gold)" />
      <g key={winnerId ?? 'rest'} className={winner >= 0 ? 'wheel-spin' : undefined} style={winner >= 0 ? ({ '--turn': `${360 * 7 - winner * slice}deg`, '--spin': `${WHEEL_SPIN_MS - 900}ms` } as CSSProperties) : undefined}>
        {teams.map((t, i) => {
          const lines = twoLines(t.teamName)
          const size = Math.min(46, (560 / teams.length + 160) / (Math.max(...lines.map((l) => l.length)) * 0.5))
          return (
            <g key={t.ownerId}>
              <path d={`M0 0L${point((i - 0.5) * slice, 495)}A495 495 0 0 1 ${point((i + 0.5) * slice, 495)}Z`} fill={teamColor(all, t.ownerId)} stroke="var(--color-stage)" strokeWidth="5" />
              <g transform={`rotate(${i * slice})`}>
                <g transform="translate(0 -405)">
                  <circle r="63" fill="#fff" />
                  {t.logoUrl ? (
                    <image href={t.logoUrl} x="-58" y="-58" width="116" height="116" preserveAspectRatio="xMidYMid slice" clipPath="url(#wheel-logo)" />
                  ) : (
                    <text y="16" textAnchor="middle" fontSize="46" className="fill-stage font-tv font-extrabold">
                      {teamInitials(t.teamName)}
                    </text>
                  )}
                </g>
                {lines.map((l, n) => (
                  <text key={l} y={-296 + n * size} textAnchor="middle" fontSize={size} className="fill-white font-tv font-extrabold uppercase">
                    {l}
                  </text>
                ))}
              </g>
            </g>
          )
        })}
      </g>
      <circle r="177" fill="var(--color-gold)" />
      <circle r="165" fill="var(--color-stage-panel)" />
      {player.photoUrl ? (
        <image href={player.photoUrl} x="-165" y="-165" width="330" height="330" preserveAspectRatio="xMidYMid slice" clipPath="url(#wheel-hub)" />
      ) : (
        <text y="42" textAnchor="middle" fontSize="120" className="fill-white font-tv font-extrabold">
          {teamInitials(player.name)}
        </text>
      )}
      <path d="M-36-548H36L0-462Z" fill="#fff" stroke="var(--color-stage)" strokeWidth="6" strokeLinejoin="round" />
    </svg>
  )
}

/** Big screen during the Elite round: who is next, the wheel, and which team has which Elite player. */
export function EliteDraw({ s, squads, spin, motion }: { s: LiveSnapshot; squads: Squads | undefined; spin: Sale | null; motion: boolean }) {
  const wheel = s.wheel
  const player = spin?.player ?? wheel?.next ?? null
  const onWheel = spin?.wheelOwnerIds ?? wheel?.ownerIds ?? []
  const teams = s.teams.filter((t) => onWheel.includes(t.ownerId))
  const own = !spin && s.teams.find((t) => t.ownerId === wheel?.next?.ownTeamId)
  const elite = latestSales(squads).filter((p) => p.category === 'ELITE')
  return (
    <main className="relative grid min-h-0 flex-1 grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-10 px-8 pb-8">
      <section aria-label="Elite wheel" className="flex min-h-0 items-center justify-center">
        {!player ? (
          <p className="text-center font-tv text-6xl font-extrabold uppercase">Every Elite player has a team</p>
        ) : own || teams.length < 2 ? (
          <CrestPhoto player={player} motion={motion} className="h-[88%]" />
        ) : (
          <Wheel teams={teams} all={s.teams} winnerId={spin?.ownerId ?? null} player={player} />
        )}
      </section>
      <section className="flex min-h-0 flex-col gap-6">
        {player && (
          <div aria-live="polite">
            <p className="font-tv text-3xl font-bold uppercase text-gold">{spin ? 'Which team?' : 'Next Elite player'}</p>
            <h2 className="line-clamp-2 font-tv text-[clamp(2.75rem,5vw,6.5rem)] font-extrabold uppercase leading-[0.95]">{player.name}</h2>
            {own && <p className="mt-2 text-[clamp(1.1rem,1.5vw,2.1rem)]">Owner of {own.teamName}, so goes to their own team</p>}
            {!spin && !own && teams.length === 1 && <p className="mt-2 text-[clamp(1.1rem,1.5vw,2.1rem)]">Last team left: {teams[0].teamName}</p>}
          </div>
        )}
        <ul className="grid min-h-0 flex-1 auto-rows-fr gap-2">
          {s.teams.map((t) => {
            const got = elite.filter((p) => p.ownerId === t.ownerId)
            return (
              <li key={t.ownerId} style={{ borderLeftColor: teamColor(s.teams, t.ownerId) }} className="flex min-h-0 items-center gap-4 rounded-xl border-l-[6px] bg-stage-panel px-5">
                {got[0]?.photoUrl && <img src={got[0].photoUrl} alt="" className="aspect-square h-[80%] rounded-lg object-cover" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[clamp(0.9rem,1.1vw,1.5rem)] leading-tight text-indigo-200/80">{t.teamName}</span>
                  <span className={cn('block truncate font-tv text-[clamp(1.25rem,1.9vw,2.6rem)] font-bold uppercase leading-tight', !got.length && 'text-indigo-200/80')}>{got.map((p) => p.name).join(', ') || 'Waiting'}</span>
                </span>
              </li>
            )
          })}
        </ul>
      </section>
    </main>
  )
}

/** A square player photo with crossed rackets behind it. `hitKey` replays the racket hit when it changes. */
export function CrestPhoto({ player, motion, hitKey, className }: { player: Pick<LivePlayer, 'name' | 'photoUrl'>; motion: boolean; hitKey?: string; className?: string }) {
  return (
    <div className={cn('relative flex aspect-square min-w-0 max-w-full items-center justify-center', className)}>
      <RacketCrest key={hitKey} hit={motion && hitKey !== undefined} className="absolute inset-0 size-full" />
      {player.photoUrl ? (
        <img src={player.photoUrl} alt="" className="relative aspect-square h-[66%] rounded-[28px] border-4 border-gold object-cover" />
      ) : (
        <div className="relative flex aspect-square h-[66%] items-center justify-center rounded-[28px] border-4 border-gold bg-stage-panel font-tv text-9xl font-extrabold text-indigo-200/80">{teamInitials(player.name)}</div>
      )}
    </div>
  )
}
