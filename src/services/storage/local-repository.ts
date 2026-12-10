import { openDB, type IDBPDatabase } from 'idb';
import type {
  Estimate,
  EconomicResource,
  ParametricAssembly,
} from '../../types/domain';
import type {
  AppSettings,
  BackupData,
  IEstimateRepository,
  IMaterialRepository,
  IAssemblyRepository,
  ISettingsRepository,
  IBackupService,
} from './contracts';
import { BUILTIN_ASSEMBLIES } from '../../lib/math/assembly-expansion';

const DB_NAME = 'ribax_presupuestos_db';
const DB_VERSION = 1;

interface RibaxDBSchema {
  estimates: { key: string; value: Estimate };
  materials: { key: string; value: EconomicResource };
  assemblies: { key: string; value: ParametricAssembly };
  settings: { key: string; value: AppSettings };
}

// In-memory fallback for environments without IndexedDB (e.g. Node / unit tests)
class MemoryStore {
  estimates = new Map<string, Estimate>();
  materials = new Map<string, EconomicResource>();
  assemblies = new Map<string, ParametricAssembly>();
  settings: AppSettings = {
    defaultVatType: 'general_21',
    defaultOverheadPercentage: 13,
    defaultProfitPercentage: 6,
    defaultIndirectCostPercentage: 5,
  };

  constructor() {
    for (const a of BUILTIN_ASSEMBLIES) {
      this.assemblies.set(a.id, a);
    }
  }
}

const globalMemoryStore = new MemoryStore();

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

async function getDb(): Promise<IDBPDatabase<RibaxDBSchema> | null> {
  if (!isIndexedDbAvailable()) return null;
  try {
    return await openDB<RibaxDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('estimates')) {
          db.createObjectStore('estimates', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('materials')) {
          db.createObjectStore('materials', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('assemblies')) {
          db.createObjectStore('assemblies', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings');
        }
      },
    });
  } catch {
    return null;
  }
}

// ── ESTIMATES REPOSITORY ───────────────────────────────────────────────────

function getEstimateSortTime(est: Estimate): number {
  const raw = est.project?.updatedAt || est.project?.createdAt || '';
  const ts = Date.parse(raw);
  return Number.isNaN(ts) ? 0 : ts;
}

export function buildDuplicatedEstimate(
  source: Estimate,
  existingReferenceNumbers: string[] = []
): Estimate {
  const cloned = JSON.parse(JSON.stringify(source)) as Estimate;
  const nowIso = new Date().toISOString();
  const year = new Date().getFullYear();
  const usedRefs = new Set(
    existingReferenceNumbers.map((r) => r.trim().toUpperCase())
  );

  let nextRef = '';
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const suffix = Math.floor(Math.random() * 900 + 100);
    const candidate = `PRE-${year}-${suffix}`;
    if (!usedRefs.has(candidate)) {
      nextRef = candidate;
      break;
    }
  }
  if (!nextRef) {
    nextRef = `PRE-${year}-${Date.now().toString().slice(-4)}`;
  }

  const randId = Math.floor(Math.random() * 10000);
  const stamp = Date.now();
  const rawTitle = (cloned.project?.title || '').trim();
  const nextTitle = rawTitle
    ? rawTitle.endsWith('(Copia)')
      ? rawTitle
      : `${rawTitle} (Copia)`
    : '';

  return {
    ...cloned,
    id: `est-${stamp}-${randId}`,
    version: 1,
    status: 'draft',
    lastActiveStep: cloned.lastActiveStep ?? 1,
    project: {
      ...cloned.project,
      id: `proj-${stamp}-${randId}`,
      referenceNumber: nextRef,
      title: nextTitle,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  };
}

export class LocalEstimateRepository implements IEstimateRepository {
  async getById(id: string): Promise<Estimate | null> {
    const db = await getDb();
    if (db) {
      const item = await db.get('estimates', id);
      return item ?? null;
    }
    return globalMemoryStore.estimates.get(id) ?? null;
  }

  async listAll(): Promise<Estimate[]> {
    const db = await getDb();
    if (db) {
      return await db.getAll('estimates');
    }
    return Array.from(globalMemoryStore.estimates.values());
  }

  async listEstimates(): Promise<Estimate[]> {
    const all = await this.listAll();
    return [...all].sort(
      (a, b) => getEstimateSortTime(b) - getEstimateSortTime(a)
    );
  }

  async save(estimate: Estimate): Promise<void> {
    const db = await getDb();
    if (db) {
      await db.put('estimates', estimate);
    } else {
      globalMemoryStore.estimates.set(estimate.id, estimate);
    }
  }

  async duplicateEstimate(sourceId: string): Promise<Estimate | null> {
    const source = await this.getById(sourceId);
    if (!source) return null;
    const all = await this.listAll();
    const duplicated = buildDuplicatedEstimate(
      source,
      all.map((e) => e.project.referenceNumber)
    );
    await this.save(duplicated);
    return duplicated;
  }

  async updateEstimateStatus(
    id: string,
    status: Estimate['status']
  ): Promise<Estimate | null> {
    const target = await this.getById(id);
    if (!target) return null;
    const updated: Estimate = {
      ...target,
      status,
      project: {
        ...target.project,
        updatedAt: new Date().toISOString(),
      },
    };
    await this.save(updated);
    return updated;
  }

