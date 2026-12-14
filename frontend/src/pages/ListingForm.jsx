import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import PhotoEditor from '../components/PhotoEditor'
import { Failure, Loading } from '../components/Feedback'
import { useSession } from '../hooks/session'
import { useResource } from '../hooks/useResource'
import { amenities, furnishings, types } from '../utils/propertyOptions'

function Form({ initial }) {
  const { write } = useSession()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const settings = useResource('/properties/image-settings')
  const [id, setId] = useState(initial?.id)
  const [revision, setRevision] = useState(initial?.imageRevision)
  const [photos, setPhotos] = useState(() => (initial?.images || []).map(photo => ({ ...photo, key: 'stored-' + photo.id })))
  const [photosChanged, setPhotosChanged] = useState(false)
  const [publication, setPublication] = useState(Boolean(initial?.published))

  async function submit(event) {
    event.preventDefault()
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    const data = new FormData(event.currentTarget)
    const values = Object.fromEntries(data)
    values.amenities = data.getAll('amenities')
    values.furnishing = values.furnishing || null
    for (const field of ['rent', 'bedrooms', 'area_sqft']) values[field] = Number(values[field])
    values.published = values.published === 'true'
    let propertyId = id
    let imageRevision = revision
    let awaitingPhotos = photosChanged
    const publish = values.published
    try {
      if (awaitingPhotos) values.published = publication
      if (propertyId) {
        await write('/properties/' + propertyId, 'PUT', values)
      } else {
        const created = await write('/properties', 'POST', values)
        propertyId = created.id
        imageRevision = created.imageRevision
        setId(propertyId)
        setRevision(imageRevision)
      }
      setPublication(values.published)
      if (awaitingPhotos) {
        const upload = new FormData()
        let index = 0
        const images = photos.map(photo => {
          if (!photo.file) return { id: photo.id, alt: photo.alt }
          upload.append('photos', photo.file)
          return { file: index++, alt: photo.alt }
        })
        upload.set('manifest', JSON.stringify({ revision: imageRevision, images }))
        const result = await write('/properties/mine/' + propertyId + '/images', 'PUT', upload)
        setRevision(result.imageRevision)
        setPhotos(result.images.map(photo => ({ ...photo, key: 'stored-' + photo.id })))
        setPhotosChanged(false)
        awaitingPhotos = false
      }
      if (publish !== values.published) {
        await write('/properties/' + propertyId + '/publication', 'PATCH', { published: publish })
      }
      navigate('/dashboard')
    } catch (failure) {
      const guidance = awaitingPhotos && propertyId && !initial ? ' The new listing is saved as a draft. Retry to finish publishing.' : ''
      setError(failure.message + guidance)
    } finally {
      locked.current = false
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
          <label className="full-field">Image URL (optional)<input name="image" inputMode="url" placeholder="/homes/studio.jpg" maxLength="500" defaultValue={initial?.image || ''} />
            <small>Public covers use gallery photos, bundled images{settings.data?.legacyOrigin ? ' or the approved image host' : ''}.</small>
          </label>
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
      {settings.error && <Failure message="Photo settings could not be loaded." retry={settings.reload} />}
      {!settings.data && !settings.error && <Loading>Loading photo settings…</Loading>}
      <PhotoEditor photos={photos} settings={settings.data} busy={busy} onChange={items => {
        setPhotos(items)
        setPhotosChanged(true)
      }} />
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
