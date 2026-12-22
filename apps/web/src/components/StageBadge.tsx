import { Badge } from './ui'
import { stageLabel } from '../lib/format'
import type { AuctionMode, Stage } from '../lib/types'

export function StageBadge({ stage, mode }: { stage: Stage; mode?: AuctionMode }) {
  const tone = stage === 'SETUP' ? 'amber' : stage === 'COMPLETED' ? 'neutral' : 'green'
  return <Badge tone={tone}>{stageLabel(stage, mode)}</Badge>
}
