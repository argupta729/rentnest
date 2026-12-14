import { useEffect, useRef, useState } from 'react'

function Preview({ photo }) {
  const image = useRef(null)
  useEffect(() => {
    if (!photo.file) return
    const url = URL.createObjectURL(photo.file)
    image.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [photo.file])
  return <img ref={image} src={photo.url} alt={photo.alt || ''} />
}

export default function PhotoEditor({ photos, onChange, settings, busy }) {
  const [notice, setNotice] = useState('')
  if (!settings?.enabled) return null

  function select(event) {
    const files = Array.from(event.target.files)
    event.target.value = ''
    if (!files.length) return
    if (photos.length + files.length > settings.maxImages) {
      setNotice(`A listing can have up to ${settings.maxImages} photos.`)
      return
    }
    if (files.some(file => file.size > settings.maxBytes || !/\.(jpe?g|png|webp)$/i.test(file.name))) {
      setNotice(`Choose JPEG, PNG or WebP photos up to ${settings.maxBytes / 1024 / 1024} MB each.`)
      return
    }
    setNotice('')
    onChange([...photos, ...files.map(file => ({ key: crypto.randomUUID(), file, alt: '' }))])
  }

  function move(from, to) {
    const next = [...photos]
    const [photo] = next.splice(from, 1)
    next.splice(to, 0, photo)
    onChange(next)
  }

  return <fieldset disabled={busy}>
    <legend>Property photos</legend>
    <label htmlFor="property-photos">Add photos</label>
    <input id="property-photos" type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={select}
      aria-describedby="photo-guidance" />
    <p id="photo-guidance" className="field-note photo-note">Up to {settings.maxImages} photos, {settings.maxBytes / 1024 / 1024} MB each. The first photo is the cover.</p>
    {notice && <p role="alert" className="inline-error">{notice}</p>}
    {photos.length > 0 && <ol className="photo-editor-list" aria-label="Photo order">
      {photos.map((photo, index) => <li key={photo.key}>
        <Preview photo={photo} />
        <div>
          <label>Photo {index + 1} description{index === 0 ? ' (cover)' : ''}
            <input value={photo.alt} maxLength={160} onChange={event =>
              onChange(photos.map(item => item.key === photo.key ? { ...item, alt: event.target.value } : item))} />
          </label>
          <div className="photo-actions">
            <button type="button" className="button button-outline" disabled={index === 0}
              aria-label={`Make photo ${index + 1} the cover`} onClick={() => move(index, 0)}>Make cover</button>
            <button type="button" className="button button-outline" disabled={index === 0}
              aria-label={`Move photo ${index + 1} earlier`} onClick={() => move(index, index - 1)}>Earlier</button>
            <button type="button" className="button button-outline" disabled={index === photos.length - 1}
              aria-label={`Move photo ${index + 1} later`} onClick={() => move(index, index + 1)}>Later</button>
            <button type="button" className="button button-outline" aria-label={`Remove photo ${index + 1}`}
              onClick={() => { setNotice(''); onChange(photos.filter(item => item.key !== photo.key)) }}>Remove</button>
          </div>
        </div>
      </li>)}
    </ol>}
  </fieldset>
}
