import type { FirebaseApp } from 'firebase/app';
import type { Estimate } from '../../types/domain';
import type { AdminSettings } from '../../services/storage/admin-settings';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
  measurementId?: string;
}

export interface CloudUserProfile {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

export type CloudSyncStatus =
  | 'unconfigured'
  | 'signed_out'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'error';

export const FIREBASE_CONFIG_STORAGE_KEY = 'ribax_firebase_web_config_v1';
const CLOUD_APP_NAME = 'ribax-cloud';
const FIRESTORE_SAFE_BYTES = 900_000;

export const FIRESTORE_SECURITY_RULES_SNIPPET = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}`;

function getSafeStorageItem(key: string): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function setSafeStorageItem(key: string, val: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, val);
  } catch {
    // ignore quota/private-mode storage errors
  }
}

function removeSafeStorageItem(key: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

/**
 * Parses either raw JSON or a JS snippet copied from Firebase Console (`const firebaseConfig = { ... };`)
 * and validates the required public web config fields.
 */
export function parseFirebaseConfigInput(raw: string): FirebaseWebConfig {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Pega la configuración JSON o el objeto firebaseConfig de Firebase Console.');
  }

  const startIdx = trimmed.indexOf('{');
  const endIdx = trimmed.lastIndexOf('}');
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error('No se encontró un bloque { ... } válido en la configuración de Firebase.');
  }

  const block = trimmed.slice(startIdx, endIdx + 1);
  let parsed: Record<string, unknown>;

  try {
    parsed = JSON.parse(block) as Record<string, unknown>;
  } catch {
    // Support unquoted keys, single-quoted strings, and trailing commas from Firebase JS snippet
    const normalized = block
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/([{,\r\n])\s*(['"]?)([a-zA-Z0-9_]+)\2\s*:/g, '$1 "$3":')
      .replace(/:\s*'([^']*)'/g, ': "$1"')
      .replace(/,\s*([}\]])/g, '$1');

    try {
      parsed = JSON.parse(normalized) as Record<string, unknown>;
    } catch {
      throw new Error(
        'Formato de configuración Firebase inválido. Copia el bloque { apiKey, authDomain, projectId, appId } completo.'
      );
    }
  }

  const requiredKeys: Array<keyof FirebaseWebConfig> = [
    'apiKey',
    'authDomain',
    'projectId',
    'appId',
  ];
  for (const key of requiredKeys) {
    const val = parsed[key];
    if (typeof val !== 'string' || val.trim().length === 0) {
      throw new Error(`Falta el campo obligatorio "${key}" en la configuración de Firebase.`);
    }
  }

  const optionalStr = (k: string): string | undefined => {
    const v = parsed[k];
    return typeof v === 'string' && v.trim() ? v.trim() : undefined;
  };

  return {
    apiKey: String(parsed.apiKey).trim(),
    authDomain: String(parsed.authDomain).trim(),
    projectId: String(parsed.projectId).trim(),
    appId: String(parsed.appId).trim(),
    storageBucket: optionalStr('storageBucket'),
    messagingSenderId: optionalStr('messagingSenderId'),
    measurementId: optionalStr('measurementId'),
  };
}

export function getStoredFirebaseConfig(): FirebaseWebConfig | null {
  const storedRaw = getSafeStorageItem(FIREBASE_CONFIG_STORAGE_KEY);
  if (storedRaw) {
    try {
      return parseFirebaseConfigInput(storedRaw);
    } catch {
      // fall through to env check
    }
  }

  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  if (
    env?.VITE_FIREBASE_API_KEY &&
    env?.VITE_FIREBASE_AUTH_DOMAIN &&
    env?.VITE_FIREBASE_PROJECT_ID &&
    env?.VITE_FIREBASE_APP_ID
  ) {
    return {
      apiKey: env.VITE_FIREBASE_API_KEY.trim(),
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN.trim(),
      projectId: env.VITE_FIREBASE_PROJECT_ID.trim(),
      appId: env.VITE_FIREBASE_APP_ID.trim(),
      storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET?.trim(),
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim(),
      measurementId: env.VITE_FIREBASE_MEASUREMENT_ID?.trim(),
    };
  }

  return null;
}

export function saveFirebaseConfig(config: FirebaseWebConfig): void {
  setSafeStorageItem(FIREBASE_CONFIG_STORAGE_KEY, JSON.stringify(config));
  void resetFirebaseRuntimeInstance();
}

export function clearFirebaseConfig(): void {
  removeSafeStorageItem(FIREBASE_CONFIG_STORAGE_KEY);
  void resetFirebaseRuntimeInstance();
}

/**
 * Recursively strips `undefined` properties and replaces non-finite numbers so
 * Firestore `setDoc` accepts the document cleanly.
 */
export function sanitizeForFirestore<T>(value: T): T {
  if (value === null || value === undefined) {
    return null as unknown as T;
  }
  if (typeof value === 'number') {
    return (Number.isFinite(value) ? value : 0) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (val !== undefined) {
        result[key] = sanitizeForFirestore(val);
      }
    }
    return result as T;
  }
  return value;
}

function getUtf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length * 2;
}

/**
 * Sanitizes an Estimate for Firestore and keeps serialized size comfortably
 * below the 1 MiB document limit by trimming oldest snapshot images only if needed.
 */
export function prepareEstimateForCloud(estimate: Estimate): Estimate {
  const clean = sanitizeForFirestore(estimate);
  let serialized = JSON.stringify(clean);
  if (getUtf8ByteLength(serialized) <= FIRESTORE_SAFE_BYTES) {
    return clean;
  }

  const trimmed = {
    ...clean,
    floorplanProject: clean.floorplanProject
      ? {
          ...clean.floorplanProject,
          snapshots: [...(clean.floorplanProject.snapshots ?? [])],
        }
      : undefined,
  };

  while (
    trimmed.floorplanProject &&
    trimmed.floorplanProject.snapshots.length > 0 &&
    getUtf8ByteLength(serialized) > FIRESTORE_SAFE_BYTES
  ) {
    trimmed.floorplanProject.snapshots.shift();
    serialized = JSON.stringify(trimmed);
  }

  return trimmed;
}

function parseIsoTime(raw?: string): number {
  if (!raw) return 0;
  const ts = Date.parse(raw);
  return Number.isNaN(ts) ? 0 : ts;
}

function getEstimateUpdatedTimestamp(est: Estimate): number {
  return parseIsoTime(est.project?.updatedAt || est.project?.createdAt);
}

export interface EstimateMergeResult {
  merged: Estimate[];
  toSaveLocally: Estimate[];
  toPushRemote: Estimate[];
}

/**
 * Bidirectional timestamp-based merge (`updatedAt` newest wins) between local
 * IndexedDB estimates and remote Firestore estimates.
 */
export function mergeEstimateListsByUpdatedAt(
  localEstimates: Estimate[],
  remoteEstimates: Estimate[],
  locallyDeletedIds?: Set<string>
): EstimateMergeResult {
  const deleted = locallyDeletedIds ?? new Set<string>();
  const localById = new Map<string, Estimate>();
  const remoteById = new Map<string, Estimate>();

  for (const est of localEstimates) {
    if (!deleted.has(est.id)) {
      localById.set(est.id, est);
    }
  }
  for (const est of remoteEstimates) {
    if (!deleted.has(est.id)) {
      remoteById.set(est.id, est);
    }
  }

  const allIds = new Set([...localById.keys(), ...remoteById.keys()]);
  const merged: Estimate[] = [];
  const toSaveLocally: Estimate[] = [];
  const toPushRemote: Estimate[] = [];

  for (const id of allIds) {
    const local = localById.get(id);
    const remote = remoteById.get(id);

    if (local && !remote) {
      merged.push(local);
      toPushRemote.push(local);
    } else if (!local && remote) {
      merged.push(remote);
      toSaveLocally.push(remote);
    } else if (local && remote) {
      const localTs = getEstimateUpdatedTimestamp(local);
      const remoteTs = getEstimateUpdatedTimestamp(remote);
      if (remoteTs > localTs) {
        merged.push(remote);
        toSaveLocally.push(remote);
      } else if (localTs > remoteTs) {
        merged.push(local);
        toPushRemote.push(local);
      } else {
        merged.push(local);
      }
    }
  }

  merged.sort(
    (a, b) => getEstimateUpdatedTimestamp(b) - getEstimateUpdatedTimestamp(a)
  );

  return { merged, toSaveLocally, toPushRemote };
}

export interface AdminSettingsMergeResult {
  winner: 'local' | 'remote' | 'equal';
  merged: AdminSettings;
}

export function mergeAdminSettingsByUpdatedAt(
  localAdmin: AdminSettings,
  remoteAdmin: AdminSettings | null
): AdminSettingsMergeResult {
  if (!remoteAdmin) {
    return { winner: 'local', merged: localAdmin };
  }
  const localTs = parseIsoTime(localAdmin.updatedAt);
  const remoteTs = parseIsoTime(remoteAdmin.updatedAt);

  if (remoteTs > localTs) {
    return {
      winner: 'remote',
      merged: {
        ...localAdmin,
        ...remoteAdmin,
      },
    };
  }
  if (localTs > remoteTs) {
    return { winner: 'local', merged: localAdmin };
  }
  return { winner: 'equal', merged: localAdmin };
}

// ── LAZY FIREBASE RUNTIME (ZERO TOP-LEVEL IMPORTS) ──────────────────────────

let cachedConfigJson = '';
let cachedApp: FirebaseApp | null = null;

async function resetFirebaseRuntimeInstance(): Promise<void> {
  if (!cachedApp) return;
  try {
    const { deleteApp } = await import('firebase/app');
    await deleteApp(cachedApp);
  } catch {
    // ignore cleanup errors
  } finally {
    cachedApp = null;
    cachedConfigJson = '';
  }
}

export async function ensureFirebaseInitialized(): Promise<FirebaseApp | null> {
  const config = getStoredFirebaseConfig();
  if (!config) return null;

  const nextJson = JSON.stringify(config);
  if (cachedApp && cachedConfigJson === nextJson) {
    return cachedApp;
  }

  const { initializeApp, getApps, deleteApp } = await import('firebase/app');
  const existing = getApps().find((a) => a.name === CLOUD_APP_NAME);
  if (existing) {
    if (cachedConfigJson === nextJson) {
      cachedApp = existing;
      return cachedApp;
    }
    await deleteApp(existing);
  }

  cachedApp = initializeApp(config, CLOUD_APP_NAME);
  cachedConfigJson = nextJson;
  return cachedApp;
}

export function formatCloudAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const msg = error instanceof Error ? error.message : String(error ?? '');

  if (code.includes('popup-closed-by-user')) {
    return 'Se cerró la ventana de inicio de sesión antes de completar el acceso.';
  }
  if (code.includes('popup-blocked')) {
    return 'El navegador bloqueó la ventana de Google Sign-In. Permite ventanas emergentes e inténtalo de nuevo.';
  }
  if (code.includes('unauthorized-domain')) {
    const host =
      typeof window !== 'undefined' ? window.location.hostname : 'este dominio';
    return `Dominio no autorizado (${host}). Añádelo en Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  if (code.includes('permission-denied')) {
    return 'Permiso denegado en Firestore. Revisa y publica las Reglas de Seguridad de RIBAX en Firebase Console.';
  }
  if (code.includes('unavailable') || msg.toLowerCase().includes('offline')) {
    return 'Sin conexión con Firebase. Tus cambios siguen guardados en local.';
  }
  return msg || 'Error al sincronizar con Firebase.';
}

