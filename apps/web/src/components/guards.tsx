import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useAuth } from '../lib/auth'
import { LoadingState } from './ui'

export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <LoadingState label="Starting…" />
  if (status === 'anonymous') return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
  return children
}

export function RequireAdmin({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth()
  if (!isAdmin) return <Navigate to="/" replace />
  return children
}

export function RequireStaff({ children }: { children: ReactNode }) {
  const { isStaff } = useAuth()
  if (!isStaff) return <Navigate to="/" replace />
  return children
}

export function GuestOnly({ children }: { children: ReactNode }) {
  const { status } = useAuth()
  if (status === 'loading') return <LoadingState label="Starting…" />
  if (status === 'authenticated') return <Navigate to="/" replace />
  return children
}

/** Staff start at the auction list; an owner goes straight to their auction. */
export function HomeRedirect() {
  const { isStaff, ownerships } = useAuth()
  if (isStaff) return <Navigate to="/auctions" replace />
  if (ownerships.length === 1) return <Navigate to={`/auctions/${ownerships[0].auction.id}`} replace />
  return <Navigate to="/auctions" replace />
}
