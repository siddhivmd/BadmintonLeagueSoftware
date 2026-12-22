import type { ReactNode } from 'react'
import { Logo } from '../components/Logo'

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <aside className="hidden flex-col justify-between bg-brand-900 p-10 text-brand-50 lg:flex">
        <Logo inverted />
        <div>
          <p className="text-3xl font-semibold leading-tight">Run your badminton player auction: owners, purses, live bidding and teams.</p>
          <p className="mt-4 text-brand-200">This is a demo build. Every name, logo and record in it is fictional.</p>
        </div>
        <p className="text-sm text-brand-300">© ShuttleX Demo</p>
      </aside>
      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </main>
    </div>
  )
}
