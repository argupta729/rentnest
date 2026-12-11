import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PropertyImage } from '../components/PropertyCard'
import { Failure, Loading } from '../components/Feedback'
import { formatRent } from '../format'
import { useResource } from '../useResource'
import { useSession } from '../session'

function SaveListing({ propertyId }) {
  const { write } = useSession()
  const saved = useResource('/properties/saved')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const included = saved.data?.data.some(property => property.id === propertyId)

  async function toggle() {
    setBusy(true)
    setError('')
    try {
      await write('/properties/saved/' + propertyId, included ? 'DELETE' : 'PUT')
      saved.reload()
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
      disabled={busy || !saved.data} onClick={toggle}>
      {included ? 'Remove from saved' : 'Save home'}
    </button>
  </>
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
  return <section className="shell page-section">
    <Link className="back-link" to="/properties">← All homes</Link>
    <div className="page-heading detail-heading">
      <p className="eyebrow">{property.location}, {property.city}</p>
      <h1>{property.title}</h1>
    </div>
    <div className="detail-grid">
      <div className="detail-media"><PropertyImage property={property} eager /></div>
      <div className="detail-summary">
        <p className="property-location">{property.property_type}</p>
        <p className="property-price">{formatRent(property.rent)}<span> / month</span></p>
        <dl className="detail-facts">
          <div><dt>Bedrooms</dt><dd>{property.bedrooms || 'Studio'}</dd></div>
          <div><dt>Area</dt><dd>{property.area_sqft.toLocaleString('en-IN')} sq ft</dd></div>
        </dl>
        {user?.role === 'tenant' && <SaveListing key={user.id + ':' + id} propertyId={property.id} />}
        {!user && <Link className="button button-primary" to="/login" state={{ from: '/properties/' + id }}>Log in to save</Link>}
      </div>
    </div>
    <div className="detail-description"><h2>About this home</h2><p>{property.description}</p></div>
  </section>
}