export async function subscribeToCloudAuth(
  onUserChange: (user: CloudUserProfile | null) => void
): Promise<() => void> {
  const app = await ensureFirebaseInitialized();
  if (!app) {
    onUserChange(null);
    return () => {};
  }

  const { getAuth, onAuthStateChanged } = await import('firebase/auth');
  const auth = getAuth(app);
  const unsub = onAuthStateChanged(auth, (fbUser) => {
    if (!fbUser) {
      onUserChange(null);
      return;
    }
    onUserChange({
      uid: fbUser.uid,
      email: fbUser.email,
      displayName: fbUser.displayName,
      photoURL: fbUser.photoURL,
    });
  });

  return unsub;
}

export async function signInWithGoogleCloud(): Promise<CloudUserProfile> {
  const app = await ensureFirebaseInitialized();
  if (!app) {
    throw new Error(
      'Configura primero tu proyecto Firebase desde Admin → IA, Nube y Seguridad.'
    );
  }
  const { getAuth, GoogleAuthProvider, signInWithPopup } = await import(
    'firebase/auth'
  );
  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return {
    uid: cred.user.uid,
    email: cred.user.email,
    displayName: cred.user.displayName,
    photoURL: cred.user.photoURL,
  };
}

export async function signOutCloud(): Promise<void> {
  const app = await ensureFirebaseInitialized();
  if (!app) return;
  const { getAuth, signOut } = await import('firebase/auth');
  await signOut(getAuth(app));
}

