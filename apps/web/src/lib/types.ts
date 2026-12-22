export type Role = 'ADMIN' | 'AUCTIONEER' | 'OWNER'
export type Stage = 'SETUP' | 'ELITE' | 'NORMAL' | 'UNSOLD_ROUND' | 'COMPLETED'
export type Category = 'ELITE' | 'NORMAL'
export type Batch = 'A' | 'B'
/** Order of the main round: A+, then A, then B. */
export type Grade = 'A_PLUS' | 'A' | 'B'
export type PlayerStatus = 'AVAILABLE' | 'SOLD' | 'UNSOLD' | 'WITHDRAWN'
export type Gender = 'MALE' | 'FEMALE' | 'OTHER'
export type SkillLevel = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | 'PROFESSIONAL'
export type TshirtSize = 'XS' | 'S' | 'M' | 'L' | 'XL' | 'XXL' | 'XXXL'

export interface User {
  id: string
  email: string
  name: string
  role: Role
}

export interface MyOwnership {
  id: string
  teamName: string
  auction: { id: string; name: string; stage: Stage }
}

export interface IncrementTier {
  upTo: number | null
  step: number
}

/** CLASSIC: Elite then Normal, drawn by the auctioneer. OWNERS_CHOOSE: owners take turns choosing lots. */
export type AuctionMode = 'CLASSIC' | 'OWNERS_CHOOSE'
export type LotPick = 'ELITE' | 'NORMAL' | 'PAIR'

export interface AuctionSettings {
  name: string
  venue: string | null
  scheduledAt: string | null
  expectedOwners: number
  expectedPlayers: number
  expectedElite: number
  expectedNormal: number
  expectedBatchA: number
  expectedBatchB: number
  defaultPurse: number
  eliteBasePrice: number
  normalBasePrice: number
  bidIncrements: IncrementTier[]
  countdownSeconds: number
  extensionSeconds: number
  maxElitePerOwner: number
  batchAPerOwner: number
  maxPlayersPerOwner: number
  maxPairsPerOwner: number
  enforcePurseReserve: boolean
  unsoldSecondRound: boolean
  mode: AuctionMode
  /** true: owners bid aloud and staff enter the bids (no clock). false: owners bid on their own devices. */
  roomBidding: boolean
  /** CLASSIC: Elite players are shared out by a random wheel, without bidding. */
  eliteWheel: boolean
  autoPairing: boolean
  registrationFee: number
}

export interface Auction extends AuctionSettings {
  id: string
  stage: Stage
  currency: string
  createdAt: string
  updatedAt: string
  ownerCount?: number
  playerCount?: number
}

/** Staff and the owner themself get every field; other owners only the public ones. */
export interface Owner {
  id: string
  auctionId: string
  teamName: string
  photoUrl: string | null
  logoUrl: string | null
  purse: number
  /** Money left once the auction has started. */
  balance: number
  mobile?: string | null
  tshirtSize?: TshirtSize | null
  tshirtQty?: number
  whatsappOptIn?: boolean
  notes?: string | null
  userId?: string
  user: { name: string; id?: string; email?: string; isActive?: boolean; lastLoginAt?: string | null }
}

export interface Player {
  id: string
  number: number
  name: string
  photoUrl: string | null
  mobile: string | null
  gender: Gender | null
  skillLevel: SkillLevel | null
  city: string | null
  category: Category
  batch: Batch
  grade: Grade | null
  ownTeamId: string | null
  basePrice: number | null
  effectiveBasePrice: number
  status: PlayerStatus
  notes: string | null
  soldToOwnerId: string | null
  soldPrice: number | null
  soldAt: string | null
  soldTo?: { id: string; teamName: string } | null
  profile?: PlayerProfile | null
}

export interface Check {
  key: string
  level: 'ok' | 'warning' | 'error'
  message: string
}

export interface Readiness {
  ready: boolean
  checks: Check[]
  counts: {
    owners: number
    players: number
    elite: number
    normal: number
    batchA: number
    batchB: number
    eliteBatchA: number
    eliteBatchB: number
    available: number
    sold: number
    unsold: number
    withdrawn: number
    playersWithoutPhoto: number
    ownersWithoutTshirt: number
    totalPurse: number
  }
}

export interface AuditLog {
  id: string
  action: string
  entityType: string
  actorName: string | null
  metadata: unknown
  createdAt: string
}

export interface StaffUser {
  id: string
  name: string
  email: string
  role: Role
  isActive: boolean
  lastLoginAt: string | null
}

/** Optional public playing details; any field may be missing. */
export interface PlayerProfile {
  club?: string
  age?: number
  hand?: string
  plays?: string[]
  rank?: number
  record?: string
  lastPrice?: number
  season?: string
}

export interface LivePlayer {
  id: string
  number: number
  name: string
  photoUrl: string | null
  category: Category
  batch: Batch
  grade: Grade | null
  gender: Gender | null
  skillLevel: SkillLevel | null
  city: string | null
  profile?: PlayerProfile | null
}

