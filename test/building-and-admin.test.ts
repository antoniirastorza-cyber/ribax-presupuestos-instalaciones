import { describe, it, expect, beforeEach } from 'vitest';
import {
  createDefaultBuildingStructure,
  getSpanishLevelName,
  generateSpanishUnitNames,
  getBuildingLocations,
  cloneItemsToUnit,
} from '../src/lib/configurator/building-structure';
import {
  LocalAdminSettingsService,
  hashAdminPin,
  DEFAULT_LEGAL_TERMS,
} from '../src/services/storage/admin-settings';
import type { LineItem, PropertyType } from '../src/types/domain';
import type { RoomPreset } from '../src/lib/configurator/room-generator';

describe('Estructura de Inmueble y Ubicaciones (Hito 3.6)', () => {
  it('genera la estructura por defecto para cada tipología de inmueble', () => {
    const types: PropertyType[] = [
      'single_flat',
      'duplex',
      'house',
      'building',
      'commercial_industrial',
    ];

    for (const t of types) {
      const struct = createDefaultBuildingStructure(t);
      expect(struct.propertyType).toBe(t);
      expect(struct.levels.length).toBeGreaterThan(0);
      expect(struct.levels[0].units.length).toBeGreaterThan(0);
    }

    const flat = createDefaultBuildingStructure('single_flat');
    expect(flat.levels).toHaveLength(1);
    expect(flat.levels[0].name).toContain('Vivienda');

    const duplex = createDefaultBuildingStructure('duplex');
    expect(duplex.levels).toHaveLength(2);
    expect(duplex.levels[0].name).toBe('Planta Inferior');
    expect(duplex.levels[1].name).toBe('Planta Superior');

    const bldg = createDefaultBuildingStructure('building');
    expect(bldg.levels.length).toBeGreaterThanOrEqual(4);
    expect(bldg.hasCommonAreas).toBe(true);
    expect(bldg.hasBasementGarage).toBe(true);
  });

  it('asigna nombres ordinales en español a las plantas (Planta Baja, 1ª, 2ª...)', () => {
    expect(getSpanishLevelName(0)).toBe('Planta Baja');
    expect(getSpanishLevelName(1)).toBe('Planta 1ª');
    expect(getSpanishLevelName(2)).toBe('Planta 2ª');
    expect(getSpanishLevelName(3)).toBe('Planta 3ª');
    expect(getSpanishLevelName(10)).toBe('Planta 10ª');
  });

  it('genera identificadores de puertas y locales conforme a la norma española (Bj A, 1ºA, Local 1)', () => {
    // Planta Baja comerciales
    const locales = generateSpanishUnitNames(0, 3, true);
    expect(locales).toEqual(['Local 1', 'Local 2', 'Local 3']);

    // Planta Baja viviendas: formato corto consistente (Bj A, Bj B)
    const bajos = generateSpanishUnitNames(0, 3, false);
    expect(bajos).toEqual(['Bj A', 'Bj B', 'Bj C']);

    // Planta 1 viviendas: formato corto uniforme (1ºA, 1ºB, 1ºC)
    const p1 = generateSpanishUnitNames(1, 3, false);
    expect(p1).toEqual(['1ºA', '1ºB', '1ºC']);

    // Planta 2 viviendas: formato corto uniforme (2ºA, 2ºB)
    const p2 = generateSpanishUnitNames(2, 2, false);
    expect(p2).toEqual(['2ºA', '2ºB']);

    // Salas/Dependencias para terciario/industrial
    const rooms = generateSpanishUnitNames(0, 3, 'room');
    expect(rooms).toEqual(['Nave / Taller', 'Despacho', 'Oficinas']);
  });

  it('extrae ubicaciones coherentes según el tipo de inmueble (Piso, Dúplex, Casa, Edificio, Nave)', () => {
    // 1. Piso Simple: 1 sola ubicación limpia "Vivienda"
    const flat = createDefaultBuildingStructure('single_flat');
    const flatLocs = getBuildingLocations(flat);
    expect(flatLocs).toHaveLength(1);
    expect(flatLocs[0].path).toBe('Vivienda');

    // 2. Dúplex: 2 ubicaciones que corresponden a sus plantas
    const duplex = createDefaultBuildingStructure('duplex');
    const duplexLocs = getBuildingLocations(duplex);
    expect(duplexLocs).toHaveLength(2);
    expect(duplexLocs[0].path).toBe('Planta Inferior');
    expect(duplexLocs[1].path).toBe('Planta Superior');

    // 3. Casa / Chalet: plantas unifamiliares + sótano opcional
    const house = createDefaultBuildingStructure('house');
    const houseLocs = getBuildingLocations(house);
    expect(houseLocs.some((l) => l.path === 'Planta Baja')).toBe(true);
    expect(houseLocs.some((l) => l.path === 'Planta 1ª')).toBe(true);
    expect(houseLocs.some((l) => l.path.includes('Sótano'))).toBe(true);

    // 4. Bloque / Edificio: unidades uniformes y zonas comunes
    const bldg = createDefaultBuildingStructure('building');
    const locations = getBuildingLocations(bldg);
    expect(locations.some((l) => l.kind === 'common_area')).toBe(true);
    expect(locations.some((l) => l.levelName === 'Sótano')).toBe(true);
    expect(locations.some((l) => l.unitName === '1ºA')).toBe(true);
    expect(locations.some((l) => l.path === 'Planta 1ª › 1ºA')).toBe(true);
    expect(locations.some((l) => l.path === 'Planta Baja › Local 1')).toBe(true);

    // 5. Local / Nave Industrial: dependencias
    const ind = createDefaultBuildingStructure('commercial_industrial');
    const indLocs = getBuildingLocations(ind);
    expect(indLocs.some((l) => l.path === 'Planta Baja › Nave / Taller')).toBe(true);
    expect(indLocs.some((l) => l.path === 'Planta 1ª › Oficinas')).toBe(true);

    // Sin estructura retorna ubicación general fallback
    const fallback = getBuildingLocations(undefined);
    expect(fallback).toHaveLength(1);
    expect(fallback[0].id).toBe('loc-default');
  });

  it('duplica/clona partidas a otra vivienda generando nuevos IDs y asignando ubicación', () => {
    const sourceItems: LineItem[] = [
      {
        id: 'item-source-1',
        chapterId: 'chap-elec',
        code: 'EL-01',
        description: 'Punto de luz simple con mecanismo',
        unit: 'ud',
        quantity: 3,
        unitDirectCost: 35.5,
        totalDirectCost: 106.5,
        unitPrice: 50.0,
        totalPrice: 150.0,
        unitId: 'u-1a',
        unitName: 'Piso 1ºA',
        levelId: 'lvl-1',
        levelName: 'Planta 1ª',
        locationPath: 'Planta 1ª › Piso 1ºA › Salón',
        zone: 'Salón',
        components: [
          {
            id: 'comp-1',
            type: 'material',
            description: 'Mecanismo interruptor',
            unit: 'ud',
            quantity: 1,
            unitCost: 10,
            totalCost: 10,
          },
        ],
      },
    ];

    const targetUnit = {
      unitId: 'u-2b',
      unitName: 'Piso 2ºB',
      levelId: 'lvl-2',
      levelName: 'Planta 2ª',
    };

    const cloned = cloneItemsToUnit(sourceItems, targetUnit);

    expect(cloned).toHaveLength(1);
    const item = cloned[0];
    expect(item.id).not.toBe(sourceItems[0].id);
    expect(item.unitId).toBe('u-2b');
    expect(item.unitName).toBe('Piso 2ºB');
    expect(item.levelId).toBe('lvl-2');
    expect(item.levelName).toBe('Planta 2ª');
    expect(item.locationPath).toBe('Planta 2ª › Piso 2ºB › Salón');
    expect(item.quantity).toBe(3);
    expect(item.totalPrice).toBe(150.0);

    // Componentes también deben tener nuevos IDs
    expect(item.components[0].id).not.toBe(sourceItems[0].components[0].id);
  });
});