export async function pushEstimateToCloud(
  uid: string,
  estimate: Estimate
): Promise<void> {
  const app = await ensureFirebaseInitialized();
  if (!app) return;
  const { getFirestore, doc, setDoc } = await import('firebase/firestore');
  const db = getFirestore(app);
  const payload = prepareEstimateForCloud(estimate);
  await setDoc(doc(db, 'users', uid, 'estimates', estimate.id), payload);
}

export async function deleteEstimateFromCloud(
  uid: string,
  estimateId: string
): Promise<void> {
  const app = await ensureFirebaseInitialized();
  if (!app) return;
  const { getFirestore, doc, deleteDoc } = await import('firebase/firestore');
  const db = getFirestore(app);
  await deleteDoc(doc(db, 'users', uid, 'estimates', estimateId));
}

export async function pushAdminSettingsToCloud(
  uid: string,
  settings: AdminSettings
): Promise<void> {
  const app = await ensureFirebaseInitialized();
  if (!app) return;
  const { getFirestore, doc, setDoc } = await import('firebase/firestore');
  const db = getFirestore(app);
  const payload = sanitizeForFirestore({
    ...settings,
    updatedAt: settings.updatedAt ?? new Date().toISOString(),
  });
  await setDoc(doc(db, 'users', uid, 'settings', 'admin'), payload);
}

