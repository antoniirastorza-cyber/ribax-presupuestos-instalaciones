import type {
  FloorLevel,
  MepElement2D,
  MepElementType,
  NormativeAlert,
  Opening2D,
  Point2D,
  Rect2D,
  Room2D,
  WetZoneVolumeBounds,
} from '../types/floorplan';
import { distanceBetween, roundCm } from './geometry';
import { MEP_CATALOG_BY_TYPE, isDownspoutMepElement, isDrainElementType } from './mep-catalog';

const FORBIDDEN_IN_V1_V2_TYPES: ReadonlySet<MepElementType> = new Set([
  'cgmp',
  'socket_1',
  'socket_2',
  'socket_3',
  'socket_4',
  'switch_1',
  'switch_2',
  'double_mixed',
  'commutator',
  'pushbutton',
  'junction_box',
]);

const LIGHTING_TYPES_NEEDING_IP44_IN_V2: ReadonlySet<MepElementType> = new Set([
  'light_point',
  'led_strip',
]);

const WATER_POINT_TYPES: ReadonlySet<MepElementType> = new Set([
  'water_af_acs',
  'water_af_only',
]);

function expandRect(rect: Rect2D, marginCm: number): Rect2D {
  return {
    x: roundCm(rect.x - marginCm),
    y: roundCm(rect.y - marginCm),
    width: roundCm(rect.width + marginCm * 2),
    height: roundCm(rect.height + marginCm * 2),
  };
}

/**
 * Distancia euclídea exacta en cm desde un punto a un rectángulo (0 si está en su interior).
 */
export function distancePointToRectCm(point: Point2D, rect: Rect2D): number {
  const minX = rect.x;
  const maxX = rect.x + rect.width;
  const minY = rect.y;
  const maxY = rect.y + rect.height;

  const dx = point.x < minX ? minX - point.x : point.x > maxX ? point.x - maxX : 0;
  const dy = point.y < minY ? minY - point.y : point.y > maxY ? point.y - maxY : 0;

  return roundCm(Math.hypot(dx, dy));
}

/**
 * Calcula las envolventes de seguridad REBT ITC-BT-27 para cada bañera o plato de ducha:
 * - Volumen 0 / 1: huella de la bañera/ducha (hasta 225 cm)
 * - Volumen 2: banda de 60 cm alrededor del perímetro (hasta 225 cm)
 * - Volumen 3: zona húmeda extendida (+240 cm adicionales sobre Volumen 2)
 */
export function computeWetZoneVolumes(mepElements: MepElement2D[]): WetZoneVolumeBounds[] {
  return mepElements
    .filter((el) => el.type === 'bathtub_shower')
    .map((el) => {
      const lengthCm = Math.max(40, el.lengthCm ?? 140);
      const widthCm = Math.max(40, el.widthCm ?? 75);
      const v1Rect: Rect2D = {
        x: roundCm(el.x - lengthCm / 2),
        y: roundCm(el.y - widthCm / 2),
        width: roundCm(lengthCm),
        height: roundCm(widthCm),
      };
      const v2Rect = expandRect(v1Rect, 60);
      const v3Rect = expandRect(v2Rect, 240);
      return {
        sourceElementId: el.id,
        roomId: el.roomId,
        v1Rect,
        v2Rect,
        v3Rect,
      };
    });
}

function getElementDisplayLabel(el: MepElement2D): string {
  const catalogName = MEP_CATALOG_BY_TYPE[el.type]?.label ?? el.type;
  return el.label?.trim() ? `${catalogName} (${el.label.trim()})` : catalogName;
}

export interface NormativeValidationReport {
  wetZones: WetZoneVolumeBounds[];
  alerts: NormativeAlert[];
}

