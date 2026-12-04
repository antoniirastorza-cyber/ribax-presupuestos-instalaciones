import type {
  BuildingStructure,
  PropertyType,
  LineItem,
} from '../../types/domain';

/**
 * Creates default building structure tailored to Spanish architectural nomenclature
 */
export function createDefaultBuildingStructure(propertyType: PropertyType): BuildingStructure {
  switch (propertyType) {
    case 'single_flat':
      return {
        propertyType: 'single_flat',
        hasBasementGarage: false,
        hasCommonAreas: false,
        levels: [
          {
            id: 'lvl-flat',
            name: 'Vivienda',
            orderIndex: 0,
            units: [
              {
                id: 'u-flat-main',
                name: 'Vivienda',
                kind: 'dwelling',
              },
            ],
          },
        ],
      };

    case 'duplex':
      return {
        propertyType: 'duplex',
        hasBasementGarage: false,
        hasCommonAreas: false,
        levels: [
          {
            id: 'lvl-dup-inf',
            name: 'Planta Inferior',
            orderIndex: 0,
            units: [
              {
                id: 'u-dup-inf',
                name: 'Planta Inferior',
                kind: 'dwelling',
              },
            ],
          },
          {
            id: 'lvl-dup-sup',
            name: 'Planta Superior',
            orderIndex: 1,
            units: [
              {
                id: 'u-dup-sup',
                name: 'Planta Superior',
                kind: 'dwelling',
              },
            ],
          },
        ],
      };

    case 'house':
      return {
        propertyType: 'house',
        hasBasementGarage: true,
        hasCommonAreas: false,
        levels: [
          {
            id: 'lvl-house-pb',
            name: 'Planta Baja',
            orderIndex: 0,
            units: [
              {
                id: 'u-house-pb',
                name: 'Planta Baja',
                kind: 'dwelling',
              },
            ],
          },
          {
            id: 'lvl-house-p1',
            name: 'Planta 1ª',
            orderIndex: 1,
            units: [
              {
                id: 'u-house-p1',
                name: 'Planta 1ª',
                kind: 'dwelling',
              },
            ],
          },
        ],
      };

    case 'building':
      return {
        propertyType: 'building',
        hasBasementGarage: true,
        hasCommonAreas: true,
        commonAreaName: 'Zonas Comunes (Portal, Escalera, Contadores)',
        levels: [
          {
            id: 'lvl-bldg-pb',
            name: 'Planta Baja',
            orderIndex: 0,
            units: [
              { id: 'u-pb-loc1', name: 'Local 1', kind: 'commercial' },
              { id: 'u-pb-loc2', name: 'Local 2', kind: 'commercial' },
            ],
          },
          {
            id: 'lvl-bldg-p1',
            name: 'Planta 1ª',
            orderIndex: 1,
            units: [
              { id: 'u-p1-a', name: '1ºA', kind: 'dwelling' },
              { id: 'u-p1-b', name: '1ºB', kind: 'dwelling' },
            ],
          },
          {
            id: 'lvl-bldg-p2',
            name: 'Planta 2ª',
            orderIndex: 2,
            units: [
              { id: 'u-p2-a', name: '2ºA', kind: 'dwelling' },
              { id: 'u-p2-b', name: '2ºB', kind: 'dwelling' },
            ],
          },
          {
            id: 'lvl-bldg-p3',
            name: 'Planta 3ª',
            orderIndex: 3,
            units: [
              { id: 'u-p3-a', name: '3ºA', kind: 'dwelling' },
              { id: 'u-p3-b', name: '3ºB', kind: 'dwelling' },
            ],
          },
        ],
      };

    case 'commercial_industrial':
      return {
        propertyType: 'commercial_industrial',
        hasBasementGarage: false,
        hasCommonAreas: false,
        levels: [
          {
            id: 'lvl-ind-pb',
            name: 'Planta Baja',
            orderIndex: 0,
            units: [
              { id: 'u-ind-nave', name: 'Nave / Taller', kind: 'commercial' },
              { id: 'u-ind-almacen', name: 'Almacén', kind: 'commercial' },
              { id: 'u-ind-vest', name: 'Vestuarios y Aseos', kind: 'commercial' },
            ],
          },
          {
            id: 'lvl-ind-p1',
            name: 'Planta 1ª',
            orderIndex: 1,
            units: [
              { id: 'u-ind-oficinas', name: 'Oficinas', kind: 'commercial' },
              { id: 'u-ind-despacho', name: 'Despacho', kind: 'commercial' },
            ],
          },
        ],
      };
  }
}

/**
 * Generates an ordinal plant name following Spanish convention:
 * 0 -> Planta Baja
 * 1 -> Planta 1ª
 * 2 -> Planta 2ª
 * 3 -> Planta 3ª
 * 4 -> Planta 4ª, etc.
 */
export function getSpanishLevelName(index: number): string {
  if (index === 0) return 'Planta Baja';
  return `Planta ${index}ª`;
}

/**
 * Generates standard Spanish apartment labels:
 * e.g., for level 2 with 3 units: ["2ºA", "2ºB", "2ºC"]
 * for level 0 with 2 units: ["Local 1", "Local 2"] or ["Bj A", "Bj B"]
 */
