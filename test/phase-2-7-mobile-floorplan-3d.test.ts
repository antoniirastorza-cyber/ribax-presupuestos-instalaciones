import { afterEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import FloorplanSandboxApp from '../src/features/floorplan-sandbox/FloorplanSandboxApp';
import Floorplan3DView from '../src/features/floorplan-sandbox/components/Floorplan3DView';
import { createDemoFloorplanProject } from '../src/features/floorplan-sandbox/lib/importers';
import { computeFloorplanRouting } from '../src/features/floorplan-sandbox/lib/routing-engine';
import { validateFloorplanNormative } from '../src/features/floorplan-sandbox/lib/normative-rules';
import {
  computeCameraFraming,
  resolveWebGLRenderOptions,
} from '../src/features/floorplan-sandbox/lib/scene3d-builder';

const originalWindow = globalThis.window;

function mockWindowViewport(width: number, height: number) {
  (globalThis as unknown as { window: Record<string, unknown> }).window = {
    innerWidth: width,
    innerHeight: height,
    devicePixelRatio: width < 768 ? 3 : 2,
    location: { href: 'http://localhost:5173/', origin: 'http://localhost:5173', pathname: '/', search: '' },
    addEventListener: () => {},
    removeEventListener: () => {},
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  };
}

afterEach(() => {
  if (originalWindow === undefined) {
    delete (globalThis as unknown as { window?: unknown }).window;
  } else {
    globalThis.window = originalWindow;
  }
});

describe('Fase 2.7 — Experiencia móvil/tablet Modo B y Visor 3D WebGL', () => {
  it('calcula encuadre de cámara 3D automático para presets iso, top y front', () => {
    const iso = computeCameraFraming({
      center: { x: 4, y: 1.2, z: 3 },
      maxSpanM: 10,
      preset: 'iso',
    });
    expect(iso.target).toEqual({ x: 4, y: 1.2, z: 3 });
    expect(iso.position.x).toBeGreaterThan(4);
    expect(iso.position.y).toBeGreaterThan(5);
    expect(iso.position.z).toBeGreaterThan(3);

    const top = computeCameraFraming({
      center: { x: 4, z: 3 },
      maxSpanM: 10,
      preset: 'top',
    });
    expect(top.target).toEqual({ x: 4, y: 1, z: 3 });
    expect(top.position.x).toBe(4);
    expect(top.position.y).toBeGreaterThan(12);

    const front = computeCameraFraming({
      center: { x: 2, z: 2 },
      maxSpanM: 2,
      preset: 'front',
    });
    expect(front.position.x).toBe(2);
    expect(front.position.z).toBeGreaterThan(7);
  });

  it('aplica límites de rendimiento GPU WebGL en móvil (<768px), tablet táctil y escritorio', () => {
    const mobileOpts = resolveWebGLRenderOptions({
      viewportWidth: 390,
      isTouchDevice: true,
      devicePixelRatio: 3,
    });
    expect(mobileOpts.isMobileOrTouch).toBe(true);
    expect(mobileOpts.pixelRatio).toBe(1.5);
    expect(mobileOpts.powerPreference).toBe('default');
    expect(mobileOpts.enableShadows).toBe(false);

    const tabletOpts = resolveWebGLRenderOptions({
      viewportWidth: 820,
      isTouchDevice: true,
      devicePixelRatio: 2,
    });
    expect(tabletOpts.isMobileOrTouch).toBe(true);
    expect(tabletOpts.pixelRatio).toBe(1.5);
    expect(tabletOpts.powerPreference).toBe('default');
    expect(tabletOpts.enableShadows).toBe(true);

    const desktopOpts = resolveWebGLRenderOptions({
      viewportWidth: 1440,
      isTouchDevice: false,
      devicePixelRatio: 2,
    });
    expect(desktopOpts.isMobileOrTouch).toBe(false);
    expect(desktopOpts.pixelRatio).toBe(2);
    expect(desktopOpts.powerPreference).toBe('high-performance');
    expect(desktopOpts.enableShadows).toBe(true);
  });

  it('renderiza FloorplanSandboxApp sin errores en viewport móvil (390x844) con cinta deslizable, Herramientas y panel colapsado', () => {
    mockWindowViewport(390, 844);
    const demo = createDemoFloorplanProject();

    const html = renderToStaticMarkup(
      createElement(FloorplanSandboxApp, {
        embedded: true,
        initialProject: demo,
      })
    );

    expect(html).toContain('Herramientas');
    expect(html).toContain('2D + 3D');
    expect(html).toContain('Alzados Obra');
    expect(html).toContain('overflow-x-auto');
    expect(html).toContain('touch-pan-x');
    expect(html).toContain('Propiedades');
    expect(html).toContain('Normativa');
  });

  it('renderiza FloorplanSandboxApp y Floorplan3DView sin errores en viewport tablet (820x1180)', () => {
    mockWindowViewport(820, 1180);
    const demo = createDemoFloorplanProject();
    const floor = demo.floors[0];
    const rooms = demo.rooms.filter((r) => r.floorId === floor.id);
    const openings = demo.openings.filter((o) => o.floorId === floor.id);
    const mep = demo.mepElements.filter((m) => m.floorId === floor.id);
    const normative = validateFloorplanNormative(floor, rooms, openings, mep);
    const routing = computeFloorplanRouting(floor, rooms, openings, mep, 5);

    const sandboxHtml = renderToStaticMarkup(
      createElement(FloorplanSandboxApp, {
        embedded: true,
        initialProject: demo,
      })
    );
    expect(sandboxHtml).toContain('RIBAX Plano 2D');
    expect(sandboxHtml).toContain('Herramientas');

    const view3dHtml = renderToStaticMarkup(
      createElement(Floorplan3DView, {
        floor,
        rooms,
        openings,
        mepElements: mep,
        routingResult: routing,
        normativeAlerts: normative.alerts,
        layers: {
          grid: true,
          dimensions: true,
          openings: true,
          underlay: true,
          electricidad: true,
          fontaneria: true,
          climatizacion: true,
          routingElectricidad: true,
          routingFontaneria: true,
          routingClima: true,
          wetZones: true,
          lidarMesh: true,
        },
        selection: null,
        onSelect: () => {},
      })
    );
    expect(view3dHtml).toContain('min-h-[56dvh]');
  });
});
