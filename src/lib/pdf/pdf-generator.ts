import { jsPDF } from 'jspdf';
import autoTable, { type RowInput, type UserOptions } from 'jspdf-autotable';
import type { Estimate } from '../../types/domain';
import { formatCurrency } from '../math/money';
import type { TechnicalAuditReport } from '../audit/technical-audit';
import type { AdminSettings } from '../../services/storage/admin-settings';
import {
  calculateContainedSize,
  detectJsPdfImageFormat,
} from '../media/logo-processor';
import {
  buildClientPdfData,
  buildInternalStudyPdfData,
  buildWorkOrderPdfData,
  formatDateEs,
  formatNumberEs,
  getDisciplineLabel,
  getStatusLabel,
  sanitizePdfText,
  type ClientPdfOptions,
  type FloorplanPdfSnapshotItem,
  type InternalStudyPdfOptions,
  type PdfHeaderMeta,
  type WorkOrderPdfOptions,
  type WorkOrderVectorFloorPlan,
  type WorkOrderVectorWallElevation,
} from './pdf-data-builder';
import type {
  MepTrade,
  RouteLineKind,
} from '../../features/floorplan-sandbox/types/floorplan';

export type PdfDocumentKind = 'client' | 'internal' | 'work_order';

export interface GeneratedPdfResult {
  kind: PdfDocumentKind;
  filename: string;
  doc: jsPDF;
  arrayBuffer: ArrayBuffer;
  blob: Blob;
  pageCount: number;
}

const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const MARGIN_X = 14;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const MARGIN_TOP = 18;
const MARGIN_BOTTOM = 20;
const MAX_Y = PAGE_HEIGHT - MARGIN_BOTTOM;

type RgbTuple = [number, number, number];

const COLORS = {
  navy: [15, 23, 42] as RgbTuple,
  slate: [51, 65, 85] as RgbTuple,
  muted: [100, 116, 139] as RgbTuple,
  lightBg: [241, 245, 249] as RgbTuple,
  altRow: [248, 250, 252] as RgbTuple,
  border: [203, 213, 225] as RgbTuple,
  primary: [37, 99, 235] as RgbTuple,
  primarySoft: [239, 246, 255] as RgbTuple,
  emerald: [5, 150, 105] as RgbTuple,
  emeraldSoft: [236, 253, 245] as RgbTuple,
  amber: [180, 83, 9] as RgbTuple,
  amberSoft: [255, 251, 235] as RgbTuple,
  danger: [185, 28, 28] as RgbTuple,
  dangerSoft: [254, 242, 242] as RgbTuple,
  white: [255, 255, 255] as RgbTuple,
};

function s(text: string | undefined | null): string {
  return sanitizePdfText(text);
}

function moneyPdf(value: number | undefined): string {
  return s(formatCurrency(value ?? 0));
}

function pctPdf(value: number | undefined): string {
  return `${formatNumberEs(value ?? 0, 2)}%`;
}

