import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useMatch, useNavigate } from 'react-router'
import { Logo } from '../components/Logo'
import { Avatar, Badge, Button, cn } from '../components/ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { ROLE_LABELS } from '../lib/format'
import { useTheme } from '../lib/theme'
import type { Auction } from '../lib/types'

interface NavItem {
  to: string
  label: string
  end?: boolean
  live?: boolean
  count?: number
}

/** Sidebar icon paths, keyed by the last part of the link. The dashboard link ends in the auction id. */
const ICONS: Record<string, string> = {
  dashboard: 'M3 12l9-9 9 9M5 10v10h5v-6h4v6h5V10',
  auctions: 'M8 21h8m-4-4v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4m10-4h3a3 3 0 0 1-3 4',
  live: 'M5.6 18.4a9 9 0 0 1 0-12.8m12.8 0a9 9 0 0 1 0 12.8M8.5 15.5a5 5 0 0 1 0-7m7 0a5 5 0 0 1 0 7M12 12h.01',
  combinations: 'M4 4h6v6H4zM14 14h6v6h-6zM10 7h4a3 3 0 0 1 3 3v4M7 10v4a3 3 0 0 0 3 3h4',
  watchlist: 'M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8z',
  settings: 'M4 6h16M4 12h10M4 18h6M18 15v6m-3-3h6',
  players: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0',
  owners: 'M17 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M10 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8m11 10v-2a4 4 0 0 0-3-3.9M16 2.1a4 4 0 0 1 0 7.8',
  squads: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z',
  pairs: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20a6 6 0 0 1 12 0m-2-5.7A6 6 0 0 1 22 20',
  purse: 'M3 7h18v12H3zM3 7l2-3h14l2 3M16 13h2',
  registration: 'M9 14l2 2 4-4M7 3h10l2 3v15H5V6z',
  tshirts: 'M8 3 4 6l2 4 2-1v12h8V9l2 1 2-4-4-3a4 4 0 0 1-8 0z',
  reports: 'M4 20h16M7 16v-5M12 16V5M17 16V9',
  prizes: 'M12 14a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM9 13.2 7.5 21l4.5-2.5 4.5 2.5-1.5-7.8',
  activity: 'M12 8v4l3 3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  users: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4',
  whatsapp: 'M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.5A8.4 8.4 0 1 1 21 11.5z',
}

function NavList({ items, onNavigate }: { items: NavItem[]; onNavigate(): void }) {
  return (
    <ul className="space-y-0.5">
      {items.map((item) => (
        <li key={item.to}>
          <NavLink
            to={item.to}
            end={item.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'group flex min-h-9 items-center gap-2.5 rounded-[10px] px-2.5 py-1.5 text-sm font-medium transition-colors',
                isActive ? 'bg-brand-50 font-semibold text-brand-700 dark:bg-brand-900/40 dark:text-brand-200' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800',
              )
            }
          >
            <svg className="size-[18px] shrink-0 text-slate-400 group-aria-[current=page]:text-brand-600 dark:text-slate-500 dark:group-aria-[current=page]:text-brand-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={ICONS[item.to.split('/').pop()!] ?? ICONS.dashboard} />
            </svg>
            <span className="flex-1">{item.label}</span>
            {item.count !== undefined && <span className="rounded-md bg-slate-100 px-1.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{item.count}</span>}
            {item.live && <Badge tone="red">LIVE</Badge>}
          </NavLink>
        </li>
      ))}
    </ul>
  )
}

