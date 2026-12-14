import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../services/api'

const categories = { account: 'Account', listing: 'Listing', inquiry: 'Rental inquiry', feedback: 'Feedback', other: 'Other' }
const fields = [
  { name: 'name', label: 'Full name', minLength: 2, maxLength: 100, autoComplete: 'name' },
  { name: 'email', label: 'Email address', type: 'email', maxLength: 254, autoComplete: 'email' },
  { name: 'subject', label: 'Subject', minLength: 3, maxLength: 140 },
]

export default function Contact() {
  const request = useRef(null)
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [errors, setErrors] = useState({})
  const [reference, setReference] = useState(null)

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
      const saved = await api('/contact', { method: 'POST', body, idempotencyKey: request.current.key })
      setReference({ id: saved.id, notificationStatus: saved.notificationStatus })
    } catch (failure) {
      setError(failure.message)
      setErrors(failure.fields || {})
    } finally {
      locked.current = false
      setBusy(false)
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
      {reference ? <div role="status" className="notice success">
        <p>
          Your message has been saved. Support reference: {reference.id}.{' '}
          {reference.notificationStatus === 'accepted'
            ? 'Our support team has been notified by email.'
            : 'Our support team can review it using this reference.'}
        </p>
        <button type="button" className="button button-outline" onClick={() => {
          setReference(null)
          request.current = null
        }}>Send another message</button>
      </div> : <form className="stack-form" onSubmit={submit} aria-busy={busy}>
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
        <button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Sending message…' : 'Send message'}</button>
      </form>}
    </section>
  </div>
}
