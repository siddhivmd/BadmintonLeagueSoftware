import type { AuctionMode, Batch, Category, Grade, PlayerStatus, Role, SkillLevel, Stage } from './types'

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
export const money = (n: number | null | undefined) => (n == null ? '—' : inr.format(n))

/** Short amounts for tight spaces: ₹46K, ₹2.92 L, ₹1.2 Cr. Rounds, so never use it for an amount being confirmed. */
export const shortMoney = (n: number) => {
  if (n >= 1e7) return `₹${+(n / 1e7).toFixed(2)} Cr`
  if (n >= 99_950) return `₹${(n / 1e5).toFixed(2)} L`
  if (n >= 1000) return `₹${+(n / 1000).toFixed(1)}K`
  return `₹${n}`
}

export const ROLE_LABELS: Record<Role, string> = { ADMIN: 'Admin', AUCTIONEER: 'Auctioneer', OWNER: 'Owner' }

export const STAGE_LABELS: Record<Stage, string> = {
  SETUP: 'Setup',
  ELITE: 'Elite auction',
  NORMAL: 'Normal auction',
  UNSOLD_ROUND: 'Unsold round',
  COMPLETED: 'Completed',
}

/** Owners-choose auctions run one main round (stored as NORMAL) over every player. */
export const stageLabel = (stage: Stage, mode?: AuctionMode) => (mode === 'OWNERS_CHOOSE' && stage === 'NORMAL' ? 'Main round' : STAGE_LABELS[stage])

export const CATEGORY_LABELS: Record<Category, string> = { ELITE: 'Elite', NORMAL: 'Normal' }
export const GRADE_LABELS: Record<Grade, string> = { A_PLUS: 'A+', A: 'A', B: 'B' }
/** How a player is described: their grade when the auction uses grades, otherwise category and batch. */
export const playerGroup = (p: { category: Category; batch: Batch; grade: Grade | null }) => (p.grade ? (p.category === 'ELITE' ? 'Elite' : `Category ${GRADE_LABELS[p.grade]}`) : `${CATEGORY_LABELS[p.category]} · Batch ${p.batch}`)
/** A price of 0 only comes from the Elite wheel. */
export const priceText = (n: number | null) => (n === 0 ? 'Elite draw' : money(n))
export const STATUS_LABELS: Record<PlayerStatus, string> = { AVAILABLE: 'Available', SOLD: 'Sold', UNSOLD: 'Unsold', WITHDRAWN: 'Withdrawn' }
export const SKILL_LABELS: Record<SkillLevel, string> = { BEGINNER: 'Beginner', INTERMEDIATE: 'Intermediate', ADVANCED: 'Advanced', PROFESSIONAL: 'Professional' }
export const TSHIRT_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'] as const

export const dateTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—')

/** Only same-site relative paths are allowed as post-login redirects (no open redirects). */
export const safeNext = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//') ? next : '/')
