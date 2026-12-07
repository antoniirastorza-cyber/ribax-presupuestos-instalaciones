export interface SnapshotMetadata {
  floorName: string;
  areaM2?: number;
  title?: string;
}

const LEGEND_ITEMS = [
  { label: 'Alumbrado C1', color: '#d97706' },
  { label: 'Fuerza C2', color: '#2563eb' },
  { label: 'Agua Fría (AF)', color: '#06b6d4' },
  { label: 'Agua Caliente (ACS)', color: '#dc2626' },
  { label: 'Desagüe PVC', color: '#7c3aed' },
  { label: 'Clima', color: '#10b981' },
];

function drawHeaderAndLegend(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  headerH: number,
  footerH: number,
  meta: SnapshotMetadata,
  modeLabel: string
) {
  // Cabecera limpia
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, headerH);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `RIBAX · ${meta.title || meta.floorName} (${modeLabel})`,
    28,
    38
  );

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '16px ui-monospace, SFMono-Regular, monospace';
  const infoRight =
    meta.areaM2 !== undefined
      ? `${meta.areaM2.toFixed(2)} m² · ${new Date().toLocaleDateString('es-ES')}`
      : new Date().toLocaleDateString('es-ES');
  const textWidth = ctx.measureText(infoRight).width;
  ctx.fillText(infoRight, width - textWidth - 28, 37);

  // Pie con leyenda compacta
  const footerY = height - footerH;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, footerY, width, footerH);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, footerY);
  ctx.lineTo(width, footerY);
  ctx.stroke();

  let cursorX = 28;
  const itemY = footerY + 28;
  ctx.font = '600 15px system-ui, -apple-system, sans-serif';
  for (const item of LEGEND_ITEMS) {
    ctx.fillStyle = item.color;
    ctx.fillRect(cursorX, itemY - 12, 18, 12);
    ctx.fillStyle = '#1e293b';
    ctx.fillText(item.label, cursorX + 24, itemY - 1);
    cursorX += ctx.measureText(item.label).width + 54;
  }
}

function replaceCssVarsForLightPrint(svgMarkup: string): string {
  return svgMarkup
    .replaceAll('hsl(var(--primary))', '#2563eb')
    .replaceAll('hsl(var(--foreground))', '#0f172a')
    .replaceAll('hsl(var(--background))', '#ffffff')
    .replaceAll('hsl(var(--card))', '#ffffff')
    .replaceAll('hsl(var(--border))', '#cbd5e1')
    .replaceAll('hsl(var(--muted-foreground))', '#475569')
    .replaceAll('class="fill-foreground', 'fill="#0f172a" class="fill-foreground')
    .replaceAll('class="fill-muted-foreground', 'fill="#475569" class="fill-muted-foreground')
    .replaceAll('class="fill-card stroke-border"', 'fill="#ffffff" stroke="#cbd5e1"')
    .replaceAll('class="fill-background"', 'fill="#ffffff"')
    .replaceAll('class="fill-primary', 'fill="#2563eb" class="fill-primary');
}

/**
 * Captura el lienzo SVG 2D actual a PNG de alta resolución (escala 2x) con fondo claro y leyenda.
 */
export async function capture2DSvgToPng(
  svgElement: SVGSVGElement,
  metadata: SnapshotMetadata
): Promise<string> {
  const rect = svgElement.getBoundingClientRect();
  const baseW = Math.max(900, Math.round(rect.width || 1200));
  const baseH = Math.max(600, Math.round(rect.height || 760));
  const scale = 2;
  const headerH = 58;
  const footerH = 44;

  const clone = svgElement.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(baseW));
  clone.setAttribute('height', String(baseH));
  clone.style.color = '#334155';

  const serialized = replaceCssVarsForLightPrint(
    new XMLSerializer().serializeToString(clone)
  );
  const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo rasterizar el plano 2D SVG.'));
      el.src = blobUrl;
    });

    const outW = baseW * scale;
    const outH = baseH * scale + headerH + footerH;
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Contexto Canvas 2D no disponible.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, 0, headerH, outW, baseH * scale);
    drawHeaderAndLegend(ctx, outW, outH, headerH, footerH, metadata, 'Plano 2D');

    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

/**
 * Captura el canvas WebGL 3D actual a PNG nítido con cabecera y leyenda de instalaciones.
 */
export async function capture3DCanvasToPng(
  canvasElement: HTMLCanvasElement,
  metadata: SnapshotMetadata
): Promise<string> {
  const srcW = Math.max(800, canvasElement.width || 1280);
  const srcH = Math.max(500, canvasElement.height || 720);
  const headerH = 58;
  const footerH = 44;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = srcW;
  outCanvas.height = srcH + headerH + footerH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) throw new Error('Contexto Canvas 2D no disponible.');

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
  ctx.drawImage(canvasElement, 0, headerH, srcW, srcH);
  drawHeaderAndLegend(ctx, outCanvas.width, outCanvas.height, headerH, footerH, metadata, 'Vista 3D Rayos X');

  return outCanvas.toDataURL('image/png');
}

/**
 * Captura un esquema SVG frontal de Alzado de Pared a PNG de alta resolución (escala 2x)
 * con cabecera y leyenda para su futura inserción en _Hoja_Obra.pdf (Fase 2.4).
 */
export async function captureElevationSvgToPng(
  svgElement: SVGSVGElement,
  metadata: SnapshotMetadata,
  wallTitle: string
): Promise<string> {
  const rect = svgElement.getBoundingClientRect();
  const vb = svgElement.viewBox?.baseVal;
  const baseW = Math.max(840, Math.round(rect.width || vb?.width || 960));
  const baseH = Math.max(400, Math.round(rect.height || vb?.height || 460));
  const scale = 2;
  const headerH = 58;
  const footerH = 44;

  const clone = svgElement.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(baseW));
  clone.setAttribute('height', String(baseH));
  clone.style.color = '#334155';

  const serialized = replaceCssVarsForLightPrint(
    new XMLSerializer().serializeToString(clone)
  );
  const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo rasterizar el alzado SVG.'));
      el.src = blobUrl;
    });

    const outW = baseW * scale;
    const outH = baseH * scale + headerH + footerH;
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Contexto Canvas 2D no disponible.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, 0, headerH, outW, baseH * scale);
    drawHeaderAndLegend(
      ctx,
      outW,
      outH,
      headerH,
      footerH,
      metadata,
      `Alzado · ${wallTitle}`
    );

    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

export function downloadPngDataUrl(dataUrl: string, fileName: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  link.click();
}
