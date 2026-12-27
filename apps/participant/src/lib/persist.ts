import { QueryClient } from '@tanstack/react-query'
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister'

// The app's data is saved in this browser, so it opens and shows the last known
// state (room, schedule, team) when the server is stopped. Cleared on sign-out.

const WEEK = 7 * 24 * 3_600_000
export const CACHE_KEY = 'aura-cache'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      gcTime: WEEK,
      refetchOnWindowFocus: true,
      // Everything is on this computer, so never wait for Wi-Fi.
      networkMode: 'always',
    },
    mutations: { networkMode: 'always' },
  },
})

const storage = (() => {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
})()

export const persister = createSyncStoragePersister({ storage, key: CACHE_KEY, throttleTime: 2000 })

/** Bump when a cached response shape changes, so old saved data is dropped. */
export const CACHE_BUSTER = 'v2'

export const persistOptions = {
  persister,
  maxAge: WEEK,
  buster: CACHE_BUSTER,
  dehydrateOptions: {
    shouldDehydrateQuery: (q: { state: { status: string } }) => q.state.status === 'success',
  },
}

/** The sign-in page still shows these. They belong to nobody. */
const PUBLIC = ['public-event', 'test-login']

export function clearSavedData() {
  queryClient.removeQueries({ predicate: (q) => !PUBLIC.includes(q.queryKey[0] as string) })
  try {
    storage?.removeItem(CACHE_KEY)
  } catch {
    /* storage unavailable */
  }
}