  async delete(id: string): Promise<void> {
    const db = await getDb();
    if (db) {
      await db.delete('estimates', id);
    } else {
      globalMemoryStore.estimates.delete(id);
    }
  }

  async deleteEstimate(id: string): Promise<void> {
    await this.delete(id);
  }
}

const defaultEstimateRepo = new LocalEstimateRepository();

export function listEstimates(
  repo: LocalEstimateRepository = defaultEstimateRepo
): Promise<Estimate[]> {
  return repo.listEstimates();
}

export function duplicateEstimate(
  sourceId: string,
  repo: LocalEstimateRepository = defaultEstimateRepo
): Promise<Estimate | null> {
  return repo.duplicateEstimate(sourceId);
}

export function updateEstimateStatus(
  id: string,
  status: Estimate['status'],
  repo: LocalEstimateRepository = defaultEstimateRepo
): Promise<Estimate | null> {
  return repo.updateEstimateStatus(id, status);
}

export function deleteEstimate(
  id: string,
  repo: LocalEstimateRepository = defaultEstimateRepo
): Promise<void> {
  return repo.deleteEstimate(id);
}

// ── MATERIALS REPOSITORY ───────────────────────────────────────────────────

export class LocalMaterialRepository implements IMaterialRepository {
  async listAll(): Promise<EconomicResource[]> {
    const db = await getDb();
    if (db) {
      return await db.getAll('materials');
    }
    return Array.from(globalMemoryStore.materials.values());
  }

  async search(query: string): Promise<EconomicResource[]> {
    const all = await this.listAll();
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter((m) =>
      m.name.toLowerCase().includes(q) ||
      m.code.toLowerCase().includes(q) ||
      (m.description?.toLowerCase().includes(q) ?? false)
    );
  }

  async save(resource: EconomicResource): Promise<void> {
    const db = await getDb();
    if (db) {
      await db.put('materials', resource);
    } else {
      globalMemoryStore.materials.set(resource.id, resource);
    }
  }

  async saveBatch(resources: EconomicResource[]): Promise<void> {
    const db = await getDb();
    if (db) {
      const tx = db.transaction('materials', 'readwrite');
      for (const res of resources) {
        await tx.store.put(res);
      }
      await tx.done;
    } else {
      for (const res of resources) {
        globalMemoryStore.materials.set(res.id, res);
      }
    }
  }
}

// ── ASSEMBLIES REPOSITORY ──────────────────────────────────────────────────

export class LocalAssemblyRepository implements IAssemblyRepository {
  async listAll(): Promise<ParametricAssembly[]> {
    const db = await getDb();
    if (db) {
      const items = await db.getAll('assemblies');
      if (items.length > 0) return items;
    }
    return Array.from(globalMemoryStore.assemblies.values());
  }

  async getById(id: string): Promise<ParametricAssembly | null> {
    const db = await getDb();
    if (db) {
      const item = await db.get('assemblies', id);
      if (item) return item;
    }
    return globalMemoryStore.assemblies.get(id) ?? null;
  }

  async save(assembly: ParametricAssembly): Promise<void> {
    const db = await getDb();
    if (db) {
      await db.put('assemblies', assembly);
    } else {
      globalMemoryStore.assemblies.set(assembly.id, assembly);
    }
  }
}

// ── SETTINGS REPOSITORY ────────────────────────────────────────────────────

export class LocalSettingsRepository implements ISettingsRepository {
  async getSettings(): Promise<AppSettings> {
    const db = await getDb();
    if (db) {
      const s = await db.get('settings', 'app_settings');
      if (s) return s;
    }
    return globalMemoryStore.settings;
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    const db = await getDb();
    if (db) {
      await db.put('settings', settings, 'app_settings');
    } else {
      globalMemoryStore.settings = settings;
    }
  }
}

// ── BACKUP SERVICE ─────────────────────────────────────────────────────────

export class LocalBackupService implements IBackupService {
  private estimateRepo: IEstimateRepository;
  private materialRepo: IMaterialRepository;
  private settingsRepo: ISettingsRepository;

  constructor(
    estimateRepo: IEstimateRepository,
    materialRepo: IMaterialRepository,
    settingsRepo: ISettingsRepository
  ) {
    this.estimateRepo = estimateRepo;
    this.materialRepo = materialRepo;
    this.settingsRepo = settingsRepo;
  }

  async exportBackup(): Promise<BackupData> {
    const [estimates, materials, settings] = await Promise.all([
      this.estimateRepo.listAll(),
      this.materialRepo.listAll(),
      this.settingsRepo.getSettings(),
    ]);

    return {
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      estimates,
      materials,
      settings,
    };
  }

  async importBackup(data: BackupData): Promise<void> {
    if (!data || !Array.isArray(data.estimates)) {
      throw new Error('Formato de copia de seguridad inválido');
    }

    for (const est of data.estimates) {
      await this.estimateRepo.save(est);
    }

    if (Array.isArray(data.materials)) {
      await this.materialRepo.saveBatch(data.materials);
    }

    if (data.settings) {
      await this.settingsRepo.saveSettings(data.settings);
    }
  }
}
