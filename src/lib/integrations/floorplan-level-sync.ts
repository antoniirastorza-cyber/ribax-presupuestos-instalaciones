import type { Estimate } from '../../types/domain';
import type { FloorLevel, FloorplanProject } from '../../features/floorplan-sandbox/types/floorplan';
import {
  needsFloorplanNormalization,
  normalizeFloorplanProject,
} from '../../features/floorplan-sandbox/lib/floorplan-normalizer';
import { createEmptyFloorplanProject } from '../../features/floorplan-sandbox/lib/importers';
import { loadFloorplanProject } from '../../features/floorplan-sandbox/lib/storage';

/**
 * Sincroniza los niveles definidos en el Paso 1 (`buildingStructure.levels`) hacia
 * las plantas de `FloorplanProject` sin borrar nunca estancias, huecos, MEP ni capturas
 * ya existentes en el plano.
 */
export function syncBuildingLevelsToFloorplan(
  estimate: Estimate,
  existingProject?: FloorplanProject
): FloorplanProject {
  const defaultCeilingHeightCm =
    estimate.project.buildingStructure?.propertyType === 'commercial_industrial' ? 320 : 260;

  const rawLevels = estimate.project.buildingStructure?.levels ?? [];
  const sortedLevels = [...rawLevels].sort((a, b) => a.orderIndex - b.orderIndex);

  const mappedLevels: FloorLevel[] =
    sortedLevels.length > 0
      ? sortedLevels.map((lvl, idx) => ({
          id: lvl.id,
          name: lvl.name.trim() || `Planta ${idx + 1}`,
          elevationOrder: idx,
          defaultCeilingHeightCm,
          routingMode: 'floor',
        }))
      : [
          {
            id: 'floor-pb',
            name: 'Planta Baja',
            elevationOrder: 0,
            defaultCeilingHeightCm,
            routingMode: 'floor',
          },
        ];

  if (!existingProject) {
    const base = createEmptyFloorplanProject();
    return {
      ...base,
      name: estimate.project.title?.trim() || base.name,
      activeFloorId: mappedLevels[0].id,
      floors: mappedLevels,
    };
  }

  const normalizedExisting = needsFloorplanNormalization(existingProject)
    ? normalizeFloorplanProject(
        existingProject,
        estimate.project.title?.trim() || 'Plano de Obra 2D'
      )
    : existingProject;

  const existingIds = new Set(normalizedExisting.floors.map((f) => f.id));
  const existingNames = new Set(
    normalizedExisting.floors.map((f) => f.name.trim().toLowerCase())
  );

  const appendedFloors: FloorLevel[] = [];
  let nextElevation = normalizedExisting.floors.reduce(
    (maxVal, fl) => Math.max(maxVal, fl.elevationOrder),
    -1
  );

  for (const lvl of mappedLevels) {
    const normName = lvl.name.trim().toLowerCase();
    if (existingIds.has(lvl.id) || existingNames.has(normName)) {
      continue;
    }
    nextElevation += 1;
    appendedFloors.push({
      ...lvl,
      elevationOrder: nextElevation,
    });
    existingIds.add(lvl.id);
    existingNames.add(normName);
  }

  if (appendedFloors.length === 0) {
    return normalizedExisting;
  }

  return {
    ...normalizedExisting,
    updatedAt: new Date().toISOString(),
    floors: [...normalizedExisting.floors, ...appendedFloors],
  };
}

/**
 * Carga un borrador existente en el Sandbox local (`ribax_floorplan_sandbox_v2` / IDB)
 * únicamente si contiene estancias, huecos o elementos MEP reales.
 */
export async function loadStandaloneSandboxDraft(): Promise<FloorplanProject | null> {
  try {
    const rawCandidate = await loadFloorplanProject();
    const candidate = needsFloorplanNormalization(rawCandidate)
      ? normalizeFloorplanProject(rawCandidate)
      : rawCandidate;
    if (
      candidate.rooms.length > 0 ||
      candidate.mepElements.length > 0 ||
      candidate.openings.length > 0
    ) {
      return candidate;
    }
    return null;
  } catch {
    return null;
  }
}

export async function hasStandaloneSandboxDraft(): Promise<boolean> {
  const draft = await loadStandaloneSandboxDraft();
  return draft !== null;
}