export interface CloudFullSyncResult {
  mergedEstimates: Estimate[];
  toSaveLocally: Estimate[];
  pushedCount: number;
  mergedAdmin: AdminSettings;
  adminChangedLocally: boolean;
  syncedAt: string;
}

export async function syncAllWithCloud(
  uid: string,
  localEstimates: Estimate[],
  localAdmin: AdminSettings,
  locallyDeletedIds?: Set<string>
): Promise<CloudFullSyncResult> {
  const app = await ensureFirebaseInitialized();
  if (!app) {
    throw new Error('Firebase no configurado.');
  }
  const { getFirestore, collection, doc, getDocs, getDoc, setDoc } =
    await import('firebase/firestore');
  const db = getFirestore(app);

  // 1. Fetch remote estimates & admin settings
  const [estimatesSnap, adminSnap] = await Promise.all([
    getDocs(collection(db, 'users', uid, 'estimates')),
    getDoc(doc(db, 'users', uid, 'settings', 'admin')),
  ]);

  const remoteEstimates: Estimate[] = [];
  estimatesSnap.forEach((d) => {
    const data = d.data() as Estimate | undefined;
    if (data && typeof data.id === 'string' && data.project) {
      remoteEstimates.push(data);
    }
  });

  const remoteAdmin = adminSnap.exists()
    ? (adminSnap.data() as AdminSettings)
    : null;

  // 2. Bidirectional timestamp merge
  const estMerge = mergeEstimateListsByUpdatedAt(
    localEstimates,
    remoteEstimates,
    locallyDeletedIds
  );
  const adminMerge = mergeAdminSettingsByUpdatedAt(localAdmin, remoteAdmin);

  // 3. Push newer local estimates & admin settings to Firestore
  await Promise.all([
    ...estMerge.toPushRemote.map((est) =>
      setDoc(
        doc(db, 'users', uid, 'estimates', est.id),
        prepareEstimateForCloud(est)
      )
    ),
    ...(adminMerge.winner === 'local'
      ? [
          setDoc(
            doc(db, 'users', uid, 'settings', 'admin'),
            sanitizeForFirestore({
              ...adminMerge.merged,
              updatedAt: adminMerge.merged.updatedAt ?? new Date().toISOString(),
            })
          ),
        ]
      : []),
  ]);

  return {
    mergedEstimates: estMerge.merged,
    toSaveLocally: estMerge.toSaveLocally,
    pushedCount: estMerge.toPushRemote.length,
    mergedAdmin: adminMerge.merged,
    adminChangedLocally: adminMerge.winner === 'local',
    syncedAt: new Date().toISOString(),
  };
}
