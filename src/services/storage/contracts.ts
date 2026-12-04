import type {
  Estimate,
  EconomicResource,
  ParametricAssembly,
  InstallerAgent,
  VatRegimeType,
} from '../../types/domain';

export interface AppSettings {
  defaultVatType: VatRegimeType;
  defaultOverheadPercentage: number; // 13%
  defaultProfitPercentage: number; // 6%
  defaultIndirectCostPercentage: number; // 5%
  geminiApiKey?: string;
  defaultInstallerProfile?: InstallerAgent;
}

export interface BackupData {
  version: string;
  exportedAt: string;
  estimates: Estimate[];
  materials: EconomicResource[];
  settings?: AppSettings;
}

export interface IEstimateRepository {
  getById(id: string): Promise<Estimate | null>;
  listAll(): Promise<Estimate[]>;
  save(estimate: Estimate): Promise<void>;
  delete(id: string): Promise<void>;
}

export interface IMaterialRepository {
  listAll(): Promise<EconomicResource[]>;
  search(query: string): Promise<EconomicResource[]>;
  save(resource: EconomicResource): Promise<void>;
  saveBatch(resources: EconomicResource[]): Promise<void>;
}

export interface IAssemblyRepository {
  listAll(): Promise<ParametricAssembly[]>;
  getById(id: string): Promise<ParametricAssembly | null>;
  save(assembly: ParametricAssembly): Promise<void>;
}

export interface ISettingsRepository {
  getSettings(): Promise<AppSettings>;
  saveSettings(settings: AppSettings): Promise<void>;
}

export interface IBackupService {
  exportBackup(): Promise<BackupData>;
  importBackup(data: BackupData): Promise<void>;
}
