export default function Pagination({ result, onPage, label = 'Result pages' }) {
  const pages = Math.ceil(result.total / result.perPage)
  if (pages <= 1 && result.page <= 1) return null
  return <nav className="pagination" aria-label={label}>
    {result.page > pages && result.page > 1
      ? <button className="button button-outline" onClick={() => onPage(1)}>Back to first page</button>
      : <>
        <button className="button button-outline" disabled={result.page <= 1} onClick={() => onPage(result.page - 1)}>Previous</button>
        <span>Page {result.page} of {pages}</span>
        <button className="button button-outline" disabled={result.page >= pages} onClick={() => onPage(result.page + 1)}>Next</button>
      </>}
  </nav>
}
