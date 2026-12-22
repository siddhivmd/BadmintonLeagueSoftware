import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Alert, Button, Input } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { safeNext } from '../../lib/format'
import { AuthLayout } from '../../layouts/AuthLayout'

const DEMO_ACCOUNTS = [
  ['admin@demo.test', 'Admin'],
  ['auctioneer@demo.test', 'Auctioneer'],
  ['owner1@demo.test', 'Owner 1'],
  ['owner2@demo.test', 'Owner 2'],
] as const

export function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      await login(email, password)
      navigate(safeNext(params.get('next')), { replace: true })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout title="Sign in" subtitle="Badminton player auction.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        <Input label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Input label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-sm font-medium text-brand-700 hover:underline dark:text-brand-400">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" className="w-full" loading={loading} disabled={!email || !password}>
          Sign in
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-500">Accounts are created by the auction admin.</p>

      <div className="mt-8 rounded-lg border border-dashed border-slate-300 p-4 dark:border-slate-700">
        <p className="text-xs text-slate-500">
          <span className="font-semibold uppercase tracking-wide">Demo accounts</span> · password <code className="font-mono">Demo@1234</code>
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {DEMO_ACCOUNTS.map(([demoEmail, label]) => (
            <Button
              key={demoEmail}
              variant="secondary"
              size="sm"
              onClick={() => {
                setEmail(demoEmail)
                setPassword('Demo@1234')
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
    </AuthLayout>
  )
}
