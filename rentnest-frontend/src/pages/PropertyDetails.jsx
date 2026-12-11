import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PropertyImage } from '../components/PropertyCard'
import { Failure, Loading } from '../components/Feedback'
import { formatRent } from '../format'
import { useResource } from '../useResource'
import { useSession } from '../session'

function SaveListing({ propertyId }) {
  const { write } = useSession()
  const saved = useResource('/properties/saved-status?ids=' + propertyId)
  const [override, setOverride] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const included = override ?? saved.data?.ids.includes(propertyId)

  async function toggle() {
    setBusy(true)
    setError('')
    try {
      await write('/properties/saved/' + propertyId, included ? 'DELETE' : 'PUT')
      setOverride(!included)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return <>
    {saved.error && <Failure message={saved.error} retry={saved.reload} />}
    {error && <Failure message={error} />}
    <button className="button button-outline" type="button" aria-pressed={Boolean(included)}
      disabled={busy || !saved.data} onClick={toggle}>Save home</button>
  </>
}

function InquiryAction({ propertyId }) {
  const { write } = useSession()
  const status = useResource('/inquiries/property/' + propertyId)
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await write('/inquiries/property/' + propertyId, 'POST', {
        message: new FormData(event.currentTarget).get('message'),
      })
      setSent(true)
    } catch (failure) {
      if (failure.status === 409) status.reload()
      else setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return <section className="detail-inquiry" aria-labelledby="inquiry-heading">
    <h2 id="inquiry-heading">Ask about this home</h2>
    {status.error ? <Failure message={status.error} retry={status.reload} />
      : sent || status.data?.inquiry ? <>
        <p className="notice success" role="status">
          {status.data?.inquiry?.replied_at ? 'The owner replied to your inquiry.' : 'Inquiry sent to the owner.'}
        </p>
        <Link className="button button-outline" to="/dashboard/inquiries">View inquiry history</Link>
      </>
      : !status.data ? <Loading>Checking inquiry history…</Loading>
      : <form className="stack-form" onSubmit={submit}>
        {error && <Failure message={error} />}
        <label>Your message<textarea name="message" rows="3" required minLength="10" maxLength="1000"
          placeholder="Ask about availability or arranging a viewing." /></label>
        <button className="button button-primary" disabled={busy}>{busy ? 'Sending…' : 'Send inquiry'}</button>
      </form>}
  </section>
}

export default function PropertyDetails() {
  const { id } = useParams()
  const { user } = useSession()
  const { data, error, reload } = useResource('/properties/' + encodeURIComponent(id))
  if (error || !data) return <section className="shell page-section">
    <Link className="back-link" to="/properties">← All homes</Link>
    {error ? <>
      <h1>Listing unavailable</h1>
      <Failure message={error} retry={reload} />
    </> : <Loading>Loading this home…</Loading>}
  </section>

  const { property } = data
  const tenantKey = user?.id + ':' + property.id
  return <section className="shell page-section">
    <Link className="back-link" to="/properties">← All homes</Link>
    <div className="page-heading detail-heading">
      <p className="eyebrow">{property.location}, {property.city}</p>
      <h1>{property.title}</h1>
    </div>
    <div className="detail-grid">
      <div>
        <div className="detail-media"><PropertyImage property={property} eager /></div>
        <div className="detail-description"><h2>About this home</h2><p>{property.description}</p></div>
        {property.amenities.length > 0 && <section className="detail-description">
          <h2>Amenities</h2>
          <ul className="amenity-list">{property.amenities.map(amenity => <li key={amenity}>{amenity}</li>)}</ul>
        </section>}
      </div>
      <aside className="detail-summary" aria-label="Rental information">
        <p className="property-location">{property.property_type}</p>
        <p className="property-price">{formatRent(property.rent)}<span> / month</span></p>
        <dl className="detail-facts">
          <div><dt>Bedrooms</dt><dd>{property.bedrooms || 'Studio'}</dd></div>
          <div><dt>Area</dt><dd>{property.area_sqft.toLocaleString('en-IN')} sq ft</dd></div>
          {property.furnishing && <div><dt>Furnishing</dt><dd>{property.furnishing}</dd></div>}
        </dl>
        {user?.role === 'tenant' && <>
          <SaveListing key={'save:' + tenantKey} propertyId={property.id} />
          <InquiryAction key={'inquiry:' + tenantKey} propertyId={property.id} />
        </>}
        {!user && <div className="detail-actions">
          <Link className="button button-primary" to="/login" state={{ from: '/properties/' + id }}>Log in to inquire</Link>
          <Link className="button button-outline" to="/login" state={{ from: '/properties/' + id }}>Log in to save</Link>
        </div>}
      </aside>
    </div>
  </section>
}
