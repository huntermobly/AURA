import { QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { DEMO_LOGINS } from '@aura/shared/local'
import { clearSavedData, queryClient } from '../../lib/persist'
import Login from './Login'

vi.mock('../../lib/session', () => ({ useSession: () => ({ event: undefined }) }))
vi.mock('../../lib/api', () => ({ authApi: vi.fn(), errorText: String }))
// Its theme switch needs a browser.
vi.mock('../../components/layout/AuthLayout', () => ({ AuthLayout: ({ children }: { children: ReactNode }) => children }))

/** The sign-in page after the server has answered with this test password. */
function page(password: string | null, mode?: 'signup') {
  queryClient.setQueryData(['test-login'], { password })
  queryClient.setQueryData(['/me'], { uid: 'someone' })
  // Runs whenever nobody is signed in.
  clearSavedData()
  expect(queryClient.getQueryData(['/me'])).toBeUndefined()
  return renderToStaticMarkup(<QueryClientProvider client={queryClient}><MemoryRouter><Login mode={mode} /></MemoryRouter></QueryClientProvider>)
}

it('shows the test login only when the demo data is loaded, and only for signing in', () => {
  expect(page('test-1a2b3c4d')).toContain('test-1a2b3c4d')
  expect(page('test-1a2b3c4d')).toContain(DEMO_LOGINS.student)
  expect(page('test-1a2b3c4d', 'signup')).not.toContain('test-1a2b3c4d')
  expect(page(null)).not.toContain(DEMO_LOGINS.student)
})
