import type { FirebaseApp } from 'firebase/app';
import type {
  Estimate,
  PendingUserInvite,
  UserPermissions,
  UserProfileRecord,
  UserRole,
} from '../../types/domain';
import type { AdminSettings } from '../../services/storage/admin-settings';
import {
  assignEstimateOwnership,
  canEditEstimate,
  canEditSharedAdminConfig,
  canViewAllEstimates,
  filterEstimatesForUser,
  isRootSuperAdminEmail,
  normalizeEmail,
  normalizeUserPermissions,
  resolveEffectiveUserProfile,
} from './rbac';

export * from './rbac';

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

export const DEFAULT_FIREBASE_WEB_CONFIG: FirebaseWebConfig = {
  apiKey: 'AIzaSyCpWiiPOg89ZyZ4pq85tYHCvwn3to_1RtY',
  authDomain: 'ribax-web.firebaseapp.com',
  projectId: 'ribax-web',
  storageBucket: 'ribax-web.firebasestorage.app',
  messagingSenderId: '141291611758',
  appId: '1:141291611758:web:b17addfcaebf43052b687f',
};

export const FIRESTORE_SECURITY_RULES_SNIPPET = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isSignedIn() {
      return request.auth != null;
    }

    function userEmail() {
      return isSignedIn() && request.auth.token.email != null
        ? request.auth.token.email.lower()
        : '';
    }

    function isRootSuperAdmin() {
      return isSignedIn() && (
        userEmail() == 'mery25wery@gmail.com' ||
        userEmail() == 'antoni.irastorza@gmail.com'
      );
    }

    function myProfileExists() {
      return isSignedIn() &&
        exists(/databases/$(database)/documents/users/$(request.auth.uid));
    }

    function myProfile() {
      return get(/databases/$(database)/documents/users/$(request.auth.uid)).data;
    }

    function isActiveUser() {
      return isRootSuperAdmin() || (myProfileExists() && myProfile().active == true);
    }

    function isSuperAdmin() {
      return isRootSuperAdmin() || (isActiveUser() && myProfile().role == 'superadmin');
    }

    function canManageUsers() {
      return isSuperAdmin() || (
        isActiveUser() && myProfile().permissions.canManageUsers == true
      );
    }

    function canViewAllEstimates() {
      return isSuperAdmin() || (
        isActiveUser() && (
          myProfile().permissions.canViewAllEstimates == true ||
          myProfile().permissions.canEditAllEstimates == true
        )
      );
    }

    function canEditAllEstimates() {
      return isSuperAdmin() || (
        isActiveUser() && myProfile().permissions.canEditAllEstimates == true
      );
    }

    function canEditSharedAdmin() {
      return isSuperAdmin() || (
        isActiveUser() && (
          myProfile().role == 'admin' ||
          myProfile().permissions.canAccessAdminCatalog == true ||
          myProfile().permissions.canAccessAdminCompanies == true
        )
      );
    }

    match /users/{userId} {
      allow read: if isSignedIn() && (request.auth.uid == userId || canManageUsers());
      allow create: if isSignedIn() && request.auth.uid == userId && (
        (isRootSuperAdmin() && request.resource.data.role == 'superadmin' && request.resource.data.active == true) ||
        (request.resource.data.role == 'user' && request.resource.data.active == true) ||
        (
          userEmail() != '' &&
          exists(/databases/$(database)/documents/pending_invites/$(userEmail())) &&
          request.resource.data.role == get(/databases/$(database)/documents/pending_invites/$(userEmail())).data.role &&
          request.resource.data.permissions == get(/databases/$(database)/documents/pending_invites/$(userEmail())).data.permissions &&
          request.resource.data.active == get(/databases/$(database)/documents/pending_invites/$(userEmail())).data.active
        )
      );
      allow update: if isSignedIn() && (
        (
          isRootSuperAdmin() &&
          request.auth.uid == userId &&
          request.resource.data.role == 'superadmin' &&
          request.resource.data.active == true
        ) ||
        (
          canManageUsers() &&
          !(
            resource.data.email in ['mery25wery@gmail.com', 'antoni.irastorza@gmail.com'] &&
            (request.resource.data.role != 'superadmin' || request.resource.data.active != true)
          )
        ) ||
        (
          request.auth.uid == userId &&
          request.resource.data.role == resource.data.role &&
          request.resource.data.permissions == resource.data.permissions &&
          request.resource.data.active == resource.data.active
        )
      );
      allow delete: if false;

      // Compatibilidad con rutas heredadas por UID
      match /{document=**} {
        allow read, write: if request.auth != null && request.auth.uid == userId;
      }
    }

    match /pending_invites/{emailLower} {
      allow read: if isSignedIn() && (userEmail() == emailLower || canManageUsers());
      allow write: if canManageUsers() &&
        !(emailLower in ['mery25wery@gmail.com', 'antoni.irastorza@gmail.com']);
      allow delete: if canManageUsers() || (isSignedIn() && userEmail() == emailLower);
    }

    match /estimates/{estimateId} {
      allow read: if isActiveUser() && (
        canViewAllEstimates() ||
        resource.data.ownerUid == request.auth.uid
      );
      allow create: if isActiveUser() && (
        request.resource.data.ownerUid == request.auth.uid ||
        canEditAllEstimates()
      );
      allow update: if isActiveUser() && (
        (
          resource.data.ownerUid == request.auth.uid &&
          request.resource.data.ownerUid == resource.data.ownerUid
        ) ||
        canEditAllEstimates()
      );
      allow delete: if isActiveUser() && (
        resource.data.ownerUid == request.auth.uid ||
        canEditAllEstimates()
      );
    }

    match /shared_config/{docId} {
      allow read: if isSignedIn() && isActiveUser();
      allow write: if canEditSharedAdmin();
    }
  }
}`;

const memoryConfigStorage = new Map<string, string>();

function getSafeStorageItem(key: string): string | null {
  if (typeof localStorage === 'undefined') {
    return memoryConfigStorage.get(key) ?? null;
  }
  try {
    return localStorage.getItem(key);
  } catch {
    return memoryConfigStorage.get(key) ?? null;
  }
}

function setSafeStorageItem(key: string, val: string): void {
  if (typeof localStorage === 'undefined') {
    memoryConfigStorage.set(key, val);
    return;
  }
  try {
    localStorage.setItem(key, val);
  } catch {
    memoryConfigStorage.set(key, val);
  }
}

function removeSafeStorageItem(key: string): void {
  memoryConfigStorage.delete(key);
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

export function hasCustomFirebaseConfigOverride(): boolean {
  const storedRaw = getSafeStorageItem(FIREBASE_CONFIG_STORAGE_KEY);
  if (!storedRaw) return false;
  try {
    parseFirebaseConfigInput(storedRaw);
    return true;
  } catch {
    return false;
  }
}

export function getStoredFirebaseConfig(): FirebaseWebConfig {
  const storedRaw = getSafeStorageItem(FIREBASE_CONFIG_STORAGE_KEY);
  if (storedRaw) {
    try {
      return parseFirebaseConfigInput(storedRaw);
    } catch {
      // fall through to env / default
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

  return { ...DEFAULT_FIREBASE_WEB_CONFIG };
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

/**
 * Keeps only shared operational Admin configuration (companies, catalog, dual labor rates,
 * base market discounts, legal terms, presets) and never exposes private keys or local PINs.
 */
export function sanitizeSharedAdminSettings(settings: AdminSettings): AdminSettings {
  return sanitizeForFirestore({
    lockInstallerCompanyData: Boolean(settings.lockInstallerCompanyData),
    legalTermsTemplate: settings.legalTermsTemplate,
    customPresets: settings.customPresets ?? [],
    laborRates: settings.laborRates ?? [],
    materialOverrides: settings.materialOverrides ?? [],
    installerCompanies: settings.installerCompanies ?? [],
    defaultInstallerCompanyId: settings.defaultInstallerCompanyId ?? null,
    suppliers: settings.suppliers ?? [],
    supplierPriceMatrix: settings.supplierPriceMatrix ?? {},
    activeSupplierSelections: settings.activeSupplierSelections ?? {},
    baseMarketOverrides: settings.baseMarketOverrides ?? {},
    updatedAt: settings.updatedAt ?? new Date().toISOString(),
  });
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
    return 'Permiso denegado en Firestore. Revisa las Reglas de Seguridad de RIBAX o tu rol asignado.';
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

export async function switchGoogleAccountCloud(): Promise<CloudUserProfile> {
  return signInWithGoogleCloud();
}

export async function signOutCloud(): Promise<void> {
  const app = await ensureFirebaseInitialized();
  if (!app) return;
  const { getAuth, signOut } = await import('firebase/auth');
  await signOut(getAuth(app));
}

// ── RBAC USERS & PENDING INVITES IN FIRESTORE ───────────────────────────────

export async function ensureUserProfileInCloud(
  authUser: CloudUserProfile
): Promise<UserProfileRecord> {
  const app = await ensureFirebaseInitialized();
  if (!app) {
    return resolveEffectiveUserProfile({
      uid: authUser.uid,
      email: authUser.email,
      displayName: authUser.displayName,
      photoURL: authUser.photoURL,
    });
  }

  const { getFirestore, doc, getDoc, setDoc, deleteDoc } = await import(
    'firebase/firestore'
  );
  const db = getFirestore(app);
  const userRef = doc(db, 'users', authUser.uid);
  const userSnap = await getDoc(userRef);

  const existing = userSnap.exists()
    ? (userSnap.data() as Partial<UserProfileRecord>)
    : null;

  const normEmail = normalizeEmail(authUser.email);
  let invite: Partial<PendingUserInvite> | null = null;
  let inviteConsumed = false;

  if (!existing && normEmail && !isRootSuperAdminEmail(normEmail)) {
    try {
      const inviteSnap = await getDoc(doc(db, 'pending_invites', normEmail));
      if (inviteSnap.exists()) {
        invite = inviteSnap.data() as Partial<PendingUserInvite>;
        inviteConsumed = true;
      }
    } catch {
      // No invite or no read access — proceed cleanly with default user role
    }
  }

  const profile = resolveEffectiveUserProfile({
    uid: authUser.uid,
    email: authUser.email,
    displayName: authUser.displayName,
    photoURL: authUser.photoURL,
    existing,
    invite,
  });

  await setDoc(userRef, sanitizeForFirestore(profile), { merge: true });

  if (inviteConsumed && normEmail) {
    try {
      await deleteDoc(doc(db, 'pending_invites', normEmail));
    } catch {
      // ignore cleanup failure if rules restrict delete
    }
  }

  return profile;
}

export async function subscribeToAllUsersInCloud(
  onUpdate: (users: UserProfileRecord[]) => void,
  onError?: (err: unknown) => void
): Promise<() => void> {
  const app = await ensureFirebaseInitialized();
  if (!app) {
    onUpdate([]);
    return () => {};
  }
  const { getFirestore, collection, onSnapshot } = await import(
    'firebase/firestore'
  );
  const db = getFirestore(app);
  const unsub = onSnapshot(
    collection(db, 'users'),
    (snap) => {
      const list: UserProfileRecord[] = [];
      snap.forEach((d) => {
        const raw = d.data() as Partial<UserProfileRecord> | undefined;
        if (!raw) return;
        const resolved = resolveEffectiveUserProfile({
          uid: raw.uid || d.id,
          email: raw.email,
          displayName: raw.displayName,
          photoURL: raw.photoURL,
          existing: raw,
          nowIso: raw.lastLoginAt || raw.updatedAt || raw.createdAt,
        });
        list.push(resolved);
      });
      list.sort((a, b) => {
        const roleRank = (r: UserRole) =>
          r === 'superadmin' ? 0 : r === 'admin' ? 1 : 2;
        const diff = roleRank(a.role) - roleRank(b.role);
        if (diff !== 0) return diff;
        return a.email.localeCompare(b.email, 'es');
      });
      onUpdate(list);
    },
    (err) => {
      onError?.(err);
    }
  );
  return unsub;
}

export async function subscribeToPendingInvitesInCloud(
  onUpdate: (invites: PendingUserInvite[]) => void,
  onError?: (err: unknown) => void
): Promise<() => void> {
  const app = await ensureFirebaseInitialized();
  if (!app) {
    onUpdate([]);
    return () => {};
  }
  const { getFirestore, collection, onSnapshot } = await import(
    'firebase/firestore'
  );
  const db = getFirestore(app);
  const unsub = onSnapshot(
    collection(db, 'pending_invites'),
    (snap) => {
      const list: PendingUserInvite[] = [];
      snap.forEach((d) => {
        const raw = d.data() as Partial<PendingUserInvite> | undefined;
        if (!raw) return;
        const email = normalizeEmail(raw.email || d.id);
        if (!email) return;
        const role: UserRole = isRootSuperAdminEmail(email)
          ? 'superadmin'
          : (raw.role ?? 'user');
        list.push({
          email,
          displayName: raw.displayName,
          role,
          permissions: normalizeUserPermissions(role, raw.permissions, email),
          active: raw.active ?? true,
          invitedByEmail: raw.invitedByEmail,
          createdAt: raw.createdAt || new Date().toISOString(),
          updatedAt: raw.updatedAt || new Date().toISOString(),
        });
      });
      list.sort((a, b) => a.email.localeCompare(b.email, 'es'));
      onUpdate(list);
    },
    (err) => {
      onError?.(err);
    }
  );
  return unsub;
}

export async function updateUserProfileAccessInCloud(
  targetUser: UserProfileRecord,
  patch: {
    role?: UserRole;
    permissions?: UserPermissions;
    active?: boolean;
  }
): Promise<UserProfileRecord> {
  const app = await ensureFirebaseInitialized();
  if (!app) {
    throw new Error('Firebase no inicializado.');
  }

  const isRoot = isRootSuperAdminEmail(targetUser.email);
  const nextRole: UserRole = isRoot
    ? 'superadmin'
    : (patch.role ?? targetUser.role);
  const nextPerms = normalizeUserPermissions(
    nextRole,
    patch.permissions ?? targetUser.permissions,
    targetUser.email
  );
  const nextActive = isRoot ? true : (patch.active ?? targetUser.active);
  const updated: UserProfileRecord = {
    ...targetUser,
    role: nextRole,
    permissions: nextPerms,
    active: nextActive,
    updatedAt: new Date().toISOString(),
  };

  const { getFirestore, doc, setDoc } = await import('firebase/firestore');
  const db = getFirestore(app);
  await setDoc(
    doc(db, 'users', targetUser.uid),
    sanitizeForFirestore(updated),
    { merge: true }
  );
  return updated;
}

export async function savePendingInviteInCloud(input: {
  email: string;
  displayName?: string;
  role: UserRole;
  permissions: UserPermissions;
  active?: boolean;
  invitedByEmail?: string | null;
}): Promise<PendingUserInvite> {
  const email = normalizeEmail(input.email);
  if (!email || !email.includes('@')) {
    throw new Error('Introduce un correo electrónico válido.');
  }
  if (isRootSuperAdminEmail(email)) {
    throw new Error(
      'Este correo pertenece a un Superadministrador Raíz permanente.'
    );
  }

  const app = await ensureFirebaseInitialized();
  if (!app) {
    throw new Error('Firebase no inicializado.');
  }

  const nowIso = new Date().toISOString();
  const invite: PendingUserInvite = {
    email,
    displayName: input.displayName?.trim() || undefined,
    role: input.role,
    permissions: normalizeUserPermissions(input.role, input.permissions, email),
    active: input.active ?? true,
    invitedByEmail: normalizeEmail(input.invitedByEmail) || undefined,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const { getFirestore, doc, setDoc } = await import('firebase/firestore');
  const db = getFirestore(app);
  await setDoc(doc(db, 'pending_invites', email), sanitizeForFirestore(invite));
  return invite;
}

export async function deletePendingInviteInCloud(email: string): Promise<void> {
  const norm = normalizeEmail(email);
  if (!norm) return;
  const app = await ensureFirebaseInitialized();
  if (!app) return;
  const { getFirestore, doc, deleteDoc } = await import('firebase/firestore');
  const db = getFirestore(app);
  await deleteDoc(doc(db, 'pending_invites', norm));
}

// ── SHARED ESTIMATES & SHARED ADMIN CONFIG ──────────────────────────────────

function resolveActorProfile(
  actor: UserProfileRecord | CloudUserProfile | string
): UserProfileRecord {
  if (typeof actor === 'string') {
    return resolveEffectiveUserProfile({ uid: actor });
  }
  if ('role' in actor) {
    return actor;
  }
  return resolveEffectiveUserProfile({
    uid: actor.uid,
    email: actor.email,
    displayName: actor.displayName,
    photoURL: actor.photoURL,
  });
}

export async function pushEstimateToCloud(
  actor: UserProfileRecord | CloudUserProfile | string,
  estimate: Estimate
): Promise<void> {
  const app = await ensureFirebaseInitialized();
  if (!app) return;
  const profile = resolveActorProfile(actor);
  if (!profile.active) return;

  const ownedEstimate = assignEstimateOwnership(estimate, {
    uid: profile.uid,
    email: profile.email,
    displayName: profile.displayName,
  });

  if (!canEditEstimate(ownedEstimate, profile)) {
    return;
  }

  const { getFirestore, doc, setDoc } = await import('firebase/firestore');
  const db = getFirestore(app);
  const payload = prepareEstimateForCloud(ownedEstimate);
  await setDoc(doc(db, 'estimates', ownedEstimate.id), payload);
}

export async function deleteEstimateFromCloud(
  uid: string,
  estimateId: string
): Promise<void> {
  const app = await ensureFirebaseInitialized();
  if (!app) return;
  const { getFirestore, doc, deleteDoc } = await import('firebase/firestore');
  const db = getFirestore(app);
  await deleteDoc(doc(db, 'estimates', estimateId));
  try {
    await deleteDoc(doc(db, 'users', uid, 'estimates', estimateId));
  } catch {
    // ignore legacy cleanup if absent
  }
}

export async function pushAdminSettingsToCloud(
  actor: UserProfileRecord | string,
  settings: AdminSettings
): Promise<void> {
  const app = await ensureFirebaseInitialized();
  if (!app) return;

  if (typeof actor !== 'string' && !canEditSharedAdminConfig(actor)) {
    return;
  }

  const { getFirestore, doc, setDoc } = await import('firebase/firestore');
  const db = getFirestore(app);
  const payload = sanitizeSharedAdminSettings(settings);
  await setDoc(doc(db, 'shared_config', 'admin'), payload);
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
  userOrProfile: UserProfileRecord | string,
  localEstimates: Estimate[],
  localAdmin: AdminSettings,
  locallyDeletedIds?: Set<string>
): Promise<CloudFullSyncResult> {
  const profile =
    typeof userOrProfile === 'string'
      ? resolveEffectiveUserProfile({ uid: userOrProfile })
      : userOrProfile;

  if (!profile.active) {
    throw new Error(
      'Tu cuenta está suspendida por un Superadministrador. Sigues pudiendo trabajar en modo local.'
    );
  }

  const app = await ensureFirebaseInitialized();
  if (!app) {
    throw new Error('Firebase no configurado.');
  }

  const {
    getFirestore,
    collection,
    doc,
    getDocs,
    getDoc,
    setDoc,
    query,
    where,
  } = await import('firebase/firestore');
  const db = getFirestore(app);

  // 1. Stamp ownership on legacy unassigned local estimates & filter to user scope
  const stampedLocalMap = new Map<string, Estimate>();
  const scopedLocal = filterEstimatesForUser(localEstimates, profile).map(
    (est) => {
      if (!est.ownerUid) {
        const stamped = assignEstimateOwnership(est, {
          uid: profile.uid,
          email: profile.email,
          displayName: profile.displayName,
        });
        stampedLocalMap.set(stamped.id, stamped);
        return stamped;
      }
      return est;
    }
  );

  // 2. Query root estimates according to RBAC permissions (strictly matching Security Rules)
  const estimatesQuery = canViewAllEstimates(profile)
    ? collection(db, 'estimates')
    : query(
        collection(db, 'estimates'),
        where('ownerUid', '==', profile.uid)
      );

  const [estimatesSnap, sharedAdminSnap] = await Promise.all([
    getDocs(estimatesQuery),
    getDoc(doc(db, 'shared_config', 'admin')),
  ]);

  const remoteById = new Map<string, Estimate>();
  estimatesSnap.forEach((d) => {
    const data = d.data() as Estimate | undefined;
    if (data && typeof data.id === 'string' && data.project) {
      remoteById.set(data.id, data);
    }
  });

  // 2b. Best-effort migration read from legacy users/{uid}/estimates subcollection
  const migratedFromLegacy: Estimate[] = [];
  try {
    const legacySnap = await getDocs(
      collection(db, 'users', profile.uid, 'estimates')
    );
    legacySnap.forEach((d) => {
      const data = d.data() as Estimate | undefined;
      if (data && typeof data.id === 'string' && data.project && !remoteById.has(data.id)) {
        const owned = assignEstimateOwnership(data, {
          uid: profile.uid,
          email: profile.email,
          displayName: profile.displayName,
        });
        remoteById.set(owned.id, owned);
        migratedFromLegacy.push(owned);
      }
    });
  } catch {
    // No legacy estimates or clean start
  }

  let remoteSharedAdmin: AdminSettings | null = sharedAdminSnap.exists()
    ? (sharedAdminSnap.data() as AdminSettings)
    : null;

  // Fallback read of legacy users/{uid}/settings/admin when shared_config/admin doesn't exist yet
  if (!remoteSharedAdmin && canEditSharedAdminConfig(profile)) {
    try {
      const legacyAdminSnap = await getDoc(
        doc(db, 'users', profile.uid, 'settings', 'admin')
      );
      if (legacyAdminSnap.exists()) {
        remoteSharedAdmin = legacyAdminSnap.data() as AdminSettings;
      }
    } catch {
      // ignore
    }
  }

  // 3. Bidirectional timestamp merge for estimates
  const estMerge = mergeEstimateListsByUpdatedAt(
    scopedLocal,
    Array.from(remoteById.values()),
    locallyDeletedIds
  );

  // Ensure any local estimate that just received ownerUid is also persisted locally
  const toSaveLocallyMap = new Map<string, Estimate>();
  for (const est of estMerge.toSaveLocally) {
    toSaveLocallyMap.set(est.id, est);
  }
  for (const [id, stamped] of stampedLocalMap.entries()) {
    if (!toSaveLocallyMap.has(id) && estMerge.merged.some((m) => m.id === id)) {
      toSaveLocallyMap.set(id, stamped);
    }
  }

  const pushableEstimates = [...estMerge.toPushRemote, ...migratedFromLegacy].filter(
    (est) => canEditEstimate(est, profile)
  );

  // 4. Shared Admin Settings policy: Admins/Superadmins sync bidirectionally; Users consume read-only
  let adminChangedLocally = false;
  let mergedAdmin: AdminSettings = localAdmin;

  if (canEditSharedAdminConfig(profile)) {
    const adminMerge = mergeAdminSettingsByUpdatedAt(
      localAdmin,
      remoteSharedAdmin
    );
    mergedAdmin = adminMerge.merged;
    adminChangedLocally = adminMerge.winner === 'local';
  } else if (remoteSharedAdmin) {
    mergedAdmin = {
      ...localAdmin,
      ...sanitizeSharedAdminSettings(remoteSharedAdmin),
    };
    adminChangedLocally = false;
  }

  // 5. Push authorized updates to Firestore
  await Promise.all([
    ...pushableEstimates.map((est) =>
      setDoc(
        doc(db, 'estimates', est.id),
        prepareEstimateForCloud(
          assignEstimateOwnership(est, {
            uid: profile.uid,
            email: profile.email,
            displayName: profile.displayName,
          })
        )
      )
    ),
    ...(canEditSharedAdminConfig(profile) &&
    (adminChangedLocally || !sharedAdminSnap.exists())
      ? [
          setDoc(
            doc(db, 'shared_config', 'admin'),
            sanitizeSharedAdminSettings(mergedAdmin)
          ),
        ]
      : []),
  ]);

  return {
    mergedEstimates: estMerge.merged,
    toSaveLocally: Array.from(toSaveLocallyMap.values()),
    pushedCount: pushableEstimates.length,
    mergedAdmin,
    adminChangedLocally,
    syncedAt: new Date().toISOString(),
  };
}
