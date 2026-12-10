import { describe, expect, it } from 'vitest';
import {
  LocalEstimateRepository,
  buildDuplicatedEstimate,
} from '../src/services/storage/local-repository';
import {
  FIRESTORE_SECURITY_RULES_SNIPPET,
  mergeAdminSettingsByUpdatedAt,
  mergeEstimateListsByUpdatedAt,
  parseFirebaseConfigInput,
  prepareEstimateForCloud,
  sanitizeForFirestore,
} from '../src/lib/cloud/firebase-sync';
import { recalculateEstimateFinancials } from '../src/lib/math/pricing-ladder';
import {
  DEFAULT_LABOR_RATES,
  DEFAULT_LEGAL_TERMS,
  type AdminSettings,
} from '../src/services/storage/admin-settings';
import type { Estimate } from '../src/types/domain';

function makeSampleEstimate(overrides: {
  id: string;
  ref: string;
  title: string;
  updatedAt: string;
  lastActiveStep?: 1 | 2 | 3 | 4 | 5;
  status?: Estimate['status'];
}): Estimate {
  return recalculateEstimateFinancials({
    id: overrides.id,
    version: 1,
    status: overrides.status ?? 'draft',
    lastActiveStep: overrides.lastActiveStep ?? 1,
    project: {
      id: `proj-${overrides.id}`,
      referenceNumber: overrides.ref,
      title: overrides.title,
      siteAddress: 'Calle Mayor 10',
      city: 'Madrid',
      postalCode: '28001',
      createdAt: '2026-12-01T08:00:00.000Z',
      updatedAt: overrides.updatedAt,
      validUntilDays: 30,
    },
    client: {
      id: `cli-${overrides.id}`,
      name: 'Cliente Demo',
      nifCif: '12345678Z',
      email: 'cli@example.com',
      phone: '600000111',
      address: 'Calle Mayor 10',
      city: 'Madrid',
      postalCode: '28001',
    },
    installer: {
      id: 'inst-1',
      companyName: 'RIBAX S.L.',
      cif: 'B12345674',
      installerNumber: 'REBT-28-1',
      specialties: ['electricidad', 'fontaneria', 'climatizacion'],
      email: 'info@ribax.es',
      phone: '910001122',
      address: 'Polígono 1',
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
      aeatIsNaturalPersonOrCommunity: true,
      aeatDwellingOverTwoYears: true,
    },
  });
}

