import { useEffect, useState } from 'react'
import { api } from '../services/api'

export function useResource(path) {
  const [result, setResult] = useState(null)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    api(path, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResult({ path, revision, data })
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ path, revision, error: error.message })
    })
    return () => controller.abort()
  }, [path, revision])
  const current = result?.path === path && result?.revision === revision ? result : null
  return { data: current?.data, error: current?.error, reload: () => setRevision(value => value + 1) }
}