export function buildSafeFilename(
  referenceNumber: string,
  suffix: string,
  ext: 'pdf' | 'json' = 'pdf'
): string {
  const cleanRef = (referenceNumber || 'PRE-SIN-REF')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const cleanSuffix = (suffix || 'Documento')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${cleanRef || 'PRE-RIBAX'}_${cleanSuffix || 'Documento'}.${ext}`;
}

function createBasePdf(): jsPDF {
  return new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });
}

function getTableFinalY(doc: jsPDF, fallbackY: number): number {
  const withPlugin = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
  return withPlugin.lastAutoTable?.finalY ?? fallbackY;
}

function runAutoTable(doc: jsPDF, options: UserOptions): number {
  const startY = typeof options.startY === 'number' ? options.startY : MARGIN_TOP;
  autoTable(doc, {
    margin: { left: MARGIN_X, right: MARGIN_X, top: MARGIN_TOP, bottom: MARGIN_BOTTOM },
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      textColor: COLORS.navy,
      lineColor: COLORS.border,
      lineWidth: 0.15,
      cellPadding: 2.2,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: COLORS.navy,
      textColor: COLORS.white,
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    alternateRowStyles: {
      fillColor: COLORS.altRow,
    },
    ...options,
  });
  return getTableFinalY(doc, startY);
}

function ensureSpace(doc: jsPDF, currentY: number, neededHeight: number): number {
  if (currentY + neededHeight <= MAX_Y) {
    return currentY;
  }
  doc.addPage();
  return MARGIN_TOP;
}

function drawSectionHeading(
  doc: jsPDF,
  title: string,
  y: number,
  accentColor: RgbTuple = COLORS.primary
): number {
  let nextY = ensureSpace(doc, y, 12);
  doc.setFillColor(...accentColor);
  doc.rect(MARGIN_X, nextY, 2.5, 5.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...COLORS.navy);
  doc.text(s(title), MARGIN_X + 4.5, nextY + 4.2);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.25);
  doc.line(MARGIN_X, nextY + 6.8, PAGE_WIDTH - MARGIN_X, nextY + 6.8);
  return nextY + 9.5;
}

function drawFloorplanSnapshotCard(
  doc: jsPDF,
  snap: FloorplanPdfSnapshotItem,
  currentY: number,
  accentColor: RgbTuple,
  footerNote: string
): number {
  const maxImgW = CONTENT_WIDTH - 8;
  const maxImgH = 92;

  let naturalW = 1600;
  let naturalH = 1000;
  try {
    const props = doc.getImageProperties(snap.dataUrl);
    if (props?.width > 0 && props?.height > 0) {
      naturalW = props.width;
      naturalH = props.height;
    }
  } catch {
    // Fallback a proporción 16:10 si el entorno no expone propiedades de imagen
  }

  const fitted = calculateContainedSize(naturalW, naturalH, maxImgW, maxImgH);
  const cardH = fitted.height + 16;
  const y = ensureSpace(doc, currentY, cardH + 4);

  doc.setFillColor(...COLORS.altRow);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.25);
  doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, cardH, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...accentColor);
  const modeBadge =
    snap.mode === 'elevation'
      ? 'ALZADO DE OBRA'
      : snap.mode === '3d'
      ? 'VISTA 3D RAYOS X'
      : 'PLANO 2D ACOTADO';
  doc.text(s(`${modeBadge} · ${snap.label}`), MARGIN_X + 4, y + 5.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(...COLORS.muted);
  doc.text(s(snap.floorName), PAGE_WIDTH - MARGIN_X - 4, y + 5.2, {
    align: 'right',
  });

  const imgX = MARGIN_X + (CONTENT_WIDTH - fitted.width) / 2;
  const imgY = y + 7.5;
  const imgFormat = detectJsPdfImageFormat(snap.dataUrl) ?? 'PNG';
  try {
    doc.addImage(snap.dataUrl, imgFormat, imgX, imgY, fitted.width, fitted.height);
  } catch {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.5);
    doc.text(s(`[Vista ${snap.label} adjunta en proyecto]`), MARGIN_X + 6, imgY + 12);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...COLORS.slate);
  doc.text(s(footerNote), MARGIN_X + 4, y + cardH - 3);

  return y + cardH + 4.5;
}

const ROUTE_VECTOR_COLORS: Record<RouteLineKind, RgbTuple> = {
  elec_c1_lighting: [234, 88, 12],
  elec_c2_sockets: [37, 99, 235],
  water_af: [6, 182, 212],
  water_acs: [220, 38, 38],
  drain_pvc: [147, 51, 234],
  clima_refrig: [16, 185, 129],
  clima_heating: [217, 119, 6],
};

const TRADE_MARKER_COLORS: Record<MepTrade, RgbTuple> = {
  electricidad: [37, 99, 235],
  fontaneria: [8, 145, 178],
  climatizacion: [5, 150, 105],
};

function setPdfDash(doc: jsPDF, pattern: number[]): void {
  const withDash = doc as jsPDF & {
    setLineDashPattern?: (dashArray: number[], dashPhase: number) => void;
  };
  withDash.setLineDashPattern?.(pattern, 0);
}

function isFiniteNum(v: number | undefined): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function drawVectorFloorPlan2D(
  doc: jsPDF,
  plan: WorkOrderVectorFloorPlan,
  currentY: number,
  forceNewPage = false
): number {
  let y = currentY;
  if (forceNewPage || MAX_Y - y < 135) {
    doc.addPage();
    y = MARGIN_TOP;
  }

  const cardH = Math.max(135, Math.min(248, MAX_Y - y - 2));

  doc.setFillColor(...COLORS.altRow);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.25);
  doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, cardH, 1.5, 1.5, 'FD');

  const modeTag =
    plan.routingMode === 'ceiling'
      ? 'Modo planta: Falso techo'
      : 'Modo planta: Rozas / Suelo';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(...COLORS.emerald);
  doc.text(
    s(`PLANO 2D VECTORIAL · ${plan.floorName} (${formatNumberEs(plan.totalAreaM2)} m²)`),
    MARGIN_X + 4,
    y + 5.8
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...COLORS.muted);
  doc.text(s(modeTag), PAGE_WIDTH - MARGIN_X - 4, y + 5.8, { align: 'right' });

  const boxX = MARGIN_X + 4;
  const boxY = y + 8.5;
  const boxW = CONTENT_WIDTH - 8;
  const boxH = cardH - 18.5;

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.25);
  doc.rect(boxX, boxY, boxW, boxH, 'FD');

  // Bounding box global de la planta en cm
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const room of plan.rooms) {
    for (const pt of room.polygon) {
      if (!isFiniteNum(pt.x) || !isFiniteNum(pt.y)) continue;
      minX = Math.min(minX, pt.x);
      minY = Math.min(minY, pt.y);
      maxX = Math.max(maxX, pt.x);
      maxY = Math.max(maxY, pt.y);
    }
  }
  for (const mk of plan.mepMarkers) {
    if (!isFiniteNum(mk.x) || !isFiniteNum(mk.y)) continue;
    minX = Math.min(minX, mk.x);
    minY = Math.min(minY, mk.y);
    maxX = Math.max(maxX, mk.x);
    maxY = Math.max(maxY, mk.y);
  }
  for (const rt of plan.routes) {
    for (const pt of rt.points) {
      if (!isFiniteNum(pt.x) || !isFiniteNum(pt.y)) continue;
      minX = Math.min(minX, pt.x);
      minY = Math.min(minY, pt.y);
      maxX = Math.max(maxX, pt.x);
      maxY = Math.max(maxY, pt.y);
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
    return y + cardH + 4;
  }

  const spanX = Math.max(100, maxX - minX);
  const spanY = Math.max(100, maxY - minY);
  const padMm = 8;
  const scale = Math.min((boxW - padMm * 2) / spanX, (boxH - padMm * 2) / spanY);
  const offsetX = boxX + (boxW - spanX * scale) / 2;
  const offsetY = boxY + (boxH - spanY * scale) / 2;
  const toPdfX = (wx: number) => offsetX + (wx - minX) * scale;
  const toPdfY = (wy: number) => offsetY + (wy - minY) * scale;

  // 1. Estancias (paredes)
  for (const room of plan.rooms) {
    if (room.polygon.length < 3) continue;
    doc.setDrawColor(...COLORS.navy);
    doc.setLineWidth(0.55);
    for (let i = 0; i < room.polygon.length; i += 1) {
      const a = room.polygon[i];
      const b = room.polygon[(i + 1) % room.polygon.length];
      if (
        !isFiniteNum(a.x) ||
        !isFiniteNum(a.y) ||
        !isFiniteNum(b.x) ||
        !isFiniteNum(b.y)
      ) {
        continue;
      }
      doc.line(toPdfX(a.x), toPdfY(a.y), toPdfX(b.x), toPdfY(b.y));
    }
  }

  // 2. Huecos alineados a la pared real (puertas / pasos / ventanas)
  for (const op of plan.openings) {
    if (
      !isFiniteNum(op.x1) ||
      !isFiniteNum(op.y1) ||
      !isFiniteNum(op.x2) ||
      !isFiniteNum(op.y2)
    ) {
      continue;
    }
    if (op.kind === 'window') {
      doc.setDrawColor(14, 165, 233);
      doc.setLineWidth(1.0);
    } else {
      doc.setDrawColor(217, 119, 6);
      doc.setLineWidth(0.95);
    }
    doc.line(toPdfX(op.x1), toPdfY(op.y1), toPdfX(op.x2), toPdfY(op.y2));
  }

  // 3. Trazados de instalaciones (colores por circuito y grosor por diámetro PVC)
  for (const route of plan.routes) {
    const color = ROUTE_VECTOR_COLORS[route.kind] ?? COLORS.slate;
    doc.setDrawColor(...color);
    const lineW =
      route.kind === 'drain_pvc' && (route.diameterMm ?? 40) >= 110
        ? 0.95
        : route.kind === 'drain_pvc' && (route.diameterMm ?? 40) >= 50
          ? 0.6
          : 0.38;
    doc.setLineWidth(lineW);
    for (let i = 0; i < route.points.length - 1; i += 1) {
      const p1 = route.points[i];
      const p2 = route.points[i + 1];
      if (
        !isFiniteNum(p1.x) ||
        !isFiniteNum(p1.y) ||
        !isFiniteNum(p2.x) ||
        !isFiniteNum(p2.y)
      ) {
        continue;
      }
      doc.line(toPdfX(p1.x), toPdfY(p1.y), toPdfX(p2.x), toPdfY(p2.y));
    }
  }

  // 4. Etiquetas limpias de estancias sobre píldora blanca legible (esquivando marcadores LUZ/MEP)
  const roomPillBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  for (const room of plan.rooms) {
    if (!isFiniteNum(room.centroid.x) || !isFiniteNum(room.centroid.y)) continue;
    const baseCx = toPdfX(room.centroid.x);
    const baseCy = toPdfY(room.centroid.y);
    const ftTag = room.hasFalseCeiling ? ' [FT]' : '';
    const titleStr = s(`${room.name}${ftTag}`);
    const areaStr = s(`${formatNumberEs(room.areaM2)} m²`);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    const titleW = doc.getTextWidth(titleStr);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.6);
    const areaW = doc.getTextWidth(areaStr);
    const pillW = Math.max(16, Math.min(40, Math.max(titleW, areaW) + 5));
    const pillH = 6.8;

    let roomMinX = Infinity;
    let roomMaxX = -Infinity;
    let roomMinY = Infinity;
    let roomMaxY = -Infinity;
    for (const pt of room.polygon) {
      if (!isFiniteNum(pt.x) || !isFiniteNum(pt.y)) continue;
      roomMinX = Math.min(roomMinX, toPdfX(pt.x));
      roomMaxX = Math.max(roomMaxX, toPdfX(pt.x));
      roomMinY = Math.min(roomMinY, toPdfY(pt.y));
      roomMaxY = Math.max(roomMaxY, toPdfY(pt.y));
    }

    const candidates: Array<[number, number]> = [
      [0, 0],
      [0, -8.5],
      [0, 8.5],
      [0, -13],
      [0, 13],
      [-10, -7],
      [10, -7],
      [-10, 7],
      [10, 7],
    ];

    const scoreCandidate = (candX: number, candY: number): number => {
      const halfW = pillW / 2;
      const halfH = pillH / 2;
      let minDist = Infinity;
      for (const mk of plan.mepMarkers) {
        if (!isFiniteNum(mk.x) || !isFiniteNum(mk.y)) continue;
        const mx = toPdfX(mk.x);
        const my = toPdfY(mk.y);
        const dx = Math.max(0, Math.abs(mx - candX) - (halfW + 3.2));
        const dy = Math.max(0, Math.abs(my - candY) - (halfH + 3.2));
        const dist = Math.hypot(dx, dy);
        if (dist < minDist) minDist = dist;
      }
      return minDist;
    };

    const centroidScore = scoreCandidate(baseCx, baseCy);
    let bestCx = baseCx;
    let bestCy = baseCy;

    if (centroidScore < 0.8) {
      let bestScore = centroidScore;
      for (const [dx, dy] of candidates.slice(1)) {
        const minAllowedX = roomMinX + pillW / 2 + 1.5;
        const maxAllowedX = roomMaxX - pillW / 2 - 1.5;
        const minAllowedY = roomMinY + pillH / 2 + 1.5;
        const maxAllowedY = roomMaxY - pillH / 2 - 1.5;
        const candX =
          minAllowedX <= maxAllowedX
            ? Math.max(minAllowedX, Math.min(maxAllowedX, baseCx + dx))
            : baseCx;
        const candY =
          minAllowedY <= maxAllowedY
            ? Math.max(minAllowedY, Math.min(maxAllowedY, baseCy + dy))
            : baseCy;
        const sc = scoreCandidate(candX, candY);
        if (sc > bestScore + 0.1) {
          bestScore = sc;
          bestCx = candX;
          bestCy = candY;
        }
      }
    }

    roomPillBoxes.push({
      x1: bestCx - pillW / 2,
      y1: bestCy - pillH / 2,
      x2: bestCx + pillW / 2,
      y2: bestCy + pillH / 2,
    });

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.15);
    doc.roundedRect(bestCx - pillW / 2, bestCy - pillH / 2, pillW, pillH, 0.8, 0.8, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.setTextColor(...COLORS.navy);
    doc.text(titleStr, bestCx, bestCy - 0.6, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.6);
    doc.setTextColor(...COLORS.muted);
    doc.text(areaStr, bestCx, bestCy + 2.3, { align: 'center' });
  }

  // 5. Marcadores MEP con separación anti-solape de códigos y de píldoras de estancia
  const placedLabels: Array<{ x1: number; y1: number; x2: number; y2: number }> = [
    ...roomPillBoxes,
  ];
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(4.7);
  for (const mk of plan.mepMarkers) {
    if (!isFiniteNum(mk.x) || !isFiniteNum(mk.y)) continue;
    const mx = toPdfX(mk.x);
    const my = toPdfY(mk.y);
    const color = TRADE_MARKER_COLORS[mk.trade] ?? COLORS.navy;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...color);
    doc.setLineWidth(0.32);
    doc.circle(mx, my, 1.55, 'FD');

    const codeTxt = s(mk.shortCode);
    const codeW = Math.max(4, doc.getTextWidth(codeTxt) + 1.2);
    const labelOffsets: Array<[number, number]> = [
      [0, -2.2],
      [0, 3.5],
      [-5.2, -2.2],
      [5.2, -2.2],
    ];
    let chosenX = mx;
    let chosenY = my - 2.2;
    for (const [dx, dy] of labelOffsets) {
      const lx = mx + dx;
      const ly = my + dy;
      const box = {
        x1: lx - codeW / 2,
        y1: ly - 2.2,
        x2: lx + codeW / 2,
        y2: ly + 0.6,
      };
      const overlaps = placedLabels.some(
        (b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2)
      );
      if (!overlaps) {
        chosenX = lx;
        chosenY = ly;
        break;
      }
    }
    placedLabels.push({
      x1: chosenX - codeW / 2,
      y1: chosenY - 2.2,
      x2: chosenX + codeW / 2,
      y2: chosenY + 0.6,
    });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(4.7);
    doc.setTextColor(...color);
    doc.text(codeTxt, chosenX, chosenY, { align: 'center' });
  }

  // 6. Leyenda compacta inferior
  const legendItems: Array<{ label: string; color: RgbTuple }> = [
    { label: 'C1 Alumbrado', color: ROUTE_VECTOR_COLORS.elec_c1_lighting },
    { label: 'C2 Enchufes', color: ROUTE_VECTOR_COLORS.elec_c2_sockets },
    { label: 'AF', color: ROUTE_VECTOR_COLORS.water_af },
    { label: 'ACS', color: ROUTE_VECTOR_COLORS.water_acs },
    { label: 'PVC Ø32-110', color: ROUTE_VECTOR_COLORS.drain_pvc },
    { label: 'Clima', color: ROUTE_VECTOR_COLORS.clima_refrig },
  ];
  let lx = MARGIN_X + 4;
  const ly = y + cardH - 4.2;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.0);
  for (const li of legendItems) {
    doc.setFillColor(...li.color);
    doc.rect(lx, ly - 2.0, 2.8, 2.0, 'F');
    doc.setTextColor(...COLORS.slate);
    const labelTxt = s(li.label);
    doc.text(labelTxt, lx + 3.6, ly - 0.3);
    lx += Math.ceil(doc.getTextWidth(labelTxt)) + 6.5;
  }
  doc.setTextColor(...COLORS.muted);
  doc.text('FT = Falso Techo · Ámbar = Puerta · Azul = Ventana', PAGE_WIDTH - MARGIN_X - 4, ly - 0.3, {
    align: 'right',
  });

  return y + cardH + 4;
}

function drawElevationColorLegend(doc: jsPDF, currentY: number): number {
  const y = ensureSpace(doc, currentY, 10);
  doc.setFillColor(...COLORS.lightBg);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.2);
  doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, 7.2, 1, 1, 'FD');

  const items: Array<{ label: string; color: RgbTuple }> = [
    { label: 'C1 Rozas', color: ROUTE_VECTOR_COLORS.elec_c1_lighting },
    { label: 'C2 Fuerza', color: ROUTE_VECTOR_COLORS.elec_c2_sockets },
    { label: 'M16+M20', color: [245, 158, 11] },
    { label: 'AF', color: ROUTE_VECTOR_COLORS.water_af },
    { label: 'ACS', color: ROUTE_VECTOR_COLORS.water_acs },
    { label: 'PVC (Ø110 grueso)', color: ROUTE_VECTOR_COLORS.drain_pvc },
    { label: 'Clima', color: ROUTE_VECTOR_COLORS.clima_refrig },
  ];

  let lx = MARGIN_X + 3.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.3);
  for (const it of items) {
    doc.setFillColor(...it.color);
    doc.rect(lx, y + 2.4, 2.8, 2.2, 'F');
    doc.setTextColor(...COLORS.navy);
    doc.text(s(it.label), lx + 3.8, y + 4.4);
    lx += it.label.length * 1.35 + 8;
  }

  return y + 10;
}

function drawVectorWallElevationCard(
  doc: jsPDF,
  entry: WorkOrderVectorWallElevation,
  currentY: number
): number {
  const { floorName, sheet } = entry;
  const sortedItems = [...sheet.items].sort(
    (a, b) => a.xFromLeftCm - b.xFromLeftCm
  );
  const cardH = 66;
  const estTableH =
    sortedItems.length > 0 ? Math.min(62, 10 + sortedItems.length * 5.6) : 0;
  let y = ensureSpace(doc, currentY, Math.min(130, cardH + estTableH + 6));

  doc.setFillColor(...COLORS.altRow);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.25);
  doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, cardH, 1.5, 1.5, 'FD');

  const roofLabel = sheet.hasFalseCeiling
    ? `Falso techo (${Math.round(sheet.falseCeilingHeightCm ?? sheet.ceilingHeightCm)} cm)`
    : 'Sin falso techo (Rozas)';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.navy);
  doc.text(
    s(
      `ALZADO: ${floorName} · ${sheet.roomName} · ${sheet.wallLabel} (${formatNumberEs(sheet.lengthCm / 100, 2)} m × ${formatNumberEs(sheet.ceilingHeightCm / 100, 2)} m)`
    ),
    MARGIN_X + 4,
    y + 4.8
  );
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(...(sheet.hasFalseCeiling ? COLORS.primary : COLORS.amber));
  doc.text(s(roofLabel), PAGE_WIDTH - MARGIN_X - 4, y + 4.8, { align: 'right' });

  // Área de dibujo de pared a escala uniforme
  const drawLeft = MARGIN_X + 15;
  const drawTop = y + 8.5;
  const maxW = CONTENT_WIDTH - 24;
  const maxH = 44;
  const wallLen = Math.max(40, sheet.lengthCm);
  const wallH = Math.max(100, sheet.ceilingHeightCm);
  const scale = Math.min(maxW / wallLen, maxH / wallH);
  const scaledW = wallLen * scale;
  const scaledH = wallH * scale;
  const originX = drawLeft + (maxW - scaledW) / 2;
  const originTopY = drawTop + (maxH - scaledH) / 2;
  const toWallX = (xCm: number) => originX + xCm * scale;
  const toWallY = (zCm: number) => originTopY + (wallH - zCm) * scale;

  // Fondo pared y suelo
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...COLORS.navy);
  doc.setLineWidth(0.4);
  doc.rect(originX, originTopY, scaledW, scaledH, 'FD');

  // Regla vertical de alturas (cm)
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.5);
  doc.setTextColor(...COLORS.muted);
  doc.text('0', originX - 2, toWallY(0), { align: 'right' });
  doc.text(`${Math.round(wallH)} cm`, originX - 2, originTopY + 2, {
    align: 'right',
  });

  // Regla horizontal inferior (longitud desde esquina izquierda)
  doc.text('0 cm', originX, originTopY + scaledH + 3.5);
  doc.text(
    `${Math.round(wallLen)} cm`,
    originX + scaledW,
    originTopY + scaledH + 3.5,
    { align: 'right' }
  );

  // Línea discontinua de falso techo
  if (sheet.hasFalseCeiling && isFiniteNum(sheet.falseCeilingHeightCm)) {
    const ftY = toWallY(sheet.falseCeilingHeightCm);
    doc.setDrawColor(14, 165, 233);
    doc.setLineWidth(0.35);
    setPdfDash(doc, [1.8, 1.3]);
    doc.line(originX, ftY, originX + scaledW, ftY);
    setPdfDash(doc, []);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.3);
    doc.setTextColor(14, 165, 233);
    doc.text(
      `FT ${Math.round(sheet.falseCeilingHeightCm)} cm`,
      originX + scaledW + 1.5,
      ftY + 0.8
    );
  }

  // Bandas de roza compartida M16+M20
  for (const sc of sheet.sharedChases) {
    if (
      !isFiniteNum(sc.xFromLeftCm) ||
      !isFiniteNum(sc.topZCm) ||
      !isFiniteNum(sc.bottomZCm)
    ) {
      continue;
    }
    const sx = toWallX(sc.xFromLeftCm);
    const yTop = toWallY(sc.topZCm);
    const yBot = toWallY(sc.bottomZCm);
    doc.setDrawColor(245, 158, 11);
    doc.setLineWidth(1.4);
    doc.line(sx, yTop, sx, yBot);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(4.6);
    doc.setTextColor(180, 83, 9);
    doc.text('M16+M20', sx, Math.max(originTopY + 2.4, yTop - 0.8), {
      align: 'center',
    });
  }

  // Huecos (puertas / pasos / ventanas)
  for (const op of sheet.openings) {
    if (!isFiniteNum(op.xFromLeftCm) || !isFiniteNum(op.widthCm)) continue;
    const leftCm = Math.max(0, op.xFromLeftCm - op.widthCm / 2);
    const wCm = Math.min(wallLen - leftCm, op.widthCm);
    const rx = toWallX(leftCm);
    const ry = toWallY(op.sillHeightCm + op.heightCm);
    const rw = Math.max(2, wCm * scale);
    const rh = Math.max(2, op.heightCm * scale);
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.25);
    doc.rect(rx, ry, rw, rh, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(4.8);
    doc.setTextColor(...COLORS.muted);
    doc.text(s(op.label), rx + rw / 2, ry + rh / 2 + 1, { align: 'center' });
  }

  // Rozas y tuberías en pared
  for (const rt of sheet.routes) {
    if (rt.pointsXZ.length < 2) continue;
    const color = ROUTE_VECTOR_COLORS[rt.kind] ?? COLORS.slate;
    doc.setDrawColor(...color);
    const lw =
      rt.kind === 'drain_pvc' && (rt.diameterMm ?? 40) >= 110 ? 0.9 : 0.45;
    doc.setLineWidth(lw);
    for (let i = 0; i < rt.pointsXZ.length - 1; i += 1) {
      const a = rt.pointsXZ[i];
      const b = rt.pointsXZ[i + 1];
      if (
        !isFiniteNum(a.xCm) ||
        !isFiniteNum(a.zCm) ||
        !isFiniteNum(b.xCm) ||
        !isFiniteNum(b.zCm)
      ) {
        continue;
      }
      doc.line(toWallX(a.xCm), toWallY(a.zCm), toWallX(b.xCm), toWallY(b.zCm));
    }
  }

  // Marcadores numerados (#1..#N) y cotas X con separación 2D anti-solape y recorte bajo techo
  const placedLabelBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  let lastDimX = -999;

  // Primer pase: dibujar rectángulos y anotar colisiones de marcadores en 2D
  sortedItems.forEach((item) => {
    if (!isFiniteNum(item.xFromLeftCm) || !isFiniteNum(item.heightFromFloorCm)) {
      return;
    }
    const ix = toWallX(item.xFromLeftCm);
    const iy = toWallY(item.heightFromFloorCm);
    const color = TRADE_MARKER_COLORS[item.trade] ?? COLORS.navy;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...color);
    doc.setLineWidth(0.35);
    doc.rect(ix - 1.5, iy - 1.3, 3.0, 2.6, 'FD');
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(4.6);

  sortedItems.forEach((item, idx) => {
    if (!isFiniteNum(item.xFromLeftCm) || !isFiniteNum(item.heightFromFloorCm)) {
      return;
    }
    const ix = toWallX(item.xFromLeftCm);
    const iy = toWallY(item.heightFromFloorCm);
    const color = TRADE_MARKER_COLORS[item.trade] ?? COLORS.navy;

    const fullLabel = s(
      item.diameterMm
        ? `#${idx + 1} ${item.shortCode}Ø${item.diameterMm}`
        : `#${idx + 1} ${item.shortCode}`
    );
    const compactLabel = s(`#${idx + 1}`);
    const isNearCeiling = iy - originTopY < 5.8;

    const candidateOffsets: Array<[number, number]> = isNearCeiling
      ? [
          [0, 4.1],
          [0, 6.7],
          [-6.5, 4.1],
          [6.5, 4.1],
          [0, 9.2],
          [-11, 6.7],
          [11, 6.7],
        ]
      : [
          [0, -2.2],
          [0, -4.8],
          [0, 4.1],
          [0, 6.7],
          [-6.5, -2.2],
          [6.5, -2.2],
          [-6.5, 4.1],
          [6.5, 4.1],
        ];

    const tryPlaceLabel = (
      txt: string
    ): { lx: number; ly: number; box: { x1: number; y1: number; x2: number; y2: number } } | null => {
      const txtW = Math.max(3.5, doc.getTextWidth(txt) + 1.0);
      const halfW = txtW / 2;
      const minCenterX = originX + halfW + 0.8;
      const maxCenterX = originX + scaledW - halfW - 0.8;
      const minBaselineY = originTopY + 3.4;
      const maxBaselineY = originTopY + scaledH - 1.2;

      for (const [dx, dy] of candidateOffsets) {
        const lx =
          minCenterX <= maxCenterX
            ? Math.max(minCenterX, Math.min(maxCenterX, ix + dx))
            : ix;
        const ly = Math.max(minBaselineY, Math.min(maxBaselineY, iy + dy));
        const box = {
          x1: lx - halfW,
          y1: ly - 2.3,
          x2: lx + halfW,
          y2: ly + 0.5,
        };
        const overlapsExisting = placedLabelBoxes.some(
          (b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2)
        );
        if (!overlapsExisting) {
          return { lx, ly, box };
        }
      }
      return null;
    };

    let chosenLabel = fullLabel;
    let placed = tryPlaceLabel(fullLabel);
    if (!placed) {
      chosenLabel = compactLabel;
      placed = tryPlaceLabel(compactLabel);
    }
    if (!placed) {
      const txtW = Math.max(3.5, doc.getTextWidth(compactLabel) + 1.0);
      const lx = Math.max(
        originX + txtW / 2 + 0.8,
        Math.min(originX + scaledW - txtW / 2 - 0.8, ix)
      );
      const ly = Math.max(
        originTopY + 3.4,
        Math.min(originTopY + scaledH - 1.2, isNearCeiling ? iy + 4.1 : iy - 2.2)
      );
      placed = {
        lx,
        ly,
        box: { x1: lx - txtW / 2, y1: ly - 2.3, x2: lx + txtW / 2, y2: ly + 0.5 },
      };
    }

    placedLabelBoxes.push(placed.box);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(4.6);
    doc.setTextColor(...color);
    doc.text(chosenLabel, placed.lx, placed.ly, { align: 'center' });

    // Cota X en regla inferior solo si hay separación >= 11 mm respecto a la anterior
    if (ix - lastDimX >= 11 && ix - originX >= 8 && originX + scaledW - ix >= 8) {
      lastDimX = ix;
      doc.setDrawColor(...COLORS.border);
      doc.setLineWidth(0.18);
      setPdfDash(doc, [0.8, 0.8]);
      doc.line(ix, iy + 1.4, ix, originTopY + scaledH);
      setPdfDash(doc, []);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(4.5);
      doc.setTextColor(...COLORS.slate);
      doc.text(`${Math.round(item.xFromLeftCm)}`, ix, originTopY + scaledH + 3.5, {
        align: 'center',
      });
    }
  });

  y += cardH + 1.5;

  if (sortedItems.length > 0) {
    const itemRows: RowInput[] = sortedItems.map((item, idx) => [
      `#${idx + 1}`,
      s(`${item.shortCode} · ${item.label}`),
      s(item.circuitOrTubeSpec),
      s(`${Math.round(item.xFromLeftCm)} cm`),
      s(`${Math.round(item.heightFromFloorCm)} cm`),
    ]);

    y =
      runAutoTable(doc, {
        startY: y,
        head: [['#', 'Elemento', 'Circuito / Tubo', 'X izq. (cm)', 'Altura (cm)']],
        body: itemRows,
        styles: { fontSize: 6.7, cellPadding: 1.2 },
        headStyles: { fillColor: COLORS.slate, textColor: COLORS.white, fontStyle: 'bold' },
        columnStyles: {
          0: { cellWidth: 9, halign: 'center', fontStyle: 'bold' },
          1: { cellWidth: 46, fontStyle: 'bold' },
          2: { cellWidth: 'auto' },
          3: { cellWidth: 21, halign: 'right', fontStyle: 'bold' },
          4: { cellWidth: 21, halign: 'right', fontStyle: 'bold' },
        },
      }) + 4;
  } else {
    y += 3;
  }

  return y;
}

