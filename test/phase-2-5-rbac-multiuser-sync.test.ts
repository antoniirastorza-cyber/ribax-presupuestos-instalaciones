import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_FIREBASE_WEB_CONFIG,
  FIREBASE_CONFIG_STORAGE_KEY,
  FIRESTORE_SECURITY_RULES_SNIPPET,
  clearFirebaseConfig,
  getStoredFirebaseConfig,
  hasCustomFirebaseConfigOverride,
  sanitizeSharedAdminSettings,
  saveFirebaseConfig,
} from '../src/lib/cloud/firebase-sync';
import {
  ROOT_SUPERADMIN_EMAILS,
  assignEstimateOwnership,
  canEditEstimate,
  canEditSharedAdminConfig,
  canUserAccessAdminTab,
  canViewAllEstimates,
  filterEstimatesForUser,
  getDefaultPermissionsForRole,
  getVisibleAdminTabs,
  hasAnyAdminEditPermission,
  isRootSuperAdminEmail,
  resolveEffectiveUserProfile,
} from '../src/lib/cloud/rbac';
import {
  DEFAULT_LABOR_RATES,
  DEFAULT_LEGAL_TERMS,
  type AdminSettings,
} from '../src/services/storage/admin-settings';
import { recalculateEstimateFinancials } from '../src/lib/math/pricing-ladder';
import type { Estimate, PendingUserInvite, UserProfileRecord } from '../src/types/domain';

function makeOwnedEstimate(opts: {
  id: string;
  ref: string;
  title: string;
  ownerUid?: string;
  ownerEmail?: string;
  ownerName?: string;
}): Estimate {
  return recalculateEstimateFinancials({
    id: opts.id,
    version: 1,
    status: 'draft',
    lastActiveStep: 2,
    ownerUid: opts.ownerUid,
    ownerEmail: opts.ownerEmail,
    ownerName: opts.ownerName,
    project: {
      id: `proj-${opts.id}`,
      referenceNumber: opts.ref,
      title: opts.title,
      siteAddress: 'C/ Ejemplo 1',
      city: 'Madrid',
      postalCode: '28001',
      createdAt: '2026-12-10T08:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
      validUntilDays: 30,
    },
    client: {
      id: `cli-${opts.id}`,
      name: 'Cliente Test',
      nifCif: '12345678Z',
      email: 'cli@example.com',
      phone: '600000000',
      address: 'C/ Ejemplo 1',
      city: 'Madrid',
      postalCode: '28001',
    },
    installer: {
      id: 'inst-1',
      companyName: 'RIBAX S.L.',
      cif: 'B12345674',
      installerNumber: 'REBT-28-1',
      specialties: ['electricidad'],
      email: 'info@ribax.es',
      phone: '910000000',
      address: 'Av. Industrial 1',
      city: 'Madrid',
      postalCode: '28021',
    },
    chapters: [],
    financials: {
      directCost: 0,
      indirectCostPercentage: 5,
      indirectCostAmount: 0,
      overheadPercentage: 13,
      overheadAmount: 0,
      industrialProfitPercentage: 6,
      industrialProfitAmount: 0,
      netTaxBase: 0,
      vatType: 'general_21',
      vatPercentage: 21,
      vatAmount: 0,
      totalWithTax: 0,
      materialCostTotal: 0,
      materialCostRatio: 0,
      isAeatReduced10Valid: true,
      clientSuppliedMaterials: false,
    },
  });
}

