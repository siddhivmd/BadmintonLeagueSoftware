import { useState, type ReactNode } from 'react'
import { NavLink, Outlet, useMatch, useNavigate } from 'react-router'
import { Logo } from '../components/Logo'
import { Avatar, Button, cn } from '../components/ui'
import { useAuth } from '../lib/auth'
import { ROLE_LABELS } from '../lib/format'
import { useTheme } from '../lib/theme'

interface NavItem {
  to: string
  label: string
  icon: ReactNode
  end?: boolean
}

const icon = (d: string) => (
  <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d={d} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

const ICONS = {
  auctions: icon('M14 5l5 5m-9 9 9-9-5-5-9 9m5 5H3v-5'),
  overview: icon('M3 12l9-9 9 9M5 10v10h5v-6h4v6h5V10'),
  owners: icon('M17 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M10 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8m11 10v-2a4 4 0 0 0-3-3.9M16 2.1a4 4 0 0 1 0 7.8'),
  players: icon('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0'),
  settings: icon('M4 6h16M4 12h10M4 18h6M18 15v6m-3-3h6'),
  activity: icon('M12 8v4l3 3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0'),
  live: icon('M5.6 18.4a9 9 0 0 1 0-12.8m12.8 0a9 9 0 0 1 0 12.8M8.5 15.5a5 5 0 0 1 0-7m7 0a5 5 0 0 1 0 7M12 12h.01'),
  squads: icon('M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v5H4zM13 14h7v5h-7z'),
  pairs: icon('M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20a6 6 0 0 1 12 0m-2-5.7A6 6 0 0 1 22 20'),
  fees: icon('M9 14l2 2 4-4M7 3h10l2 3v15H5V6z'),
  tshirts: icon('M8 3 4 6l2 4 2-1v12h8V9l2 1 2-4-4-3a4 4 0 0 1-8 0z'),
  whatsapp: icon('M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.5A8.4 8.4 0 1 1 21 11.5z'),
  reports: icon('M12 3v12m0 0-4-4m4 4 4-4M5 21h14'),
  prizes: icon('M8 21h8m-4-4v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4m10-4h3a3 3 0 0 1-3 4'),
  purse: icon('M3 7h18v12H3zM3 7l2-3h14l2 3M16 13h2'),
  users: icon('M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM4 21a8 8 0 0 1 16 0'),
}

function NavList({ items, onNavigate }: { items: NavItem[]; onNavigate(): void }) {
  return (
    <ul className="space-y-1">
      {items.map((item) => (
        <li key={item.to}>
          <NavLink
            to={item.to}
            end={item.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                isActive ? 'bg-brand-50 text-brand-800 dark:bg-brand-900/40 dark:text-brand-200' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800',
              )
            }
          >
            {item.icon}
            {item.label}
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
  const [menuOpen, setMenuOpen] = useState(false)
  const close = () => setMenuOpen(false)
  const match = useMatch('/auctions/:auctionId/*')
  const auctionId = match?.params.auctionId
  const base = `/auctions/${auctionId}`

  const top: NavItem[] = isStaff || ownerships.length > 1 ? [{ to: '/auctions', label: 'Auctions', icon: ICONS.auctions, end: true }] : []
  const auctionNav: NavItem[] = auctionId
    ? [
        { to: base, label: 'Overview', icon: ICONS.overview, end: true },
        { to: `${base}/live`, label: 'Live auction', icon: ICONS.live },
        { to: `${base}/squads`, label: 'Squads', icon: ICONS.squads },
        { to: `${base}/pairs`, label: 'Doubles pairs', icon: ICONS.pairs },
        { to: `${base}/owners`, label: 'Owners', icon: ICONS.owners },
        { to: `${base}/players`, label: 'Players', icon: ICONS.players },
        { to: `${base}/purse`, label: 'Purse ledger', icon: ICONS.purse },
        { to: `${base}/registration`, label: 'Registration fees', icon: ICONS.fees },
        ...(isStaff ? [{ to: `${base}/tshirts`, label: 'T-shirts', icon: ICONS.tshirts }] : []),
        { to: `${base}/prizes`, label: 'Prizes', icon: ICONS.prizes },
        { to: `${base}/reports`, label: 'Reports & exports', icon: ICONS.reports },
        ...(isAdmin
          ? [
              { to: `${base}/settings`, label: 'Rules & settings', icon: ICONS.settings },
              { to: `${base}/whatsapp`, label: 'WhatsApp', icon: ICONS.whatsapp },
              { to: `${base}/activity`, label: 'Activity log', icon: ICONS.activity },
            ]
          : []),
      ]
    : []

  const sidebar = (
    <div className="flex h-full flex-col gap-6 overflow-y-auto p-4">
      <div className="px-2">
        <Logo />
      </div>
      <nav aria-label="Main" className="flex-1 space-y-6">
        {top.length > 0 && <NavList items={top} onNavigate={close} />}
        {auctionNav.length > 0 && (
          <div>
            <p className="mb-1 px-3 text-xs font-medium uppercase tracking-wide text-slate-500">This auction</p>
            <NavList items={auctionNav} onNavigate={close} />
          </div>
        )}
        {isAdmin && (
          <div>
            <p className="mb-1 px-3 text-xs font-medium uppercase tracking-wide text-slate-500">Admin</p>
            <NavList items={[{ to: '/users', label: 'Staff accounts', icon: ICONS.users }]} onNavigate={close} />
          </div>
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
    <div className="min-h-dvh lg:pl-64">
      <aside className="fixed inset-y-0 left-0 hidden w-64 border-r border-slate-200 bg-white lg:block dark:border-slate-800 dark:bg-slate-900">{sidebar}</aside>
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
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-10">
        <Outlet />
      </main>
    </div>
  )
}