function drawDocumentHeader(
  doc: jsPDF,
  options: {
    docBadge: string;
    badgeColor: RgbTuple;
    meta: PdfHeaderMeta;
    topBannerText?: string;
    topBannerColor?: RgbTuple;
    hideClientFinancialsNote?: boolean;
  }
): number {
  const { meta } = options;
  let y = 12;

  if (options.topBannerText) {
    const bannerColor = options.topBannerColor ?? COLORS.danger;
    doc.setFillColor(...bannerColor);
    doc.rect(0, 0, PAGE_WIDTH, 8.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...COLORS.white);
    doc.text(s(options.topBannerText), PAGE_WIDTH / 2, 5.6, { align: 'center' });
    y = 13.5;
  }

  // Left: Optional proportional company logo + Installer company block
  let textStartX = MARGIN_X;
  let textMaxWidth = 106;
  let logoBottomY = y;

  const logoFormat = detectJsPdfImageFormat(meta.installer.logoDataUrl);
  if (logoFormat && meta.installer.logoDataUrl) {
    const logoBox = calculateContainedSize(
      meta.installer.logoWidthPx || 240,
      meta.installer.logoHeightPx || 90,
      34,
      15
    );
    try {
      doc.addImage(
        meta.installer.logoDataUrl,
        logoFormat,
        MARGIN_X,
        y,
        logoBox.width,
        logoBox.height,
        undefined,
        'FAST'
      );
      textStartX = MARGIN_X + logoBox.width + 3.5;
      textMaxWidth = Math.max(58, 122 - textStartX);
      logoBottomY = y + logoBox.height + 2;
    } catch {
      // Fallback cleanly without logo if image bytes are invalid
      textStartX = MARGIN_X;
      textMaxWidth = 106;
      logoBottomY = y;
    }
  }

  const installerName = meta.installer.companyName?.trim() || 'Empresa Instaladora';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(logoFormat ? 12 : 13.5);
  doc.setTextColor(...COLORS.navy);
  const instTitleLines = doc.splitTextToSize(s(installerName), textMaxWidth) as string[];
  doc.text(instTitleLines, textStartX, y + 3.5);
  let leftY = y + 3.5 + instTitleLines.length * 4.6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...COLORS.slate);
  const installerLines = [
    meta.installer.cif ? `CIF/NIF: ${meta.installer.cif}` : '',
    meta.installer.installerNumber
      ? `Nº Instalador Autorizado: ${meta.installer.installerNumber}`
      : '',
    [meta.installer.address, meta.installer.postalCode, meta.installer.city]
      .filter(Boolean)
      .join(', '),
    [
      meta.installer.phone ? `Tel: ${meta.installer.phone}` : '',
      meta.installer.email || '',
    ]
      .filter(Boolean)
      .join(' · '),
  ].filter(Boolean);

  for (const line of installerLines) {
    const wrapped = doc.splitTextToSize(s(line), textMaxWidth) as string[];
    doc.text(wrapped, textStartX, leftY);
    leftY += wrapped.length * 3.8;
  }
  leftY = Math.max(leftY, logoBottomY);

  // Right: Document reference & dates box
  const rightBoxX = 126;
  const rightBoxW = PAGE_WIDTH - MARGIN_X - rightBoxX;
  doc.setFillColor(...options.badgeColor);
  doc.roundedRect(rightBoxX, y, rightBoxW, 7, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...COLORS.white);
  doc.text(s(options.docBadge), rightBoxX + rightBoxW / 2, y + 4.7, {
    align: 'center',
  });

  doc.setFillColor(...COLORS.lightBg);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.2);
  doc.roundedRect(rightBoxX, y + 8.5, rightBoxW, 21.5, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...COLORS.navy);
  doc.text(s(`Ref: ${meta.referenceNumber}`), rightBoxX + 3, y + 13.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.slate);
  doc.text(s(`Fecha emisión: ${meta.issueDateFormatted}`), rightBoxX + 3, y + 18.6);
  doc.text(
    s(`Validez: ${meta.validityDays} días (hasta ${meta.validUntilDateFormatted})`),
    rightBoxX + 3,
    y + 23
  );
  doc.text(s(`Estado: ${getStatusLabel(meta.status)}`), rightBoxX + 3, y + 27.4);

  y = Math.max(leftY + 2, y + 32.5);

  // Two-column card: Client + Site / Building Structure
  const colGap = 4;
  const colW = (CONTENT_WIDTH - colGap) / 2;

  const clientDetails = [
    meta.client.name?.trim() || 'Cliente pendiente de especificar',
    meta.client.nifCif ? `NIF/CIF: ${meta.client.nifCif}` : 'NIF/CIF: -',
    [meta.client.address, meta.client.postalCode, meta.client.city]
      .filter(Boolean)
      .join(', '),
    [meta.client.phone ? `Tel: ${meta.client.phone}` : '', meta.client.email || '']
      .filter(Boolean)
      .join(' · '),
  ].filter(Boolean);

  const siteDetails = [
    meta.title,
    `Obra: ${meta.siteAddressFull}`,
    `Inmueble: ${meta.buildingSummary}`,
    meta.description ? `Alcance: ${meta.description}` : '',
  ].filter(Boolean);

  const clientWrapped = clientDetails.flatMap(
    (line) => doc.splitTextToSize(s(line), colW - 6) as string[]
  );
  const siteWrapped = siteDetails.flatMap(
    (line) => doc.splitTextToSize(s(line), colW - 6) as string[]
  );

  const maxLines = Math.max(clientWrapped.length, siteWrapped.length, 3);
  const cardH = 9 + maxLines * 3.8 + 2.5;

  doc.setFillColor(...COLORS.altRow);
  doc.setDrawColor(...COLORS.border);
  doc.roundedRect(MARGIN_X, y, colW, cardH, 1.5, 1.5, 'FD');
  doc.roundedRect(MARGIN_X + colW + colGap, y, colW, cardH, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.primary);
  doc.text('DATOS DEL CLIENTE', MARGIN_X + 3, y + 5);
  doc.text('OBRA E INMUEBLE', MARGIN_X + colW + colGap + 3, y + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.navy);
  doc.text(clientWrapped, MARGIN_X + 3, y + 9.5);
  doc.text(siteWrapped, MARGIN_X + colW + colGap + 3, y + 9.5);

  return y + cardH + 5.5;
}