describe('Fase 2.5 RBAC — Roles, Superadmins Raíz, Permisos Granulares y Multi-usuario Firebase', () => {
  beforeEach(() => {
    clearFirebaseConfig();
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(FIREBASE_CONFIG_STORAGE_KEY);
    }
  });

  it('1. expone configuración base embebida de ribax-web por defecto y permite override/restauración en localStorage', () => {
    expect(hasCustomFirebaseConfigOverride()).toBe(false);
    const defaultCfg = getStoredFirebaseConfig();
    expect(defaultCfg.projectId).toBe('ribax-web');
    expect(defaultCfg.authDomain).toBe('ribax-web.firebaseapp.com');
    expect(defaultCfg.apiKey).toBe(DEFAULT_FIREBASE_WEB_CONFIG.apiKey);
    expect(defaultCfg.appId).toBe(DEFAULT_FIREBASE_WEB_CONFIG.appId);

    saveFirebaseConfig({
      apiKey: 'AIzaSyOverride',
      authDomain: 'custom.firebaseapp.com',
      projectId: 'custom-proj',
      appId: '1:999:web:custom',
    });
    expect(hasCustomFirebaseConfigOverride()).toBe(true);
    expect(getStoredFirebaseConfig().projectId).toBe('custom-proj');

    clearFirebaseConfig();
    expect(hasCustomFirebaseConfigOverride()).toBe(false);
    expect(getStoredFirebaseConfig().projectId).toBe('ribax-web');
  });

  it('2. garantiza siempre rol superadmin y todos los permisos para mery25wery@gmail.com y antoni.irastorza@gmail.com', () => {
    expect(ROOT_SUPERADMIN_EMAILS).toContain('mery25wery@gmail.com');
    expect(ROOT_SUPERADMIN_EMAILS).toContain('antoni.irastorza@gmail.com');
    expect(isRootSuperAdminEmail('MERY25WERY@GMAIL.COM')).toBe(true);
    expect(isRootSuperAdminEmail('  Antoni.Irastorza@Gmail.com ')).toBe(true);
    expect(isRootSuperAdminEmail('otro@gmail.com')).toBe(false);

    // Incluso si existiera un documento degradado o suspendido en Firestore, el resolvedor lo protege como superadmin activo
    const mery = resolveEffectiveUserProfile({
      uid: 'uid-mery',
      email: 'Mery25Wery@gmail.com',
      displayName: 'Mery',
      existing: {
        role: 'user',
        active: false,
        permissions: getDefaultPermissionsForRole('user'),
      },
    });
    expect(mery.role).toBe('superadmin');
    expect(mery.active).toBe(true);
    expect(mery.permissions).toEqual({
      canViewAllEstimates: true,
      canEditAllEstimates: true,
      canAccessAdminCatalog: true,
      canAccessAdminCompanies: true,
      canAccessCloudAndAi: true,
      canManageUsers: true,
    });

    const antoni = resolveEffectiveUserProfile({
      uid: 'uid-antoni',
      email: 'antoni.irastorza@gmail.com',
      displayName: 'Antoni',
    });
    expect(antoni.role).toBe('superadmin');
    expect(antoni.active).toBe(true);
    expect(canUserAccessAdminTab('users', antoni)).toBe(true);
    expect(canUserAccessAdminTab('ai_security', antoni)).toBe(true);
  });

  it('3. asigna rol "user" por defecto a correos nuevos y aplica pre-autorizaciones de pending_invites', () => {
    const newUser = resolveEffectiveUserProfile({
      uid: 'uid-nuevo',
      email: 'instalador.nuevo@gmail.com',
      displayName: 'Instalador Nuevo',
    });
    expect(newUser.role).toBe('user');
    expect(newUser.active).toBe(true);
    expect(newUser.permissions).toEqual({
      canViewAllEstimates: false,
      canEditAllEstimates: false,
      canAccessAdminCatalog: false,
      canAccessAdminCompanies: false,
      canAccessCloudAndAi: false,
      canManageUsers: false,
    });
    expect(hasAnyAdminEditPermission(newUser)).toBe(false);
    expect(canEditSharedAdminConfig(newUser)).toBe(false);

    const invite: PendingUserInvite = {
      email: 'jefe.obra@empresa.es',
      displayName: 'Jefe Obra',
      role: 'admin',
      permissions: {
        ...getDefaultPermissionsForRole('admin'),
        canViewAllEstimates: true,
      },
      active: true,
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    };

    const invitedUser = resolveEffectiveUserProfile({
      uid: 'uid-jefe',
      email: 'Jefe.Obra@empresa.es',
      invite,
    });
    expect(invitedUser.role).toBe('admin');
    expect(invitedUser.permissions.canAccessAdminCatalog).toBe(true);
    expect(invitedUser.permissions.canViewAllEstimates).toBe(true);
    expect(invitedUser.permissions.canAccessCloudAndAi).toBe(false);
    expect(invitedUser.permissions.canManageUsers).toBe(false);
  });

  it('4. restringe pestañas Admin según rol (user vs admin estándar vs superadmin vs suspendido)', () => {
    const standardUser = resolveEffectiveUserProfile({
      uid: 'u-1',
      email: 'tecnico@obra.es',
    });
    expect(getVisibleAdminTabs(standardUser)).toEqual(['glossary']);
    expect(canUserAccessAdminTab('ai_security', standardUser)).toBe(false);
    expect(canUserAccessAdminTab('users', standardUser)).toBe(false);
    expect(canUserAccessAdminTab('rates', standardUser)).toBe(false);

    const standardAdmin = resolveEffectiveUserProfile({
      uid: 'u-admin',
      email: 'admin@obra.es',
      existing: {
        role: 'admin',
        permissions: getDefaultPermissionsForRole('admin'),
        active: true,
      },
    });
    expect(getVisibleAdminTabs(standardAdmin)).toEqual([
      'companies',
      'rates',
      'terms',
      'presets',
      'glossary',
    ]);
    expect(canUserAccessAdminTab('ai_security', standardAdmin)).toBe(false);
    expect(canUserAccessAdminTab('users', standardAdmin)).toBe(false);
    expect(canEditSharedAdminConfig(standardAdmin)).toBe(true);

    const suspendedAdmin: UserProfileRecord = {
      ...standardAdmin,
      active: false,
    };
    expect(getVisibleAdminTabs(suspendedAdmin)).toEqual(['glossary']);
    expect(canEditSharedAdminConfig(suspendedAdmin)).toBe(false);

    // Local-First offline (profile === null): acceso local completo sin pestaña 'users'
    expect(getVisibleAdminTabs(null)).toEqual([
      'companies',
      'rates',
      'terms',
      'presets',
      'ai_security',
      'glossary',
    ]);
  });

  it('5. aísla presupuestos por ownerUid para usuarios estándar y permite visibilidad global y filtro por email a Superadmins / canViewAllEstimates', () => {
    const estOwnedA = makeOwnedEstimate({
      id: 'e-a',
      ref: 'PRE-2026-001',
      title: 'Obra Usuario A',
      ownerUid: 'uid-a',
      ownerEmail: 'a@ribax.es',
      ownerName: 'Operario A',
    });
    const estOwnedB = makeOwnedEstimate({
      id: 'e-b',
      ref: 'PRE-2026-002',
      title: 'Obra Usuario B',
      ownerUid: 'uid-b',
      ownerEmail: 'b@ribax.es',
      ownerName: 'Operario B',
    });
    const estLegacyLocal = assignEstimateOwnership(
      makeOwnedEstimate({
        id: 'e-legacy',
        ref: 'PRE-2026-003',
        title: 'Obra Local Legacy',
      }),
      { uid: 'uid-a', email: 'a@ribax.es', displayName: 'Operario A' }
    );
    expect(estLegacyLocal.ownerUid).toBe('uid-a');

    const userA = resolveEffectiveUserProfile({
      uid: 'uid-a',
      email: 'a@ribax.es',
    });
    const superAdmin = resolveEffectiveUserProfile({
      uid: 'uid-root',
      email: 'mery25wery@gmail.com',
    });
    const viewerAdmin = resolveEffectiveUserProfile({
      uid: 'uid-view',
      email: 'supervisor@ribax.es',
      existing: {
        role: 'admin',
        permissions: {
          ...getDefaultPermissionsForRole('admin'),
          canViewAllEstimates: true,
          canEditAllEstimates: false,
        },
        active: true,
      },
    });

    const all = [estOwnedA, estOwnedB, estLegacyLocal];

    // Usuario normal solo ve los suyos y no puede editar ni ver los de B
    expect(canViewAllEstimates(userA)).toBe(false);
    expect(filterEstimatesForUser(all, userA).map((e) => e.id)).toEqual([
      'e-a',
      'e-legacy',
    ]);
    expect(canEditEstimate(estOwnedA, userA)).toBe(true);
    expect(canEditEstimate(estOwnedB, userA)).toBe(false);

    // Supervisor con canViewAllEstimates ve todos y puede filtrar por correo, pero no edita los ajenos
    expect(canViewAllEstimates(viewerAdmin)).toBe(true);
    expect(filterEstimatesForUser(all, viewerAdmin).length).toBe(3);
    expect(
      filterEstimatesForUser(all, viewerAdmin, 'b@ribax.es').map((e) => e.id)
    ).toEqual(['e-b']);
    expect(canEditEstimate(estOwnedB, viewerAdmin)).toBe(false);

    // Superadmin ve y puede editar cualquier presupuesto
    expect(filterEstimatesForUser(all, superAdmin).length).toBe(3);
    expect(canEditEstimate(estOwnedB, superAdmin)).toBe(true);
  });

  it('6. sanitizeSharedAdminSettings y Reglas Firestore incluyen todas las colecciones RBAC y superadmins raíz', () => {
    const sampleAdmin: AdminSettings = {
      lockInstallerCompanyData: true,
      legalTermsTemplate: DEFAULT_LEGAL_TERMS,
      customPresets: [],
      laborRates: DEFAULT_LABOR_RATES,
      materialOverrides: [],
      baseMarketOverrides: { 'res-cable-h07z1': { discountPct: 25 } },
      updatedAt: '2026-12-10T12:00:00.000Z',
    };
    const shared = sanitizeSharedAdminSettings(sampleAdmin);
    expect(shared.lockInstallerCompanyData).toBe(true);
    expect(shared.baseMarketOverrides?.['res-cable-h07z1']?.discountPct).toBe(25);

    expect(FIRESTORE_SECURITY_RULES_SNIPPET).toContain('mery25wery@gmail.com');
    expect(FIRESTORE_SECURITY_RULES_SNIPPET).toContain('antoni.irastorza@gmail.com');
    expect(FIRESTORE_SECURITY_RULES_SNIPPET).toContain('match /users/{userId}');
    expect(FIRESTORE_SECURITY_RULES_SNIPPET).toContain('match /pending_invites/{emailLower}');
    expect(FIRESTORE_SECURITY_RULES_SNIPPET).toContain('match /estimates/{estimateId}');
    expect(FIRESTORE_SECURITY_RULES_SNIPPET).toContain('match /shared_config/{docId}');
    expect(FIRESTORE_SECURITY_RULES_SNIPPET).toContain(
      'request.auth != null && request.auth.uid == userId'
    );
  });
});
