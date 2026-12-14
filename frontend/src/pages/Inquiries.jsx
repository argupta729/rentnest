import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Empty, Failure, Loading } from '../components/Feedback'
import Pagination from '../components/Pagination'
import { useSession } from '../hooks/session'
import { useResource } from '../hooks/useResource'

const date = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

function Inquiry({ inquiry, owner, onReply }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function reply(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await onReply(inquiry.id, new FormData(event.currentTarget).get('message'))
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return <article className="inquiry-row">
    <div className="inquiry-heading">
      <div>
        <h2>{inquiry.published ? <Link to={'/properties/' + inquiry.property_id}>{inquiry.property_title}</Link> : inquiry.property_title}</h2>
        <p>{owner && <>{inquiry.tenant_name} · </>}
          <time dateTime={inquiry.created_at}>{date.format(new Date(inquiry.created_at))}</time>
        </p>
      </div>
      <span className={inquiry.reply ? 'status published' : 'status'}>{inquiry.reply ? 'Replied' : 'Awaiting reply'}</span>
    </div>
    <p className="inquiry-message">{inquiry.message}</p>
    {inquiry.reply && <div className="inquiry-reply">
      <strong>{owner ? 'Your reply' : 'Owner reply'}</strong>
      <p>{inquiry.reply}</p>
    </div>}
    {owner && !inquiry.reply && <form className="stack-form inquiry-reply-form" onSubmit={reply}>
      {error && <Failure message={error} />}
      <label>Your reply<textarea name="message" rows="3" minLength="10" maxLength="1000" required /></label>
      <button className="button button-primary" disabled={busy}>{busy ? 'Sending…' : 'Send reply'}</button>
    </form>}
  </article>
}

export default function Inquiries() {
  const { user, write } = useSession()
  const [params, setParams] = useSearchParams()
  const page = params.get('page')
  const owner = user.role === 'owner'
  const inbox = useResource('/inquiries' + (page ? '?page=' + encodeURIComponent(page) : ''))
  const [status, setStatus] = useState('')

  async function reply(id, message) {
    await write('/inquiries/' + id + '/reply', 'POST', { message })
    setStatus('Reply sent.')
    inbox.reload()
  }

  return <section className="shell page-section">
    <Link className="back-link" to="/dashboard">{owner ? '← My listings' : '← Saved homes'}</Link>
    <div className="page-heading"><h1>{owner ? 'Inquiry inbox' : 'Inquiry history'}</h1></div>
    {status && <p role="status" className="notice success">{status}</p>}
    {inbox.error ? <Failure message={inbox.error} retry={inbox.reload} />
      : !inbox.data ? <Loading>Loading inquiries…</Loading>
      : <>
          {inbox.data.data.length > 0 ? <div className="inquiry-list">
            {inbox.data.data.map(inquiry => <Inquiry key={inquiry.id} inquiry={inquiry} owner={owner} onReply={reply} />)}
          </div> : <Empty>
            <p>{inbox.data.total ? 'There are no inquiries on this page.' : owner
              ? 'Inquiries from tenants will appear here.' : 'You haven’t sent any inquiries yet.'}</p>
            {!owner && !inbox.data.total && <Link className="button button-primary" to="/properties">Find a home</Link>}
          </Empty>}
          <Pagination result={inbox.data} onPage={page => setParams(page === 1 ? {} : { page })} label="Inquiry pages" />
        </>}
  </section>
}
