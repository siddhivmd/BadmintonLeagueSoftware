import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { io } from 'socket.io-client'
import { api, refreshSession, session } from './api'
import type { DisplayData, LiveSnapshot, Squads } from './types'

export interface Presence {
  ownersOnline: number
  watching: number
}

export type Connection = 'connecting' | 'live' | 'offline'

/** Difference between the server clock and this device's clock, so every screen counts down alike. */
let clockOffsetMs = 0
const noteServerTime = (s: LiveSnapshot) => {
  clockOffsetMs = new Date(s.serverTime).getTime() - Date.now()
}
export const serverNow = () => Date.now() + clockOffsetMs

/** True when a sale, an unsold call or an undo happened, i.e. squads may have changed. */
const squadsChanged = (old: LiveSnapshot | undefined, s: LiveSnapshot) =>
  !old || old.counts.sold !== s.counts.sold || old.lastResult?.at !== s.lastResult?.at || old.stage !== s.stage

export type Sale = NonNullable<LiveSnapshot['lastResult']>

/** How long every screen shows the wheel turning before it shows the result. */
export const WHEEL_SPIN_MS = 7000

const held = new Map<string, { snapshot: LiveSnapshot; timer: ReturnType<typeof setTimeout> }>()

/**
 * Stores a newer snapshot. A draw from the Elite wheel is held back until the wheel has stopped,
 * so purses, team lists and "latest sales" cannot give the result away early.
 */
function applySnapshot(qc: QueryClient, s: LiveSnapshot) {
  noteServerTime(s)
  const id = s.auctionId
  const show = (next: LiveSnapshot) => {
    const old = qc.getQueryData<LiveSnapshot>(['live', id])
    qc.setQueryData(['live', id], next)
    if (squadsChanged(old, next)) {
      void qc.invalidateQueries({ queryKey: ['squads', id] })
      void qc.invalidateQueries({ queryKey: ['pairs', id] })
    }
  }
  const old = qc.getQueryData<LiveSnapshot>(['live', id])
  if (old && old.version > s.version) return
  const waiting = held.get(id)
  if (waiting) {
    if (waiting.snapshot.version > s.version) return
    if (waiting.snapshot.lastResult?.at === s.lastResult?.at) {
      waiting.snapshot = s
      return
    }
    clearTimeout(waiting.timer)
    held.delete(id)
    qc.setQueryData(['spin', id], null)
  }
  const r = s.lastResult
  if (old && r && (r.wheelOwnerIds?.length ?? 0) > 1 && r.at > (old.lastResult?.at ?? '')) {
    const timer = setTimeout(() => {
      const done = held.get(id)
      held.delete(id)
      if (done) show(done.snapshot)
      qc.setQueryData(['spin', id], null)
    }, WHEEL_SPIN_MS)
    held.set(id, { snapshot: s, timer })
    qc.setQueryData(['spin', id], r)
    return
  }
  show(s)
}

/** The Elite wheel draw being shown right now, or null. */
export function useSpin(auctionId: string | undefined) {
  return useQuery<Sale | null>({ queryKey: ['spin', auctionId], queryFn: () => null, enabled: false, initialData: null }).data
}

/**
 * Follows an auction's socket room. `auth` is either the signed-in user's access token or
 * a big-screen display token. Older snapshots (lower version) are ignored.
 */
