import type {
  Estimate,
  PendingUserInvite,
  UserPermissions,
  UserProfileRecord,
  UserRole,
} from '../../types/domain';

export const ROOT_SUPERADMIN_EMAILS = [
  'mery25wery@gmail.com',
  'antoni.irastorza@gmail.com',
] as const;

export type RbacAdminTabId =
  | 'companies'
  | 'rates'
  | 'terms'
  | 'presets'
  | 'users'
  | 'ai_security'
  | 'glossary';

export function normalizeEmail(email?: string | null): string {
  return (email ?? '').trim().toLowerCase();
}

export function isRootSuperAdminEmail(email?: string | null): boolean {
  const norm = normalizeEmail(email);
  if (!norm) return false;
  return ROOT_SUPERADMIN_EMAILS.some((root) => root === norm);
}

export function getDefaultPermissionsForRole(role: UserRole): UserPermissions {
  if (role === 'superadmin') {
    return {
      canViewAllEstimates: true,
      canEditAllEstimates: true,
      canAccessAdminCatalog: true,
      canAccessAdminCompanies: true,
      canAccessCloudAndAi: true,
      canManageUsers: true,
    };
  }

  if (role === 'admin') {
    return {
      canViewAllEstimates: false,
      canEditAllEstimates: false,
      canAccessAdminCatalog: true,
      canAccessAdminCompanies: true,
      canAccessCloudAndAi: false,
      canManageUsers: false,
    };
  }

  return {
    canViewAllEstimates: false,
    canEditAllEstimates: false,
    canAccessAdminCatalog: false,
    canAccessAdminCompanies: false,
    canAccessCloudAndAi: false,
    canManageUsers: false,
  };
}

export function normalizeUserPermissions(
  role: UserRole,
  raw?: Partial<UserPermissions> | null,
  email?: string | null
): UserPermissions {
  if (role === 'superadmin' || isRootSuperAdminEmail(email)) {
    return getDefaultPermissionsForRole('superadmin');
  }

  const defaults = getDefaultPermissionsForRole(role);
  const canEditAllEstimates =
    raw?.canEditAllEstimates ?? defaults.canEditAllEstimates;
  const canViewAllEstimates =
    canEditAllEstimates ||
    (raw?.canViewAllEstimates ?? defaults.canViewAllEstimates);

  return {
    canViewAllEstimates: Boolean(canViewAllEstimates),
    canEditAllEstimates: Boolean(canEditAllEstimates),
    canAccessAdminCatalog: Boolean(
      raw?.canAccessAdminCatalog ?? defaults.canAccessAdminCatalog
    ),
    canAccessAdminCompanies: Boolean(
      raw?.canAccessAdminCompanies ?? defaults.canAccessAdminCompanies
    ),
    canAccessCloudAndAi: Boolean(
      raw?.canAccessCloudAndAi ?? defaults.canAccessCloudAndAi
    ),
    canManageUsers: Boolean(raw?.canManageUsers ?? defaults.canManageUsers),
  };
}

export interface ResolveProfileInput {
  uid: string;
  email?: string | null;
  displayName?: string | null;
  photoURL?: string | null;
  existing?: Partial<UserProfileRecord> | null;
  invite?: Partial<PendingUserInvite> | null;
  nowIso?: string;
}

export function resolveEffectiveUserProfile(
  input: ResolveProfileInput
): UserProfileRecord {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const normEmail = normalizeEmail(input.email ?? input.existing?.email);
  const isRoot = isRootSuperAdminEmail(normEmail);
  const existing = input.existing ?? null;
  const invite = input.invite ?? null;

  const resolvedRole: UserRole = isRoot
    ? 'superadmin'
    : (existing?.role ?? invite?.role ?? 'user');

  const rawPermissions = isRoot
    ? null
    : (existing?.permissions ?? invite?.permissions ?? null);

  const permissions = normalizeUserPermissions(
    resolvedRole,
    rawPermissions,
    normEmail
  );

  const active = isRoot
    ? true
    : (existing?.active ?? invite?.active ?? true);

  const displayName =
    (input.displayName ?? '').trim() ||
    (existing?.displayName ?? '').trim() ||
    (invite?.displayName ?? '').trim() ||
    normEmail ||
    input.uid;

  return {
    uid: input.uid,
    email: normEmail,
    displayName,
    photoURL: input.photoURL ?? existing?.photoURL ?? null,
    role: resolvedRole,
    permissions,
    active,
    createdAt: existing?.createdAt || nowIso,
    lastLoginAt: nowIso,
    updatedAt: nowIso,
  };
}

