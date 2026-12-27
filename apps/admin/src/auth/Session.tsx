import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Me, Role } from "@aura/shared";
import { authApi } from "../api/client";
import { onTokenChange, readToken, saveToken } from "./token";

// Who is signed in and what they may do. The server decides both.
export interface Session {
  user: Me | null;
  role: Role | null;
  /** "*" for the super admin, who picks an event. */
  eventId: string | null;
  loading: boolean;
  /** Signed in, but the local server isn't answering. */
  offline: boolean;
  enter: (token: string) => void;
  signOut: () => Promise<void>;
}

const STAFF: Role[] = ["superadmin", "organizer", "volunteer", "mentor", "judge"];
const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const token = useSyncExternalStore(onTokenChange, readToken);
  const me = useQuery({
    queryKey: ["me", token],
    queryFn: () => authApi<Me>("/me"),
    enabled: Boolean(token),
    // Comes back by itself when the server starts again.
    refetchInterval: (q) => (q.state.status === "error" ? 3_000 : false),
  });

  // Nobody sees what the last person's screens loaded. The test login on the
  // sign-in page belongs to nobody, so it stays.
  const last = useRef(token);
  useEffect(() => {
    if (last.current === token) return;
    last.current = token;
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" && q.queryKey[0] !== "test-login" });
  }, [token, qc]);

  const signOut = useCallback(async () => {
    // Signing out must work even when the server is stopped.
    await authApi("/logout", { method: "POST" }).catch(() => undefined);
    saveToken(null);
  }, []);

  const user = token ? (me.data ?? null) : null;
  const value = useMemo<Session>(
    () => ({
      user,
      role: user && STAFF.includes(user.role) ? user.role : null,
      eventId: user?.eventId ?? null,
      loading: Boolean(token) && !user,
      offline: Boolean(token) && !user && me.isError,
      enter: saveToken,
      signOut,
    }),
    [user, token, me.isError, signOut],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession must be inside SessionProvider");
  return session;
}