export function AppShell() {
  const { user, isStaff, isAdmin, ownerships, logout } = useAuth()
  const { dark, toggle } = useTheme()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const close = () => setMenuOpen(false)
  const match = useMatch('/auctions/:auctionId/*')
  const auctionId = match?.params.auctionId
  const base = `/auctions/${auctionId}`

  const auction = useQuery({ queryKey: ['auction', auctionId], queryFn: () => api.get<Auction>(`/auctions/${auctionId}`), enabled: !!auctionId }).data
  const live = !!auction && auction.stage !== 'SETUP' && auction.stage !== 'COMPLETED'

  // The auctioneer's cockpit uses the whole screen; its own header links back to the dashboard.
  const onLivePage = !!useMatch('/auctions/:auctionId/live')
  const fullScreen = isStaff && live && onLivePage

  const canSwitch = isStaff || ownerships.length > 1
  const main: NavItem[] = [
    ...(auctionId ? [{ to: base, label: 'Dashboard', end: true }, { to: `${base}/live`, label: isStaff ? 'Live cockpit' : 'Live auction', live }] : []),
    ...(canSwitch ? [{ to: '/auctions', label: 'Tournaments', end: true }] : []),
    ...(auctionId && !isStaff ? [{ to: `${base}/combinations`, label: 'Squad & combinations' }, { to: `${base}/watchlist`, label: 'Watchlist' }] : []),
    ...(auctionId
      ? [
          ...(isAdmin ? [{ to: `${base}/settings`, label: 'Auction setup' }] : []),
          { to: `${base}/players`, label: 'Players', count: auction?.playerCount },
          { to: `${base}/owners`, label: 'Teams & owners' },
          { to: `${base}/squads`, label: 'All teams' },
          { to: `${base}/purse`, label: 'Purse ledger' },
          { to: `${base}/reports`, label: 'Results & reports' },
        ]
      : []),
    ...(isAdmin && !auctionId ? [{ to: '/users', label: 'Users & roles' }] : []),
  ]
  // Pages used now and then sit behind "More", so the everyday ones always fit on the screen.
  const more: NavItem[] = auctionId
    ? [
        ...(isStaff ? [{ to: `${base}/combinations`, label: 'Squad & combinations' }] : []),
        { to: `${base}/pairs`, label: 'Doubles pairs' },
        { to: `${base}/registration`, label: 'Registration fees' },
        ...(isStaff ? [{ to: `${base}/tshirts`, label: 'T-shirts' }] : []),
        { to: `${base}/prizes`, label: 'Prizes' },
        ...(isAdmin ? [{ to: `${base}/activity`, label: 'Auction history' }, { to: `${base}/whatsapp`, label: 'WhatsApp' }, { to: '/users', label: 'Users & roles' }] : []),
      ]
    : []
  const inMore = more.some((i) => i.to === pathname)

  const sidebar = (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-3">
      <div className="px-1.5">
        <Logo />
      </div>
      {auction &&
        (canSwitch ? (
          <Link to="/auctions" onClick={close} className="flex items-center gap-2 rounded-[10px] border border-slate-200 px-2.5 py-2 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-slate-500">Event</span>
              <span className="block truncate text-[13px] font-semibold">{auction.name}</span>
            </span>
            <span className="text-xs font-medium text-brand-600 dark:text-brand-400">Change</span>
          </Link>
        ) : (
          <div className="rounded-[10px] border border-slate-200 px-2.5 py-2 dark:border-slate-700">
            <p className="text-xs text-slate-500">Event</p>
            <p className="truncate text-[13px] font-semibold">{auction.name}</p>
          </div>
        ))}
      <nav aria-label="Main" className="flex-1">
        <NavList items={main} onNavigate={close} />
        {more.length > 0 && (
          <details key={String(inMore)} open={inMore} className="group/more mt-0.5">
            <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2.5 rounded-[10px] px-2.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 [&::-webkit-details-marker]:hidden">
              <svg className="size-[18px] shrink-0 text-slate-400 transition-transform group-open/more:rotate-90" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 6l6 6-6 6" />
              </svg>
              More
            </summary>
            <NavList items={more} onNavigate={close} />
          </details>
        )}
      </nav>
      <div className="flex items-center gap-3 border-t border-slate-200 px-2 pt-4 dark:border-slate-800">
        <Avatar name={user?.name ?? '?'} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{user?.name}</p>
          <p className="truncate text-xs text-slate-500">{user ? ROLE_LABELS[user.role] : ''}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={toggle} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}>
          {dark ? '☀' : '☾'}
        </Button>
      </div>
      <Button
        variant="secondary"
        size="sm"
        onClick={async () => {
          await logout()
          navigate('/login')
        }}
      >
        Sign out
      </Button>
    </div>
  )

  return (
    <div className={cn('min-h-dvh', !fullScreen && 'lg:pl-56')}>
      <aside className={cn('fixed inset-y-0 left-0 hidden w-56 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900', !fullScreen && 'lg:block')}>{sidebar}</aside>
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur lg:hidden dark:border-slate-800 dark:bg-slate-900/90">
        <Logo />
        <Button variant="ghost" size="sm" onClick={() => setMenuOpen(true)} aria-label="Open menu" aria-expanded={menuOpen}>
          <svg className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </Button>
      </header>
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button className="absolute inset-0 bg-slate-950/50" aria-label="Close menu" onClick={close} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85%] bg-white shadow-xl dark:bg-slate-900">{sidebar}</aside>
        </div>
      )}
      <main className={cn('px-4 py-5 sm:px-6', !isStaff && auctionId && 'pb-24 lg:pb-5')}>
        <Outlet />
      </main>
      {!isStaff && auctionId && (
        <nav aria-label="My team" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden dark:border-slate-800 dark:bg-slate-900">
          {[
            ['live', 'Live'],
            ['combinations', 'Squad'],
            ['watchlist', 'Watchlist'],
            ['squads', 'Teams'],
          ].map(([to, label]) => (
            <NavLink key={to} to={`${base}/${to}`} className={({ isActive }) => cn('py-4 text-center text-[13px] font-semibold', isActive ? 'text-brand-700 dark:text-brand-300' : 'text-slate-500')}>
              {label}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  )
}
