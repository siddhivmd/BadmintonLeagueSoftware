import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Alert, Button, Input } from '../../components/ui'
import { api, errorMessage } from '../../lib/api'
import { AuthLayout } from '../../layouts/AuthLayout'
const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/

export function ResetPasswordPage() {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const welcome = params.get('welcome') === '1'
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const pwError = password && !PASSWORD_RULE.test(password) ? 'At least 8 characters, with a letter and a number' : undefined
  const confirmError = confirm && confirm !== password ? 'Passwords do not match' : undefined

  async function submit(e: FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      await api.post('/auth/reset-password', { token, password })
      setDone(true)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout title={welcome ? 'Welcome! Set your password' : 'Choose a new password'} subtitle={welcome ? 'Your account is ready. Choose a password to sign in.' : undefined}>
      {!token ? (
        <Alert>This link is missing its token. Ask the admin for a new one.</Alert>
      ) : done ? (
        <Alert tone="green">{welcome ? 'Password set. You can sign in now.' : 'Password updated. All other sessions were signed out.'}</Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && <Alert>{error}</Alert>}
          <Input label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={pwError} />
          <Input label="Confirm password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={confirmError} />
          <Button type="submit" className="w-full" loading={loading} disabled={!password || !!pwError || confirm !== password}>
            Update password
          </Button>
        </form>
      )}
      <p className="mt-6 text-center text-sm">
        <Link to="/login" className="font-medium text-brand-700 hover:underline dark:text-brand-400">
          Back to sign in
        </Link>
      </p>
    </AuthLayout>
  )
}
