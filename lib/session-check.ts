/**
 * Asking the server whether the user is signed in, on networks that may be
 * slow, broken or absent.
 *
 * Only a clear "no" (401) means signed out. A timeout, a failed request or a
 * server error says nothing about the session, so callers keep what they knew.
 */

/** Long enough for a slow phone connection, short enough not to feel stuck. */
export const SESSION_CHECK_TIMEOUT_MS = 8_000;

const SIGN_OUT_PENDING_KEY = "cubedev-sign-out-pending";

export interface SessionUser {
  convexId?: string;
  wcaId?: string;
  email?: string;
}

export type SessionCheck =
  | { status: "signed-in"; user: SessionUser | undefined }
  | { status: "signed-out" }
  /** The server couldn't be asked, or couldn't answer. */
  | { status: "unknown" };

function signOutPending(): boolean {
  try {
    return localStorage.getItem(SIGN_OUT_PENDING_KEY) !== null;
  } catch {
    return false;
  }
}

function setSignOutPending(pending: boolean) {
  try {
    if (pending) localStorage.setItem(SIGN_OUT_PENDING_KEY, "1");
    else localStorage.removeItem(SIGN_OUT_PENDING_KEY);
  } catch {
    // Storage blocked: the request itself is all we can do.
  }
}

/** A new sign-in replaces the session the user had asked to end. */
export function cancelPendingSignOut() {
  setSignOutPending(false);
}

/**
 * Ends the session on the server. The cookie can't be removed from the page,
 * so if the server can't be reached this is remembered and finished before any
 * session is restored: signing out offline must stay signed out.
 */
export async function endServerSession(): Promise<void> {
  setSignOutPending(true);
  try {
    const response = await fetch("/api/auth/session", {
      method: "DELETE",
      credentials: "include",
      keepalive: true,
      signal: AbortSignal.timeout(SESSION_CHECK_TIMEOUT_MS),
    });
    if (response.ok) setSignOutPending(false);
  } catch {
    // Still pending: checkSession finishes it.
  }
}

export async function checkSession(): Promise<SessionCheck> {
  if (signOutPending()) {
    // Signed out as far as the user is concerned, whether or not the server
    // has heard yet. Not on the sign-in callback: that is about to create a
    // new session, which this could end instead.
    if (!location.pathname.startsWith("/auth/")) await endServerSession();
    return { status: "signed-out" };
  }
  try {
    const response = await fetch("/api/auth/session", {
      credentials: "include",
      signal: AbortSignal.timeout(SESSION_CHECK_TIMEOUT_MS),
    });
    if (response.status === 401) return { status: "signed-out" };
    if (!response.ok) return { status: "unknown" };
    const body = (await response.json()) as { user?: SessionUser };
    return { status: "signed-in", user: body.user };
  } catch {
    return { status: "unknown" };
  }
}
