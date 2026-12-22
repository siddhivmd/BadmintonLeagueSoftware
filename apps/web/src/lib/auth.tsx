import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, refreshSession, session } from './api'
import type { MyOwnership, User } from './types'

type Status = 'loading' | 'authenticated' | 'anonymous'

interface AuthState {
  status: Status
  user: User | null
  /** Auctions the signed-in user takes part in as an owner. */
  ownerships: MyOwnership[]
  isStaff: boolean
  isAdmin: boolean
  login(email: string, password: string): Promise<void>
  logout(): Promise<void>
  reload(): Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<Status>('loading')
  const [user, setUser] = useState<User | null>(null)
  const [ownerships, setOwnerships] = useState<MyOwnership[]>([])

  const loadMe = useCallback(async () => {
    const me = await api.get<{ user: User; owners: MyOwnership[] }>('/auth/me')
    setUser(me.user)
    setOwnerships(me.owners)
    setStatus('authenticated')
  }, [])

  const clear = useCallback(() => {
    session.setAccessToken(null)
    setUser(null)
    setOwnerships([])
    setStatus('anonymous')
    queryClient.clear()
  }, [queryClient])

  useEffect(() => {
    session.onExpired(clear)
    refreshSession()
      // Nobody was signed in: nothing to clear, and clearing would drop what the public big screen just loaded.
      .then((ok) => (ok ? loadMe() : setStatus('anonymous')))
      .catch(clear)
  }, [clear, loadMe])

  const value = useMemo<AuthState>(
    () => ({
      status,
      user,
      ownerships,
      isStaff: user?.role === 'ADMIN' || user?.role === 'AUCTIONEER',
      isAdmin: user?.role === 'ADMIN',
      login: async (email, password) => {
        const res = await api.post<{ accessToken: string }>('/auth/login', { email, password })
        session.setAccessToken(res.accessToken)
        queryClient.clear()
        await loadMe()
      },
      logout: async () => {
        await fetch('/api/v1/auth/logout', { method: 'POST', headers: { 'x-sx-csrf': '1' } }).catch(() => undefined)
        clear()
      },
      reload: loadMe,
    }),
    [status, user, ownerships, clear, loadMe, queryClient],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
