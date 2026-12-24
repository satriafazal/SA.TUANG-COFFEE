const SNAP_SCRIPT_URL = (
  import.meta.env.VITE_MIDTRANS_SNAP_URL ?? 'https://app.sandbox.midtrans.com/snap/snap.js'
).trim()

const SNAP_CLIENT_KEY = (import.meta.env.VITE_MIDTRANS_CLIENT_KEY ?? '').trim()

let snapLoadPromise: Promise<boolean> | null = null

export function ensureSnapLoaded(): Promise<boolean> {
  if (typeof window === 'undefined') {
    return Promise.resolve(false)
  }

  const win = window as Window & { snap?: { pay?: (...args: unknown[]) => void } }
  if (typeof win.snap?.pay === 'function') {
    return Promise.resolve(true)
  }

  if (snapLoadPromise) {
    return snapLoadPromise
  }

  snapLoadPromise = new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-satuang-snap="true"]')
    if (existing) {
      const state = existing.getAttribute('data-snap-state')
      if (state === 'loaded') {
        resolve(typeof win.snap?.pay === 'function')
        return
      }
      if (state === 'error') {
        existing.remove()
      } else {
        existing.addEventListener('load', () => resolve(typeof win.snap?.pay === 'function'), {
          once: true,
        })
        existing.addEventListener(
          'error',
          () => {
            snapLoadPromise = null
            resolve(false)
          },
          { once: true },
        )
        return
      }
    }

    const script = document.createElement('script')
    script.src = SNAP_SCRIPT_URL
    script.async = true
    script.setAttribute('data-satuang-snap', 'true')
    script.setAttribute('data-snap-state', 'loading')
    if (SNAP_CLIENT_KEY) {
      script.setAttribute('data-client-key', SNAP_CLIENT_KEY)
    }
    script.onload = () => {
      const ready = typeof win.snap?.pay === 'function'
      script.setAttribute('data-snap-state', ready ? 'loaded' : 'error')
      if (!ready) {
        snapLoadPromise = null
      }
      resolve(ready)
    }
    script.onerror = () => {
      script.setAttribute('data-snap-state', 'error')
      snapLoadPromise = null
      resolve(false)
    }
    document.head.appendChild(script)
  })

  return snapLoadPromise
}
