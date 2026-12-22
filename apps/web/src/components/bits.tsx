import type { ReactNode } from 'react'
import { Card, cn } from './ui'

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: string; tone?: string }) {
  return (
    <Card className="px-4 py-3">
      <p className="text-[13px] text-slate-500">{label}</p>
      <p className={cn('mt-0.5 text-[22px] font-bold leading-tight', tone)}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
    </Card>
  )
}

export function Meter({ pct, color, className }: { pct: number; color: string; className?: string }) {
  return (
    <div className={cn('h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800', className)} aria-hidden="true">
      <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, backgroundColor: color }} />
    </div>
  )
}

export function Star({ on, name, onClick }: { on: boolean; name: string; onClick(): void }) {
  return (
    <button type="button" aria-pressed={on} aria-label={`${on ? 'Remove' : 'Add'} ${name} ${on ? 'from' : 'to'} your watchlist`} onClick={onClick} className={cn('size-9 shrink-0 rounded-[10px] text-lg leading-none hover:bg-slate-100 dark:hover:bg-slate-800', on ? 'text-amber-600' : 'text-slate-400')}>
      {on ? '★' : '☆'}
    </button>
  )
}
