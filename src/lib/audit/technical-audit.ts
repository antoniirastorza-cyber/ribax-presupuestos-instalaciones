import type {
  AuditCategory,
  AuditSeverity,
  Estimate,
  LineItem,
} from '../../types/domain';
import { formatCurrency, roundMoney, toDecimal } from '../math/money';
import {
  calculatePricingLadder,
  extractEstimateCostBreakdown,
} from '../math/pricing-ladder';
import { checkAeatReducedVatEligibility } from '../math/aeat-iva';
import { validateSpanishTaxId } from '../validation/spanish-tax-id';
import { calculateRebtCableSection } from '../../data/normativa/rebt-calc';
import { calculateCtePlumbingFlow } from '../../data/normativa/cte-hs4-calc';
import { validateFloorplanNormative } from '../../features/floorplan-sandbox/lib/normative-rules';

export interface TechnicalAuditFinding {
  id: string;
  category: AuditCategory;
  severity: AuditSeverity;
  normativeRef: string;
  title: string;
  description: string;
  targetStep: 1 | 2 | 3;
  affectedChapterOrRoom?: string;
  acknowledged: boolean;
  source?: 'budget' | 'floorplan';
  floorplanFloorName?: string;
  suggestedFix?: string;
}

export interface TechnicalAuditReport {
  criticalCount: number;
  warningCount: number;
  acknowledgedCount: number;
  okCount: number;
  isReadyForPdf: boolean;
  findings: TechnicalAuditFinding[];
  checkedAt: string;
}

function getItemSearchText(item: LineItem): string {
  const componentText = item.components
    .map((c) => `${c.resourceId} ${c.resourceName}`)
    .join(' ');
  return `${item.name} ${item.description} ${item.normativeReference || ''} ${componentText}`.toLowerCase();
}

function getRoomLabel(item: LineItem): string {
  const path = (item.locationPath || '').trim();
  const zone = (item.zone || '').trim();
  if (path) return path;
  if (zone) return zone;
  return 'General';
}

function normalizeKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'general';
}

function isWetZoneName(zoneOrPath: string): boolean {
  return /ba[ñn]o|aseo|zona\s*h[uú]meda|cuarto\s*h[uú]medo|ducha|lavadero/i.test(
    zoneOrPath
  );
}

function isAfAcsWaterPoint(item: LineItem): boolean {
  const hasAfAcsResource = item.components.some(
    (c) => c.resourceId === 'res-font-pt'
  );
  if (hasAfAcsResource) return true;
  const text = `${item.name} ${item.description}`.toLowerCase();
  if (/solo\s*(agua\s*)?fr[ií]a|solo\s*af\b/i.test(text)) return false;
  return /agua\s*fr[ií]a\s*y\s*caliente|af\s*\+\s*acs|af\/acs|caliente\s*sanitaria/i.test(
    text
  );
}

function isColdOnlyWaterPoint(item: LineItem): boolean {
  const hasColdOnlyResource = item.components.some(
    (c) => c.resourceId === 'res-font-pt-af'
  );
  if (hasColdOnlyResource) return true;
  const text = `${item.name} ${item.description}`.toLowerCase();
  if (/solo\s*(agua\s*)?fr[ií]a|solo\s*af\b/i.test(text)) return true;
  return (
    /toma.*agua.*fr[ií]a/i.test(text) && !/caliente|acs/i.test(text)
  );
}

/**
 * Pure, deterministic technical and fiscal audit of an Estimate across:
 * - REBT (Electricity)
 * - CTE DB-HS 4 / HS 5 (Plumbing & Drainage)
 * - RITE (HVAC)
 * - Administrative, REA profitability and AEAT fiscal coherence
 */