function useLiveSocket(auctionId: string | undefined, auth: () => Record<string, unknown>, mode: 'user' | 'display') {
  const qc = useQueryClient()
  const [connection, setConnection] = useState<Connection>('connecting')
  const [presence, setPresence] = useState<Presence | null>(null)
  useEffect(() => {
    if (!auctionId) return
    const apply = (s: LiveSnapshot) => applySnapshot(qc, s)
    // `auth` is called on every (re)connect, so a refreshed access token is picked up.
    const socket = io('/live', { transports: ['websocket'], auth: (cb) => cb(auth()) })
    socket.on('connect', async () => {
      const ack = (await socket.emitWithAck('join', { auctionId })) as { ok: boolean; data?: LiveSnapshot }
      if (ack.ok && ack.data) {
        apply(ack.data)
        setConnection('live')
      } else {
        setConnection('offline')
      }
    })
    socket.on('state', apply)
    socket.on('presence', setPresence)
    // The server ends a user's socket when its access token expires: refresh, then reconnect.
    let expired = false
    socket.on('session_expired', () => {
      expired = true
    })
    socket.on('disconnect', async (reason) => {
      setConnection(reason === 'io server disconnect' ? 'offline' : 'connecting')
      if (reason === 'io server disconnect' && expired && mode === 'user') {
        expired = false
        if (await refreshSession()) socket.connect()
      }
    })
    socket.on('connect_error', async (err) => {
      setConnection('offline')
      // Access tokens are short-lived: refresh once, then retry. A dead display link stays offline.
      if (mode === 'user' && err.message === 'UNAUTHENTICATED' && (await refreshSession())) socket.connect()
    })
    return () => {
      socket.disconnect()
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- auth is read on each connect
  }, [auctionId, qc, mode])
  return { connection, presence }
}

/** Live auction state for a signed-in user: loaded over HTTP, then kept current by socket pushes. */
export function useLive(auctionId: string) {
  const qc = useQueryClient()
  const query = useQuery({
    queryKey: ['live', auctionId],
    queryFn: async () => {
      const s = await api.get<LiveSnapshot>(`/auctions/${auctionId}/live`)
      noteServerTime(s)
      return s
    },
    enabled: !!auctionId,
  })
  const { connection, presence } = useLiveSocket(auctionId, () => ({ token: session.getAccessToken() }), 'user')
  return { ...query, snapshot: query.data, connection, presence, setSnapshot: (s: LiveSnapshot) => applySnapshot(qc, s) }
}

/** Each team's bought players; refetched automatically when a sale or undo happens. */
export function useSquads(auctionId: string) {
  return useQuery({ queryKey: ['squads', auctionId], queryFn: () => api.get<Squads>(`/auctions/${auctionId}/squads`), enabled: !!auctionId })
}

/** Every sold player with their team, newest first. */
export const latestSales = (squads: Squads | undefined) =>
  (squads?.teams ?? [])
    .flatMap((t) => t.players.map((p) => ({ ...p, ownerId: t.ownerId, teamName: t.teamName })))
    .sort((a, b) => b.soldAt.localeCompare(a.soldAt))

/** The big screen or an owner's team link: no login, only the secret token in the link. */
export function useDisplay(token: string, kind: 'display' | 'team' = 'display') {
  const path = `/${kind}/${encodeURIComponent(token)}`
  const qc = useQueryClient()
  const query = useQuery({
    queryKey: [kind, token],
    queryFn: async () => {
      const d = await api.get<DisplayData>(path)
      noteServerTime(d.snapshot)
      qc.setQueryData(['live', d.snapshot.auctionId], d.snapshot)
      qc.setQueryData(['squads', d.snapshot.auctionId], d.squads)
      return d
    },
    retry: false,
    staleTime: Infinity,
  })
  const auctionId = query.data?.snapshot.auctionId
  const { connection } = useLiveSocket(auctionId, () => (kind === 'team' ? { teamToken: token } : { displayToken: token }), 'display')
  const live = useQuery({ queryKey: ['live', auctionId], queryFn: () => query.data!.snapshot, enabled: false, initialData: query.data?.snapshot })
  // The squads query refetches over the public display endpoint when a sale invalidates it.
  const squads = useQuery({
    queryKey: ['squads', auctionId],
    queryFn: async () => (await api.get<DisplayData>(path)).squads,
    enabled: !!auctionId,
    initialData: query.data?.squads,
  })
  return { ...query, venue: query.data?.venue ?? null, ownerId: query.data?.ownerId, snapshot: live.data, squads: squads.data, connection }
}

/** Milliseconds left on the clock, re-rendering several times a second while it runs. */
export function useCountdown(s: LiveSnapshot | undefined) {
  const [, setTick] = useState(0)
  const running = !!s?.lot && !s.paused && !!s.timerEndsAt
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setTick((n) => n + 1), 200)
    return () => clearInterval(t)
  }, [running])
  if (!s?.lot) return null
  if (s.paused) return s.pausedRemainingMs ?? 0
  if (!s.timerEndsAt) return null
  return Math.max(0, new Date(s.timerEndsAt).getTime() - serverNow())
}
