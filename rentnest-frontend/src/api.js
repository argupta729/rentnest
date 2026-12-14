export async function api(path, { method = 'GET', body, csrfToken, signal, idempotencyKey } = {}) {
  const headers = { Accept: 'application/json' }
  const multipart = body instanceof FormData
  if (body !== undefined && !multipart) headers['Content-Type'] = 'application/json'
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken

  const response = await fetch('/api' + path, {
    method, headers, credentials: 'same-origin', signal,
    body: body === undefined || multipart ? body : JSON.stringify(body),
  })
  if (response.status === 204) return null
  const content = response.headers.get('content-type')?.includes('application/json')
  const data = content ? await response.json() : null
  if (!response.ok || !data) {
    const error = new Error(data?.message || 'RentNest could not complete the request. Please try again.')
    error.status = response.status
    error.fields = data?.errors
    throw error
  }
  return data
}
