/**
 * Pure and browser-safe helpers to validate, resize and embed company logos
 * into Local-First storage (Base64 Data URL) and jsPDF headers without distortion.
 */

export const SUPPORTED_LOGO_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
] as const;

export const MAX_LOGO_INPUT_BYTES = 5 * 1024 * 1024; // 5 MB raw upload limit

export interface ContainedSize {
  width: number;
  height: number;
}

export interface ProcessedLogoResult {
  dataUrl: string;
  widthPx: number;
  heightPx: number;
}

/**
 * Calculates aspect-ratio-preserving dimensions inside a bounding box.
 */
export function calculateContainedSize(
  srcWidth: number,
  srcHeight: number,
  maxWidth: number,
  maxHeight: number
): ContainedSize {
  const safeMaxW = maxWidth > 0 ? maxWidth : 1;
  const safeMaxH = maxHeight > 0 ? maxHeight : 1;
  const safeW = Number.isFinite(srcWidth) && srcWidth > 0 ? srcWidth : safeMaxW;
  const safeH = Number.isFinite(srcHeight) && srcHeight > 0 ? srcHeight : safeMaxH;

  const scale = Math.min(safeMaxW / safeW, safeMaxH / safeH);
  const finalScale = Number.isFinite(scale) && scale > 0 ? scale : 1;

  return {
    width: Math.max(1, Number((safeW * finalScale).toFixed(2))),
    height: Math.max(1, Number((safeH * finalScale).toFixed(2))),
  };
}

/**
 * Detects whether a Data URL is a PNG or JPEG image supported by jsPDF.addImage.
 */
export function detectJsPdfImageFormat(
  dataUrl?: string | null
): 'PNG' | 'JPEG' | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const trimmed = dataUrl.trim();
  if (/^data:image\/png;base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return 'PNG';
  }
  if (/^data:image\/jpe?g;base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return 'JPEG';
  }
  return null;
}

function isSupportedLogoMime(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (
    SUPPORTED_LOGO_MIME_TYPES.includes(
      mime as (typeof SUPPORTED_LOGO_MIME_TYPES)[number]
    )
  ) {
    return true;
  }
  return /\.(png|jpe?g|webp|svg)$/i.test(file.name);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('No se pudo leer el archivo de imagen.'));
      }
    };
    reader.onerror = () => reject(new Error('Error al leer el archivo de logo.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error('El archivo no contiene una imagen válida.'));
    img.src = src;
  });
}

/**
 * Validates, resizes proportionally in-browser via Canvas, and compresses
 * a company logo file to a compact Base64 PNG/JPEG Data URL safe for IndexedDB/localStorage and jsPDF.
 */
export async function processLogoFileToDataUrl(
  file: File,
  options: {
    maxWidthPx?: number;
    maxHeightPx?: number;
    maxBase64Bytes?: number;
  } = {}
): Promise<ProcessedLogoResult> {
  if (!isSupportedLogoMime(file)) {
    throw new Error(
      'Formato no soportado. Usa una imagen PNG, JPG, WebP o SVG.'
    );
  }
  if (file.size > MAX_LOGO_INPUT_BYTES) {
    throw new Error('El archivo de logo supera el límite de 5 MB.');
  }

  const maxWidthPx = options.maxWidthPx ?? 360;
  const maxHeightPx = options.maxHeightPx ?? 140;
  const maxBase64Bytes = options.maxBase64Bytes ?? 120 * 1024;

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  const naturalW = img.naturalWidth || img.width || maxWidthPx;
  const naturalH = img.naturalHeight || img.height || maxHeightPx;
  const target = calculateContainedSize(naturalW, naturalH, maxWidthPx, maxHeightPx);
  const widthPx = Math.max(1, Math.round(target.width));
  const heightPx = Math.max(1, Math.round(target.height));

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('El navegador no pudo inicializar el lienzo para procesar el logo.');
  }

  ctx.clearRect(0, 0, widthPx, heightPx);
  ctx.drawImage(img, 0, 0, widthPx, heightPx);

  let outputDataUrl = canvas.toDataURL('image/png');
  if (outputDataUrl.length > maxBase64Bytes) {
    // Re-encode with white background as compact JPEG to keep LocalStorage/IndexedDB lean
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, widthPx, heightPx);
    outputDataUrl = canvas.toDataURL('image/jpeg', 0.85);
  }

  return {
    dataUrl: outputDataUrl,
    widthPx,
    heightPx,
  };
}
