import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AuthGateScreen } from '../src/components/auth/AuthGateScreen';
import { isChunkLoadError } from '../src/lib/navigation/chunk-error';
import {
  clearLocalOfflineSession,
  enterLocalOfflineSession,
  hasLocalOfflineSession,
  LOCAL_OFFLINE_SESSION_KEY,
  shouldShowAuthGate,
} from '../src/lib/cloud/auth-gate';
import {
  buildAppBaseUrl,
  buildFloorplanSandboxUrl,
} from '../src/lib/navigation/sandbox-url';
import {
  needsFloorplanNormalization,
  normalizeFloorplanProject,
} from '../src/features/floorplan-sandbox/lib/floorplan-normalizer';
import { syncBuildingLevelsToFloorplan } from '../src/lib/integrations/floorplan-level-sync';
import type { Estimate } from '../src/types/domain';
import type { FloorplanProject } from '../src/features/floorplan-sandbox/types/floorplan';

function createMemorySessionStorage() {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

function makeMinimalEstimate(): Estimate {
  return {
    id: 'est-guard-1',
    version: 1,
    status: 'draft',
    project: {
      id: 'proj-guard-1',
      referenceNumber: 'PRE-2026-999',
      title: 'Reforma Piso Centro',
      description: '',
      siteAddress: 'C/ Mayor 1',
      city: 'Madrid',
      postalCode: '28001',
      createdAt: '2026-04-01T10:00:00.000Z',
      updatedAt: '2026-04-01T10:00:00.000Z',
      validUntilDays: 30,
      buildingStructure: {
        propertyType: 'residential',
        levels: [
          {
            id: 'lvl-pb',
            name: 'Planta Baja',
            orderIndex: 0,
            dwellingCount: 1,
            sameLayoutForDwellings: true,
          },
        ],
      },
    },
    client: {
      id: 'cli-1',
      name: 'Cliente Demo',
      nifCif: '12345678A',
      email: '',
      phone: '',
      address: '',
      city: '',
      postalCode: '',
    },
    installer: {
      id: 'inst-1',
      companyName: 'RIBAX Demo',
      cif: 'B12345678',
      installerNumber: 'REBT-1',
      specialties: ['electricidad'],
      email: '',
      phone: '',
      address: '',
      city: '',
      postalCode: '',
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
      commercialDiscountPercentage: 0,
      commercialDiscountAmount: 0,
    },
  };
}

describe('Fase 2.6 — AuthGateScreen, normalización defensiva Floorplan y rutas GitHub Pages', () => {
  it('muestra AuthGateScreen sin sesión tras inicializar y permite modo local + retorno al cerrar sesión', () => {
    const mockSession = createMemorySessionStorage();
    clearLocalOfflineSession(mockSession);

    expect(
      shouldShowAuthGate({
        hasCloudConfig: true,
        authReady: false,
        cloudUser: null,
        localOfflineAccepted: false,
      })
    ).toBe(false);

    expect(
      shouldShowAuthGate({
        hasCloudConfig: true,
        authReady: true,
        cloudUser: null,
        localOfflineAccepted: hasLocalOfflineSession(mockSession),
      })
    ).toBe(true);

    // Usuario pulsa "Continuar sin conexión (Modo Local en este equipo)"
    enterLocalOfflineSession(mockSession);
    expect(mockSession.getItem(LOCAL_OFFLINE_SESSION_KEY)).toBe('1');
    expect(hasLocalOfflineSession(mockSession)).toBe(true);
    expect(
      shouldShowAuthGate({
        hasCloudConfig: true,
        authReady: true,
        cloudUser: null,
        localOfflineAccepted: hasLocalOfflineSession(mockSession),
      })
    ).toBe(false);

    // Usuario inicia sesión con Google -> nunca muestra AuthGate
    expect(
      shouldShowAuthGate({
        hasCloudConfig: true,
        authReady: true,
        cloudUser: {
          uid: 'u-1',
          email: 'mery25wery@gmail.com',
          displayName: 'Mery',
          photoURL: null,
        },
        localOfflineAccepted: false,
      })
    ).toBe(false);

    // Usuario pulsa "Cerrar sesión" -> se limpia modo local y vuelve a AuthGateScreen
    clearLocalOfflineSession(mockSession);
    expect(hasLocalOfflineSession(mockSession)).toBe(false);
    expect(
      shouldShowAuthGate({
        hasCloudConfig: true,
        authReady: true,
        cloudUser: null,
        localOfflineAccepted: hasLocalOfflineSession(mockSession),
      })
    ).toBe(true);
  });

  it('renderiza AuthGateScreen con los botones de Google y Modo Local y superadministradores raíz', () => {
    const html = renderToStaticMarkup(
      createElement(AuthGateScreen, {
        hasCloudConfig: true,
        isAuthenticating: false,
        errorMessage: 'Ventana cerrada por el usuario',
        onSignInWithGoogle: () => {},
        onContinueOffline: () => {},
      })
    );

    expect(html).toContain('RIBAX Presupuestos V2');
    expect(html).toContain('Iniciar sesión con Google (Nube PC ↔ Tablet)');
    expect(html).toContain('Continuar sin conexión (Modo Local en este equipo)');
    expect(html).toContain('mery25wery@gmail.com');
    expect(html).toContain('antoni.irastorza@gmail.com');
    expect(html).toContain('Ventana cerrada por el usuario');
  });

  it('normaliza floorplanProject incompleto, corrupto o legacy sin lanzar excepciones', () => {
    const fromNull = normalizeFloorplanProject(null);
    expect(fromNull.floors.length).toBeGreaterThanOrEqual(1);
    expect(fromNull.activeFloorId).toBe(fromNull.floors[0].id);
    expect(needsFloorplanNormalization(fromNull)).toBe(false);

    const fromCorrupt = normalizeFloorplanProject({
      floors: undefined,
      rooms: null,
      openings: 'invalid',
      mepElements: [{ id: 'bad-missing-coords' }, { id: 'ok-mep', x: 50, y: 60 }],
      activeFloorId: 'no-existe',
      underlays: null,
    });
    expect(fromCorrupt.floors.length).toBe(1);
    expect(fromCorrupt.activeFloorId).toBe('floor-pb');
    expect(fromCorrupt.rooms).toEqual([]);
    expect(fromCorrupt.openings).toEqual([]);
    expect(fromCorrupt.mepElements).toHaveLength(1);
    expect(fromCorrupt.mepElements[0].floorId).toBe('floor-pb');
    expect(fromCorrupt.underlays).toEqual({});
    expect(needsFloorplanNormalization(fromCorrupt)).toBe(false);

    const fromLegacy = normalizeFloorplanProject({
      name: 'Plano Legacy',
      levels: [
        {
          id: 'lvl-atico',
          name: 'Ático',
          orderIndex: 2,
          ceilingHeightCm: 280,
        },
      ],
      activeLevelId: 'lvl-atico',
      contingencyPct: 8,
    });
    expect(fromLegacy.floors).toHaveLength(1);
    expect(fromLegacy.floors[0].id).toBe('lvl-atico');
    expect(fromLegacy.floors[0].name).toBe('Ático');
    expect(fromLegacy.floors[0].defaultCeilingHeightCm).toBe(280);
    expect(fromLegacy.activeFloorId).toBe('lvl-atico');
    expect(fromLegacy.contingencyPercent).toBe(8);
  });

  it('syncBuildingLevelsToFloorplan tolera un floorplanProject parcial sin .floors sin lanzar error', () => {
    const est = makeMinimalEstimate();
    const corruptExisting = {
      id: 'fp-partial',
      name: 'Parcial',
    } as unknown as FloorplanProject;

    const synced = syncBuildingLevelsToFloorplan(est, corruptExisting);
    expect(synced.floors.length).toBeGreaterThanOrEqual(1);
    expect(synced.floors.some((f) => f.name === 'Planta Baja')).toBe(true);
    expect(synced.activeFloorId).toBeTruthy();
  });

  it('construye la URL de ?sandbox=floorplan preservando el subdirectorio de GitHub Pages', () => {
    const ghPagesLoc = {
      origin: 'https://antoniirastorza-cyber.github.io',
      pathname: '/ribax-presupuestos-instalaciones/',
    };

    expect(buildAppBaseUrl(ghPagesLoc)).toBe(
      'https://antoniirastorza-cyber.github.io/ribax-presupuestos-instalaciones/'
    );
    expect(buildFloorplanSandboxUrl(ghPagesLoc)).toBe(
      'https://antoniirastorza-cyber.github.io/ribax-presupuestos-instalaciones/?sandbox=floorplan'
    );

    const localLoc = {
      origin: 'http://localhost:5173',
      pathname: '/',
    };
    expect(buildFloorplanSandboxUrl(localLoc)).toBe(
      'http://localhost:5173/?sandbox=floorplan'
    );
  });

  it('detecta errores de carga de chunks dinámicos frente a errores genéricos', () => {
    expect(
      isChunkLoadError(new Error('Failed to fetch dynamically imported module: https://example.com/Floorplan3DView-abc.js'))
    ).toBe(true);
    expect(
      isChunkLoadError(new Error('ChunkLoadError: Loading chunk 42 failed.'))
    ).toBe(true);
    expect(
      isChunkLoadError(new Error('Importing a module script failed.'))
    ).toBe(true);
    expect(
      isChunkLoadError(new Error('Error genérico de geometría'))
    ).toBe(false);
  });
});
