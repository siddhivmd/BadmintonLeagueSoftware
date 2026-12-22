import { money } from './format'
import type { AuditLog } from './types'

const LABELS: Record<string, string> = {
  'auction.create': 'Created the auction',
  'auction.update': 'Changed auction settings',
  'owner.create': 'Added an owner',
  'owner.update': 'Edited an owner',
  'owner.remove': 'Removed an owner',
  'owner.photo': "Uploaded an owner's photo",
  'owner.setup_link': 'Issued an owner login link',
  'player.create': 'Added a player',
  'player.update': 'Edited a player',
  'player.bulk_update': 'Bulk-edited players',
  'player.remove': 'Removed a player',
  'player.photo': "Uploaded a player's photo",
  'player.import': 'Imported players from CSV',
}

/** One plain sentence for an audit entry. */
export function describe(l: AuditLog): string {
  const m = (l.metadata ?? {}) as Record<string, unknown>
  switch (l.action) {
    case 'lot.sell':
      return `${m.name} sold to ${m.teamName} for ${money(m.price as number)}`
    case 'lot.wheel':
      return m.ownTeam ? `${m.name} (Elite) went to their own team, ${m.teamName}` : `Elite wheel: ${m.name} to ${m.teamName}`
    case 'lot.bid':
      return `${m.teamName} bid ${money(m.amount as number)}${m.onBehalf ? ' (floor)' : ''}`
    case 'lot.undo_bid':
      return `Bid of ${money(m.amount as number)} by ${m.teamName} undone`
    case 'lot.open':
      return `${m.name} on the block`
    case 'lot.unsold':
      return `${m.name} unsold`
    case 'player.undo_sale':
      return `Sale of ${m.name} undone (${m.reason})`
    case 'purse.adjust':
      return `${m.teamName} purse ${(m.amount as number) > 0 ? '+' : ''}${money(m.amount as number)} (${m.reason})`
    case 'lot.pause':
      return 'Bidding paused'
    case 'lot.resume':
      return 'Bidding resumed'
    case 'lot.restart_timer':
      return 'Clock restarted'
    case 'lot.cancel':
      return `${m.name} taken off the block`
    case 'auction.start':
      return 'Auction started'
    case 'display.create':
    case 'display.rotate':
      return 'Big-screen link created'
    case 'display.remove':
      return 'Big-screen link turned off'
    case 'team_link.create':
    case 'team_link.rotate':
      return `Owner link created for ${m.teamName}`
    case 'team_link.remove':
      return `Owner link turned off for ${m.teamName}`
    case 'owner.self_update':
      return 'An owner updated their details'
    case 'auction.stage':
      return `Stage changed to ${String(m.to).toLowerCase().replace('_', ' ')}`
    default: {
      const label = LABELS[l.action] ?? l.action.replace(/[._]/g, ' ')
      const detail = m.name ?? m.teamName ?? (m.count !== undefined ? `${String(m.count)} players` : null)
      return detail ? `${label}: ${String(detail)}` : label
    }
  }
}
