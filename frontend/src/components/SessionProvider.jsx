import { useCallback, useEffect, useState } from 'react'
import { api } from '../services/api'
import { SessionContext } from '../hooks/session'

export default function SessionProvider({ children }) {
  const [session, setSession] = useState(null)
  const [pending, setPending] = useState(true)
  const [sessionError, setSessionError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const restore = useCallback(() => {
    setPending(true)
    setSessionError('')
    setAttempt(value => value + 1)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    api('/auth/status', { signal }).then(data => {
      if (data.authenticated) setSession({ user: data.user, csrfToken: data.csrfToken })
      else setSession(null)
    }).catch(error => {
      if (error.name === 'AbortError') return
      setSessionError('We could not check your session. Please try again.')
    }).finally(() => {
      if (!signal.aborted) setPending(false)
    })
    return () => controller.abort()
  }, [attempt])

  async function login(body) {
    const data = await api('/auth/login', { method: 'POST', body })
    setSession(data)
    setSessionError('')
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST', csrfToken: session?.csrfToken }).catch(error => {
      if (error.status !== 401) throw error
    })
    setSession(null)
  }

  async function write(path, method, body) {
    try {
      return await api(path, { method, body, csrfToken: session?.csrfToken })
    } catch (error) {
      if (error.status === 401) setSession(null)
      throw error
    }
  }

  return <SessionContext.Provider value={{
    user: session?.user, pending, sessionError, restore, login, logout, write,
  }}>{children}</SessionContext.Provider>
}
