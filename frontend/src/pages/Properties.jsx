import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useSession } from '../hooks/session'
import { useResource } from '../hooks/useResource'
import PropertyCard from '../components/PropertyCard'
import Pagination from '../components/Pagination'
import { Empty, Failure, Loading } from '../components/Feedback'
import { furnishings, types } from '../utils/propertyOptions'

const advancedFields = ['min_rent', 'max_rent', 'bedrooms', 'furnishing']

function Filters({ params, onFilter }) {
  const [validation, setValidation] = useState('')
  const hasAdvanced = advancedFields.some(key => params.has(key))
  const [expanded, setExpanded] = useState(hasAdvanced)
  const hasFilters = [...params.keys()].some(key => key !== 'page')
  const value = key => params.get(key) || ''

  function submit(event) {
    event.preventDefault()
    const filters = new URLSearchParams()
    for (const [key, input] of new FormData(event.currentTarget)) {
      if (input.trim() && !(key === 'sort' && input === 'newest')) filters.set(key, input.trim())
    }
    if (filters.has('min_rent') && filters.has('max_rent') && Number(filters.get('min_rent')) > Number(filters.get('max_rent'))) {
      setValidation('Maximum rent must be at least the minimum rent.')
      setExpanded(true)
      return
    }
    setValidation('')
    onFilter(filters)
  }

  return <form className="filter-bar filter-extended" onSubmit={submit} aria-label="Catalogue filters">
    <div className="filter-primary">
      <label>Search <input name="q" placeholder="Title or neighbourhood" maxLength="100" defaultValue={value('q')} /></label>
      <label>City <input name="city" placeholder="Any city" maxLength="80" defaultValue={value('city')} /></label>
      <label>Property type <select name="property_type" defaultValue={value('property_type')}>
        <option value="">All property types</option>
        {types.map(type => <option key={type}>{type}</option>)}
      </select></label>
      <label>Sort by <select name="sort" defaultValue={value('sort') || 'newest'}>
        <option value="newest">Newest first</option>
        <option value="price_asc">Price, low to high</option>
        <option value="price_desc">Price, high to low</option>
      </select></label>
    </div>
    <div id="advanced-filters" className="filter-primary" hidden={!expanded}>
      <label>Minimum rent (₹)<input type="number" name="min_rent" min="1" max="99999999.99" step=".01" defaultValue={value('min_rent')} /></label>
      <label>Maximum rent (₹)<input type="number" name="max_rent" min="1" max="99999999.99" step=".01" defaultValue={value('max_rent')} /></label>
      <label>Bedrooms<select name="bedrooms" defaultValue={value('bedrooms')}>
        <option value="">Any bedrooms</option>
        <option value="0">Studio (0)</option>
        {Array.from({ length: 30 }, (_, index) => index + 1).map(number => <option key={number} value={number}>{number}</option>)}
      </select></label>
      <label>Furnishing<select name="furnishing" defaultValue={value('furnishing')}>
        <option value="">Any furnishing</option>
        {furnishings.map(furnishing => <option key={furnishing}>{furnishing}</option>)}
      </select></label>
    </div>
    {validation && <p className="inline-error" role="alert">{validation}</p>}
    <div className="filter-actions">
      <button className="button button-primary">Apply filters</button>
      <button type="button" className="button button-outline" aria-expanded={expanded} aria-controls="advanced-filters"
        onClick={() => setExpanded(value => !value)}>{expanded ? 'Hide extra filters' : 'Rent, bedrooms & furnishing'}</button>
      {hasFilters && <button type="button" className="button button-quiet" onClick={() => onFilter({})}>Clear filters</button>}
    </div>
  </form>
}

function CatalogueCards({ properties, tenantId }) {
  const { write } = useSession()
  const status = useResource(tenantId ? '/properties/saved-status?ids=' + properties.map(property => property.id).join(',') : null)
  const [changes, setChanges] = useState({})

  async function save(id, currentlySaved) {
    await write('/properties/saved/' + id, currentlySaved ? 'DELETE' : 'PUT')
    setChanges(current => ({ ...current, [id]: !currentlySaved }))
  }

  return <>
    {status.error && <Failure message="Saved homes could not be loaded." retry={status.reload} />}
    <div className="property-grid">
      {properties.map(property => <PropertyCard key={property.id} property={property}
        onSave={status.data ? save : undefined} saved={changes[property.id] ?? status.data?.ids.includes(property.id)} />)}
    </div>
  </>
}

export default function Properties() {
  const { user } = useSession()
  const [params, setParams] = useSearchParams()
  const urlParams = params.toString()
  const { data: result, error, reload } = useResource('/properties?' + urlParams)
  const tenantId = user?.role === 'tenant' ? user.id : null

  function page(number) {
    const next = new URLSearchParams(params)
    if (number === 1) next.delete('page')
    else next.set('page', number)
    setParams(next)
  }

  return <section className="shell page-section">
    <div className="page-heading">
      <p className="eyebrow">Rental catalogue</p>
      <h1>Explore <em>homes.</em></h1>
    </div>
    <Filters key={urlParams} params={params} onFilter={setParams} />
    {error ? <Failure message={error} retry={reload} />
      : !result ? <Loading>Finding homes…</Loading>
      : <>
          {result.data.length === 0
            ? <Empty><p>{result.total ? 'This page has no homes.' : 'No homes match these filters.'}</p>
              </Empty>
            : <>
                <p className="results-count" role="status">{result.total} {result.total === 1 ? 'home' : 'homes'} available</p>
                <CatalogueCards key={urlParams + ':' + tenantId} properties={result.data} tenantId={tenantId} />
              </>}
          {result.total > 0 && <Pagination result={result} onPage={page} label="Browse result pages" />}
        </>}
  </section>
}
