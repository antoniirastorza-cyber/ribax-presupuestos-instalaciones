export interface LocationLike {
  origin: string;
  pathname: string;
}

function resolveLocation(explicit?: LocationLike): LocationLike {
  if (explicit) {
    return explicit;
  }
  if (typeof window !== 'undefined' && window.location) {
    return {
      origin: window.location.origin,
      pathname: window.location.pathname,
    };
  }
  return {
    origin: 'http://localhost',
    pathname: '/',
  };
}

/**
 * Construye la URL base de la aplicación preservando el subdirectorio
 * (ej. `/ribax-presupuestos-instalaciones/` en GitHub Pages).
 */
export function buildAppBaseUrl(locationLike?: LocationLike): string {
  const { origin, pathname } = resolveLocation(locationLike);
  const safePath = pathname && pathname.startsWith('/') ? pathname : `/${pathname || ''}`;
  try {
    const url = new URL(`${origin}${safePath}`);
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return `${origin}${safePath || '/'}`;
  }
}

/**
 * Construye la URL de acceso directo al editor 2D/3D (`?sandbox=floorplan`)
 * preservando el subdirectorio actual de despliegue (GitHub Pages o raíz local).
 */
export function buildFloorplanSandboxUrl(locationLike?: LocationLike): string {
  const baseUrl = buildAppBaseUrl(locationLike);
  try {
    const url = new URL(baseUrl);
    url.searchParams.set('sandbox', 'floorplan');
    return url.toString();
  } catch {
    const sep = baseUrl.includes('?') ? '&' : '?';
    return `${baseUrl}${sep}sandbox=floorplan`;
  }
}