export function validateFloorplanNormative(
  floor: FloorLevel,
  rooms: Room2D[],
  openings: Opening2D[],
  mepElements: MepElement2D[]
): NormativeValidationReport {
  const wetZones = computeWetZoneVolumes(mepElements);
  const alerts: NormativeAlert[] = [];
  const roomById = new Map(rooms.map((r) => [r.id, r]));

  const electricalElements = mepElements.filter((el) => el.trade === 'electricidad');
  const waterPoints = mepElements.filter((el) => WATER_POINT_TYPES.has(el.type));

  // 1. Comprobación de Volúmenes REBT ITC-BT-27 en baños/duchas
  for (const el of electricalElements) {
    const elRoom = el.roomId ? roomById.get(el.roomId) : undefined;
    const isBelowCeilingLimit = el.heightFromFloorCm < 225;
    let flaggedCriticalWetZone = false;
    let inVolume2 = false;
    let inVolume3 = false;

    for (const wz of wetZones) {
      if (wz.roomId && el.roomId && wz.roomId !== el.roomId) continue;
      const distToTubCm = distancePointToRectCm({ x: el.x, y: el.y }, wz.v1Rect);

      if (distToTubCm < 60 && isBelowCeilingLimit) {
        inVolume2 = true;
        if (FORBIDDEN_IN_V1_V2_TYPES.has(el.type)) {
          flaggedCriticalWetZone = true;
          alerts.push({
            id: `itc-bt-27-crit-${el.id}-${wz.sourceElementId}`,
            severity: 'critical',
            normativeRef: 'REBT ITC-BT-27',
            elementId: el.id,
            roomId: el.roomId,
            title: `${getElementDisplayLabel(el)} prohibido en Volumen 0/1/2`,
            description: `Situado a ${distToTubCm.toFixed(1)} cm de la bañera/ducha y a ${el.heightFromFloorCm} cm de altura (< 225 cm). Debe respetar al menos 60 cm de separación.`,
            suggestedFix: 'Desplaza el mecanismo fuera de la banda de 60 cm (Volumen 3) o súbelo por encima de 225 cm.',
          });
          break;
        }
      } else if (distToTubCm >= 60 && distToTubCm <= 300) {
        inVolume3 = true;
      }
    }

    const requiresIp44Warning =
      !flaggedCriticalWetZone &&
      !el.ip44 &&
      (elRoom?.roomType === 'bano' ||
        inVolume3 ||
        (inVolume2 && LIGHTING_TYPES_NEEDING_IP44_IN_V2.has(el.type)));

    if (requiresIp44Warning) {
      const zoneText = inVolume2
        ? 'Volumen 2 (luminaria < 225 cm)'
        : inVolume3
          ? 'Volumen 3 de baño'
          : 'estancia húmeda (Baño)';
      alerts.push({
        id: `itc-bt-27-ip44-${el.id}`,
        severity: 'warning',
        normativeRef: 'REBT ITC-BT-27',
        elementId: el.id,
        roomId: el.roomId,
        title: `${getElementDisplayLabel(el)} sin protección IP44`,
        description: `Elemento eléctrico ubicado en ${zoneText} sin grado de estanqueidad IP44 activado.`,
        suggestedFix: 'Activa la protección estanca IP44 para cumplir con ambiente húmedo.',
        quickAction: { kind: 'enable-ip44', elementId: el.id },
      });
    }
  }

  // 2. Proximidad < 30 cm horizontal entre electricidad y tomas de agua
  for (const el of electricalElements) {
    for (const water of waterPoints) {
      if (el.roomId && water.roomId && el.roomId !== water.roomId) continue;
      const distCm = roundCm(distanceBetween({ x: el.x, y: el.y }, { x: water.x, y: water.y }));
      if (distCm < 30) {
        alerts.push({
          id: `water-prox-${el.id}-${water.id}`,
          severity: 'warning',
          normativeRef: 'REBT / CTE DB-HS 4',
          elementId: el.id,
          roomId: el.roomId,
          title: `Proximidad agua (< 30 cm): ${getElementDisplayLabel(el)}`,
          description: `A solo ${distCm.toFixed(1)} cm horizontales de ${getElementDisplayLabel(water)}. Se recomienda separar al menos 30 cm.`,
          suggestedFix: 'Separa el punto eléctrico al menos 30 cm de la toma de agua.',
        });
        break;
      }
    }
  }

  // 3. Interferencia / solapamiento sobre huecos de puertas o ventanas
  for (const el of mepElements) {
    if (el.mount !== 'wall' || !el.roomId || el.wallIndex === undefined || el.distanceFromCornerCm === undefined) {
      continue;
    }
    const wallOpenings = openings.filter(
      (op) =>
        op.roomId === el.roomId &&
        op.wallIndex === el.wallIndex &&
        op.distanceFromCornerCm !== undefined &&
        (op.kind === 'door' || op.kind === 'passage' || op.kind === 'window')
    );

    for (const op of wallOpenings) {
      const horizDelta = Math.abs(el.distanceFromCornerCm - (op.distanceFromCornerCm ?? 0));
      const halfSpan = op.widthCm / 2 + 5;
      if (horizDelta >= halfSpan) continue;

      const opBottom = op.kind === 'window' ? (op.sillHeightCm ?? 95) : 0;
      const opTop = opBottom + op.heightCm;
      if (el.heightFromFloorCm >= opBottom && el.heightFromFloorCm <= opTop) {
        const openingName =
          op.kind === 'door'
            ? 'puerta'
            : op.kind === 'passage'
              ? 'hueco abierto'
              : 'ventana';
        alerts.push({
          id: `opening-overlap-${el.id}-${op.id}`,
          severity: 'warning',
          normativeRef: 'Interferencia constructiva',
          elementId: el.id,
          roomId: el.roomId,
          title: `${getElementDisplayLabel(el)} solapa con ${openingName}`,
          description: `Coincide en la pared ${el.wallIndex + 1} con un hueco de ${op.widthCm} cm (altura ${opBottom}-${opTop} cm).`,
          suggestedFix: 'Ajusta "Desde esquina (cm)" en el Inspector para desplazarlo al paño ciego.',
        });
        break;
      }
    }
  }

  // 4. Advertencias de origen faltante en la planta
  const hasCgmp = electricalElements.some((el) => el.type === 'cgmp');
  if (electricalElements.length > 0 && !hasCgmp) {
    alerts.push({
      id: `missing-cgmp-${floor.id}`,
      severity: 'warning',
      normativeRef: 'REBT ITC-BT-17',
      title: 'Falta Cuadro General (CGMP) en la planta',
      description: `Hay ${electricalElements.length} punto(s) eléctrico(s) sin CGMP. El trazado usa un nodo de acometida provisional en la entrada.`,
      suggestedFix: 'Coloca un Cuadro General (CGMP) en la entrada para calcular las longitudes reales de circuito.',
    });
  }

  const hasWaterSupplySource = mepElements.some(
    (el) => el.type === 'boiler_heater' || el.type === 'manifold'
  );
  if (waterPoints.length > 0 && !hasWaterSupplySource) {
    alerts.push({
      id: `missing-water-origin-${floor.id}`,
      severity: 'warning',
      normativeRef: 'CTE DB-HS 4',
      title: 'Falta Caldera/Termo o Colector en la planta',
      description: `Hay ${waterPoints.length} toma(s) de agua sin equipo de producción ACS ni colector. Se usa acometida provisional.`,
      suggestedFix: 'Añade una Caldera/Termo o Colector para fijar el origen real de las tuberías.',
    });
  }

  const hasSplit = mepElements.some((el) => el.type === 'split_indoor');
  const hasOutdoor = mepElements.some((el) => el.type === 'outdoor_unit');
  if (hasSplit && !hasOutdoor) {
    alerts.push({
      id: `missing-outdoor-${floor.id}`,
      severity: 'warning',
      normativeRef: 'RITE',
      title: 'Falta Unidad Exterior de Climatización',
      description: 'Hay Split(s) interior(es) sin Unidad Exterior asociada. Las líneas frigoríficas usan un punto provisional.',
      suggestedFix: 'Coloca la Unidad Exterior en fachada/patio para medir la línea frigorífica real.',
    });
  }

  const hasRadiator = mepElements.some((el) => el.type === 'radiator');
  const hasBoiler = mepElements.some((el) => el.type === 'boiler_heater');
  if (hasRadiator && !hasBoiler) {
    alerts.push({
      id: `missing-boiler-rad-${floor.id}`,
      severity: 'warning',
      normativeRef: 'RITE',
      title: 'Radiadores sin Caldera / Aerotermia',
      description: 'Se han colocado radiadores sin equipo térmico generador. Se usa acometida provisional.',
      suggestedFix: 'Añade Caldera / Termo / Aerotermia en la planta.',
    });
  }

  // 5. Estancias con mecanismos eléctricos sin Caja de Registro
  for (const room of rooms) {
    const roomElec = electricalElements.filter(
      (el) => el.roomId === room.id && el.type !== 'cgmp' && el.type !== 'junction_box'
    );
    const hasBox = electricalElements.some(
      (el) => el.roomId === room.id && el.type === 'junction_box'
    );
    if (roomElec.length > 0 && !hasBox) {
      alerts.push({
        id: `missing-jbox-${room.id}`,
        severity: 'warning',
        normativeRef: 'REBT ITC-BT-21',
        roomId: room.id,
        title: `${room.name}: sin Caja de Registro`,
        description: `La estancia tiene ${roomElec.length} mecanismo(s)/luminaria(s) sin caja de registro; el trazado deriva desde un nodo virtual de entrada.`,
        suggestedFix: 'Coloca una Caja de Registro sobre una pared a 230 cm para derivación normativa.',
      });
    }
  }

  // 6. Evacuación CTE DB-HS 5 sin bajante general colocada
  const hasDrains = mepElements.some((el) => isDrainElementType(el.type));
  const hasDownspout =
    openings.some((op) => op.kind === 'downspout') ||
    mepElements.some((el) => isDownspoutMepElement(el));
  if (hasDrains && !hasDownspout) {
    alerts.push({
      id: `missing-downspout-${floor.id}`,
      severity: 'warning',
      normativeRef: 'CTE DB-HS 5',
      title: 'Sin bajante general definida (evacuación provisional en núcleo húmedo)',
      description:
        'Se ha calculado una bajante provisional en el núcleo húmedo (inodoro / tabique baño-cocina). Coloca una Bajante (Ø110) para fijar el recorrido real.',
      suggestedFix:
        'Añade "Bajante / Salida Desagüe Principal (Ø110)" desde la pestaña Font. (o Bajante desde Huecos).',
    });
  }

  return { wetZones, alerts };
}
