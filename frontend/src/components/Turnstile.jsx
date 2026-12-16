import { useEffect, useRef, useState } from 'react'

let scriptPromise
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      script.async = true
      script.onload = () => {
        if (window.turnstile) resolve(window.turnstile)
        else reject(new Error('Verification unavailable'))
      }
      script.onerror = () => {
        script.remove()
        reject(new Error('Verification unavailable'))
      }
      document.head.append(script)
    }).catch(error => {
      scriptPromise = undefined
      throw error
    })
  }
  return scriptPromise
}

export default function Turnstile({ siteKey, action, onToken }) {
  const container = useRef(null)
  const [state, setState] = useState('loading')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    let widget
    let client
    const fail = () => {
      if (!active) return
      onToken(null)
      setState('failed')
    }
    loadTurnstile().then(api => {
      if (!active) return
      client = api
      widget = api.render(container.current, {
        sitekey: siteKey, action, size: 'flexible', retry: 'never',
        callback: token => { if (active) { onToken(token); setState('ready') } },
        'error-callback': fail, 'expired-callback': fail, 'timeout-callback': fail,
      })
      setState('ready')
    }).catch(fail)
    return () => { active = false; if (widget !== undefined) client.remove(widget) }
  }, [siteKey, action, onToken, attempt])

  return <div className="stack-form" role="group" aria-label="Spam prevention">
    <div ref={container} />
    {state === 'loading' && <p role="status">Loading verification…</p>}
    {state === 'failed' && <div>
      <p role="alert">Verification expired or could not load. Try again to submit.</p>
      <button type="button" className="button button-outline" onClick={() => {
        setState('loading')
        setAttempt(value => value + 1)
      }}>Retry verification</button>
    </div>}
  </div>
}