function applyFootersToAllPages(
  doc: jsPDF,
  meta: PdfHeaderMeta,
  footerTag: string,
  continuationBanner?: { text: string; color: RgbTuple }
): void {
  const totalPages = doc.getNumberOfPages();
  const generatedLabel = formatDateEs(new Date());

  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);

    if (p > 1 && continuationBanner) {
      doc.setFillColor(...continuationBanner.color);
      doc.rect(0, 0, PAGE_WIDTH, 7.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...COLORS.white);
      doc.text(s(continuationBanner.text), PAGE_WIDTH / 2, 5, { align: 'center' });
    }

    const lineY = PAGE_HEIGHT - 13;
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.2);
    doc.line(MARGIN_X, lineY, PAGE_WIDTH - MARGIN_X, lineY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...COLORS.muted);
    doc.text(
      s(`Ref. ${meta.referenceNumber} · Emitido: ${generatedLabel}`),
      MARGIN_X,
      lineY + 4.5
    );
    doc.text(s(footerTag), PAGE_WIDTH / 2, lineY + 4.5, { align: 'center' });
    doc.text(s(`Página ${p} de ${totalPages}`), PAGE_WIDTH - MARGIN_X, lineY + 4.5, {
      align: 'right',
    });
  }
}

function finalizeResult(
  doc: jsPDF,
  kind: PdfDocumentKind,
  filename: string
): GeneratedPdfResult {
  const arrayBuffer = doc.output('arraybuffer');
  const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
  return {
    kind,
    filename,
    doc,
    arrayBuffer,
    blob,
    pageCount: doc.getNumberOfPages(),
  };
}

// ── PDF 1: PRESUPUESTO PARA CLIENTE ─────────────────────────────────────────

