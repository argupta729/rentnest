import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useSession } from '../session'
import { useResource } from '../useResource'
import { Empty, Failure, Loading } from '../components/Feedback'
import PropertyCard, { PropertyImage } from '../components/PropertyCard'
import { formatRent } from '../format'

function OwnerListing({ property, changePublication }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function change() {
    setBusy(true)
    setError('')
    try {
      await changePublication(property)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return <article className="owner-row">
    <div className="owner-thumb"><PropertyImage property={property} /></div>
    <div><h2>{property.title}</h2>
      <p>{property.location}, {property.city} · {formatRent(property.rent)} / month</p>
      <span className={property.published ? 'status published' : 'status'}>{property.published ? 'Published' : 'Unpublished'}</span>
      {error && <p className="inline-error" role="alert">{error}</p>}
    </div>
    <div className="owner-actions">
      <Link className="button button-outline" to={'/dashboard/listings/' + property.id + '/edit'}>Edit <span className="sr-only">{property.title}</span></Link>
      <button className="button button-outline" disabled={busy} onClick={change}>{property.published ? 'Unpublish' : 'Publish'}</button>
    </div>
  </article>
}

export default function Dashboard() {
  const { user, write } = useSession()
  const owner = user.role === 'owner'
  const listings = useResource(owner ? '/properties/mine' : '/properties/saved')
  const [updated, setUpdated] = useState('')

  async function changePublication(property) {
    await write('/properties/' + property.id + '/publication', 'PATCH', { published: !property.published })
    setUpdated(property.title + (property.published ? ' was unpublished.' : ' was published.'))
    listings.reload()
  }

  async function unsave(id) {
    await write('/properties/saved/' + id, 'DELETE')
    setUpdated('Home removed from saved.')
    listings.reload()
  }

  return <section className="shell page-section">
    <div className="page-heading heading-actions">
      <div><p className="eyebrow">{owner ? 'Owner dashboard' : 'Tenant dashboard'}</p>
        <h1>{owner ? 'My listings' : 'Saved homes'}</h1></div>
      {owner && <Link className="button button-primary" to="/dashboard/listings/new">New listing</Link>}
    </div>
    {updated && <p className="notice success" role="status">{updated}</p>}
    {listings.error ? <Failure message={listings.error} retry={listings.reload} />
      : !listings.data ? <Loading>Loading your {owner ? 'listings' : 'saved homes'}…</Loading>
      : !listings.data.data.length ? <Empty>
        <p>{owner ? 'You haven’t created any listings yet.' : 'You haven’t saved any homes yet.'}</p>
        <Link className="button button-primary" to={owner ? '/dashboard/listings/new' : '/properties'}>{owner ? 'Create a listing' : 'Find a home'}</Link>
      </Empty>
      : owner ? <div className="owner-list">
        {listings.data.data.map(property => <OwnerListing property={property} key={property.id} changePublication={changePublication} />)}
      </div> : <div className="property-grid">
        {listings.data.data.map(property => <PropertyCard key={property.id} property={property} saved onSave={unsave} />)}
      </div>}
  </section>
}
