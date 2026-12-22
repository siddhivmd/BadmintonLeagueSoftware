import { TeamMark } from './TeamMark'
import { cn } from './ui'

/** Demo brand mark. "ShuttleX" is a placeholder product name. */
export function Logo({ compact = false, inverted = false }: { compact?: boolean; inverted?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <img src="/favicon.svg" alt="" className="size-8" />
      {!compact && (
        <span className={`text-base font-bold tracking-tight ${inverted ? 'text-white' : ''}`}>
          Shuttle<span className={inverted ? 'text-brand-300' : 'text-brand-600'}>X</span>
          <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
            Demo
          </span>
        </span>
      )}
    </span>
  )
}

export function OrgLogo({ src, name, size = 'md', color = '#64748b' }: { src: string | null; name: string; color?: string; size?: 'sm' | 'md' | 'lg' }) {
  const dims = { sm: 'size-7', md: 'size-10', lg: 'size-16' }[size]
  if (!src) return <TeamMark name={name} color={color} className={cn(dims, size !== 'sm' && 'text-sm!')} />
  return <img src={src} alt={`${name} logo`} className={`${dims} shrink-0 rounded-lg object-cover`} />
}
