import { useSyncExternalStore } from "react";

// Is the local server answering? navigator.onLine can't tell us: it turns false
// whenever Wi-Fi is off, although everything runs on this computer.

const CHECK_MS = 5_000;
let online = true;
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

export async function serverAnswers(): Promise<boolean> {
  let ok = false;
  try {
    ok = (await fetch("/api/public/health", { cache: "no-store", signal: AbortSignal.timeout(4_000) })).ok;
  } catch {
    // not answering
  }
  if (ok !== online) {
    online = ok;
    listeners.forEach((f) => f());
  }
  return ok;
}

const check = () => void serverAnswers();

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    check();
    timer = setInterval(check, CHECK_MS);
    addEventListener("online", check);
    addEventListener("offline", check);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    clearInterval(timer);
    removeEventListener("online", check);
    removeEventListener("offline", check);
  };
}

/** True while the local server answers. */
export const useOnline = () => useSyncExternalStore(subscribe, () => online);
