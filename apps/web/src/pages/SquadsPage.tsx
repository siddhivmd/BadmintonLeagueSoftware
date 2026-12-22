import { SquadGrid } from '../components/Squads'
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../components/ui'
import { errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { money } from '../lib/format'
import { useSquads } from '../lib/live'
import { useAuction } from '../lib/useAuction'

/** Every team's squad. Updates by itself after each sale. */
export function SquadsPage() {
  const { auctionId } = useAuction()
  const { ownerships } = useAuth()
  const squads = useSquads(auctionId)
  const mine = ownerships.find((o) => o.auction.id === auctionId)?.id ?? null

  if (squads.isLoading) return <LoadingState />
  if (squads.error || !squads.data) return <ErrorState message={errorMessage(squads.error)} onRetry={() => squads.refetch()} />
  const { summary, teams } = squads.data
  return (
    <div className="space-y-6">
      <PageHeader title="All teams" description={`${summary.sold} players sold · ${money(summary.spent)} spent across ${teams.length} teams`} />
      {teams.length === 0 ? <EmptyState title="No teams yet" /> : <SquadGrid squads={squads.data} highlightOwnerId={mine} />}
    </div>
  )
}
