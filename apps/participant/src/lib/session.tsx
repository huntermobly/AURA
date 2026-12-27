import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query'
import { LOCAL } from '@aura/shared/local'
import { api, authApi, onTokenChange, readToken, saveToken } from './api'
import { clearSavedData } from './persist'
import { tr } from '../i18n/strings'

// Who is signed in, which event, and their profile. The event is looked up by
// its code before login, because a new student registers for that event.
export const EVENT_CODE = LOCAL.eventCode

export interface PublicEvent {
  id: string
  name: string
  code: string
  mode: string
  startAt: string
  endAt: string
  tracks: string[]
}

export interface Me {
  uid: string
  profile: null | {
    name?: string
    email?: string
    college?: string
    year?: number
    city?: string
    skills?: string[]
    githubUsername?: string
    photoUrl?: string
    communityOptIn?: boolean
    notifications?: Record<string, boolean>
  }
  registration: null | {
    status: string
    track?: string
    teamId?: string
    slotId?: string
    roomId?: string
    seat?: string
    eligibility?: { result: 'eligible' | 'flagged' | 'rejected'; reason: string; override?: boolean }
    openToReplacement?: { on: boolean; skills: string[]; availability: string }
    registeredAt?: string
    checkedInAt?: string
    mergedInto?: string
    withdrawnAt?: string
  }
}

interface Session {
  signedIn: boolean
  loading: boolean
  event: PublicEvent | undefined
  me: Me | undefined
  /** Signed in with a finished profile. */
  registered: boolean
  /** Returns a one-time sign-in link, which the app shows on screen (no email is sent). */
  requestLink: (email: string) => Promise<string>
  openLink: (linkToken: string) => Promise<void>
  signInWithPassword: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

const Ctx = createContext<Session | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const restoring = useIsRestoring()
  const token = useSyncExternalStore(onTokenChange, readToken)
  const signedIn = Boolean(token)
  const eventQ = useQuery({ queryKey: ['public-event', EVENT_CODE], queryFn: () => api<PublicEvent>(`/public/event?code=${encodeURIComponent(EVENT_CODE)}`), staleTime: 3_600_000 })
  const meQ = useQuery({ queryKey: ['/me'], queryFn: () => api<Me>('/me'), enabled: signedIn })

  // Nothing of the last person stays in this browser after they sign out.
  useEffect(() => {
    if (!signedIn && !restoring) clearSavedData()
  }, [signedIn, restoring])

  const enter = useCallback(
    async (newToken: string) => {
      saveToken(newToken)
      await qc.invalidateQueries()
    },
    [qc],
  )
  const requestLink = useCallback(
    async (email: string) => {
      if (!eventQ.data) throw new Error(tr("Event not found. Run pnpm seed first."))
      return (await authApi<{ link: string }>('/link', { body: { app: 'participant', email, eventId: eventQ.data.id } })).link
    },
    [eventQ.data],
  )
  const openLink = useCallback(async (linkToken: string) => enter((await authApi<{ token: string }>('/link/open', { body: { token: linkToken } })).token), [enter])
  const signInWithPassword = useCallback(async (email: string, password: string) => enter((await authApi<{ token: string }>('/password', { body: { app: 'participant', email, password } })).token), [enter])
  const signOut = useCallback(async () => {
    // Signing out must work even when the server is stopped.
    await authApi('/logout', { method: 'POST' }).catch(() => undefined)
    saveToken(null)
  }, [])

  const me = signedIn ? meQ.data : undefined
  const value = useMemo<Session>(
    () => ({
      signedIn,
      // Saved data shows immediately; only wait for the server when nothing is saved.
      loading: restoring || (!eventQ.data && eventQ.isLoading) || (signedIn && !me && meQ.isLoading),
      event: eventQ.data,
      me,
      registered: Boolean(me?.registration?.status && me.profile?.name),
      requestLink,
      openLink,
      signInWithPassword,
      signOut,
    }),
    [signedIn, restoring, eventQ.data, eventQ.isLoading, meQ.isLoading, me, requestLink, openLink, signInWithPassword, signOut],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useSession() {
  const s = useContext(Ctx)
  if (!s) throw new Error('useSession must be inside SessionProvider')
  return s
}