export function generateClientEstimatePdf(
  estimate: Estimate,
  options: Partial<ClientPdfOptions> = {},
  adminSettings?: AdminSettings,
  auditReport?: TechnicalAuditReport
): GeneratedPdfResult {
  const data = buildClientPdfData(estimate, options, adminSettings, auditReport);
  const doc = createBasePdf();

  const isDraftBanner =
    options.includeDraftWatermark || !data.auditStatus.isReadyForPdf;

  let y = drawDocumentHeader(doc, {
    docBadge: 'PRESUPUESTO CLIENTE',
    badgeColor: COLORS.primary,
    meta: data.meta,
    topBannerText: isDraftBanner
      ? 'BORRADOR PENDIENTE DE REVISIÓN TÉCNICA/FISCAL — VERIFICAR ANTES DE FIRMA DEFINITIVA'
      : undefined,
    topBannerColor: COLORS.amber,
  });

  // Banda informativa de Modalidad (Solo Mano de Obra) y/o Escenario
  if (data.isLaborOnlyMode || data.scenarioInfo.contingencyPct > 0) {
    const noticeParts: string[] = [];
    if (data.isLaborOnlyMode) {
      noticeParts.push(
        'MODALIDAD: SOLO MANO DE OBRA (materiales suministrados por el cliente / contrata)'
      );
    }
    if (data.scenarioInfo.contingencyPct > 0) {
      noticeParts.push(`OPCIÓN / ESCENARIO: ${data.scenarioInfo.label.toUpperCase()}`);
    }
    const stripText = noticeParts.join('   |   ');
    const stripLines = doc.splitTextToSize(s(stripText), CONTENT_WIDTH - 6) as string[];
    const stripH = 4.5 + stripLines.length * 3.6;
    y = ensureSpace(doc, y, stripH + 3);
    doc.setFillColor(...COLORS.primarySoft);
    doc.setDrawColor(...COLORS.primary);
    doc.setLineWidth(0.25);
    doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, stripH, 1, 1, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...COLORS.primary);
    doc.text(stripLines, MARGIN_X + 3, y + 4.4);
    y += stripH + 4;
  }

  // 1. Resumen ejecutivo por capítulos / estancias
  const groupNoun = data.options.groupBy === 'room' ? 'Estancia / Planta' : 'Capítulo';
  y = drawSectionHeading(
    doc,
    `1. Resumen Económico por ${groupNoun}`,
    y,
    COLORS.primary
  );

  if (data.sections.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(...COLORS.muted);
    doc.text(
      'No hay capítulos ni partidas valoradas en este presupuesto.',
      MARGIN_X,
      y + 3
    );
    y += 10;
  } else {
    const summaryBody: RowInput[] = data.sections.map((sec) => [
      s(sec.code),
      s(sec.subtitle ? `${sec.title} (${sec.subtitle})` : sec.title),
      s(`${sec.items.length}`),
      moneyPdf(sec.subtotalPrice),
    ]);

    y =
      runAutoTable(doc, {
        startY: y,
        head: [['Cód.', s(groupNoun), 'Partidas', 'Importe']],
        body: summaryBody,
        columnStyles: {
          0: { cellWidth: 16, fontStyle: 'bold' },
          1: { cellWidth: 'auto' },
          2: { cellWidth: 20, halign: 'center' },
          3: { cellWidth: 34, halign: 'right', fontStyle: 'bold' },
        },
        foot: [
          [
            '',
            data.totals.commercialDiscountAmount > 0
              ? 'Suma de capítulos (antes de descuento comercial)'
              : 'Base Imponible Total (antes de IVA)',
            '',
            moneyPdf(data.totals.chaptersSubtotal),
          ],
        ],
        footStyles: {
          fillColor: COLORS.primarySoft,
          textColor: COLORS.navy,
          fontStyle: 'bold',
        },
      }) + 6;
  }

  // 2. Detalle de partidas (o presupuesto cerrado por capítulos)
  y = drawSectionHeading(
    doc,
    data.options.priceDetail === 'chapter_subtotals'
      ? `2. Alcance Técnico Cerrado por ${groupNoun} (Subtotales por Grupo)`
      : `2. Desglose Detallado de Partidas por ${groupNoun}`,
    y,
    COLORS.primary
  );

  for (const sec of data.sections) {
    y = ensureSpace(doc, y, 24);
    doc.setFillColor(...COLORS.primarySoft);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, 7.2, 1, 1, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...COLORS.navy);
    doc.text(s(`${sec.code} · ${sec.title}`), MARGIN_X + 3, y + 4.9);
    doc.setTextColor(...COLORS.primary);
    doc.text(
      s(`Subtotal: ${moneyPdf(sec.subtotalPrice)}`),
      PAGE_WIDTH - MARGIN_X - 3,
      y + 4.9,
      { align: 'right' }
    );
    y += 8.8;

    if (sec.items.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8);
      doc.setTextColor(...COLORS.muted);
      doc.text('Sin partidas registradas en este bloque.', MARGIN_X + 3, y + 3);
      y += 8;
      continue;
    }

    if (data.options.priceDetail === 'chapter_subtotals') {
      const closedBody: RowInput[] = sec.items.map((it) => {
        const descExtra = [
          it.description,
          it.locationLabel && data.options.groupBy !== 'room'
            ? `Ubicación: ${it.locationLabel}`
            : '',
          it.gamaLabel ? it.gamaLabel : '',
          it.normativeReference ? `Norma: ${it.normativeReference}` : '',
        ]
          .filter(Boolean)
          .join(' · ');

        return [
          s(it.code),
          s(`${it.name}\n${descExtra}`),
          s(it.unit),
          s(formatNumberEs(it.quantity)),
        ];
      });

      y =
        runAutoTable(doc, {
          startY: y,
          head: [['Cód.', 'Concepto y especificación técnica', 'Ud.', 'Medición']],
          body: closedBody,
          styles: {
            font: 'helvetica',
            fontSize: 8,
            cellPadding: 2,
          },
          columnStyles: {
            0: { cellWidth: 18, fontStyle: 'bold' },
            1: { cellWidth: 'auto' },
            2: { cellWidth: 14, halign: 'center' },
            3: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
          },
          foot: [['', `Subtotal ${sec.code} (presupuesto cerrado)`, '', moneyPdf(sec.subtotalPrice)]],
          footStyles: {
            fillColor: COLORS.lightBg,
            textColor: COLORS.navy,
            fontStyle: 'bold',
          },
        }) + 5;
    } else {
      const detailedBody: RowInput[] = sec.items.map((it) => {
        const metaLine = [
          it.locationLabel && data.options.groupBy !== 'room'
            ? `Ubicación: ${it.locationLabel}`
            : '',
          it.gamaLabel || '',
          it.normativeReference || '',
        ]
          .filter(Boolean)
          .join(' · ');
        const fullConcept = metaLine
          ? `${it.name}\n${it.description}\n[${metaLine}]`
          : `${it.name}\n${it.description}`;

        return [
          s(it.code),
          s(fullConcept),
          s(it.unit),
          s(formatNumberEs(it.quantity)),
          moneyPdf(it.unitPrice),
          moneyPdf(it.totalPrice),
        ];
      });

      y =
        runAutoTable(doc, {
          startY: y,
          head: [['Cód.', 'Descripción de la partida', 'Ud.', 'Cant.', 'Precio Ud.', 'Subtotal']],
          body: detailedBody,
          styles: {
            font: 'helvetica',
            fontSize: 7.8,
            cellPadding: 2,
          },
          columnStyles: {
            0: { cellWidth: 16, fontStyle: 'bold' },
            1: { cellWidth: 'auto' },
            2: { cellWidth: 12, halign: 'center' },
            3: { cellWidth: 16, halign: 'right' },
            4: { cellWidth: 24, halign: 'right' },
            5: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
          },
        }) + 5;
    }
  }

  // 3. Liquidación económica e impuestos + Cláusula fiscal AEAT
  y = drawSectionHeading(doc, '3. Liquidación Económica e Impuestos', y, COLORS.primary);

  const summaryRows: RowInput[] = [];
  if (data.totals.commercialDiscountAmount > 0) {
    summaryRows.push(['Suma bruta de capítulos', moneyPdf(data.totals.chaptersSubtotal)]);
    summaryRows.push([
      s(`Descuento comercial aplicado (-${pctPdf(data.totals.commercialDiscountPercentage)})`),
      s(`-${moneyPdf(data.totals.commercialDiscountAmount)}`),
    ]);
  }
  summaryRows.push(['Base Imponible', moneyPdf(data.totals.netTaxBase)]);
  summaryRows.push([
    s(`${data.vatClause.shortLabel} (${data.totals.vatPercentage}%)`),
    moneyPdf(data.totals.vatAmount),
  ]);
  summaryRows.push([
    {
      content: 'TOTAL PRESUPUESTO (IVA INCLUIDO)',
      styles: {
        fillColor: COLORS.navy,
        textColor: COLORS.white,
        fontStyle: 'bold',
        fontSize: 9.5,
      },
    },
    {
      content: moneyPdf(data.totals.totalWithTax),
      styles: {
        fillColor: COLORS.navy,
        textColor: COLORS.white,
        fontStyle: 'bold',
        fontSize: 10,
        halign: 'right',
      },
    },
  ]);

  y =
    runAutoTable(doc, {
      startY: y,
      body: summaryRows,
      theme: 'grid',
      tableWidth: 112,
      margin: { left: PAGE_WIDTH - MARGIN_X - 112, right: MARGIN_X, top: MARGIN_TOP, bottom: MARGIN_BOTTOM },
      columnStyles: {
        0: { cellWidth: 74, fontStyle: 'bold' },
        1: { cellWidth: 38, halign: 'right', fontStyle: 'bold' },
      },
    }) + 4;

  // Cláusula fiscal AEAT
  const clauseLines = doc.splitTextToSize(
    s(data.vatClause.legalClause),
    CONTENT_WIDTH - 8
  ) as string[];
  const clauseBoxH = 8 + clauseLines.length * 3.8;
  y = ensureSpace(doc, y, clauseBoxH + 4);
  doc.setFillColor(...COLORS.primarySoft);
  doc.setDrawColor(...COLORS.primary);
  doc.setLineWidth(0.25);
  doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, clauseBoxH, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.primary);
  doc.text(s(`Régimen Fiscal: ${data.vatClause.label}`), MARGIN_X + 4, y + 4.8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...COLORS.navy);
  doc.text(clauseLines, MARGIN_X + 4, y + 9);
  y += clauseBoxH + 6;

  // 4. Condiciones Generales y Garantías (de AdminSettings / presupuesto)
  y = drawSectionHeading(doc, '4. Condiciones Generales, Garantías y Pago', y, COLORS.slate);

  const termsBlocks: Array<{ label: string; value: string }> = [
    {
      label: 'Validez de la oferta',
      value: `${data.legalTerms.validityDays} días naturales desde la fecha de emisión (hasta el ${data.meta.validUntilDateFormatted}).`,
    },
    {
      label: 'Garantías oficiales',
      value: `Garantía legal de equipos y materiales: ${data.legalTerms.equipmentWarrantyMonths} meses. Garantía de ejecución e instalación (mano de obra): ${data.legalTerms.workmanshipWarrantyMonths} meses.`,
    },
    {
      label: 'Forma de pago',
      value: data.legalTerms.paymentTerms,
    },
    ...(data.meta.installer.bankAccount
      ? [
          {
            label: 'Cuenta bancaria (IBAN)',
            value: data.meta.installer.bankAccount,
          },
        ]
      : []),
    {
      label: 'Trabajos adicionales',
      value: data.legalTerms.extraWorksClause,
    },
  ];

  for (const block of termsBlocks) {
    const valLines = doc.splitTextToSize(s(block.value), CONTENT_WIDTH - 4) as string[];
    const needed = 5 + valLines.length * 3.7;
    y = ensureSpace(doc, y, needed);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...COLORS.navy);
    doc.text(s(`${block.label}:`), MARGIN_X, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...COLORS.slate);
    doc.text(valLines, MARGIN_X + 2, y + 3.9);
    y += 4.5 + valLines.length * 3.7;
  }

  if (data.legalTerms.exclusions.length > 0) {
    y = ensureSpace(doc, y, 14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...COLORS.navy);
    doc.text('Exclusiones expresas:', MARGIN_X, y);
    y += 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...COLORS.slate);
    for (const excl of data.legalTerms.exclusions) {
      const lines = doc.splitTextToSize(s(`• ${excl}`), CONTENT_WIDTH - 4) as string[];
      y = ensureSpace(doc, y, lines.length * 3.6 + 1.5);
      doc.text(lines, MARGIN_X + 2, y);
      y += lines.length * 3.6 + 1;
    }
    y += 2;
  }

  if (data.legalTerms.customClauses && data.legalTerms.customClauses.length > 0) {
    y = ensureSpace(doc, y, 14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...COLORS.navy);
    doc.text('Cláusulas particulares:', MARGIN_X, y);
    y += 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...COLORS.slate);
    for (const clause of data.legalTerms.customClauses) {
      const lines = doc.splitTextToSize(s(`• ${clause}`), CONTENT_WIDTH - 4) as string[];
      y = ensureSpace(doc, y, lines.length * 3.6 + 1.5);
      doc.text(lines, MARGIN_X + 2, y);
      y += lines.length * 3.6 + 1;
    }
    y += 2;
  }

  // 4B. Anexo Gráfico de Vistas 2D/3D (opcional según Paso 5)
  if (data.floorplanViews.length > 0) {
    y = drawSectionHeading(
      doc,
      'Anexo Gráfico: Vistas del Plano de Instalaciones',
      y,
      COLORS.primary
    );
    for (const snap of data.floorplanViews) {
      y = drawFloorplanSnapshotCard(
        doc,
        snap,
        y,
        COLORS.primary,
        `${data.meta.referenceNumber} · Vista del proyecto de instalaciones (${snap.floorName})`
      );
    }
  }

  // 5. Caja de Aceptación y Firma del Cliente
  y = ensureSpace(doc, y, 42);
  y += 2;
  doc.setFillColor(...COLORS.altRow);
  doc.setDrawColor(...COLORS.navy);
  doc.setLineWidth(0.35);
  doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, 34, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(...COLORS.navy);
  doc.text('ACEPTACIÓN Y CONFORMIDAD DEL CLIENTE', MARGIN_X + 4, y + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...COLORS.slate);
  doc.text(
    s(
      `El abajo firmante acepta el presente presupuesto (${data.meta.referenceNumber}) por importe total de ${moneyPdf(data.totals.totalWithTax)} y sus condiciones.`
    ),
    MARGIN_X + 4,
    y + 10.5
  );

  doc.text(
    s(`Conforme Cliente: ${data.meta.client.name || '____________________________'}`),
    MARGIN_X + 4,
    y + 17.5
  );
  doc.text(
    s(`NIF / CIF: ${data.meta.client.nifCif || '________________'}`),
    MARGIN_X + 108,
    y + 17.5
  );
  doc.text('Fecha de aceptación: ____ / ____ / 20____', MARGIN_X + 4, y + 25.5);
  doc.text('Firma del Cliente / Sello:', MARGIN_X + 108, y + 25.5);
  doc.setDrawColor(...COLORS.muted);
  doc.line(MARGIN_X + 144, y + 29, PAGE_WIDTH - MARGIN_X - 6, y + 29);

  applyFootersToAllPages(
    doc,
    data.meta,
    s(`${data.meta.installer.companyName || 'RIBAX'} · Presupuesto Cliente`),
    isDraftBanner
      ? {
          text: 'BORRADOR PENDIENTE DE REVISIÓN TÉCNICA/FISCAL',
          color: COLORS.amber,
        }
      : undefined
  );

  return finalizeResult(
    doc,
    'client',
    buildSafeFilename(
      data.meta.referenceNumber,
      options.filenameSuffix || 'Cliente',
      'pdf'
    )
  );
}

// ── PDF 2: ESTUDIO INTERNO Y RENTABILIDAD ───────────────────────────────────

