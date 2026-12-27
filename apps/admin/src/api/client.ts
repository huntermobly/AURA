import { uploadProblem, type UploadFolder } from "@aura/shared/local";
import { readToken, saveToken } from "../auth/token";
import { validateRequestBody } from "./validation";

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly details?: unknown) {
    super(message);
    this.name = "ApiError";
  }
}

type ApiOptions = Omit<RequestInit, "body"> & { body?: unknown };

/** An admin route (/api/admin). */
export const api = <T>(path: string, options?: ApiOptions) => call<T>("/api/admin", path, options);
/** A sign-in route (/api/auth). */
export const authApi = <T>(path: string, options?: ApiOptions) => call<T>("/api/auth", path, options);

function send(url: string, init: RequestInit) {
  return fetch(url, init).catch(() => {
    throw new ApiError("The local server isn’t answering. Start it with “npm run dev”.", 0, "OFFLINE");
  });
}

/** This sign-in has ended (signed out elsewhere, or too old). */
function dropIfEnded(status: number, used: string | null) {
  if (status === 401 && used && used === readToken()) saveToken(null);
}

async function call<T>(root: string, path: string, options: ApiOptions = {}): Promise<T> {
  const token = readToken();
  const requestBody = options.body === undefined ? undefined : validateRequestBody(path, options.body);
  const response = await send(`${root}${path}`, {
    ...options,
    headers: {
      Accept: "application/json",
      ...(requestBody === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
    body: requestBody === undefined ? undefined : JSON.stringify(requestBody),
  });

  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get("content-type") || "";
  if (!response.ok) {
    dropIfEnded(response.status, token);
    const error = contentType.includes("json") ? await response.json() as { message?: string; error?: string; details?: unknown } : null;
    throw new ApiError(error?.message || `Request failed (${response.status})`, response.status, error?.error, error?.details);
  }
  if (!contentType.includes("json")) return await response.blob() as T;
  return await response.json() as T;
}

/** Saves a file on the local server and returns its address. `base` is the event's API path. */
export async function uploadFile(base: string, folder: UploadFolder, file: File): Promise<string> {
  const problem = uploadProblem(folder, file.name, file.size);
  if (problem) throw new Error(problem);
  const token = readToken();
  const response = await send(`/api/admin${base}/uploads/${folder}?name=${encodeURIComponent(file.name)}`, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: file,
  });
  dropIfEnded(response.status, token);
  const json = (await response.json().catch(() => null)) as { url?: string; message?: string; error?: string } | null;
  if (!response.ok || !json?.url) throw new ApiError(json?.message || `Upload failed (${response.status})`, response.status, json?.error);
  return json.url;
}

export const eventPath = (eventId: string, path: string) => `/events/${encodeURIComponent(eventId)}/${path.replace(/^\//, "")}`;

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
