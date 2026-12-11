import { useState } from 'react'
import { Link } from 'react-router-dom'

import { formatRent } from '../format'

export function PropertyImage({ property, eager = false }) {
  return <img src={property.image || '/homes/hero.jpg'} alt={property.image ? 'Illustrative photo for ' + property.title : ''}
    loading={eager ? 'eager' : 'lazy'} onError={event => {
      if (!event.currentTarget.getAttribute('src').endsWith('/homes/hero.jpg')) {
        event.currentTarget.src = '/homes/hero.jpg'
        event.currentTarget.alt = ''
      }
    }} />
}

export default function PropertyCard({ property, saved, onSave }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function toggle() {
    setBusy(true)
    setError('')
    try {
      await onSave(property.id, saved)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="property-card">
      <div className="property-media">
        <Link to={'/properties/' + property.id} className="property-image" tabIndex={-1} aria-hidden="true">
          <PropertyImage property={property} />
        </Link>
        <span className="property-type">{property.property_type}</span>
        {onSave && <button type="button" className="save-button" disabled={busy} aria-pressed={saved}
          aria-label={(saved ? 'Unsave ' : 'Save ') + property.title} onClick={toggle}>
          <span aria-hidden="true">{saved ? '♥' : '♡'}</span>
        </button>}
      </div>
      <div className="property-body">
        <p className="property-location">{property.location}, {property.city}</p>
        <h2><Link to={'/properties/' + property.id}>{property.title}</Link></h2>
        <p className="property-facts"><span>{property.bedrooms || 'Studio'} {property.bedrooms ? 'bed' : ''}</span><span>{property.area_sqft.toLocaleString('en-IN')} sq ft</span></p>
        <p className="property-price">{formatRent(property.rent)}<span> / month</span></p>
        {error && <p className="inline-error" role="alert">{error}</p>}
      </div>
    </article>
  )
}
