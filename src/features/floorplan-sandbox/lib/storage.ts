import { openDB, type IDBPDatabase } from 'idb';
import type { FloorplanProject } from '../types/floorplan';
import {
  needsFloorplanNormalization,
  normalizeFloorplanProject,
} from './floorplan-normalizer';
import { createEmptyFloorplanProject } from './importers';

export const SANDBOX_STORAGE_KEY = 'ribax_floorplan_sandbox_v2';
const IDB_NAME = 'ribax_floorplan_sandbox_db';
const IDB_STORE = 'projects';
const IDB_RECORD_KEY = 'active_project';

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(IDB_NAME, 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      },
    });
  }
  return dbPromise;
}

export async function saveFloorplanProject(project: FloorplanProject): Promise<void> {
  const payload = JSON.stringify({
    ...project,
    updatedAt: new Date().toISOString(),
  });

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SANDBOX_STORAGE_KEY, payload);
    }
  } catch {
    // Si una imagen de calco excede localStorage, persistir en IndexedDB sin fallar
  }

  try {
    if (typeof indexedDB !== 'undefined') {
      const db = await getDb();
      await db.put(IDB_STORE, payload, IDB_RECORD_KEY);
    }
  } catch {
    // Fallback silencioso en entornos sin IndexedDB (p.ej. tests Node)
  }
}

export async function loadFloorplanProject(): Promise<FloorplanProject> {
  try {
    if (typeof indexedDB !== 'undefined') {
      const db = await getDb();
      const rawIdb = await db.get(IDB_STORE, IDB_RECORD_KEY);
      if (typeof rawIdb === 'string') {
        const parsed = JSON.parse(rawIdb) as unknown;
        if (parsed && typeof parsed === 'object') {
          return needsFloorplanNormalization(parsed)
            ? normalizeFloorplanProject(parsed)
            : (parsed as FloorplanProject);
        }
      }
    }
  } catch {
    // Continuar con localStorage
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(SANDBOX_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object') {
          return needsFloorplanNormalization(parsed)
            ? normalizeFloorplanProject(parsed)
            : (parsed as FloorplanProject);
        }
      }
    }
  } catch {
    // Devolver proyecto limpio
  }

  return createEmptyFloorplanProject();
}

export async function clearFloorplanStorage(): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SANDBOX_STORAGE_KEY);
    }
  } catch {
    // noop
  }
  try {
    if (typeof indexedDB !== 'undefined') {
      const db = await getDb();
      await db.delete(IDB_STORE, IDB_RECORD_KEY);
    }
  } catch {
    // noop
  }
}