export function generateSpanishUnitNames(
  levelIndex: number,
  count: number,
  isCommercialOrType: boolean | 'dwelling' | 'commercial' | 'room' = false
): string[] {
  const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
  const names: string[] = [];

  const isCommercial = isCommercialOrType === true || isCommercialOrType === 'commercial';
  const isRoom = isCommercialOrType === 'room';

  const roomDefaults = [
    'Nave / Taller',
    'Despacho',
    'Oficinas',
    'Vestuarios y Aseos',
    'Almacén',
    'Sala de Juntas',
    'Archivo',
  ];

  for (let i = 0; i < count; i++) {
    if (isCommercial) {
      names.push(`Local ${i + 1}`);
    } else if (isRoom) {
      names.push(roomDefaults[i] || `Sala ${i + 1}`);
    } else if (levelIndex === 0) {
      const letter = letters[i] || `${i + 1}`;
      names.push(`Bj ${letter}`);
    } else {
      const letter = letters[i] || `${i + 1}`;
      names.push(`${levelIndex}º${letter}`);
    }
  }

  return names;
}

export interface BuildingLocation {
  id: string; // Combined unique key
  path: string; // e.g. "Planta 1ª › 1ºA"
  levelId: string;
  levelName: string;
  unitId: string;
  unitName: string;
  kind: 'dwelling' | 'commercial' | 'common_area';
}

/**
 * Extracts a flat list of all selectable locations from a building structure
 */
export function getBuildingLocations(structure?: BuildingStructure): BuildingLocation[] {
  if (!structure) {
    return [
      {
        id: 'loc-default',
        path: 'General / Única',
        levelId: 'lvl-default',
        levelName: 'General',
        unitId: 'u-default',
        unitName: 'General',
        kind: 'dwelling',
      },
    ];
  }

  const list: BuildingLocation[] = [];

  // Common areas if enabled
  if (structure.hasCommonAreas) {
    const commonName = structure.commonAreaName || 'Zonas Comunes (Portal, Escalera)';
    list.push({
      id: 'loc-common-areas',
      path: `Zonas Comunes › ${commonName}`,
      levelId: 'lvl-common',
      levelName: 'Zonas Comunes',
      unitId: 'u-common',
      unitName: commonName,
      kind: 'common_area',
    });
  }

  // Basement / Garage if enabled
  if (structure.hasBasementGarage) {
    const isHouse = structure.propertyType === 'house';
    const isCommercial = structure.propertyType === 'commercial_industrial';
    const garageLabel = isHouse
      ? 'Garaje y Trasteros'
      : isCommercial
      ? 'Sótano / Almacén'
      : 'Garaje Comunitario';

    list.push({
      id: 'loc-basement-garage',
      path: `Sótano › ${garageLabel}`,
      levelId: 'lvl-basement',
      levelName: 'Sótano',
      unitId: 'u-garage',
      unitName: garageLabel,
      kind: 'common_area',
    });
  }

  // Iterate levels and units tailored to property type
  for (const lvl of structure.levels) {
    // Single flat: 1 location representing the home
    if (structure.propertyType === 'single_flat') {
      const u = lvl.units[0] || { id: 'u-flat-main', name: 'Vivienda', kind: 'dwelling' };
      list.push({
        id: `${lvl.id}-${u.id}`,
        path: lvl.name || 'Vivienda',
        levelId: lvl.id,
        levelName: lvl.name,
        unitId: u.id,
        unitName: u.name,
        kind: u.kind,
      });
      continue;
    }

    // Duplex or House: each floor represents the location
    if (structure.propertyType === 'duplex' || structure.propertyType === 'house') {
      const u = lvl.units[0] || { id: `u-${lvl.id}`, name: lvl.name, kind: 'dwelling' };
      list.push({
        id: `${lvl.id}-${u.id}`,
        path: lvl.name,
        levelId: lvl.id,
        levelName: lvl.name,
        unitId: u.id,
        unitName: u.name,
        kind: u.kind,
      });
      continue;
    }

    // Building and commercial/industrial: list all units
    for (const u of lvl.units) {
      list.push({
        id: `${lvl.id}-${u.id}`,
        path: `${lvl.name} › ${u.name}`,
        levelId: lvl.id,
        levelName: lvl.name,
        unitId: u.id,
        unitName: u.name,
        kind: u.kind,
      });
    }
  }

  return list;
}

/**
 * Clones line items assigned to one unit/dwelling to another target unit/dwelling
 */
export function cloneItemsToUnit(
  sourceItems: LineItem[],
  targetUnit: {
    unitId: string;
    unitName: string;
    levelId: string;
    levelName: string;
  }
): LineItem[] {
  const now = Date.now();

  return sourceItems.map((item, idx) => {
    const clonedId = `cloned-${now}-${idx}-${Math.floor(Math.random() * 1000)}`;
    const locationPath = `${targetUnit.levelName} › ${targetUnit.unitName}${
      item.zone ? ` › ${item.zone}` : ''
    }`;

    // Deep copy components
    const clonedComponents = item.components.map((comp, cIdx) => ({
      ...comp,
      id: `comp-clone-${now}-${idx}-${cIdx}`,
    }));

    return {
      ...item,
      id: clonedId,
      unitId: targetUnit.unitId,
      unitName: targetUnit.unitName,
      levelId: targetUnit.levelId,
      levelName: targetUnit.levelName,
      locationPath,
      components: clonedComponents,
    };
  });
}
