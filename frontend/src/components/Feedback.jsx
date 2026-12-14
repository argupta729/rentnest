export function Loading({ children = 'Loading…' }) {
  return <p className="notice" role="status">{children}</p>
}

export function Failure({ message, retry }) {
  return (
    <div className="notice error" role="alert">
      <p>{message}</p>
      {retry && <button type="button" className="button button-outline" onClick={retry}>Try again</button>}
    </div>
  )
}

export function Empty({ children }) {
  return <div className="notice empty">{children}</div>
}
