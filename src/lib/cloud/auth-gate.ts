import type { CloudUserProfile } from './firebase-sync';

export const LOCAL_OFFLINE_SESSION_KEY = 'ribax_local_offline_session_v1';

interface SessionStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

let memoryOfflineSessionFlag = false;

function resolveSessionStorage(
  explicitStorage?: SessionStorageLike | null
): SessionStorageLike | null {
  if (explicitStorage !== undefined) {
    return explicitStorage;
  }
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
    if (typeof sessionStorage !== 'undefined') {
      return sessionStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function hasLocalOfflineSession(
  explicitStorage?: SessionStorageLike | null
): boolean {
  const store = resolveSessionStorage(explicitStorage);
  if (store) {
    try {
      const val = store.getItem(LOCAL_OFFLINE_SESSION_KEY);
      if (val === '1') {
        memoryOfflineSessionFlag = true;
        return true;
      }
      if (val === null) {
        memoryOfflineSessionFlag = false;
        return false;
      }
    } catch {
      return memoryOfflineSessionFlag;
    }
  }
  return memoryOfflineSessionFlag;
}

export function enterLocalOfflineSession(
  explicitStorage?: SessionStorageLike | null
): void {
  memoryOfflineSessionFlag = true;
  const store = resolveSessionStorage(explicitStorage);
  if (store) {
    try {
      store.setItem(LOCAL_OFFLINE_SESSION_KEY, '1');
    } catch {
      // fallback en memoria ya actualizado
    }
  }
}

export function clearLocalOfflineSession(
  explicitStorage?: SessionStorageLike | null
): void {
  memoryOfflineSessionFlag = false;
  const store = resolveSessionStorage(explicitStorage);
  if (store) {
    try {
      store.removeItem(LOCAL_OFFLINE_SESSION_KEY);
    } catch {
      // fallback en memoria ya actualizado
    }
  }
}

export interface AuthGateDecisionInput {
  hasCloudConfig: boolean;
  authReady: boolean;
  cloudUser: CloudUserProfile | null;
  localOfflineAccepted: boolean;
}

export function shouldShowAuthGate({
  hasCloudConfig,
  authReady,
  cloudUser,
  localOfflineAccepted,
}: AuthGateDecisionInput): boolean {
  if (cloudUser) {
    return false;
  }
  if (localOfflineAccepted) {
    return false;
  }
  if (!hasCloudConfig) {
    return true;
  }
  if (!authReady) {
    return false;
  }
  return true;
}