export function getVisibleAdminTabs(
  profile: UserProfileRecord | null
): RbacAdminTabId[] {
  if (!profile) {
    return ['companies', 'rates', 'terms', 'presets', 'ai_security', 'glossary'];
  }

  if (!profile.active) {
    return ['glossary'];
  }

  const isSuper = profile.role === 'superadmin' || isRootSuperAdminEmail(profile.email);
  const perms = profile.permissions;
  const tabs: RbacAdminTabId[] = [];

  if (isSuper || perms.canAccessAdminCompanies) {
    tabs.push('companies');
  }
  if (isSuper || perms.canAccessAdminCatalog) {
    tabs.push('rates');
  }
  if (isSuper || perms.canAccessAdminCompanies) {
    tabs.push('terms');
  }
  if (isSuper || perms.canAccessAdminCatalog) {
    tabs.push('presets');
  }
  if (isSuper || perms.canManageUsers) {
    tabs.push('users');
  }
  if (isSuper || perms.canAccessCloudAndAi) {
    tabs.push('ai_security');
  }

  tabs.push('glossary');
  return tabs;
}

export function canUserAccessAdminTab(
  tabId: RbacAdminTabId,
  profile: UserProfileRecord | null
): boolean {
  return getVisibleAdminTabs(profile).includes(tabId);
}

export function hasAnyAdminEditPermission(
  profile: UserProfileRecord | null
): boolean {
  if (!profile) return true;
  if (!profile.active) return false;
  if (profile.role === 'superadmin' || isRootSuperAdminEmail(profile.email)) {
    return true;
  }
  const p = profile.permissions;
  return Boolean(
    p.canAccessAdminCompanies ||
      p.canAccessAdminCatalog ||
      p.canAccessCloudAndAi ||
      p.canManageUsers
  );
}

export function canEditSharedAdminConfig(
  profile: UserProfileRecord | null
): boolean {
  if (!profile) return true;
  if (!profile.active) return false;
  if (
    profile.role === 'superadmin' ||
    profile.role === 'admin' ||
    isRootSuperAdminEmail(profile.email)
  ) {
    return true;
  }
  return Boolean(
    profile.permissions.canAccessAdminCatalog ||
      profile.permissions.canAccessAdminCompanies
  );
}

export function canViewAllEstimates(
  profile: UserProfileRecord | null
): boolean {
  if (!profile || !profile.active) return false;
  if (profile.role === 'superadmin' || isRootSuperAdminEmail(profile.email)) {
    return true;
  }
  return Boolean(profile.permissions.canViewAllEstimates || profile.permissions.canEditAllEstimates);
}

export function canEditAllEstimates(
  profile: UserProfileRecord | null
): boolean {
  if (!profile || !profile.active) return false;
  if (profile.role === 'superadmin' || isRootSuperAdminEmail(profile.email)) {
    return true;
  }
  return Boolean(profile.permissions.canEditAllEstimates);
}

export function canEditEstimate(
  estimate: Estimate,
  profile: UserProfileRecord | null
): boolean {
  if (!profile) return true; // Local-First offline mode
  if (!profile.active) return false;
  if (canEditAllEstimates(profile)) return true;
  if (!estimate.ownerUid || estimate.ownerUid === profile.uid) {
    return true;
  }
  return false;
}

export function assignEstimateOwnership(
  estimate: Estimate,
  owner: {
    uid: string;
    email?: string | null;
    displayName?: string | null;
  }
): Estimate {
  if (estimate.ownerUid) return estimate;
  return {
    ...estimate,
    ownerUid: owner.uid,
    ownerEmail: normalizeEmail(owner.email) || undefined,
    ownerName: (owner.displayName ?? '').trim() || normalizeEmail(owner.email) || owner.uid,
  };
}

export function filterEstimatesForUser(
  estimates: Estimate[],
  profile: UserProfileRecord | null,
  ownerEmailFilter?: string
): Estimate[] {
  if (!profile) {
    return estimates;
  }

  let scoped = estimates;
  if (!canViewAllEstimates(profile)) {
    scoped = estimates.filter(
      (est) => !est.ownerUid || est.ownerUid === profile.uid
    );
  }

  const normFilter = normalizeEmail(ownerEmailFilter);
  if (normFilter && normFilter !== 'all') {
    scoped = scoped.filter(
      (est) => normalizeEmail(est.ownerEmail) === normFilter
    );
  }

  return scoped;
}

export function getUserRoleLabel(role: UserRole): string {
  if (role === 'superadmin') return 'Superadministrador';
  if (role === 'admin') return 'Administrador';
  return 'Usuario';
}