export interface LiveTeam {
  ownerId: string
  teamName: string
  logoUrl: string | null
  purse: number
  balance: number
  spent: number
  players: number
  elite: number
  batchA: number
  pairs: number
  maxBid: number
  /** Why this team cannot make the next bid (null = it can). */
  blocker: { code: string; message: string } | null
}

export interface LiveSnapshot {
  auctionId: string
  name: string
  stage: Stage
  mode: AuctionMode
  /** Owners-choose main round with nothing on the block: who chooses next. */
  turn: { ownerId: string; teamName: string; index: number } | null
  availableByCategory: { elite: number; normal: number }
  version: number
  serverTime: string
  roomBidding: boolean
  timerEndsAt: string | null
  paused: boolean
  pausedRemainingMs: number | null
  countdownSeconds: number
  extensionSeconds: number
  poolRemaining: number
  /** Main round with graded players: the grade being drawn now. */
  group: { grade: Grade; remaining: number } | null
  /** Elite wheel round: who is next and which teams are on the wheel (none when the player owns a team). */
  wheel: { next: (LivePlayer & { ownTeamId: string | null }) | null; ownerIds: string[]; remaining: number } | null
  counts: { total: number; available: number; sold: number; unsold: number; withdrawn: number }
  lot: {
    id: string
    stage: Stage
    basePrice: number
    currentBid: number | null
    leaderOwnerId: string | null
    leaderTeamName: string | null
    nextBid: number
    openedAt: string
    player: LivePlayer
    /** Set for a pair lot: both players go to the winner as one doubles pair. */
    secondPlayer: LivePlayer | null
    pick: LotPick | null
    pickedByTeamName: string | null
    bids: { id: string; ownerId: string; teamName: string; amount: number; createdAt: string }[]
  } | null
  lastResult: {
    result: 'SOLD' | 'UNSOLD'
    player: { id: string; number: number; name: string; photoUrl: string | null }
    secondPlayer: { id: string; number: number; name: string; photoUrl: string | null } | null
    teamName: string | null
    price: number | null
    ownerId: string | null
    /** Elite wheel: the teams that were on it ([] = own team). null = a normal lot. */
    wheelOwnerIds: string[] | null
    at: string
  } | null
  teams: LiveTeam[]
}

export type PurseTxType = 'OPENING' | 'PURCHASE' | 'REFUND' | 'ADJUSTMENT'

export interface PurseTransaction {
  id: string
  ownerId: string
  type: PurseTxType
  amount: number
  balanceAfter: number
  reason: string | null
  createdAt: string
  owner: { id: string; teamName: string }
  player: { id: string; number: number; name: string } | null
}

export interface SquadPlayer extends LivePlayer {
  price: number
  soldAt: string
}

export interface SquadTeam {
  ownerId: string
  teamName: string
  ownerName: string
  logoUrl: string | null
  photoUrl: string | null
  purse: number
  balance: number
  spent: number
  players: SquadPlayer[]
  counts: { players: number; elite: number; batchA: number; batchB: number }
  needs: { places: number; batchA: number }
}

export interface Squads {
  stage: Stage
  rules: { maxPlayersPerOwner: number; batchAPerOwner: number; maxElitePerOwner: number }
  teams: SquadTeam[]
  summary: {
    sold: number
    spent: number
    avgElite: number | null
    avgNormal: number | null
    topBuys: { playerId: string; number: number; name: string; photoUrl: string | null; category: Category; teamName: string | null; price: number }[]
  }
}

export interface DisplayData {
  venue: string | null
  snapshot: LiveSnapshot
  squads: Squads
  /** Set for a team link: whose view it is. */
  ownerId?: string
}

export interface Pair {
  id: string
  ownerId: string
  name: string | null
  createdAt: string
  owner: { id: string; teamName: string; logoUrl: string | null }
  players: (LivePlayer & { soldPrice: number | null })[]
}

export type PaymentMethod = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER'
export type FeeStatus = 'PAID' | 'PARTIAL' | 'UNPAID' | 'OVERPAID'

export interface RegistrationPayment {
  id: string
  ownerId: string
  amount: number
  method: PaymentMethod
  reference: string | null
  paidAt: string
  note: string | null
  voidedAt: string | null
  voidReason: string | null
}

export interface Registration {
  fee: number
  teams: {
    ownerId: string
    teamName: string
    ownerName: string
    logoUrl: string | null
    fee: number
    paid: number
    due: number
    status: FeeStatus
    payments: RegistrationPayment[]
  }[]
  totals: { expected: number; collected: number; due: number; paidTeams: number }
}

export interface TshirtReport {
  bySize: { size: TshirtSize; quantity: number; owners: number }[]
  totalQuantity: number
  owners: { ownerId: string; teamName: string; ownerName: string; size: TshirtSize | null; quantity: number }[]
  missing: { ownerId: string; teamName: string; ownerName: string }[]
}

export interface Prize {
  id: string
  position: number
  title: string
  amount: number | null
  description: string | null
  ownerId: string | null
  awardedAt: string | null
  owner: { id: string; teamName: string; logoUrl: string | null } | null
}
