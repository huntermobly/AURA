import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The sign-in token: kept in this browser, sent with every request, and dropped
// when the server says it has ended.
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const store = new Map<string, string>()
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

beforeEach(() => {
  vi.resetModules()
  store.clear()
  fetchMock.mockReset()
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('the API client', () => {
  it('sends the saved token', async () => {
    const { api, saveToken } = await import('./api')
    fetchMock.mockResolvedValue(answer(200, { ok: true }))
    await api('/me')
    expect(new Headers(fetchMock.mock.calls[0]![1]?.headers).has('Authorization')).toBe(false)
    saveToken('abc')
    await api('/me')
    expect(fetchMock.mock.calls[1]![0]).toBe('/api/p/me')
    expect(new Headers(fetchMock.mock.calls[1]![1]?.headers).get('Authorization')).toBe('Bearer abc')
  })

  it('signs out when the session has ended, but not for other errors', async () => {
    const { api, readToken, saveToken } = await import('./api')
    saveToken('abc')
    fetchMock.mockResolvedValue(answer(409, { error: 'CONFLICT', message: 'Slot is full' }))
    await expect(api('/slots/1/book', { body: {} })).rejects.toThrow('Slot is full')
    expect(readToken()).toBe('abc')
    fetchMock.mockResolvedValue(answer(401, { error: 'UNAUTHENTICATED', message: 'Sign in again' }))
    await expect(api('/me')).rejects.toThrow()
    expect(readToken()).toBeNull()
    expect(store.size).toBe(0)
  })
})