export function runTechnicalAudit(estimate: Estimate): TechnicalAuditReport {
  const acknowledgedSet = new Set(
    estimate.technicalAudit?.acknowledgedFindingIds ?? []
  );
  const findings: TechnicalAuditFinding[] = [];

  const pushFinding = (
    draft: Omit<TechnicalAuditFinding, 'acknowledged'>
  ) => {
    const acknowledged =
      draft.severity === 'warning' && acknowledgedSet.has(draft.id);
    findings.push({
      ...draft,
      acknowledged,
    });
  };

  // Flatten items with chapter context
  const allItemsWithChapter = estimate.chapters.flatMap((chap) =>
    chap.items.map((item) => ({ item, chap }))
  );
  const allItems = allItemsWithChapter.map((entry) => entry.item);

  // ── 1. ELECTRICIDAD (REBT) ────────────────────────────────────────────────
  const hasElectricalChapter = estimate.chapters.some(
    (c) => c.discipline === 'electricidad'
  );
  const electricalEntries = allItemsWithChapter.filter(
    ({ item, chap }) =>
      item.discipline === 'electricidad' || chap.discipline === 'electricidad'
  );

  if (hasElectricalChapter || electricalEntries.length > 0) {
    const electricalItems = electricalEntries.map((e) => e.item);

    // 1.1 Zonas húmedas (Baño / Aseo) con mecanismos/enchufes sin protección IP44 (ITC-BT-27)
    const wetZonesWithUnprotected = new Map<string, string[]>();
    let wetZoneProtectedCount = 0;

    for (const item of electricalItems) {
      const roomText = `${item.zone || ''} ${item.locationPath || ''}`;
      if (!isWetZoneName(roomText)) continue;

      const text = getItemSearchText(item);
      const isMechanismOrSocket =
        /enchufe|toma.*corriente|base|mecanismo|interruptor|pulsador|conmutador/i.test(
          text
        );
      if (!isMechanismOrSocket) continue;

      const hasIpProtection = /ip\s*44|ip\s*54|ip\s*55|ip\s*65|estanc|itc-bt-27/i.test(
        text
      );

      if (hasIpProtection) {
        wetZoneProtectedCount += 1;
      } else {
        const label = getRoomLabel(item);
        const list = wetZonesWithUnprotected.get(label) ?? [];
        list.push(item.name);
        wetZonesWithUnprotected.set(label, list);
      }
    }

    if (wetZonesWithUnprotected.size > 0) {
      for (const [roomLabel, itemNames] of wetZonesWithUnprotected.entries()) {
        pushFinding({
          id: `rebt-wet-zone-ip44::${normalizeKey(roomLabel)}`,
          category: 'rebt',
          severity: 'warning',
          normativeRef: 'REBT ITC-BT-27',
          title: `Mecanismos o enchufes sin indicación IP44 en zona húmeda (${roomLabel})`,
          description: `Se han detectado partidas eléctricas (${itemNames.slice(0, 2).join(', ')}) en "${roomLabel}" sin referencia explícita a grado de protección estanco IP44 o superior. Verifica volúmenes de protección de baño/aseo o marca como justificado si quedan fuera de los volúmenes 0, 1 y 2.`,
          targetStep: 2,
          affectedChapterOrRoom: roomLabel,
        });
      }
    } else if (wetZoneProtectedCount > 0) {
      pushFinding({
        id: 'rebt-wet-zone-ip44-ok',
        category: 'rebt',
        severity: 'ok',
        normativeRef: 'REBT ITC-BT-27',
        title: 'Protección IP44 verificada en locales húmedos',
        description: `Todos los mecanismos y tomas de corriente ubicados en cuartos húmedos (${wetZoneProtectedCount} ${wetZoneProtectedCount === 1 ? 'partida' : 'partidas'}) especifican protección IP44 o superior.`,
        targetStep: 2,
      });
    }

    // 1.2 Cuadro General de Mando y Protección (CGMP - ITC-BT-17)
    const hasCgmp = electricalItems.some((it) =>
      /cuadro|cgmp|iga\b|diferencial|magnetot[eé]rmic|pia\b|sobretensiones|itc-bt-17/i.test(
        `${getItemSearchText(it)} ${it.zone || ''}`
      )
    );

    if (!hasCgmp && electricalItems.length > 0) {
      pushFinding({
        id: 'rebt-missing-cgmp',
        category: 'rebt',
        severity: 'warning',
        normativeRef: 'REBT ITC-BT-17',
        title: 'Sin Cuadro General (CGMP) o protecciones presupuestadas',
        description:
          'Existen partidas eléctricas pero no se detecta cuadro de protección, IGA, diferenciales ni magnetotérmicos. Confirma si se reutiliza el cuadro existente en obra o añade el kit de CGMP en el Paso 2.',
        targetStep: 2,
        affectedChapterOrRoom: 'Electricidad',
      });
    } else if (hasCgmp) {
      pushFinding({
        id: 'rebt-cgmp-ok',
        category: 'rebt',
        severity: 'ok',
        normativeRef: 'REBT ITC-BT-17',
        title: 'Cuadro General y protecciones incluidos',
        description:
          'El presupuesto contempla elementos de Cuadro General de Mando y Protección (IGA / diferenciales / PIAs).',
        targetStep: 2,
      });
    }

    // 1.3 Cableado 0 m, ausencia de tiradas de línea o sección 1,5 mm² en fuerza (ITC-BT-19 / ITC-BT-25)
    const zeroCableItems = electricalItems.filter((it) => {
      const text = getItemSearchText(it);
      const isCableLine =
        it.unit.toLowerCase() === 'm' ||
        /cable|l[ií]nea|tirada|canalizaci[oó]n|derivaci[oó]n/i.test(text);
      return isCableLine && toDecimal(it.quantity).lessThanOrEqualTo(0);
    });

    if (zeroCableItems.length > 0) {
      pushFinding({
        id: 'rebt-zero-cable-meters',
        category: 'rebt',
        severity: 'critical',
        normativeRef: 'REBT ITC-BT-19',
        title: 'Partidas de cableado eléctrico con 0 metros medidos',
        description: `Hay ${zeroCableItems.length} ${zeroCableItems.length === 1 ? 'línea de cableado' : 'líneas de cableado'} con cantidad ≤ 0 m (${zeroCableItems.map((i) => i.code).join(', ')}). Corrige las mediciones antes de emitir el presupuesto.`,
        targetStep: 2,
        affectedChapterOrRoom: zeroCableItems[0].zone || 'Electricidad',
      });
    }

    const totalCableMeters = electricalItems.reduce((acc, it) => {
      const text = getItemSearchText(it);
      const hasMeterUnit = it.unit.toLowerCase() === 'm';
      const hasCableComp = it.components.some(
        (c) =>
          c.unit.toLowerCase() === 'm' ||
          /cable|conductor|h07z1|manguera/i.test(c.resourceName)
      );
      if (hasMeterUnit || hasCableComp || /tirada|l[ií]nea/i.test(text)) {
        return toDecimal(acc).plus(Math.max(0, it.quantity)).toNumber();
      }
      return acc;
    }, 0);

    const hasSocketOrLightItems = electricalItems.some(
      (it) =>
        toDecimal(it.quantity).greaterThan(0) &&
        /enchufe|toma|punto de luz|iluminaci[oó]n|interruptor/i.test(
          getItemSearchText(it)
        )
    );

    if (hasSocketOrLightItems && totalCableMeters <= 0) {
      pushFinding({
        id: 'rebt-no-wiring-lines',
        category: 'rebt',
        severity: 'warning',
        normativeRef: 'REBT ITC-BT-19 / ITC-BT-25',
        title: 'Puntos eléctricos sin metros de cableado/canalización asociados',
        description:
          'Se han presupuestado mecanismos o puntos de luz pero no constan metros lineales de cableado H07Z1-K ni canalización. Verifica si el cableado está incluido en el descompuesto o añade tiradas de línea.',
        targetStep: 2,
        affectedChapterOrRoom: 'Electricidad',
      });
    }

    // Comprobación orientativa de sección mínima 1,5 mm² en circuitos de fuerza/tomas (reutilizando rebt-calc)
    const undersizedSocketItems = electricalItems.filter((it) => {
      const text = getItemSearchText(it);
      const isPowerCircuit = /enchufe|toma.*corriente|c2\b|c4\b|horno|lavadora/i.test(
        text
      );
      const mentions15 = /\b1[,.]5\s*mm/i.test(text);
      return isPowerCircuit && mentions15;
    });

    if (undersizedSocketItems.length > 0) {
      const rebtRef = calculateRebtCableSection({
        systemType: 'monofasica',
        powerWatts: 3680, // 16A * 230V
        lengthMeters: 20,
      });
      pushFinding({
        id: 'rebt-undersized-section',
        category: 'rebt',
        severity: 'warning',
        normativeRef: 'REBT ITC-BT-19 / ITC-BT-25',
        title: `Posible sección insuficiente (1,5 mm²) en circuito de tomas`,
        description: `Se detecta referencia a 1,5 mm² en ${undersizedSocketItems.map((i) => i.name).join(', ')}. Para circuitos de fuerza 16A (3.680 W, 20 m), el cálculo REBT exige mínimo ${rebtRef.recommendedSection} mm² (caída ${rebtRef.voltageDropPercent}%).`,
        targetStep: 2,
        affectedChapterOrRoom: undersizedSocketItems[0].zone || 'Electricidad',
      });
    } else if (
      electricalItems.length > 0 &&
      zeroCableItems.length === 0 &&
      totalCableMeters > 0
    ) {
      pushFinding({
        id: 'rebt-wiring-ok',
        category: 'rebt',
        severity: 'ok',
        normativeRef: 'REBT ITC-BT-19 / ITC-BT-25',
        title: 'Mediciones de cableado eléctrico coherentes',
        description:
          'Las partidas de distribución eléctrica cuentan con longitudes medidas (> 0 m) y sin alertas de sección infradimensionada.',
        targetStep: 2,
      });
    }
  }

  // ── 2. FONTANERÍA Y EVACUACIÓN (CTE DB-HS 4 / HS 5) ───────────────────────
  const hasPlumbingChapter = estimate.chapters.some(
    (c) => c.discipline === 'fontaneria'
  );
  const plumbingEntries = allItemsWithChapter.filter(
    ({ item, chap }) =>
      item.discipline === 'fontaneria' || chap.discipline === 'fontaneria'
  );

  if (hasPlumbingChapter || plumbingEntries.length > 0) {
    const plumbingItems = plumbingEntries.map((e) => e.item);

    // Agrupar por estancia / ubicación
    const roomMap = new Map<
      string,
      {
        label: string;
        afAcsCount: number;
        coldOnlyCount: number;
        drainCount: number;
        stopValveCount: number;
      }
    >();

    let totalAfAcsPoints = 0;
    let totalColdOnlyPoints = 0;
    let elbowMismatchFound = false;

    for (const item of plumbingItems) {
      const label = getRoomLabel(item);
      const key = normalizeKey(label);
      if (!roomMap.has(key)) {
        roomMap.set(key, {
          label,
          afAcsCount: 0,
          coldOnlyCount: 0,
          drainCount: 0,
          stopValveCount: 0,
        });
      }
      const bucket = roomMap.get(key)!;
      const qty = Math.max(0, item.quantity);
      const text = getItemSearchText(item);

      const isAfAcs = isAfAcsWaterPoint(item);
      const isColdOnly = !isAfAcs && isColdOnlyWaterPoint(item);

      if (isAfAcs && qty > 0) {
        bucket.afAcsCount += qty;
        totalAfAcsPoints += qty;

        const elbowComp = item.components.find(
          (c) =>
            c.resourceId === 'res-font-pt' ||
            /codo.*placa/i.test(c.resourceName)
        );
        if (elbowComp && elbowComp.yieldQuantity !== 2) {
          elbowMismatchFound = true;
          pushFinding({
            id: `cte-elbows-af-acs::${item.id}`,
            category: 'cte',
            severity: 'warning',
            normativeRef: 'CTE DB-HS 4',
            title: `Codos terminales en toma AF+ACS distintos de 2 (${item.code})`,
            description: `La partida "${item.name}" en ${label} indica ${elbowComp.yieldQuantity} codos por toma cuando una toma AF+ACS estándar requiere 2 codos terminales con placa (1 fría + 1 caliente).`,
            targetStep: 2,
            affectedChapterOrRoom: label,
          });
        }
      } else if (isColdOnly && qty > 0) {
        bucket.coldOnlyCount += qty;
        totalColdOnlyPoints += qty;

        const elbowComp = item.components.find(
          (c) =>
            c.resourceId === 'res-font-pt-af' ||
            /codo.*placa/i.test(c.resourceName)
        );
        if (elbowComp && elbowComp.yieldQuantity !== 1) {
          elbowMismatchFound = true;
          pushFinding({
            id: `cte-elbows-solo-af::${item.id}`,
            category: 'cte',
            severity: 'warning',
            normativeRef: 'CTE DB-HS 4',
            title: `Codos terminales en toma Solo AF distintos de 1 (${item.code})`,
            description: `La partida "${item.name}" en ${label} indica ${elbowComp.yieldQuantity} codos por toma cuando una toma de solo agua fría requiere 1 codo terminal con placa.`,
            targetStep: 2,
            affectedChapterOrRoom: label,
          });
        }
      }

      if (/desag[uü]e|evacuaci[oó]n|pvc|bote\s*sif[oó]nic|res-drain/i.test(text)) {
        bucket.drainCount += qty;
      }

      if (/llave.*corte|v[aá]lvula.*corte|res-valve/i.test(text)) {
        bucket.stopValveCount += qty;
      }
    }

    // Verificar desagües y llaves de corte en cada estancia con tomas de agua
    for (const [key, bucket] of roomMap.entries()) {
      const totalRoomWaterPoints = bucket.afAcsCount + bucket.coldOnlyCount;
      if (totalRoomWaterPoints <= 0) continue;

      if (bucket.drainCount <= 0) {
        pushFinding({
          id: `cte-missing-drain::${key}`,
          category: 'cte',
          severity: 'warning',
          normativeRef: 'CTE DB-HS 5',
          title: `Tomas de agua sin puntos de desagüe PVC en ${bucket.label}`,
          description: `En "${bucket.label}" hay ${totalRoomWaterPoints} toma(s) de agua pero no se han presupuestado puntos de desagüe en PVC. Confirma si se aprovecha la evacuación existente o añade los desagües en el Paso 2.`,
          targetStep: 2,
          affectedChapterOrRoom: bucket.label,
        });
      }

      if (bucket.stopValveCount <= 0) {
        pushFinding({
          id: `cte-missing-stop-valves::${key}`,
          category: 'cte',
          severity: 'warning',
          normativeRef: 'CTE DB-HS 4',
          title: `Cuarto húmedo sin llaves de corte de estancia (${bucket.label})`,
          description: `El CTE DB-HS 4 exige llaves de corte independientes para aislar cada local húmedo con aparatos ("${bucket.label}"). Añade llaves de corte en el Paso 2 o justifica si ya existen.`,
          targetStep: 2,
          affectedChapterOrRoom: bucket.label,
        });
      }
    }

    // Productor de ACS si hay tomas AF+ACS
    if (totalAfAcsPoints > 0) {
      const hasAcsProducer = allItems.some((it) =>
        /termo\b|caldera|aerotermia|calentador|acumulador|res-termo|res-caldera|res-aerotermia/i.test(
          getItemSearchText(it)
        )
      );

      if (!hasAcsProducer) {
        pushFinding({
          id: 'cte-missing-acs-producer',
          category: 'cte',
          severity: 'warning',
          normativeRef: 'CTE DB-HS 4 / DB-HE 4',
          title: 'Tomas AF+ACS sin equipo productor de ACS presupuestado',
          description: `Existen ${totalAfAcsPoints} toma(s) con agua caliente sanitaria (AF+ACS) pero no hay termo eléctrico, caldera ni equipo de aerotermia en el presupuesto. Confirma si el cliente ya dispone de productor de ACS en obra.`,
          targetStep: 2,
          affectedChapterOrRoom: 'Fontanería',
        });
      } else {
        pushFinding({
          id: 'cte-acs-producer-ok',
          category: 'cte',
          severity: 'ok',
          normativeRef: 'CTE DB-HS 4 / DB-HE 4',
          title: 'Productor de ACS incluido en el presupuesto',
          description:
            'Las tomas AF+ACS cuentan con equipo productor de agua caliente sanitaria presupuestado.',
          targetStep: 2,
        });
      }
    }

    // Cálculo orientativo de caudal CTE DB-HS 4 si hay tomas y codos coherentes
    const totalWaterPoints = totalAfAcsPoints + totalColdOnlyPoints;
    if (totalWaterPoints > 0 && !elbowMismatchFound) {
      const flowCheck = calculateCtePlumbingFlow({
        apparatus: [
          { type: 'lavabo', count: Math.max(1, Math.round(totalWaterPoints * 0.5)) },
          { type: 'ducha', count: Math.max(0, Math.floor(totalWaterPoints * 0.5)) },
        ],
        pipeMaterial: 'multicapa',
      });
      pushFinding({
        id: 'cte-plumbing-flow-ok',
        category: 'cte',
        severity: 'ok',
        normativeRef: 'CTE DB-HS 4',
        title: 'Tomas hidráulicas y codos terminales verificados',
        description: `Verificadas ${totalAfAcsPoints} toma(s) AF+ACS (2 codos/toma) y ${totalColdOnlyPoints} toma(s) Solo AF (1 codo/toma). Caudal simultáneo orientativo: ${flowCheck.designFlowLitersPerSec} l/s (${flowCheck.recommendedCommercialSize}).`,
        targetStep: 2,
      });
    }
  }

  // ── 3. CLIMATIZACIÓN (RITE) ───────────────────────────────────────────────
  const hasHvacChapter = estimate.chapters.some(
    (c) => c.discipline === 'climatizacion'
  );
  const hvacEntries = allItemsWithChapter.filter(
    ({ item, chap }) =>
      item.discipline === 'climatizacion' || chap.discipline === 'climatizacion'
  );

  if (hasHvacChapter || hvacEntries.length > 0) {
    const hvacItems = hvacEntries.map((e) => e.item);

    const hasThermalData = hvacItems.some(
      (it) =>
        Boolean(
          it.roomDimensions?.areaM2 ||
            it.roomDimensions?.estimatedFrigorias ||
            it.roomDimensions?.estimatedKw
        ) ||
        /\bm²|\bm2\b|fg\/h|frigor[ií]as|\bkw\b/i.test(getItemSearchText(it))
    );

    if (hvacItems.length > 0 && !hasThermalData) {
      pushFinding({
        id: 'rite-missing-thermal-load',
        category: 'rite',
        severity: 'warning',
        normativeRef: 'RITE IT 1.1',
        title: 'Climatización sin datos dimensionales o carga térmica orientativa',
        description:
          'Las partidas de climatización no indican superficie (m²), volumen ni potencia térmica (fg/h o kW). Añade las medidas de la estancia en el configurador para justificar el dimensionado RITE.',
        targetStep: 2,
        affectedChapterOrRoom: 'Climatización',
      });
    } else if (hasThermalData) {
      pushFinding({
        id: 'rite-thermal-load-ok',
        category: 'rite',
        severity: 'ok',
        normativeRef: 'RITE IT 1.1',
        title: 'Datos dimensionales / carga térmica registrados en climatización',
        description:
          'El capítulo de climatización incluye superficie o potencia térmica estimada acorde al RITE.',
        targetStep: 2,
      });
    }

    const hasSplitEquipment = hvacItems.some((it) =>
      /split|multisplit|conductos|aerotermia|bomba de calor/i.test(
        getItemSearchText(it)
      )
    );
    const hasRefrigerantLine = hvacItems.some((it) =>
      /l[ií]nea\s*frigor|bitubo|cobre.*frigor|res-copper-refrig|conductos|climaver/i.test(
        getItemSearchText(it)
      )
    );

    if (hasSplitEquipment && !hasRefrigerantLine) {
      pushFinding({
        id: 'rite-missing-refrigerant-line',
        category: 'rite',
        severity: 'warning',
        normativeRef: 'RITE IT 1.2',
        title: 'Equipos de clima sin línea frigorífica o red de conductos',
        description:
          'Se han presupuestado equipos de climatización pero no figuran metros de línea frigorífica bitubo aislada ni red de conductos. Confirma si se reutiliza preinstalación existente.',
        targetStep: 2,
        affectedChapterOrRoom: 'Climatización',
      });
    }

    const hasCondensateDrain = allItems.some((it) =>
      /condensado|drenaje|desag[uü]e.*clima|bomba.*condens/i.test(
        getItemSearchText(it)
      )
    );

    if (hvacItems.length > 0 && !hasCondensateDrain) {
      pushFinding({
        id: 'rite-missing-condensate-drain',
        category: 'rite',
        severity: 'warning',
        normativeRef: 'RITE IT 1.3',
        title: 'Sin partida específica de drenaje de condensados',
        description:
          'No se detecta partida de evacuación o bomba de condensados para las unidades de climatización. Verifica la conexión a desagüe o justifica si existe preinstalación.',
        targetStep: 2,
        affectedChapterOrRoom: 'Climatización',
      });
    }

    if (hasSplitEquipment && hasRefrigerantLine && hasCondensateDrain) {
      pushFinding({
        id: 'rite-lines-drain-ok',
        category: 'rite',
        severity: 'ok',
        normativeRef: 'RITE IT 1.2 / IT 1.3',
        title: 'Líneas frigoríficas y drenaje de condensados contemplados',
        description:
          'Las instalaciones de climatización cuentan con interconexión frigorífica/conductos y drenaje de condensados.',
        targetStep: 2,
      });
    }
  }

  // ── 4. COHERENCIA ADMINISTRATIVA, ECONÓMICA Y FISCAL (REA / AEAT) ─────────
  const clientTaxCheck = validateSpanishTaxId(estimate.client.nifCif);
  const installerTaxCheck = validateSpanishTaxId(estimate.installer.cif);

  const missingStep1: string[] = [];
  if (!estimate.project.title.trim()) missingStep1.push('Título del proyecto');
  if (!estimate.client.name.trim()) missingStep1.push('Nombre del cliente');
  if (!clientTaxCheck.isValid) missingStep1.push('NIF/CIF válido del cliente');
  if (!estimate.installer.companyName.trim())
    missingStep1.push('Razón social de la empresa instaladora');
  if (!installerTaxCheck.isValid)
    missingStep1.push('CIF/NIF válido de la empresa instaladora');

  if (missingStep1.length > 0) {
    pushFinding({
      id: 'fiscal-step1-incomplete',
      category: 'fiscal_coherence',
      severity: 'critical',
      normativeRef: 'RD 1619/2012 (Facturación)',
      title: 'Faltan datos fiscales obligatorios en Obra y Agentes',
      description: `Antes de emitir un presupuesto oficial debes completar/corregir en el Paso 1: ${missingStep1.join(', ')}.`,
      targetStep: 1,
      affectedChapterOrRoom: 'Paso 1: Obra y Agentes',
    });
  } else {
    pushFinding({
      id: 'fiscal-step1-ok',
      category: 'fiscal_coherence',
      severity: 'ok',
      normativeRef: 'RD 1619/2012',
      title: 'Agentes REA e identificadores fiscales verificados',
      description: `Cliente (${clientTaxCheck.type} ${clientTaxCheck.formatted}) y empresa instaladora (${installerTaxCheck.type} ${installerTaxCheck.formatted}) correctamente identificados.`,
      targetStep: 1,
    });
  }

  // Integridad de partidas y costes
  if (estimate.chapters.length === 0 || allItems.length === 0) {
    pushFinding({
      id: 'fiscal-empty-estimate',
      category: 'fiscal_coherence',
      severity: 'critical',
      normativeRef: 'Estándar REA / FIEBDC-3',
      title: 'El presupuesto no contiene capítulos ni partidas medidas',
      description:
        'No es posible emitir documentos oficiales sin al menos un capítulo con partidas valoradas en el Paso 2.',
      targetStep: 2,
      affectedChapterOrRoom: 'Paso 2: Mediciones',
    });
  } else {
    const brokenItems = allItemsWithChapter.filter(
      ({ item }) =>
        toDecimal(item.quantity).lessThanOrEqualTo(0) ||
        toDecimal(item.unitCost).lessThanOrEqualTo(0) ||
        toDecimal(item.totalCost).lessThanOrEqualTo(0) ||
        item.components.length === 0
    );

    if (brokenItems.length > 0) {
      const sampleCodes = brokenItems
        .slice(0, 3)
        .map(({ item }) => `${item.code || item.name} (${formatCurrency(item.totalCost)})`)
        .join(', ');
      pushFinding({
        id: 'fiscal-zero-or-empty-items',
        category: 'fiscal_coherence',
        severity: 'critical',
        normativeRef: 'Estándar REA / FIEBDC-3',
        title: `Detectadas ${brokenItems.length} ${brokenItems.length === 1 ? 'partida' : 'partidas'} a 0,00 € o sin descompuesto`,
        description: `Las siguientes partidas tienen cantidad ≤ 0, importe 0,00 € o carecen de descomposición de costes: ${sampleCodes}. Revísalas en el Paso 2.`,
        targetStep: 2,
        affectedChapterOrRoom: brokenItems[0].chap.name,
      });
    } else {
      pushFinding({
        id: 'fiscal-items-integrity-ok',
        category: 'fiscal_coherence',
        severity: 'ok',
        normativeRef: 'Estándar REA / FIEBDC-3',
        title: 'Todas las partidas tienen descompuesto y coste positivo',
        description: `Se han validado ${allItems.length} partidas distribuidas en ${estimate.chapters.length} capítulo(s) sin líneas a 0,00 €.`,
        targetStep: 2,
      });
    }
  }

  // Cálculo financiero vivo en Decimal para validar margen neto y AEAT 40%
  const breakdown = extractEstimateCostBreakdown(estimate.chapters);
  const liveFinancials = calculatePricingLadder({
    directCostTotal: breakdown.directCostTotal,
    materialCostTotal: breakdown.materialCostTotal,
    laborCostTotal: breakdown.laborCostTotal,
    laborHoursTotal: breakdown.laborHoursTotal,
    machineryCostTotal: breakdown.machineryCostTotal,
    indirectCostPercentage: estimate.financials.indirectCostPercentage,
    overheadPercentage: estimate.financials.overheadPercentage,
    industrialProfitPercentage: estimate.financials.industrialProfitPercentage,
    commercialDiscountPercentage:
      estimate.financials.commercialDiscountPercentage ?? 0,
    vatType: estimate.financials.vatType,
    clientSuppliedMaterials: estimate.financials.clientSuppliedMaterials,
    aeatIsNaturalPersonOrCommunity:
      estimate.financials.aeatIsNaturalPersonOrCommunity ?? true,
    aeatDwellingOverTwoYears:
      estimate.financials.aeatDwellingOverTwoYears ?? true,
  });

  if (toDecimal(liveFinancials.netProfitAmount ?? 0).lessThan(0)) {
    pushFinding({
      id: 'fiscal-negative-net-margin',
      category: 'fiscal_coherence',
      severity: 'critical',
      normativeRef: 'Control Rentabilidad REA',
      title: 'Margen neto real negativo tras costes de estructura y descuento',
      description: `El beneficio neto estimado es de ${formatCurrency(liveFinancials.netProfitAmount ?? 0)} debido al descuento comercial aplicado (${liveFinancials.commercialDiscountPercentage ?? 0}%). Ajusta los márgenes o el descuento en el Paso 3.`,
      targetStep: 3,
      affectedChapterOrRoom: 'Paso 3: Márgenes',
    });
  } else if (liveFinancials.directCost > 0) {
    pushFinding({
      id: 'fiscal-positive-margin-ok',
      category: 'fiscal_coherence',
      severity: 'ok',
      normativeRef: 'Control Rentabilidad REA',
      title: 'Rentabilidad neta positiva verificada',
      description: `Beneficio neto real tras CI y GG: ${formatCurrency(liveFinancials.netProfitAmount ?? 0)} (${liveFinancials.netProfitOnSalePercentage ?? 0}% sobre venta).`,
      targetStep: 3,
    });
  }

  // Coherencia AEAT (IVA 10% vs 21% vs ISP 0%)
  const aeatCheck = checkAeatReducedVatEligibility({
    netTaxBase: liveFinancials.netTaxBase,
    materialCost: breakdown.materialCostTotal,
    clientSuppliedMaterials: liveFinancials.clientSuppliedMaterials,
    isNaturalPersonOrCommunity:
      estimate.financials.aeatIsNaturalPersonOrCommunity ?? true,
    isDwellingOverTwoYears:
      estimate.financials.aeatDwellingOverTwoYears ?? true,
  });

  const isClientCompanyCif =
    clientTaxCheck.isValid &&
    clientTaxCheck.type === 'CIF' &&
    !estimate.client.nifCif.trim().toUpperCase().startsWith('H');
  const isCommercialProperty =
    estimate.project.buildingStructure?.propertyType === 'commercial_industrial';

  if (liveFinancials.vatType === 'reducido_10') {
    const extraBlocks: string[] = [];
    if (isClientCompanyCif) {
      extraBlocks.push(
        `El cliente tiene CIF societario (${clientTaxCheck.formatted}) y no parece particular/comunidad.`
      );
    }
    if (isCommercialProperty) {
      extraBlocks.push(
        'El inmueble está configurado como Local / Nave (no vivienda).'
      );
    }

    if (!aeatCheck.isValid || extraBlocks.length > 0) {
      const reasons = [...aeatCheck.missingRequirements, ...extraBlocks];
      const excessNote =
        !aeatCheck.isMaterialLimitValid && aeatCheck.excessAmount > 0
          ? ` Exceso de materiales sobre el 40%: +${formatCurrency(aeatCheck.excessAmount)} (${roundMoney(aeatCheck.materialRatioPercentage)}% sobre Base Imponible).`
          : '';
      pushFinding({
        id: 'fiscal-aeat-10-invalid',
        category: 'fiscal_coherence',
        severity: 'critical',
        normativeRef: 'Ley 37/1992 Art. 91.Uno.2.10º (AEAT)',
        title: 'IVA Reducido 10% aplicado incumpliendo requisitos legales AEAT',
        description: `Se ha seleccionado IVA del 10%, pero se incumplen requisitos obligatorios: ${reasons.join(' ')}${excessNote} Cambia a IVA 21% (o 0% ISP si procede) en el Paso 3.`,
        targetStep: 3,
        affectedChapterOrRoom: 'Paso 3: Fiscalidad AEAT',
      });
    } else {
      pushFinding({
        id: 'fiscal-aeat-10-ok',
        category: 'fiscal_coherence',
        severity: 'ok',
        normativeRef: 'Ley 37/1992 Art. 91.Uno.2.10º (AEAT)',
        title: 'Aplicación de IVA Reducido 10% conforme a la regla AEAT del 40%',
        description: `Peso de materiales: ${aeatCheck.materialRatioPercentage}% (límite ≤ 40%). Requisitos de destinatario y vivienda > 2 años verificados.`,
        targetStep: 3,
      });
    }
  } else if (liveFinancials.vatType === 'isp_0') {
    pushFinding({
      id: 'fiscal-isp-clause-reminder',
      category: 'fiscal_coherence',
      severity: 'warning',
      normativeRef: 'Ley 37/1992 Art. 84.Uno.2º.f (ISP)',
      title: 'Recordatorio legal: Inversión del Sujeto Pasivo (IVA 0%)',
      description:
        'Asegúrate de que el destinatario es empresario/promotor en ejecución de obra o rehabilitación y de incluir en el presupuesto/factura la mención obligatoria del Art. 84.Uno.2º.f LIVA junto a su declaración escrita.',
      targetStep: 3,
      affectedChapterOrRoom: 'Paso 3: Fiscalidad AEAT',
    });
  } else {
    pushFinding({
      id: 'fiscal-vat-21-ok',
      category: 'fiscal_coherence',
      severity: 'ok',
      normativeRef: 'Ley 37/1992 Art. 90 (IVA General)',
      title: 'Régimen fiscal IVA General 21% sin incidencias',
      description: `IVA aplicado al 21% sobre una Base Imponible de ${formatCurrency(liveFinancials.netTaxBase)}.`,
      targetStep: 3,
    });
  }

  // ── 5. AUDITORÍA ESPACIAL DEL PLANO 2D/3D (REBT ITC-BT-27 · CTE DB-HS 5) ─
  const fp = estimate.floorplanProject;
  if (fp && (fp.rooms.length > 0 || fp.mepElements.length > 0)) {
    let spatialAlertCount = 0;

    for (const floor of fp.floors) {
      const fRooms = fp.rooms.filter((r) => r.floorId === floor.id);
      const fOpenings = fp.openings.filter((o) => o.floorId === floor.id);
      const fMep = fp.mepElements.filter((m) => m.floorId === floor.id);
      if (fRooms.length === 0 && fMep.length === 0) continue;

      const spatialReport = validateFloorplanNormative(
        floor,
        fRooms,
        fOpenings,
        fMep
      );

      for (const alert of spatialReport.alerts) {
        spatialAlertCount += 1;
        const refText = `${alert.normativeRef} ${alert.title}`.toLowerCase();
        const category: AuditCategory = /cte|hs\s*[45]|agua|desag[uü]e|bajante|sif[oó]n/.test(
          refText
        )
          ? 'cte'
          : /rite|clima|radiador|split/.test(refText)
          ? 'rite'
          : 'rebt';

        pushFinding({
          id: `fp-${floor.id}-${alert.id}`,
          category,
          severity: alert.severity,
          normativeRef: alert.normativeRef,
          title: `[Plano · ${floor.name}] ${alert.title}`,
          description: alert.description,
          targetStep: 2,
          affectedChapterOrRoom: `Plano 2D/3D · ${floor.name}`,
          source: 'floorplan',
          floorplanFloorName: floor.name,
          suggestedFix: alert.suggestedFix,
        });
      }
    }

    if (spatialAlertCount === 0 && fp.mepElements.length > 0) {
      pushFinding({
        id: 'fp-spatial-audit-ok',
        category: 'rebt',
        severity: 'ok',
        normativeRef: 'REBT ITC-BT-27 · CTE DB-HS 5',
        title: 'Auditoría espacial del Plano 2D/3D sin incidencias normativas',
        description: `Verificadas ${fp.rooms.length} estancias y ${fp.mepElements.length} elementos MEP en el plano sin incumplimientos de volúmenes húmedos ni distancias.`,
        targetStep: 2,
        affectedChapterOrRoom: 'Plano 2D/3D',
        source: 'floorplan',
      });
    }
  }

  // Ordenar: críticos -> advertencias activas -> advertencias justificadas -> ok
  const severityRank = (f: TechnicalAuditFinding): number => {
    if (f.severity === 'critical') return 0;
    if (f.severity === 'warning' && !f.acknowledged) return 1;
    if (f.severity === 'warning' && f.acknowledged) return 2;
    return 3;
  };

  findings.sort((a, b) => severityRank(a) - severityRank(b));

  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const warningCount = findings.filter(
    (f) => f.severity === 'warning' && !f.acknowledged
  ).length;
  const acknowledgedCount = findings.filter(
    (f) => f.severity === 'warning' && f.acknowledged
  ).length;
  const okCount = findings.filter((f) => f.severity === 'ok').length;

  return {
    criticalCount,
    warningCount,
    acknowledgedCount,
    okCount,
    isReadyForPdf: criticalCount === 0,
    findings,
    checkedAt: new Date().toISOString(),
  };
}
