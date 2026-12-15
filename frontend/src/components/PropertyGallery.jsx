import { useRef, useState } from 'react'
import { PropertyImage } from './PropertyCard'

function Photo({ photo, eager }) {
  return <img key={photo.url} src={photo.url} alt={photo.alt} loading={eager ? 'eager' : 'lazy'} onError={event => {
    if (!event.currentTarget.src.endsWith('/homes/hero.jpg')) {
      event.currentTarget.src = '/homes/hero.jpg'
      event.currentTarget.alt = 'Photo unavailable'
    }
  }} />
}

export default function PropertyGallery({ property }) {
  const photos = property.images || []
  const [position, setPosition] = useState(0)
  const dialog = useRef(null)
  const opener = useRef(null)
  if (!photos.length) return <div className="detail-media"><PropertyImage property={property} eager /></div>
  const index = Math.min(position, photos.length - 1)
  const photo = photos[index]
  const slide = direction => setPosition((index + direction + photos.length) % photos.length)
  function controls() {
    return <div className="gallery-controls">
      {photos.length > 1 && <button type="button" className="button button-outline" onClick={() => slide(-1)}>Previous photo</button>}
      <span role="status" aria-live="polite">Photo {index + 1} of {photos.length}</span>
      {photos.length > 1 && <button type="button" className="button button-outline" onClick={() => slide(1)}>Next photo</button>}
    </div>
  }

  return <section className="property-gallery" aria-label="Property photos" onKeyDown={event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    slide(event.key === 'ArrowLeft' ? -1 : 1)
  }}>
    <div className="detail-media"><Photo photo={photo} eager /></div>
    {controls()}
    <button ref={opener} className="button button-outline" type="button" onClick={() => dialog.current.showModal()}>View larger photo</button>
    {photos.length > 1 && <div className="gallery-thumbnails" role="group" aria-label="Choose a photo">
      {photos.map((item, i) => <button type="button" key={item.id} aria-pressed={index === i}
        aria-label={`View photo ${i + 1}`} onClick={() => setPosition(i)}>
        <Photo photo={{ ...item, alt: '' }} />
      </button>)}
    </div>}
    <dialog ref={dialog} className="gallery-dialog" aria-label="Expanded property photo" onClose={() => opener.current?.focus()}>
      <div className="gallery-dialog-actions">
        <button className="button button-outline" type="button" onClick={() => dialog.current.close()}>Close photo</button>
      </div>
      <Photo photo={photo} />
      {controls()}
    </dialog>
  </section>
}
