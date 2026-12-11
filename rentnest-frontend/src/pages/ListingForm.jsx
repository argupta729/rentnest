import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Failure, Loading } from '../components/Feedback'
import { useSession } from '../session'
import { useResource } from '../useResource'
import { amenities, furnishings, types } from '../propertyOptions'

function Form({ initial }) {
  const { write } = useSession()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const data = new FormData(event.currentTarget)
    const values = Object.fromEntries(data)
    values.amenities = data.getAll('amenities')
    values.furnishing = values.furnishing || null
    for (const field of ['rent', 'bedrooms', 'area_sqft']) values[field] = Number(values[field])
    values.published = values.published === 'true'
    try {
      await write(initial ? '/properties/' + initial.id : '/properties', initial ? 'PUT' : 'POST', values)
      navigate('/dashboard')
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return <>
    {error && <Failure message={error} />}
    <form className="listing-form" onSubmit={submit}>
      <fieldset>
        <legend>Basic information</legend>
        <div className="form-fields">
          <label className="full-field">Listing title<input name="title" maxLength="100" defaultValue={initial?.title} required /></label>
          <label>City<input name="city" maxLength="80" defaultValue={initial?.city} required /></label>
          <label>Neighbourhood<input name="location" maxLength="120" defaultValue={initial?.location} required /></label>
          <label className="full-field">Description<textarea name="description" rows="5" maxLength="2000" defaultValue={initial?.description} required /></label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Property details</legend>
        <div className="form-fields">
          <label>Property type<select name="property_type" defaultValue={initial?.property_type}>
            {types.map(type => <option key={type}>{type}</option>)}
          </select></label>
          <label>Monthly rent (₹)<input name="rent" type="number" min="1" max="99999999.99" step="0.01" defaultValue={initial?.rent} required /></label>
          <label>Bedrooms (0 for studio)<input name="bedrooms" type="number" min="0" max="30" defaultValue={initial?.bedrooms} required /></label>
          <label>Area (sq ft)<input name="area_sqft" type="number" min="1" max="1000000" defaultValue={initial?.area_sqft} required /></label>
          <label>Furnishing<select name="furnishing" defaultValue={initial?.furnishing || ''}>
            <option value="">Not specified</option>
            {furnishings.map(option => <option key={option}>{option}</option>)}
          </select></label>
          <label className="full-field">Image URL (optional)<input name="image" inputMode="url" placeholder="https://…" maxLength="500" defaultValue={initial?.image || ''} /></label>
          <label>Publication<select name="published" defaultValue={initial && !initial.published ? 'false' : 'true'}>
            <option value="true">Published</option><option value="false">Unpublished</option>
          </select></label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Amenities</legend>
        <div className="amenity-options">
          {amenities.map(amenity => <label key={amenity}>
            <input type="checkbox" name="amenities" value={amenity} defaultChecked={initial?.amenities?.includes(amenity)} />
            {amenity}
          </label>)}
        </div>
      </fieldset>
      <div className="form-actions">
        <button className="button button-primary" disabled={busy}>{busy ? 'Saving…' : initial ? 'Save changes' : 'Create listing'}</button>
        <Link className="button button-outline" to="/dashboard">Cancel</Link>
      </div>
    </form>
  </>
}

export default function ListingForm() {
  const { id } = useParams()
  const current = useResource(id ? '/properties/mine/' + encodeURIComponent(id) : null)
  return <section className="shell page-section form-page">
    <Link className="back-link" to="/dashboard">← My listings</Link>
    <div className="page-heading"><h1>{id ? 'Edit listing' : 'New listing'}</h1></div>
    {current.error ? <Failure message={current.error} retry={current.reload} />
      : id && !current.data ? <Loading>Loading the listing…</Loading>
      : <Form key={id || 'new'} initial={current.data?.property} />}
  </section>
}
