import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Alert, Button, Input } from '../../components/ui'
import { api, errorMessage } from '../../lib/api'
import { AuthLayout } from '../../layouts/AuthLayout'

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      await api.post('/auth/forgot-password', { email })
      setSent(true)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout title="Reset your password" subtitle="We'll send a reset link to your email.">
      {sent ? (
        <Alert tone="green">
          If an account exists for {email}, a reset link is on its way. In this demo build no email is sent; the link is printed in the API server log.
        </Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && <Alert>{error}</Alert>}
          <Input label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" className="w-full" loading={loading} disabled={!email}>
            Send reset link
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