describe('Servicio de Administración, PIN Seguro y Condiciones Legales', () => {
  let adminService: LocalAdminSettingsService;

  beforeEach(async () => {
    adminService = new LocalAdminSettingsService();
    await adminService.reset();
  });

  it('genera hashes SHA-256 deterministas para el PIN', async () => {
    const hash1 = await hashAdminPin('1234');
    const hash2 = await hashAdminPin('1234');
    const hashDiff = await hashAdminPin('5678');

    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(hashDiff);
    expect(typeof hash1).toBe('string');
    expect(hash1.length).toBeGreaterThan(0);
  });

  it('gestiona el ciclo de vida del PIN de administrador (configuración, verificación y cambio)', async () => {
    expect(await adminService.isPinSet()).toBe(false);

    await adminService.setupPin('4321');
    expect(await adminService.isPinSet()).toBe(true);

    expect(await adminService.verifyPin('4321')).toBe(true);
    expect(await adminService.verifyPin('9999')).toBe(false);

    // Cambio de PIN con PIN anterior correcto
    const changeSuccess = await adminService.changePin('4321', '8888');
    expect(changeSuccess).toBe(true);
    expect(await adminService.verifyPin('8888')).toBe(true);
    expect(await adminService.verifyPin('4321')).toBe(false);

    // Intento de cambio con PIN incorrecto
    const changeFail = await adminService.changePin('wrong', '1111');
    expect(changeFail).toBe(false);
  });

  it('persiste y recupera la configuración de administrador y el bloqueo de empresa', async () => {
    const initial = await adminService.getAdminSettings();
    expect(initial.lockInstallerCompanyData).toBe(false);
    expect(initial.legalTermsTemplate.validityDays).toBe(DEFAULT_LEGAL_TERMS.validityDays);

    await adminService.saveAdminSettings({
      ...initial,
      lockInstallerCompanyData: true,
      legalTermsTemplate: {
        ...initial.legalTermsTemplate,
        validityDays: 45,
      },
    });

    const updated = await adminService.getAdminSettings();
    expect(updated.lockInstallerCompanyData).toBe(true);
    expect(updated.legalTermsTemplate.validityDays).toBe(45);
  });

  it('permite añadir, listar y borrar presets personalizados de estancias', async () => {
    const initialPresets = await adminService.getAllPresets();
    const initialCount = initialPresets.length;

    const custom: RoomPreset = {
      id: 'custom-suite-lujo',
      name: 'Suite Principal de Lujo',
      profile: 'residential',
      isWetZone: true,
      defaultElectrical: {
        simpleSockets: 6,
        doubleSockets: 2,
        lightPoints: 4,
        switchesPerLightPoint: 3,
        metersCableRun: 35,
      },
      defaultPlumbing: {
        waterPointsColdHot: 4,
        drainPoints: 3,
        stopValves: 2,
        metersPipeRun: 15,
      },
      defaultHvac: {
        splitUnits: 1,
        metersRefrigerantLine: 8,
        grillesCount: 0,
      },
    };

    await adminService.saveCustomPreset(custom);

    const afterAdd = await adminService.getAllPresets();
    expect(afterAdd.length).toBe(initialCount + 1);
    expect(afterAdd.some((p) => p.id === 'custom-suite-lujo')).toBe(true);

    await adminService.deleteCustomPreset('custom-suite-lujo');

    const afterDelete = await adminService.getAllPresets();
    expect(afterDelete.length).toBe(initialCount);
    expect(afterDelete.some((p) => p.id === 'custom-suite-lujo')).toBe(false);
  });
});
