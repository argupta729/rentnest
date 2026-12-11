import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { useSession } from '../session'
import PropertyCard from '../components/PropertyCard'
import { Empty, Failure, Loading } from '../components/Feedback'

const types = ['Apartment', 'House', 'Studio', 'Villa']

function Filters({ params, onFilter }) {
  const query = params.get('q') || ''
  const city = params.get('city') || ''
  const type = params.get('property_type') || ''

  function submit(event) {
    event.preventDefault()
    const filters = new URLSearchParams()
    for (const [key, value] of new FormData(event.currentTarget)) {
      if (value.trim()) filters.set(key, value.trim())
    }
    onFilter(filters)
  }

  return <form className="filter-bar" onSubmit={submit}>
    <label>Search <input name="q" placeholder="Title or neighbourhood" maxLength="100" defaultValue={query} /></label>
    <label>City <input name="city" placeholder="Any city" maxLength="80" defaultValue={city} /></label>
    <label>Property type <select name="property_type" defaultValue={type}>
      <option value="">All property types</option>
      {types.map(value => <option key={value}>{value}</option>)}
    </select></label>
    <button className="button button-primary">Apply filters</button>
  </form>
}

export default function Properties() {
  const { user, write } = useSession()
  const [params, setParams] = useSearchParams()
  const urlParams = params.toString()
  const [results, setResults] = useState(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [saved, setSaved] = useState(null)
  const tenantId = user?.role === 'tenant' ? user.id : null

  useEffect(() => {
    const controller = new AbortController()
    api('/properties?' + urlParams, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) {
        setResults({ data, urlParams, retry })
        setError('')
      }
    }).catch(err => {
      if (err.name !== 'AbortError') setError({ message: err.message, urlParams, retry })
    })
    return () => controller.abort()
  }, [urlParams, retry])

  useEffect(() => {
    if (!tenantId) return
    const controller = new AbortController()
    api('/properties/saved', { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setSaved({ tenantId, retry, ids: result.data.map(property => property.id) })
    }).catch(err => {
      if (err.name !== 'AbortError') setSaved({ tenantId, retry, error: 'Saved homes could not be loaded.' })
    })
    return () => controller.abort()
  }, [tenantId, retry])

  async function save(id, currentlySaved) {
    await write('/properties/saved/' + id, currentlySaved ? 'DELETE' : 'PUT')
    setSaved(current => {
      if (current?.tenantId !== tenantId || current.retry !== retry || !current.ids) return current
      const ids = currentlySaved ? current.ids.filter(savedId => savedId !== id) : [...current.ids, id]
      return { ...current, ids }
    })
  }

  function page(number) {
    const next = new URLSearchParams(params)
    if (number === 1) next.delete('page')
    else next.set('page', number)
    setParams(next)
  }

  const failure = error?.urlParams === urlParams && error?.retry === retry ? error.message : ''
  const result = results?.urlParams === urlParams && results?.retry === retry ? results.data : null
  const pages = result ? Math.ceil(result.total / result.perPage) : 0
  const savedState = saved?.tenantId === tenantId && saved?.retry === retry ? saved : null

  return <section className="shell page-section">
    <div className="page-heading">
      <p className="eyebrow">Rental catalogue</p>
      <h1>Explore <em>homes.</em></h1>
    </div>
    <Filters key={urlParams} params={params} onFilter={setParams} />
    {savedState?.error && <Failure message={savedState.error} retry={() => setRetry(value => value + 1)} />}
    {failure ? <Failure message={failure} retry={() => setRetry(value => value + 1)} />
      : !result ? <Loading>Finding homes…</Loading>
      : result.data.length === 0 && result.total > 0 ? <Empty>
          <p>This page has no homes.</p>
          <button className="button button-outline" onClick={() => page(1)}>Back to first page</button>
        </Empty>
      : result.data.length === 0 ? <Empty>
          <p>No homes match these filters.</p>
          <button className="button button-outline" onClick={() => setParams({})}>Clear filters</button>
        </Empty>
      : <>
          <p className="results-count" role="status">{result.total} {result.total === 1 ? 'home' : 'homes'} available</p>
          <div className="property-grid">
            {result.data.map(property => <PropertyCard key={property.id} property={property}
              onSave={savedState?.ids ? save : undefined} saved={savedState?.ids?.includes(property.id)} />)}
          </div>
          {pages > 1 && <nav className="pagination" aria-label="Browse result pages">
            <button className="button button-outline" disabled={result.page <= 1} onClick={() => page(result.page - 1)}>Previous</button>
            <span>Page {result.page} of {pages}</span>
            <button className="button button-outline" disabled={result.page >= pages} onClick={() => page(result.page + 1)}>Next</button>
          </nav>}
        </>}
  </section>
}