export function generateInternalStudyPdf(
  estimate: Estimate,
  adminSettings?: AdminSettings,
  auditReport?: TechnicalAuditReport,
  options: InternalStudyPdfOptions = {}
): GeneratedPdfResult {
  const data = buildInternalStudyPdfData(estimate, adminSettings, auditReport, options);
  const doc = createBasePdf();

  let y = drawDocumentHeader(doc, {
    docBadge: data.isLaborOnlyMode
      ? 'ESTUDIO INTERNO · SOLO MANO DE OBRA'
      : 'ESTUDIO INTERNO REA',
    badgeColor: COLORS.danger,
    meta: data.meta,
    topBannerText: data.confidentialBanner,
    topBannerColor: COLORS.danger,
  });

  if (data.isLaborOnlyMode || data.scenarioInfo.contingencyPct > 0) {
    const infoBits: string[] = [];
    if (data.isLaborOnlyMode) {
      infoBits.push('Modalidad: SOLO MANO DE OBRA (coste materiales = 0,00 €)');
    }
    if (data.scenarioInfo.contingencyPct > 0) {
      infoBits.push(`Escenario emitido: ${data.scenarioInfo.label}`);
    }
    doc.setFillColor(...COLORS.lightBg);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, 6.8, 1, 1, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...COLORS.navy);
    doc.text(s(infoBits.join('   ·   ')), MARGIN_X + 3, y + 4.5);
    y += 9;
  }

  if (data.floorplanSummary) {
    const fps = data.floorplanSummary;
    const syncText = fps.lastSyncedAt
      ? `Último volcado al catálogo: ${formatDateEs(fps.lastSyncedAt)}`
      : 'Plano vinculado pendiente de volcado';
    const summaryText =
      `Plantas: ${fps.floorCount} · Estancias: ${fps.roomCount} (${formatNumberEs(fps.totalAreaM2)} m²) · ` +
      `Falso techo: ${fps.falseCeilingRooms} est. · Rozas: ${fps.chaseRooms} est. · ` +
      `Elementos MEP: ${fps.mepCount} · Capturas: ${fps.snapshotCount} · ${syncText}`;

    y = ensureSpace(doc, y, 16);
    doc.setFillColor(...COLORS.primarySoft);
    doc.setDrawColor(...COLORS.primary);
    doc.setLineWidth(0.25);
    doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, 12.5, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...COLORS.primary);
    doc.text('Plano 2D/3D Vinculado (Modo B)', MARGIN_X + 4, y + 4.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...COLORS.navy);
    doc.text(s(summaryText), MARGIN_X + 4, y + 9.5);
    y += 16;
  }

  // 1. Escalera Financiera REA y Rentabilidad Real
  y = drawSectionHeading(doc, '1. Escalera Financiera REA y Rentabilidad', y, COLORS.danger);

  const fin = data.financials;
  const cd = data.costBreakdown;
  const materialDiscountSavings = fin.materialDiscountSavings ?? 0;
  const grossMaterialCostTotal = fin.grossMaterialCostTotal ?? cd.materialCostTotal;
  const averageMaterialDiscountPct = fin.averageMaterialDiscountPct ?? 0;
  const hasDiscountSavings = !data.isLaborOnlyMode && materialDiscountSavings > 0;
  const isRetainedOnPvp =
    (fin.materialDiscountPolicy ?? 'retain_discount_on_pvp') === 'retain_discount_on_pvp';
  const showRetainedPvpBreakdown = hasDiscountSavings && isRetainedOnPvp;

  const ladderRows: RowInput[] = [
    ...(!data.isLaborOnlyMode || cd.materialCostTotal > 0
      ? hasDiscountSavings
        ? [
            [
              'Materiales directos (valor PVP tarifa cliente)',
              moneyPdf(grossMaterialCostTotal),
            ] as RowInput,
            [
              {
                content: s(
                  `- Descuento comercial distribuidores / Base Mercado (${pctPdf(averageMaterialDiscountPct)} medio)`
                ),
                styles: { textColor: COLORS.emerald, fontStyle: 'bold' },
              },
              {
                content: s(`-${moneyPdf(materialDiscountSavings)}`),
                styles: { textColor: COLORS.emerald, fontStyle: 'bold', halign: 'right' },
              },
            ] as RowInput,
            [
              '= Materiales directos (coste neto real adquisición)',
              moneyPdf(cd.materialCostTotal),
            ] as RowInput,
          ]
        : [
            [
              'Materiales directos (coste neto adquisición)',
              moneyPdf(cd.materialCostTotal),
            ] as RowInput,
          ]
      : []),
    [
      s(`Mano de obra directa (${formatNumberEs(cd.laborHoursTotal)} h totales)`),
      moneyPdf(cd.laborCostTotal),
    ],
    ...(!data.isLaborOnlyMode || cd.machineryCostTotal > 0
      ? [['Maquinaria, equipos y medios auxiliares', moneyPdf(cd.machineryCostTotal)] as RowInput]
      : []),
    [
      {
        content: showRetainedPvpBreakdown
          ? 'COSTE DIRECTO REAL DE ADQUISICIÓN (CD Real)'
          : 'COSTE DIRECTO TOTAL (CD)',
        styles: { fontStyle: 'bold', fillColor: COLORS.lightBg },
      },
      { content: moneyPdf(fin.directCost), styles: { fontStyle: 'bold', fillColor: COLORS.lightBg, halign: 'right' } },
    ],
    ...(showRetainedPvpBreakdown && fin.saleDirectCost !== undefined
      ? [
          [
            s('Base CD oferta cliente (calculada sobre PVP tarifa)'),
            moneyPdf(fin.saleDirectCost),
          ] as RowInput,
        ]
      : []),
    [
      s(`+ Costes Indirectos de Obra (CI ${pctPdf(fin.indirectCostPercentage)})`),
      moneyPdf(fin.indirectCostAmount),
    ],
    ['= Coste de Ejecución Material (CD + CI)', moneyPdf(fin.executionCost)],
    ...((fin.contingencyAmount ?? 0) > 0
      ? [
          [
            s(`+ Imprevistos de Obra (${pctPdf(fin.contingencyPct)})`),
            moneyPdf(fin.contingencyAmount),
          ] as RowInput,
          [
            '= Ejecución Ajustada con Imprevistos',
            moneyPdf(fin.executionCostWithContingency),
          ] as RowInput,
        ]
      : []),
    [
      s(`+ Gastos Generales de Estructura (GG ${pctPdf(fin.overheadPercentage)})`),
      moneyPdf(fin.overheadAmount),
    ],
    [
      s(`+ Beneficio Industrial Objetivo (BI ${pctPdf(fin.industrialProfitPercentage)})`),
      moneyPdf(fin.industrialProfitAmount),
    ],
    ['= Subtotal Venta Bruta (antes de descuento)', moneyPdf(fin.grossSaleSubtotal)],
    ...(fin.commercialDiscountAmount && fin.commercialDiscountAmount > 0
      ? [
          [
            s(`- Descuento Comercial Global (${pctPdf(fin.commercialDiscountPercentage)})`),
            s(`-${moneyPdf(fin.commercialDiscountAmount)}`),
          ] as RowInput,
        ]
      : []),
    [
      {
        content: showRetainedPvpBreakdown
          ? 'BASE IMPONIBLE DE VENTA (calculada sobre PVP)'
          : 'BASE IMPONIBLE DE VENTA',
        styles: { fontStyle: 'bold', fillColor: COLORS.primarySoft },
      },
      { content: moneyPdf(fin.netTaxBase), styles: { fontStyle: 'bold', fillColor: COLORS.primarySoft, halign: 'right' } },
    ],
    [s(`+ ${data.vatClause.shortLabel} (${fin.vatPercentage}%)`), moneyPdf(fin.vatAmount)],
    [
      { content: 'TOTAL PRESUPUESTO CLIENTE (CON IVA)', styles: { fontStyle: 'bold', fillColor: COLORS.navy, textColor: COLORS.white } },
      { content: moneyPdf(fin.totalWithTax), styles: { fontStyle: 'bold', fillColor: COLORS.navy, textColor: COLORS.white, halign: 'right' } },
    ],
    [
      {
        content: s(
          showRetainedPvpBreakdown
            ? `MARGEN BRUTO REAL (Base - CD Real): ${pctPdf(fin.grossMarginOnSalePercentage)} s/venta · ${pctPdf(fin.grossMarginOnCostPercentage)} s/CD`
            : `MARGEN BRUTO REAL (Base - CD): ${pctPdf(fin.grossMarginOnSalePercentage)} s/venta · ${pctPdf(fin.grossMarginOnCostPercentage)} s/CD`
        ),
        styles: { fontStyle: 'bold', fillColor: COLORS.emeraldSoft, textColor: COLORS.emerald },
      },
      {
        content: moneyPdf(fin.grossMarginAmount),
        styles: { fontStyle: 'bold', fillColor: COLORS.emeraldSoft, textColor: COLORS.emerald, halign: 'right' },
      },
    ],
    [
      {
        content: s(
          showRetainedPvpBreakdown
            ? `BENEFICIO NETO REAL (BI + Ahorro Distribuidores): ${pctPdf(fin.netProfitOnSalePercentage)} s/venta · ${pctPdf(fin.netProfitOnCostPercentage)} s/coste empresa`
            : `BENEFICIO NETO REAL (tras CI y GG): ${pctPdf(fin.netProfitOnSalePercentage)} s/venta · ${pctPdf(fin.netProfitOnCostPercentage)} s/coste empresa`
        ),
        styles: {
          fontStyle: 'bold',
          fillColor: (fin.netProfitAmount ?? 0) < 0 ? COLORS.dangerSoft : COLORS.emeraldSoft,
          textColor: (fin.netProfitAmount ?? 0) < 0 ? COLORS.danger : COLORS.emerald,
        },
      },
      {
        content: moneyPdf(fin.netProfitAmount),
        styles: {
          fontStyle: 'bold',
          fillColor: (fin.netProfitAmount ?? 0) < 0 ? COLORS.dangerSoft : COLORS.emeraldSoft,
          textColor: (fin.netProfitAmount ?? 0) < 0 ? COLORS.danger : COLORS.emerald,
          halign: 'right',
        },
      },
    ],
  ];

  y =
    runAutoTable(doc, {
      startY: y,
      head: [['Concepto Financiero REA', 'Importe']],
      body: ladderRows,
      headStyles: { fillColor: COLORS.slate, textColor: COLORS.white, fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 'auto' },
        1: { cellWidth: 38, halign: 'right' },
      },
    }) + 5;

  if (data.scenarioComparison.contingencyPct > 0) {
    const cmp = data.scenarioComparison;
    y =
      runAutoTable(doc, {
        startY: y,
        head: [
          [
            'Comparativa de Escenarios',
            'Escenario Base (0%)',
            s(`Con ${pctPdf(cmp.contingencyPct)} Imprevistos`),
            'Diferencia',
          ],
        ],
        body: [
          [
            'Base Imponible de Venta',
            moneyPdf(cmp.base.netTaxBase),
            moneyPdf(cmp.withContingency.netTaxBase),
            s(`+${moneyPdf(cmp.deltaNetTaxBase)}`),
          ],
          [
            'Beneficio Neto Real',
            moneyPdf(cmp.base.netProfitAmount),
            moneyPdf(cmp.withContingency.netProfitAmount),
            s(`+${moneyPdf(cmp.deltaNetProfit)}`),
          ],
          [
            'Total Cliente (con IVA)',
            moneyPdf(cmp.base.totalWithTax),
            moneyPdf(cmp.withContingency.totalWithTax),
            s(`+${moneyPdf(cmp.deltaTotalWithTax)}`),
          ],
        ],
        styles: { fontSize: 7.8, cellPadding: 1.8 },
        headStyles: { fillColor: COLORS.primary, textColor: COLORS.white, fontStyle: 'bold' },
        columnStyles: {
          0: { cellWidth: 'auto', fontStyle: 'bold' },
          1: { cellWidth: 35, halign: 'right' },
          2: { cellWidth: 40, halign: 'right', fontStyle: 'bold' },
          3: { cellWidth: 30, halign: 'right' },
        },
      }) + 5;
  }

  // 2. Control Regla AEAT del 40% y Rentabilidad por Capítulos
  y = drawSectionHeading(doc, '2. Control Fiscal AEAT 40% y Rentabilidad por Capítulo', y, COLORS.danger);

  const aeatStatusText = data.aeatCheck.isValid
    ? `CUMPLE REGLA AEAT 10%: Peso materiales ${pctPdf(data.aeatCheck.materialRatioPercentage)} (máx. permitido 40% = ${moneyPdf(data.aeatCheck.maxAllowedMaterialCost)}).`
    : `NO CUMPLE IVA 10%: ${data.aeatCheck.warningMessage || data.aeatCheck.missingRequirements.join(' ')}`;

  const aeatLines = doc.splitTextToSize(s(aeatStatusText), CONTENT_WIDTH - 8) as string[];
  const aeatBoxH = 7 + aeatLines.length * 3.8;
  y = ensureSpace(doc, y, aeatBoxH + 4);
  doc.setFillColor(...(data.aeatCheck.isValid ? COLORS.emeraldSoft : COLORS.amberSoft));
  doc.setDrawColor(...(data.aeatCheck.isValid ? COLORS.emerald : COLORS.amber));
  doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, aeatBoxH, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...(data.aeatCheck.isValid ? COLORS.emerald : COLORS.amber));
  doc.text(s(`Régimen seleccionado: ${data.vatClause.label}`), MARGIN_X + 4, y + 4.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...COLORS.navy);
  doc.text(aeatLines, MARGIN_X + 4, y + 8.5);
  y += aeatBoxH + 4;

  if (data.chapterProfitability.length > 0) {
    const profBody: RowInput[] = data.chapterProfitability.map((row) => [
      s(`${row.code} · ${row.name}`),
      moneyPdf(row.materialCost),
      s(`${moneyPdf(row.laborCost)} (${formatNumberEs(row.laborHours)}h)`),
      moneyPdf(row.directCost),
      moneyPdf(row.netTaxBase),
      s(`${moneyPdf(row.marginAmount)} (${pctPdf(row.marginOnSalePercentage)})`),
    ]);

    y =
      runAutoTable(doc, {
        startY: y,
        head: [['Capítulo', 'Mat.', 'M. Obra', 'CD Total', 'Base Venta', 'Margen Bruto']],
        body: profBody,
        styles: { fontSize: 7.8, cellPadding: 2 },
        columnStyles: {
          0: { cellWidth: 'auto', fontStyle: 'bold' },
          1: { cellWidth: 22, halign: 'right' },
          2: { cellWidth: 29, halign: 'right' },
          3: { cellWidth: 23, halign: 'right' },
          4: { cellWidth: 24, halign: 'right' },
          5: { cellWidth: 34, halign: 'right', fontStyle: 'bold' },
        },
      }) + 5;
  }

  // 3. Descompuestos completos por partida
  y = drawSectionHeading(doc, '3. Descompuestos Analíticos (Costes Netos vs PVP)', y, COLORS.danger);

  for (const chap of data.chapters) {
    y = ensureSpace(doc, y, 18);
    doc.setFillColor(...COLORS.lightBg);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, 6.8, 1, 1, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...COLORS.navy);
    doc.text(
      s(`${chap.code} · ${chap.name} (${getDisciplineLabel(chap.discipline)})`),
      MARGIN_X + 3,
      y + 4.6
    );
    y += 8.2;

    for (const item of chap.items) {
      y = ensureSpace(doc, y, 22);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(...COLORS.navy);
      doc.text(
        s(
          `${item.code} · ${item.name} — Cant: ${formatNumberEs(item.quantity)} ${item.unit} (${item.locationLabel})`
        ),
        MARGIN_X,
        y + 3.2
      );
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(...COLORS.slate);
      doc.text(
        s(
          `CD Ud: ${moneyPdf(item.unitDirectCost)} | CD Total: ${moneyPdf(item.totalDirectCost)} | PVP Ud: ${moneyPdf(item.unitSalePrice)} | Venta: ${moneyPdf(item.totalSalePrice)} | Margen: ${moneyPdf(item.marginAmount)}`
        ),
        MARGIN_X,
        y + 7.2
      );
      y += 9;

      const visibleComponents = data.isLaborOnlyMode
        ? item.components.filter((c) => !(c.kind === 'material' && c.totalLineCost === 0))
        : item.components;

      if (visibleComponents.length > 0) {
        const compRows: RowInput[] = visibleComponents.map((c) => {
          const kindLabel =
            c.kind === 'material' ? 'MAT' : c.kind === 'labor' ? 'MO' : 'MAQ';
          const pvpDtoLabel =
            c.supplierPvpPrice !== null
              ? c.priceSourceLabel
                ? `${c.priceSourceLabel} · ${moneyPdf(c.supplierPvpPrice)} (-${pctPdf(c.supplierDiscountPercent ?? 0)})`
                : `${moneyPdf(c.supplierPvpPrice)} (-${pctPdf(c.supplierDiscountPercent ?? 0)})`
              : 'Tarifa base';

          return [
            kindLabel,
            s(c.resourceName),
            s(`${formatNumberEs(c.yieldQuantity)} ${c.unit} (tot: ${formatNumberEs(c.totalQuantityInEstimate)})`),
            s(pvpDtoLabel),
            moneyPdf(c.unitNetCost),
            moneyPdf(c.totalLineCost),
          ];
        });

        y =
          runAutoTable(doc, {
            startY: y,
            head: [['Tipo', 'Recurso / Componente', 'Rend. / Tot.', 'PVP / Dto.', 'Coste Neto', 'Total CD']],
            body: compRows,
            styles: { fontSize: 7.2, cellPadding: 1.5 },
            headStyles: { fillColor: COLORS.slate, textColor: COLORS.white, fontSize: 7.3 },
            columnStyles: {
              0: { cellWidth: 11, halign: 'center', fontStyle: 'bold' },
              1: { cellWidth: 'auto' },
              2: { cellWidth: 29, halign: 'right' },
              3: { cellWidth: 38, halign: 'right' },
              4: { cellWidth: 21, halign: 'right' },
              5: { cellWidth: 21, halign: 'right', fontStyle: 'bold' },
            },
          }) + 4;
      }
    }
  }

  // 4. Auditoría del Paso 4 y Notas Internas
  y = drawSectionHeading(doc, '4. Resumen de Auditoría Técnica y Notas Internas', y, COLORS.danger);

  const nonOkFindings = data.auditReport.findings.filter((f) => f.severity !== 'ok');
  if (nonOkFindings.length === 0) {
    y = ensureSpace(doc, y, 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...COLORS.emerald);
    doc.text(
      s(`Auditoría superada sin críticos ni advertencias (${data.auditReport.okCount} controles OK).`),
      MARGIN_X,
      y + 3
    );
    y += 8;
  } else {
    const auditBody: RowInput[] = nonOkFindings.map((f) => [
      f.severity === 'critical'
        ? 'CRÍTICO'
        : f.acknowledged
        ? 'JUSTIFICADA'
        : 'ADVERTENCIA',
      s(f.normativeRef),
      s(`${f.title}\n${f.description}`),
    ]);

    y =
      runAutoTable(doc, {
        startY: y,
        head: [['Estado', 'Norma', 'Hallazgo de Auditoría (Paso 4)']],
        body: auditBody,
        styles: { fontSize: 7.5, cellPadding: 1.8 },
        headStyles: { fillColor: COLORS.slate, textColor: COLORS.white },
        columnStyles: {
          0: { cellWidth: 24, fontStyle: 'bold', halign: 'center' },
          1: { cellWidth: 34 },
          2: { cellWidth: 'auto' },
        },
      }) + 5;
  }

  if (data.technicalNotes) {
    const noteLines = doc.splitTextToSize(s(data.technicalNotes), CONTENT_WIDTH - 6) as string[];
    const noteH = 8 + noteLines.length * 3.8;
    y = ensureSpace(doc, y, noteH + 4);
    doc.setFillColor(...COLORS.lightBg);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, noteH, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...COLORS.navy);
    doc.text('Notas Técnicas Internas (Paso 4):', MARGIN_X + 3, y + 4.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...COLORS.slate);
    doc.text(noteLines, MARGIN_X + 3, y + 9);
    y += noteH + 4;
  }

  applyFootersToAllPages(
    doc,
    data.meta,
    'CONFIDENCIAL — USO INTERNO',
    { text: data.confidentialBanner, color: COLORS.danger }
  );

  return finalizeResult(
    doc,
    'internal',
    buildSafeFilename(
      data.meta.referenceNumber,
      options.filenameSuffix || 'Estudio_Interno',
      'pdf'
    )
  );
}

