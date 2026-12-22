import { useState } from 'react'
import { cn } from './ui'

const KEY = 'shuttlex.display.motion'

/** Whether the moving shuttlecocks and rackets are on for this screen. Remembered on this computer. */
export function useCourtMotion() {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(KEY) !== 'off'
    } catch {
      return true
    }
  })
  const toggle = () => {
    setOn(!on)
    try {
      localStorage.setItem(KEY, on ? 'off' : 'on')
    } catch {
      // Private mode: the choice lasts until the page is reloaded.
    }
  }
  return [on, toggle] as const
}

/** A shuttlecock pointing down (cork at the bottom), drawn around 0,0. */
function ShuttleShape() {
  return (
    <>
      <path d="M-26-44-9 14H9L26-44Q13-36 0-44-13-36-26-44Z" fill="#fff" />
      <path d="M-13-40-5 14M0-44V14M13-40 5 14M-20-22Q0-14 20-22M-15-6Q0 0 15-6" fill="none" stroke="#94a3c8" strokeWidth="2.5" />
      <path d="M-11 13H11V20A11 11 0 0 1-11 20Z" fill="#fff" />
      <path d="M-11 13H11V18H-11Z" fill="var(--color-gold)" />
    </>
  )
}

/** A racket standing upright: head at the top, end of the grip at 0,0. */
function RacketShape() {
  return (
    <>
      <path d="M-34-330V-222M-17-346V-206M0-350V-200M17-346V-206M34-330V-222M-48-300H48M-52-275H52M-48-250H48M-38-225H38M-38-325H38" stroke="#dbe6fe" strokeWidth="2" opacity="0.7" />
      <ellipse cx="0" cy="-275" rx="55" ry="77" fill="none" stroke="var(--color-gold)" strokeWidth="10" />
      <path d="M0-198V-90" stroke="#dbe6fe" strokeWidth="8" />
      <rect x="-10" y="-96" width="20" height="98" rx="8" fill="#d99a1b" />
    </>
  )
}

/** Shuttlecocks falling slowly behind the page. Purely decorative. */
export function DriftingShuttles() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {[6, 24, 45, 67, 88].map((left, i) => (
        <svg key={left} viewBox="-50 -50 100 100" className="shuttle-drift absolute top-0 size-[9vh]" style={{ left: `${left}%`, animationDelay: `${-i * 5.3}s`, animationDuration: `${20 + (i % 3) * 5}s` }}>
          <ShuttleShape />
        </svg>
      ))}
    </div>
  )
}

/**
 * Two crossed rackets behind a photo. Give it a new `key` to play the hit again: the rackets
 * swing and a shuttlecock flies over the top. Without motion it is just the crossed rackets.
 */
export function RacketCrest({ hit, className }: { hit?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 600 600" aria-hidden="true" className={cn('pointer-events-none overflow-visible', className)}>
      <g transform="translate(48 572) rotate(45) scale(2.3)">
        <g className={hit ? 'racket-hit' : undefined}>
          <RacketShape />
        </g>
      </g>
      <g transform="translate(552 572) rotate(-45) scale(2.3)">
        <g className={hit ? 'racket-hit racket-hit-left' : undefined}>
          <RacketShape />
        </g>
      </g>
      {hit && (
        <g className="shuttle-hit">
          <g transform="scale(1.3)">
            <ShuttleShape />
          </g>
        </g>
      )}
    </svg>
  )
}
