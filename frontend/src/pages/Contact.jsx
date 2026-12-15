import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../services/api'
import { useResource } from '../hooks/useResource'
import Turnstile from '../components/Turnstile'
import { Failure, Loading } from '../components/Feedback'

const categories = { account: 'Account', listing: 'Listing', inquiry: 'Rental inquiry', feedback: 'Feedback', other: 'Other' }
const fields = [
  { name: 'name', label: 'Full name', minLength: 2, maxLength: 100, autoComplete: 'name' },
  { name: 'email', label: 'Email address', type: 'email', maxLength: 254, autoComplete: 'email' },
  { name: 'subject', label: 'Subject', minLength: 3, maxLength: 140 },
]

export default function Contact() {
  const config = useResource('/public-config')
  const [token, setToken] = useState(null)
  const [challenge, setChallenge] = useState(0)
  const request = useRef(null)
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [errors, setErrors] = useState({})
  const [submitted, setSubmitted] = useState(false)

  async function submit(event) {
    event.preventDefault()
    if (locked.current) return
    locked.current = true
    const body = Object.fromEntries(new FormData(event.currentTarget))
    const contents = JSON.stringify(body)
    if (request.current?.contents !== contents) request.current = { contents, key: crypto.randomUUID() }
    setError('')
    setErrors({})
    setBusy(true)
    try {
      await api('/contact', { method: 'POST', body: { ...body, challengeToken: token }, idempotencyKey: request.current.key })
      setSubmitted(true)
    } catch (failure) {
      setError(failure.message)
      setErrors(failure.fields || {})
    } finally {
      locked.current = false
      setBusy(false)
      setToken(null)
      setChallenge(value => value + 1)
    }
  }

  const control = name => ({
    id: `contact-${name}`, name, required: true,
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? `contact-${name}-error` : undefined,
  })
  const fieldError = name => errors[name] && <span id={`contact-${name}-error`} className="inline-error">{errors[name]}</span>

  return <div className="shell page-section public-page contact-page">
    <div>
      <p className="eyebrow">RentNest support</p><h1>Contact Us</h1>
      <p className="public-lead">Tell us what happened and which listing or account action it concerns.</p>
      <p>Avoid sharing passwords, payment information, or identity documents in your message.</p>
      <Link className="back-link" to="/faq">Browse frequently asked questions →</Link>
    </div>
    <section className="contact-panel" aria-labelledby="message-heading">
      <h2 id="message-heading">Send a message</h2>
      {config.error && <Failure message={config.error} retry={config.reload} />}
      {!config.data && !config.error && <Loading>Checking support availability…</Loading>}
      {config.data && !config.data.contactEnabled && <p role="status">The contact form is temporarily paused.</p>}
      {submitted ? <div role="status" className="notice success">
        <p><strong>Message sent successfully!</strong></p>
        <p>Thank you for reaching out to RentNest. We&apos;ve received your message and will get back to you as soon as possible.</p>
        <button type="button" className="button button-outline" onClick={() => {
          setSubmitted(false)
          request.current = null
        }}>Send another message</button>
      </div> : config.data?.contactEnabled && <form className="stack-form" onSubmit={submit} aria-busy={busy}>
        {error && <p className="notice error" role="alert">{error}</p>}
        {fields.map(({ name, label, ...rules }) => <div key={name}>
          <label htmlFor={`contact-${name}`}>{label}</label>
          <input {...control(name)} {...rules} />{fieldError(name)}
        </div>)}
        <div>
          <label htmlFor="contact-category">Message category</label>
          <select {...control('category')} defaultValue="">
            <option value="" disabled>Choose a category</option>
            {Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>{fieldError('category')}
        </div>
        <div>
          <label htmlFor="contact-message">Message</label>
          <textarea {...control('message')} minLength={10} maxLength={4000} rows={5} />
          {fieldError('message')}
        </div>
        <div hidden><input name="website" tabIndex={-1} autoComplete="off" /></div>
        {config.data.turnstileSiteKey && <Turnstile key={challenge} siteKey={config.data.turnstileSiteKey} action="contact" onToken={setToken} />}
        <button type="submit" className="button button-primary" disabled={busy || (config.data.turnstileSiteKey && !token)}>{busy ? 'Sending message…' : 'Send message'}</button>
      </form>}
    </section>
  </div>
}
