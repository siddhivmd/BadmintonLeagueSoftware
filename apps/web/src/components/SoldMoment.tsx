import { useEffect, useState } from 'react'
import { money } from '../lib/format'
import type { Sale } from '../lib/live'
import type { LiveSnapshot } from '../lib/types'
import { RacketCrest } from './Court'
import { cn } from './ui'

const SPLASH_MS = 5000

/** An auction hammer that swings once and hits its block. With reduced motion it is simply shown resting on it. */
export function Gavel({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 400 260" aria-hidden="true" className={cn('overflow-visible', className)}>
      <ellipse className="gavel-ring" cx="130" cy="214" rx="120" ry="26" fill="none" stroke="var(--color-gold)" strokeWidth="6" />
      <g className="gavel-sparks" stroke="var(--color-gold)" strokeWidth="8" strokeLinecap="round">
        <path d="M46 188 16 168M34 214H0M214 188l30-20M226 214h34" />
      </g>
      <rect x="60" y="206" width="140" height="20" rx="8" fill="#b7791f" />
      <rect x="40" y="224" width="180" height="24" rx="10" fill="#8a5a14" />
      <g className="gavel-swing">
        <rect x="150" y="139" width="230" height="22" rx="11" fill="#d99a1b" />
        <rect x="352" y="134" width="34" height="32" rx="12" fill="#b7791f" />
        <rect x="94" y="100" width="72" height="100" fill="var(--color-gold)" />
        <rect x="84" y="94" width="92" height="24" rx="8" fill="#d99a1b" />
        <rect x="84" y="182" width="92" height="24" rx="8" fill="#d99a1b" />
      </g>
    </svg>
  )
}

/** The sale just made while this page is open, for a few seconds. Undoing a sale never replays an older one. */
function useNewSale(s: LiveSnapshot) {
  const at = s.lastResult?.at ?? ''
  const [seen, setSeen] = useState(at)
  const [sale, setSale] = useState<Sale | null>(null)
  if (at !== seen) {
    setSeen(at)
    setSale(at > seen && s.lastResult?.result === 'SOLD' ? s.lastResult : null)
  }
  useEffect(() => {
    if (!sale) return
    const t = setTimeout(() => setSale(null), SPLASH_MS)
    return () => clearTimeout(t)
  }, [sale])
  return [sale, () => setSale(null)] as const
}

/** Full-screen hammer and "SOLD" after each sale. Click or tap to close it early. */
export function SoldSplash({ s }: { s: LiveSnapshot }) {
  const [sale, close] = useNewSale(s)
  if (!sale) return null
  if (sale.wheelOwnerIds) {
    const logo = s.teams.find((t) => t.ownerId === sale.ownerId)?.logoUrl
    return (
      <div key={sale.at} role="status" onClick={close} className="sold-splash fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center gap-[3vh] bg-stage px-6 text-center text-white">
        <div className="relative flex aspect-square h-[50vh] max-w-[90vw] items-center justify-center">
          <RacketCrest hit className="absolute inset-0 size-full" />
          {sale.player.photoUrl && <img src={sale.player.photoUrl} alt="" className="relative aspect-square h-[66%] rounded-[28px] border-4 border-gold object-cover" />}
        </div>
        <p className="break-words font-tv text-[clamp(2rem,8vh,5.5rem)] font-extrabold uppercase leading-none">{sale.player.name}</p>
        <div className="sold-details flex max-w-full flex-wrap items-center justify-center gap-x-6 gap-y-2 font-tv font-extrabold uppercase leading-none text-gold">
          {logo && <img src={logo} alt="" className="size-[13vh] rounded-2xl object-cover" />}
          <p className="text-[clamp(2.25rem,10vh,7rem)]">{sale.teamName}</p>
        </div>
      </div>
    )
  }
  return (
    <div key={sale.at} role="status" onClick={close} className="sold-splash fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center gap-[3vh] bg-stage px-6 text-center text-white">
      <Gavel className="h-[26vh] max-w-[80vw]" />
      <p className="sold-stamp font-tv text-[min(26vh,38vw,18rem)] font-extrabold leading-[0.85] text-gold">SOLD</p>
      <div className="sold-details max-w-full">
        <p className="break-words font-tv text-[clamp(2rem,8vh,5.5rem)] font-extrabold uppercase leading-none">
          {sale.player.name}
          {sale.secondPlayer && ` & ${sale.secondPlayer.name}`}
        </p>
        <p className="mt-[2.5vh] flex flex-wrap items-baseline justify-center gap-x-6 gap-y-1 font-tv text-[clamp(1.5rem,6vh,4rem)] font-bold leading-none">
          <span>{sale.teamName}</span>
          <span className="text-gold">{money(sale.price)}</span>
        </p>
      </div>
    </div>
  )
}
