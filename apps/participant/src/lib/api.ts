import { uploadProblem, type UploadFolder } from '@hackos/shared/local'
import { auth } from '../firebase'

// Calls the participant API (/api/p, proxied by Vite in dev) with the signed-in
// user's Firebase ID token. Errors carry the server's message for the toast.

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly details?: unknown) {
    super(message)
    this.name = 'ApiError'
  }
}

export const OFFLINE_MESSAGE = 'The local server isn’t answering. Check that pnpm dev is running.'

export async function api<T>(path: string, options: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const token = options.token ?? (await auth.currentUser?.getIdToken())
  const res = await send(`/api/p${path}`, {
    method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
    headers: {
      Accept: 'application/json',
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })
  const data = res.status === 204 ? undefined : await res.json().catch(() => undefined)
  if (!res.ok) {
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
  const token = await auth.currentUser?.getIdToken()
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
