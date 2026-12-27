import { uploadProblem, type UploadFolder } from '@aura/shared/local'

// Calls the local server (proxied by Vite in dev) with this browser's sign-in
// token. Errors carry the server's message for the toast.
const TOKEN_KEY = 'aura-token'
const listeners = new Set<() => void>()
const stored = () => {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}
let token = stored()
const setToken = (value: string | null) => {
  token = value
  listeners.forEach((f) => f())
}
// Signing in or out in another tab counts here too.
window.addEventListener('storage', (e) => e.key === TOKEN_KEY && setToken(e.newValue))

export const readToken = () => token
export function saveToken(value: string | null) {
  try {
    if (value) localStorage.setItem(TOKEN_KEY, value)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    // storage blocked: signed in for this tab only
  }
  setToken(value)
}
export function onTokenChange(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly details?: unknown) {
    super(message)
    this.name = 'ApiError'
  }
}

export const OFFLINE_MESSAGE = 'The local server isn’t answering. Check that npm run dev is running.'

interface Options {
  method?: string
  body?: unknown
}
/** A participant route (/api/p). */
export const api = <T>(path: string, options?: Options) => call<T>(`/api/p${path}`, options)
/** A sign-in route (/api/auth). */
export const authApi = <T>(path: string, options?: Options) => call<T>(`/api/auth${path}`, options)

async function call<T>(url: string, options: Options = {}): Promise<T> {
  const used = token
  const res = await send(url, {
    method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
    headers: {
      Accept: 'application/json',
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(used ? { Authorization: `Bearer ${used}` } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })
  const data = res.status === 204 ? undefined : await res.json().catch(() => undefined)
  if (!res.ok) {
    // This sign-in has ended (signed out elsewhere, or too old).
    if (res.status === 401 && used && used === token) saveToken(null)
    const e = data as { message?: string; error?: string; details?: unknown } | undefined
    throw new ApiError(e?.message ?? `Request failed (${res.status})`, res.status, e?.error, e?.details)
  }
  return data as T
}

/** fetch, with a clear message when the local server doesn't answer. */
async function send(url: string, init: RequestInit) {
  try {
    return await fetch(url, init)
  } catch {
    throw new ApiError(OFFLINE_MESSAGE, 0, 'OFFLINE')
  }
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

const EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }

/** Saves a file on the local server (photos, decks, videos, complaint evidence). Returns its address. */
export async function uploadFile(folder: UploadFolder, file: Blob, onProgress?: (pct: number) => void, signal?: AbortSignal): Promise<string> {
  const name = file instanceof File ? file.name : `file.${EXTENSION[file.type] ?? 'bin'}`
  const problem = uploadProblem(folder, name, file.size)
  if (problem) throw new Error(problem)
  return new Promise((resolve, reject) => {
    // XMLHttpRequest, because fetch can't report upload progress.
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api/p/uploads/${folder}?name=${encodeURIComponent(name)}`)
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100))
    xhr.onload = () => {
      let json: { url?: string; message?: string } = {}
      try {
        json = JSON.parse(xhr.responseText) as typeof json
      } catch {
        // not JSON: reported below
      }
      if (xhr.status < 300 && json.url) resolve(json.url)
      else reject(new Error(json.message ?? `Upload failed (${xhr.status})`))
    }
    xhr.onerror = () => reject(new Error(OFFLINE_MESSAGE))
    signal?.addEventListener('abort', () => {
      xhr.abort()
      reject(new Error('Upload cancelled'))
    })
    xhr.send(file)
  })
}
