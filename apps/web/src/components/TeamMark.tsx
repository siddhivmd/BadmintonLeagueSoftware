import { cn } from './ui'

const COLORS = ['#1d4ed8', '#c2410c', '#047857', '#be185d', '#6d28d9', '#a16207', '#0e7490', '#4d7c0f']

/** A team's colour comes from its place in the auction's team list, so it is the same on every live screen. */
export const teamColor = (teams: { ownerId: string }[], ownerId: string | null | undefined) => {
  const i = teams.findIndex((t) => t.ownerId === ownerId)
  return i < 0 ? '#64748b' : COLORS[i % COLORS.length]
}

/** First and last word: "Drop Shot Kings" -> DK. */
export const teamInitials = (name: string) => {
  const words = name.trim().split(/\s+/)
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase()
}

export function TeamMark({ name, color, className }: { name: string; color: string; className?: string }) {
  return (
    <span aria-hidden="true" style={{ backgroundColor: color }} className={cn('inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-extrabold text-white', className)}>
      {teamInitials(name)}
    </span>
  )
}

export function TeamDot({ color }: { color: string }) {
  return <span aria-hidden="true" style={{ backgroundColor: color }} className="size-2.5 shrink-0 rounded-[3px]" />
}