describe('Fase 2.5 — Gestor Mis Presupuestos y Sincronización Nube Firebase PC <-> Tablet', () => {
  it('1. Repositorio multi-obra lista por fecha, duplica con nueva referencia, cambia estado, persiste lastActiveStep y elimina', async () => {
    const repo = new LocalEstimateRepository();
    const e1 = makeSampleEstimate({
      id: 'est-m1',
      ref: 'PRE-2026-801',
      title: 'Obra Chalet Pozuelo',
      updatedAt: '2026-12-08T10:00:00.000Z',
      lastActiveStep: 3,
      status: 'sent',
    });
    const e2 = makeSampleEstimate({
      id: 'est-m2',
      ref: 'PRE-2026-802',
      title: 'Local Oficina Retiro',
      updatedAt: '2026-12-09T12:00:00.000Z',
      lastActiveStep: 5,
      status: 'approved',
    });

    await repo.save(e1);
    await repo.save(e2);

    const list = await repo.listEstimates();
    const m1Idx = list.findIndex((e) => e.id === 'est-m1');
    const m2Idx = list.findIndex((e) => e.id === 'est-m2');
    expect(m2Idx).toBeGreaterThanOrEqual(0);
    expect(m1Idx).toBeGreaterThan(m2Idx); // m2 es más reciente

    const loaded1 = await repo.getById('est-m1');
    expect(loaded1?.lastActiveStep).toBe(3);

    const dup = await repo.duplicateEstimate('est-m1');
    expect(dup).not.toBeNull();
    expect(dup?.id).not.toBe('est-m1');
    expect(dup?.project.referenceNumber).not.toBe('PRE-2026-801');
    expect(dup?.project.title).toContain('(Copia)');
    expect(dup?.status).toBe('draft');
    expect(dup?.lastActiveStep).toBe(3);

    const pureDup = buildDuplicatedEstimate(e2, ['PRE-2026-802']);
    expect(pureDup.project.referenceNumber).toMatch(/^PRE-\d{4}-/);

    const updatedStatus = await repo.updateEstimateStatus('est-m1', 'approved');
    expect(updatedStatus?.status).toBe('approved');

    await repo.deleteEstimate(dup!.id);
    expect(await repo.getById(dup!.id)).toBeNull();
  });

  it('2. parseFirebaseConfigInput soporta JSON y snippet JS de Firebase Console, y rechaza bloques incompletos', () => {
    const jsonCfg = parseFirebaseConfigInput(`{
      "apiKey": "AIzaSyTest123",
      "authDomain": "ribax-app.firebaseapp.com",
      "projectId": "ribax-app",
      "appId": "1:123456:web:abc"
    }`);
    expect(jsonCfg.projectId).toBe('ribax-app');

    const jsSnippet = parseFirebaseConfigInput(`
      // Copiado de Firebase Console
      const firebaseConfig = {
        apiKey: "AIzaSySnippet456",
        authDomain: "ribax-app.firebaseapp.com",
        projectId: "ribax-app",
        storageBucket: "ribax-app.firebasestorage.app",
        messagingSenderId: "999",
        appId: "1:999:web:xyz",
      };
    `);
    expect(jsSnippet.apiKey).toBe('AIzaSySnippet456');
    expect(jsSnippet.storageBucket).toBe('ribax-app.firebasestorage.app');

    expect(() => parseFirebaseConfigInput('{"apiKey": "only-key"}')).toThrow();
    expect(() => parseFirebaseConfigInput('texto sin llaves')).toThrow();
  });

  it('3. sanitizeForFirestore y prepareEstimateForCloud limpian undefined/NaN y protegen el límite de 1 MiB', () => {
    const dirty = {
      a: 10,
      b: undefined,
      c: Number.NaN,
      nested: { x: undefined, ok: 'hola', list: [1, undefined, Number.POSITIVE_INFINITY] },
    };
    const cleaned = sanitizeForFirestore(dirty);
    expect('b' in cleaned).toBe(false);
    expect(cleaned.c).toBe(0);
    expect('x' in cleaned.nested).toBe(false);
    expect(cleaned.nested.list).toEqual([1, 0]);

    const hugeEst = makeSampleEstimate({
      id: 'est-huge',
      ref: 'PRE-2026-999',
      title: 'Plano Pesado',
      updatedAt: '2026-12-10T00:00:00.000Z',
    });
    const bigDataUrl = `data:image/png;base64,${'A'.repeat(600_000)}`;
    hugeEst.floorplanProject = {
      id: 'fp-1',
      name: 'Planta',
      floors: [{ id: 'f1', name: 'Planta Baja', orderIndex: 0, routingMode: 'floor', ceilingHeightCm: 260 }],
      rooms: [],
      openings: [],
      mepElements: [],
      snapshots: [
        { id: 's1', floorId: 'f1', floorName: 'PB', mode: '2d', label: 'Antigua', dataUrl: bigDataUrl, createdAt: '2026-12-01' },
        { id: 's2', floorId: 'f1', floorName: 'PB', mode: '3d', label: 'Reciente', dataUrl: bigDataUrl, createdAt: '2026-12-02' },
      ],
    };

    const prepared = prepareEstimateForCloud(hugeEst);
    const byteLen = new TextEncoder().encode(JSON.stringify(prepared)).length;
    expect(byteLen).toBeLessThanOrEqual(900_000);
    expect(prepared.floorplanProject?.snapshots.length).toBe(1);
    expect(prepared.floorplanProject?.snapshots[0].id).toBe('s2');
  });

  it('4. mergeEstimateListsByUpdatedAt y mergeAdminSettingsByUpdatedAt resuelven PC <-> Tablet por updatedAt sin pérdida', () => {
    const localOnly = makeSampleEstimate({
      id: 'local-only',
      ref: 'PRE-2026-101',
      title: 'Solo PC',
      updatedAt: '2026-12-09T10:00:00.000Z',
    });
    const remoteOnly = makeSampleEstimate({
      id: 'remote-only',
      ref: 'PRE-2026-102',
      title: 'Solo Tablet',
      updatedAt: '2026-12-09T11:00:00.000Z',
      lastActiveStep: 4,
    });
    const conflictLocal = makeSampleEstimate({
      id: 'conflict-1',
      ref: 'PRE-2026-103',
      title: 'Versión Antigua PC',
      updatedAt: '2026-12-09T09:00:00.000Z',
    });
    const conflictRemote = makeSampleEstimate({
      id: 'conflict-1',
      ref: 'PRE-2026-103',
      title: 'Versión Reciente Tablet',
      updatedAt: '2026-12-09T15:00:00.000Z',
      lastActiveStep: 5,
    });
    const deletedLocal = makeSampleEstimate({
      id: 'deleted-1',
      ref: 'PRE-2026-104',
      title: 'Borrado en PC',
      updatedAt: '2026-12-09T08:00:00.000Z',
    });

    const mergeRes = mergeEstimateListsByUpdatedAt(
      [localOnly, conflictLocal],
      [remoteOnly, conflictRemote, deletedLocal],
      new Set(['deleted-1'])
    );

    expect(mergeRes.merged.map((m) => m.id)).toEqual([
      'conflict-1',
      'remote-only',
      'local-only',
    ]);
    expect(mergeRes.toSaveLocally.map((s) => s.id).sort()).toEqual([
      'conflict-1',
      'remote-only',
    ]);
    expect(mergeRes.toPushRemote.map((p) => p.id)).toEqual(['local-only']);
    expect(
      mergeRes.merged.find((m) => m.id === 'conflict-1')?.project.title
    ).toBe('Versión Reciente Tablet');

    const localAdmin: AdminSettings = {
      lockInstallerCompanyData: false,
      legalTermsTemplate: DEFAULT_LEGAL_TERMS,
      customPresets: [],
      laborRates: DEFAULT_LABOR_RATES,
      materialOverrides: [],
      updatedAt: '2026-12-09T10:00:00.000Z',
    };
    const remoteAdmin: AdminSettings = {
      ...localAdmin,
      baseMarketOverrides: { 'res-tubo-m20': { discountPct: 30 } },
      updatedAt: '2026-12-09T12:00:00.000Z',
    };

    const adminRes = mergeAdminSettingsByUpdatedAt(localAdmin, remoteAdmin);
    expect(adminRes.winner).toBe('remote');
    expect(
      adminRes.merged.baseMarketOverrides?.['res-tubo-m20']?.discountPct
    ).toBe(30);
    expect(FIRESTORE_SECURITY_RULES_SNIPPET).toContain(
      'request.auth != null && request.auth.uid == userId'
    );
  });
});
