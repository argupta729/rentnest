import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../services/api'
import { useSession } from '../hooks/session'
import { useResource } from '../hooks/useResource'
import Turnstile from '../components/Turnstile'
import { Failure, Loading } from '../components/Feedback'

export default function Account({ register = false }) {
  const { user, pending, login } = useSession()
  const navigate = useNavigate()
  const { state } = useLocation()
  const config = useResource(register ? '/public-config' : null)
  const [token, setToken] = useState(null)
  const [challenge, setChallenge] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const next = typeof state?.from === 'string' && /^\/(?!\/)/.test(state.from) ? state.from : '/dashboard'
  const ownerIntent = state?.role === 'owner' || next === '/dashboard/listings/new'

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const body = Object.fromEntries(new FormData(event.currentTarget))
    try {
      if (register) {
        await api('/auth/register', { method: 'POST', body: { ...body, challengeToken: token } })
        navigate('/login', { state: { registered: true, from: next }, replace: true })
      } else {
        await login(body)
        navigate(next, { replace: true })
      }
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
      if (register) { setToken(null); setChallenge(value => value + 1) }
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
      {register && config.error && <Failure message={config.error} retry={config.reload} />}
      {register && !config.data && !config.error && <Loading>Checking registration availability…</Loading>}
      {register && config.data && !config.data.registrationEnabled && <p role="status">Registration is temporarily paused.</p>}
      {(!register || config.data?.registrationEnabled) && <form onSubmit={submit} className="stack-form">
        {register && <label>Full name<input name="name" autoComplete="name" maxLength="80" required /></label>}
        <label>Email<input type="email" name="email" autoComplete="email" maxLength="254" required /></label>
        <div>
          <label htmlFor="account-password">Password</label>
          <div className="password-row">
            <input id="account-password" type={showPassword ? 'text' : 'password'} name="password"
              autoComplete={register ? 'new-password' : 'current-password'} aria-describedby={register ? 'password-hint' : undefined}
              minLength={register ? 12 : undefined} maxLength="72" required />
            <button type="button" className="button button-outline" aria-controls="account-password"
              onClick={() => setShowPassword(value => !value)}>{showPassword ? 'Hide password' : 'Show password'}</button>
          </div>
        </div>
        {register && <>
          <p className="field-note" id="password-hint">Use at least 12 characters.</p>
          <fieldset className="role-options">
            <legend>Account type</legend>
            <label><input type="radio" name="role" value="tenant" defaultChecked={!ownerIntent} />
              <span>Tenant<small>Find a home and send inquiries.</small></span></label>
            <label><input type="radio" name="role" value="owner" defaultChecked={ownerIntent} />
              <span>Owner<small>List homes and reply to tenants.</small></span></label>
          </fieldset>
        </>}
        {register && config.data.turnstileSiteKey && <Turnstile key={challenge} siteKey={config.data.turnstileSiteKey} action="register" onToken={setToken} />}
        <button className="button button-primary" disabled={busy || (register && config.data.turnstileSiteKey && !token)}>{busy ? 'Submitting…' : register ? 'Create account' : 'Log in'}</button>
      </form>}
      <p className="auth-switch">{register ? 'Already have an account?' : 'New to RentNest?'}{' '}
        <Link to={register ? '/login' : '/register'} state={{ from: next }}>{register ? 'Log in' : 'Create an account'}</Link>
      </p>
    </div>
  </section>
}