// ── PDF 3: HOJA / ORDEN DE OBRA PARA OPERARIOS (SIN PRECIOS) ────────────────

export function generateWorkOrderPdf(
  estimate: Estimate,
  auditReport?: TechnicalAuditReport,
  options: WorkOrderPdfOptions = {}
): GeneratedPdfResult {
  const data = buildWorkOrderPdfData(estimate, auditReport, options);
  const doc = createBasePdf();

  let y = drawDocumentHeader(doc, {
    docBadge: 'HOJA DE OBRA · SIN PRECIOS',
    badgeColor: COLORS.emerald,
    meta: data.meta,
    topBannerText: data.noPriceNotice,
    topBannerColor: COLORS.emerald,
  });

  // 1. Orden de trabajos por Planta / Vivienda / Estancia
  y = drawSectionHeading(
    doc,
    '1. Planificación de Trabajos por Planta / Vivienda / Estancia',
    y,
    COLORS.emerald
  );

  if (data.locationGroups.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(...COLORS.muted);
    doc.text('No hay partidas registradas para ejecutar en obra.', MARGIN_X, y + 3);
    y += 10;
  } else {
    for (const group of data.locationGroups) {
      y = ensureSpace(doc, y, 20);
      doc.setFillColor(...COLORS.emeraldSoft);
      doc.setDrawColor(...COLORS.emerald);
      doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, 7, 1, 1, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...COLORS.navy);
      doc.text(
        s(`${group.locationLabel} (${group.tasks.length} ${group.tasks.length === 1 ? 'tarea' : 'tareas'})`),
        MARGIN_X + 3,
        y + 4.8
      );
      y += 8.5;

      const taskBody: RowInput[] = group.tasks.map((t) => {
        const tagLine =
          t.technicalTags.length > 0 ? `\nEspecificaciones: ${t.technicalTags.join(' · ')}` : '';
        const matLine =
          t.materialSpecs.length > 0
            ? `\nMateriales partida: ${t.materialSpecs
                .map((m) => `${formatNumberEs(m.totalQuantity)} ${m.unit} ${m.name}`)
                .join(' | ')}`
            : '';

        return [
          s(t.code),
          s(`${t.name}\n${t.description}${tagLine}${matLine}`),
          s(`${formatNumberEs(t.quantity)} ${t.unit}`),
          '[   ]',
        ];
      });

      y =
        runAutoTable(doc, {
          startY: y,
          head: [['Cód.', 'Trabajos a ejecutar y especificaciones técnicas', 'Cant.', 'OK']],
          body: taskBody,
          styles: { fontSize: 7.7, cellPadding: 2 },
          headStyles: { fillColor: COLORS.emerald, textColor: COLORS.white, fontStyle: 'bold' },
          columnStyles: {
            0: { cellWidth: 16, fontStyle: 'bold' },
            1: { cellWidth: 'auto' },
            2: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
            3: { cellWidth: 12, halign: 'center' },
          },
        }) + 5;
    }
  }

  // 2. Acopio Consolidado de Materiales para Almacén
  y = drawSectionHeading(
    doc,
    '2. Acopio Consolidado de Materiales (Preparación en Almacén)',
    y,
    COLORS.emerald
  );

  if (data.consolidatedMaterials.length === 0) {
    y = ensureSpace(doc, y, 10);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.2);
    doc.setTextColor(...COLORS.muted);
    doc.text(
      data.isLaborOnlyMode
        ? 'Presupuesto en modalidad Solo Mano de Obra: los materiales principales son aportados por el cliente o contrata.'
        : 'No hay materiales descompuestos en las partidas actuales.',
      MARGIN_X,
      y + 3
    );
    y += 9;
  } else {
    const matRows: RowInput[] = data.consolidatedMaterials.map((mat) => [
      s(mat.name),
      s(mat.unit),
      s(formatNumberEs(mat.totalQuantity)),
      s(mat.locations.slice(0, 4).join(', ') + (mat.locations.length > 4 ? '...' : '')),
      '[   ]',
    ]);

    y =
      runAutoTable(doc, {
        startY: y,
        head: [['Material / Elemento', 'Ud.', 'Cant. Total', 'Estancias de destino', 'Prep.']],
        body: matRows,
        styles: { fontSize: 7.8, cellPadding: 2 },
        headStyles: { fillColor: COLORS.slate, textColor: COLORS.white, fontStyle: 'bold' },
        columnStyles: {
          0: { cellWidth: 'auto', fontStyle: 'bold' },
          1: { cellWidth: 14, halign: 'center' },
          2: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
          3: { cellWidth: 52 },
          4: { cellWidth: 12, halign: 'center' },
        },
      }) + 5;
  }

  if (data.consolidatedMachinery.length > 0) {
    const machRows: RowInput[] = data.consolidatedMachinery.map((m) => [
      s(m.name),
      s(m.unit),
      s(formatNumberEs(m.totalQuantity)),
      s(m.locations.join(', ')),
    ]);

    y =
      runAutoTable(doc, {
        startY: y,
        head: [['Maquinaria y Medios Auxiliares', 'Ud.', 'Cant. Total', 'Ubicaciones']],
        body: machRows,
        styles: { fontSize: 7.8, cellPadding: 2 },
        headStyles: { fillColor: COLORS.slate, textColor: COLORS.white, fontStyle: 'bold' },
        columnStyles: {
          0: { cellWidth: 'auto', fontStyle: 'bold' },
          1: { cellWidth: 14, halign: 'center' },
          2: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
          3: { cellWidth: 64 },
        },
      }) + 5;
  }

  // 3. Previsión de Horas por Oficio
  y = drawSectionHeading(doc, '3. Previsión de Mano de Obra por Oficio', y, COLORS.emerald);

  if (data.laborByTrade.length === 0) {
    y = ensureSpace(doc, y, 10);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.2);
    doc.setTextColor(...COLORS.muted);
    doc.text('Sin horas de mano de obra especificadas en descompuestos.', MARGIN_X, y + 3);
    y += 9;
  } else {
    const laborRows: RowInput[] = data.laborByTrade.map((l) => [
      s(l.tradeCategory),
      s(`${formatNumberEs(l.totalHours)} h`),
      s(`${formatNumberEs(l.estimatedWorkdays8h)} jornadas (8h)`),
      pctPdf(l.sharePercentage),
    ]);

    y =
      runAutoTable(doc, {
        startY: y,
        head: [['Categoría / Oficio', 'Horas Totales', 'Jornadas Estimadas', 'Peso (%)']],
        body: laborRows,
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: COLORS.slate, textColor: COLORS.white, fontStyle: 'bold' },
        foot: [
          [
            'TOTAL MANO DE OBRA PREVISTA',
            s(`${formatNumberEs(data.totalLaborHours)} h`),
            s(`${formatNumberEs(data.totalLaborHours / 8)} jornadas`),
            '100%',
          ],
        ],
        footStyles: {
          fillColor: COLORS.emeraldSoft,
          textColor: COLORS.navy,
          fontStyle: 'bold',
        },
        columnStyles: {
          0: { cellWidth: 'auto', fontStyle: 'bold' },
          1: { cellWidth: 32, halign: 'right', fontStyle: 'bold' },
          2: { cellWidth: 42, halign: 'right' },
          3: { cellWidth: 22, halign: 'right' },
        },
      }) + 5;
  }

  if (data.laborByChapter.length > 0) {
    const chapLaborRows: RowInput[] = data.laborByChapter.map((ch) => [
      s(`${ch.chapterCode} · ${ch.chapterName}`),
      s(`${formatNumberEs(ch.totalHours)} h`),
      s(`${formatNumberEs(ch.estimatedWorkdays8h)} jornadas (8h)`),
    ]);

    y =
      runAutoTable(doc, {
        startY: y,
        head: [['Capítulo de Obra', 'Horas Totales', 'Jornadas (8h)']],
        body: chapLaborRows,
        styles: { fontSize: 7.8, cellPadding: 1.8 },
        headStyles: { fillColor: COLORS.emerald, textColor: COLORS.white, fontStyle: 'bold' },
        columnStyles: {
          0: { cellWidth: 'auto', fontStyle: 'bold' },
          1: { cellWidth: 34, halign: 'right', fontStyle: 'bold' },
          2: { cellWidth: 44, halign: 'right' },
        },
      }) + 5;
  }

  // 4. Notas Técnicas, Incidencias de Obra y Control de Ejecución
  y = drawSectionHeading(
    doc,
    '4. Notas Técnicas, Advertencias y Control de Ejecución en Obra',
    y,
    COLORS.emerald
  );

  if (data.auditAlerts.length > 0) {
    const alertRows: RowInput[] = data.auditAlerts.map((a) => [
      s(a.normativeRef),
      s(a.affectedZone || '-'),
      s(`${a.title}: ${a.description}`),
    ]);

    y =
      runAutoTable(doc, {
        startY: y,
        head: [['Normativa', 'Zona', 'Aviso técnico a tener en cuenta en obra']],
        body: alertRows,
        styles: { fontSize: 7.5, cellPadding: 1.8 },
        headStyles: { fillColor: COLORS.amber, textColor: COLORS.white, fontStyle: 'bold' },
        columnStyles: {
          0: { cellWidth: 30, fontStyle: 'bold' },
          1: { cellWidth: 34 },
          2: { cellWidth: 'auto' },
        },
      }) + 4;
  }

  if (data.technicalNotes) {
    const noteLines = doc.splitTextToSize(s(data.technicalNotes), CONTENT_WIDTH - 6) as string[];
    const noteH = 8 + noteLines.length * 3.8;
    y = ensureSpace(doc, y, noteH + 4);
    doc.setFillColor(...COLORS.lightBg);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, noteH, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...COLORS.navy);
    doc.text('Observaciones Técnicas de Auditoría:', MARGIN_X + 3, y + 4.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...COLORS.slate);
    doc.text(noteLines, MARGIN_X + 3, y + 9);
    y += noteH + 5;
  }

  // Bloque de control en obra y firma del técnico responsable
  y = ensureSpace(doc, y, 42);
  doc.setFillColor(...COLORS.altRow);
  doc.setDrawColor(...COLORS.emerald);
  doc.setLineWidth(0.35);
  doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, 38, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(...COLORS.navy);
  doc.text('CONTROL DE EJECUCIÓN Y PARTE FINAL DE OBRA', MARGIN_X + 4, y + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...COLORS.slate);
  doc.text('Observaciones / Incidencias en obra:', MARGIN_X + 4, y + 11);
  doc.setDrawColor(...COLORS.border);
  doc.line(MARGIN_X + 4, y + 16.5, PAGE_WIDTH - MARGIN_X - 4, y + 16.5);
  doc.line(MARGIN_X + 4, y + 22, PAGE_WIDTH - MARGIN_X - 4, y + 22);

  doc.text('Fecha inicio: ____/____/20____   Fecha fin: ____/____/20____', MARGIN_X + 4, y + 29);
  doc.text('Técnico Responsable (Nombre y Firma):', MARGIN_X + 105, y + 29);
  doc.setDrawColor(...COLORS.muted);
  doc.line(MARGIN_X + 105, y + 34.5, PAGE_WIDTH - MARGIN_X - 4, y + 34.5);

  // 5. ANEXO TÉCNICO DE OBRA: PLANOS Y ALZADOS DE REPLANTEO (ESTRICTAMENTE 0 €)
  if (
    data.floorplanAnnex &&
    (data.floorplanAnnex.vectorFloorPlans.length > 0 ||
      data.floorplanAnnex.vectorElevations.length > 0 ||
      data.floorplanAnnex.snapshots.length > 0 ||
      data.floorplanAnnex.wallStakeoutRows.length > 0)
  ) {
    doc.addPage();
    y = MARGIN_TOP;
    y = drawSectionHeading(
      doc,
      '5. ANEXO TÉCNICO DE OBRA: PLANOS Y ALZADOS DE REPLANTEO',
      y,
      COLORS.emerald
    );

    const annSummary = data.floorplanAnnex.summary;
    const summaryLine =
      `Plantas: ${annSummary.floorCount} · Estancias: ${annSummary.roomCount} (${formatNumberEs(annSummary.totalAreaM2)} m²) · ` +
      `Falso techo: ${annSummary.falseCeilingRooms} · Rozas: ${annSummary.chaseRooms} · ` +
      `Elementos MEP: ${annSummary.mepCount}`;

    y = ensureSpace(doc, y, 13);
    doc.setFillColor(...COLORS.emeraldSoft);
    doc.setDrawColor(...COLORS.emerald);
    doc.setLineWidth(0.25);
    doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, 10, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...COLORS.navy);
    doc.text(s(summaryLine), MARGIN_X + 4, y + 6.3);
    y += 13;

    // 5.1 Planos 2D vectoriales automáticos por planta (página dedicada por planta)
    data.floorplanAnnex.vectorFloorPlans.forEach((plan, planIdx) => {
      y = drawVectorFloorPlan2D(doc, plan, y, planIdx > 0);
    });

    // 5.2 Alzados gráficos de pared con rozas, tuberías y tabla de replanteo (2 por página)
    if (data.floorplanAnnex.vectorElevations.length > 0) {
      if (data.floorplanAnnex.vectorFloorPlans.length > 0) {
        doc.addPage();
        y = MARGIN_TOP;
      }
      y = drawSectionHeading(
        doc,
        'Alzados Gráficos de Pared, Rozas y Replanteo para el Operario',
        y,
        COLORS.emerald
      );
      y = drawElevationColorLegend(doc, y);
      for (const elev of data.floorplanAnnex.vectorElevations) {
        y = drawVectorWallElevationCard(doc, elev, y);
      }
    } else if (data.floorplanAnnex.wallStakeoutRows.length > 0) {
      y = ensureSpace(doc, y, 18);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...COLORS.navy);
      doc.text(
        'Tabla de Replanteo por Pared (Cotas desde esquina izquierda y suelo)',
        MARGIN_X,
        y + 3
      );
      y += 6;

      const stakeoutBody: RowInput[] = data.floorplanAnnex.wallStakeoutRows.map((row) => [
        s(`${row.floorName} · ${row.roomName} · ${row.wallLabel}`),
        s(row.ceilingModeLabel),
        s(row.elementLabel),
        s(row.circuitOrTubeSpec),
        s(`${row.xFromLeftCm} cm`),
        s(`${row.heightFromFloorCm} cm`),
      ]);

      y =
        runAutoTable(doc, {
          startY: y,
          head: [
            [
              'Pared / Estancia',
              'Techo',
              'Elemento',
              'Circuito / Tubo',
              'Desde esq. izq.',
              'Altura suelo',
            ],
          ],
          body: stakeoutBody,
          styles: { fontSize: 7.1, cellPadding: 1.6 },
          headStyles: { fillColor: COLORS.emerald, textColor: COLORS.white, fontStyle: 'bold' },
          columnStyles: {
            0: { cellWidth: 42, fontStyle: 'bold' },
            1: { cellWidth: 19, halign: 'center' },
            2: { cellWidth: 38 },
            3: { cellWidth: 'auto' },
            4: { cellWidth: 21, halign: 'right', fontStyle: 'bold' },
            5: { cellWidth: 20, halign: 'right', fontStyle: 'bold' },
          },
        }) + 5;
    }

    // 5.3 Capturas adicionales guardadas en la galería (3D Rayos X u otras vistas extra)
    if (data.floorplanAnnex.snapshots.length > 0) {
      y = drawSectionHeading(
        doc,
        'Vistas 3D Rayos X y Capturas Adicionales de Galería',
        y,
        COLORS.emerald
      );
      for (const snap of data.floorplanAnnex.snapshots) {
        y = drawFloorplanSnapshotCard(
          doc,
          snap,
          y,
          COLORS.emerald,
          `${data.meta.referenceNumber} · Vista técnica de obra (sin precios)`
        );
      }
    }
  }

  applyFootersToAllPages(
    doc,
    data.meta,
    'HOJA DE OBRA OPERARIOS — SIN PRECIOS',
    { text: data.noPriceNotice, color: COLORS.emerald }
  );

  return finalizeResult(
    doc,
    'work_order',
    buildSafeFilename(data.meta.referenceNumber, 'Hoja_Obra', 'pdf')
  );
}

// ── DESCARGA Y PREVISUALIZACIÓN SEGURA CON BLOB URL ─────────────────────────

export function downloadPdfResult(result: GeneratedPdfResult): void {
  const url = URL.createObjectURL(result.blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = result.filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function createPdfPreviewUrl(result: GeneratedPdfResult): string {
  return URL.createObjectURL(result.blob);
}

export function revokePdfPreviewUrl(url: string | null): void {
  if (url) {
    URL.revokeObjectURL(url);
  }
}
