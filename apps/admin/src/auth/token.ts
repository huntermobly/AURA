// This browser's sign-in token, from /api/auth.
const KEY = "aura-admin-token";
const listeners = new Set<() => void>();

const stored = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
let token = stored();

const set = (value: string | null) => {
  token = value;
  listeners.forEach((f) => f());
};
// Signing in or out in another tab counts here too.
window.addEventListener("storage", (e) => e.key === KEY && set(e.newValue));

export const readToken = () => token;

export function saveToken(value: string | null) {
  try {
    if (value) localStorage.setItem(KEY, value);
    else localStorage.removeItem(KEY);
  } catch {
    // storage blocked: signed in for this tab only
  }
  set(value);
}

export function onTokenChange(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
