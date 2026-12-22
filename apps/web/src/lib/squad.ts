import type { LivePlayer, Player } from './types'

type Person = Pick<LivePlayer, 'id' | 'name' | 'gender' | 'profile'>

const CODES: Record<string, string> = { "Men's Singles": 'MS', "Women's Singles": 'WS', "Men's Doubles": 'MD', "Women's Doubles": 'WD', 'Mixed Doubles': 'XD' }
/** Match types a player is registered for, as short codes (MS, WS, MD, WD, XD). */
export const playCodes = (p: Pick<Person, 'profile'>) => (p.profile?.plays ?? []).map((x) => CODES[x] ?? x)
const plays = (p: Person, code: string) => playCodes(p).includes(code)

export const TIE = [
  { key: 'MS1', type: 'MS', label: "Men's singles" },
  { key: 'MS2', type: 'MS', label: "Men's singles" },
  { key: 'WS', type: 'WS', label: "Women's singles" },
  { key: 'MD', type: 'MD', label: "Men's doubles" },
  { key: 'XD', type: 'XD', label: 'Mixed doubles' },
] as const
const MAX_MATCHES = 2

/** Every pair in the squad that could play this doubles type. */
export function pairsFor<T extends Person>(squad: T[], type: string): [T, T][] {
  const who = squad.filter((p) => plays(p, type))
  const out: [T, T][] = []
  who.forEach((a, i) => who.slice(i + 1).forEach((b) => (type !== 'XD' || (a.gender && b.gender && a.gender !== b.gender)) && out.push([a, b])))
  return out
}

/** The line-up that covers the most matches, with nobody in more than two. */
export function bestLineup<T extends Person>(squad: T[]): { players: T[][]; covered: number } {
  const options = TIE.map((m) => (m.type === 'MD' || m.type === 'XD' ? (pairsFor(squad, m.type) as T[][]) : squad.filter((p) => plays(p, m.type)).map((p) => [p])))
  let best: { players: T[][]; covered: number } = { players: TIE.map(() => []), covered: 0 }
  const used = new Map<string, number>()
  const walk = (i: number, chosen: T[][], covered: number) => {
    if (covered > best.covered) best = { players: [...chosen, ...TIE.slice(chosen.length).map(() => [])], covered }
    if (i === TIE.length || covered + TIE.length - i <= best.covered) return
    for (const opt of options[i]) {
      if (opt.some((p) => (used.get(p.id) ?? 0) >= MAX_MATCHES)) continue
      // Two singles matches need two different players.
      if (TIE[i].key === 'MS2' && chosen[0][0]?.id === opt[0].id) continue
      opt.forEach((p) => used.set(p.id, (used.get(p.id) ?? 0) + 1))
      walk(i + 1, [...chosen, opt], covered + 1)
      opt.forEach((p) => used.set(p.id, used.get(p.id)! - 1))
    }
    walk(i + 1, [...chosen, []], covered)
  }
  walk(0, [], 0)
  return best
}

/** Which match this player would newly fill for the squad, or null. */
export function fills(squad: Person[], p: Person): string | null {
  if (squad.some((x) => x.id === p.id)) return null
  const now = bestLineup(squad)
  const next = bestLineup([...squad, p])
  if (next.covered <= now.covered) return null
  const i = next.players.findIndex((x, k) => x.length > 0 && now.players[k].length === 0)
  return `Fills ${TIE[i]?.key ?? 'a match'}, makes the line-up ${next.covered} of ${TIE.length}`
}

export const targets = (squad: Person[], pool: Player[], maxBid: number) =>
  pool
    .filter((p) => p.effectiveBasePrice <= maxBid)
    .map((p) => ({ p, why: fills(squad, p) }))
    .filter((x) => x.why)
    .slice(0, 6)
