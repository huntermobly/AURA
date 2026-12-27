import { useSyncExternalStore } from 'react'

// Is the local server answering? navigator.onLine can't tell us: it turns false
// whenever Wi-Fi is off, although everything runs on this computer.

const CHECK_MS = 10_000
let offline = false
let timer: ReturnType<typeof setInterval> | undefined
const listeners = new Set<() => void>()

async function check() {
  let ok = false
  try {
    ok = (await fetch('/api/public/health', { cache: 'no-store', signal: AbortSignal.timeout(4_000) })).ok
  } catch {
    // not answering
  }
  if (offline === !ok) return
  offline = !ok
  listeners.forEach((f) => f())
}
const onChange = () => void check()

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    void check()
    timer = setInterval(onChange, CHECK_MS)
    window.addEventListener('online', onChange)
    window.addEventListener('offline', onChange)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    clearInterval(timer)
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

export function useOffline() {
  return { offline: useSyncExternalStore(subscribe, () => offline) }
}
