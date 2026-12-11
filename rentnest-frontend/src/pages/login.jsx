import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useSession } from '../session'
import { Failure, Loading } from '../components/Feedback'

export default function Account({ register = false }) {
  const { user, pending, login } = useSession()
  const navigate = useNavigate()
  const { state } = useLocation()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const next = typeof state?.from === 'string' && /^\/(?!\/)/.test(state.from) ? state.from : '/dashboard'

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const body = Object.fromEntries(new FormData(event.currentTarget))
    try {
      if (register) {
        await api('/auth/register', { method: 'POST', body })
        navigate('/login', { state: { registered: true, from: next }, replace: true })
      } else {
        await login(body)
        navigate(next, { replace: true })
      }
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  if (pending) return <section className="shell page-section"><Loading>Checking your session…</Loading></section>
  if (user) return <Navigate to={next} replace />

  return <section className="shell auth-shell">
    <div className="auth-picture"><img src="/homes/courtyard.jpg" alt="" /></div>
    <div className="auth-panel">
      <h1>{register ? 'Create an account' : 'Welcome back.'}</h1>
      {state?.registered && !register && <p className="notice success" role="status">Account created. Log in to continue.</p>}
      {error && <Failure message={error} />}
      <form onSubmit={submit} className="stack-form">
        {register && <label>Full name<input name="name" autoComplete="name" maxLength="80" required /></label>}
        <label>Email<input type="email" name="email" autoComplete="email" maxLength="254" required /></label>
        <label>Password<input type="password" name="password" autoComplete={register ? 'new-password' : 'current-password'}
          minLength={register ? 12 : undefined} maxLength="72" required /></label>
        {register && <>
          <p className="field-note">Use at least 12 characters.</p>
          <label>Account type<select name="role"><option value="tenant">Tenant — find and save homes</option><option value="owner">Owner — list a home</option></select></label>
        </>}
        <button className="button button-primary" disabled={busy}>{busy ? 'Submitting…' : register ? 'Create account' : 'Log in'}</button>
      </form>
      <p className="auth-switch">{register ? 'Already have an account?' : 'New to RentNest?'}{' '}
        <Link to={register ? '/login' : '/register'} state={{ from: next }}>{register ? 'Log in' : 'Create an account'}</Link>
      </p>
    </div>
  </section>
}
