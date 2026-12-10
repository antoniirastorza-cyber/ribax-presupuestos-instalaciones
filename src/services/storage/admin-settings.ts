import type { InstallerAgent, LegalTerms } from '../../types/domain';
import {
  DEFAULT_LABOR_ONLY_BY_ID,
  DEFAULT_LABOR_WITH_MATERIALS_BY_ID,
  type ActiveSupplierSelections,
  type BaseMarketOverridesMap,
  type CanonicalLaborRoleId,
  type SupplierCompany,
  type SupplierPriceMatrix,
} from '../../lib/catalog/base-catalog';
import { ROOM_PRESETS, type RoomPreset } from '../../lib/configurator/room-generator';

const ADMIN_STORAGE_KEY = 'ribax_admin_settings_v1';
const ADMIN_PIN_KEY = 'ribax_admin_pin_hash';

export interface LaborRateConfig {
  id: string;
  role: string; // 'Oficial 1ª Electricista', 'Oficial 1ª Fontanero', etc.
  hourlyRate: number; // €/h (compatibilidad = Obra + Materiales)
  rateWithMaterials?: number; // €/h Obra + Materiales
  rateLaborOnly?: number; // €/h Solo Mano de Obra
}

export interface MaterialOverrideConfig {
  id: string;
  resourceId: string;
  name: string;
  pvpPrice: number; // PVP list price
  discountPercent: number; // 0-100
  netCost: number; // computed: pvpPrice * (1 - discountPercent/100)
}

export const DEFAULT_LABOR_RATES: LaborRateConfig[] = [
  {
    id: 'lr-elec',
    role: 'Oficial 1ª Electricista',
    hourlyRate: 28.0,
    rateWithMaterials: 28.0,
    rateLaborOnly: 37.0,
  },
  {
    id: 'lr-font',
    role: 'Oficial 1ª Fontanero',
    hourlyRate: 27.5,
    rateWithMaterials: 27.5,
    rateLaborOnly: 36.0,
  },
  {
    id: 'lr-frig',
    role: 'Oficial 1ª Frigorista / Climatización',
    hourlyRate: 32.0,
    rateWithMaterials: 32.0,
    rateLaborOnly: 42.0,
  },
  {
    id: 'lr-ayud',
    role: 'Ayudante / Peón',
    hourlyRate: 22.0,
    rateWithMaterials: 22.0,
    rateLaborOnly: 28.0,
  },
];

export interface AdminSettings {
  lockInstallerCompanyData: boolean;
  legalTermsTemplate: LegalTerms;
  customPresets: RoomPreset[];
  laborRates: LaborRateConfig[];
  materialOverrides: MaterialOverrideConfig[];
  installerCompanies?: InstallerAgent[];
  defaultInstallerCompanyId?: string | null;
  suppliers?: SupplierCompany[];
  supplierPriceMatrix?: SupplierPriceMatrix;
  activeSupplierSelections?: ActiveSupplierSelections;
  baseMarketOverrides?: BaseMarketOverridesMap;
  updatedAt?: string;
}

export const DEFAULT_LEGAL_TERMS: LegalTerms = {
  validityDays: 30,
  equipmentWarrantyMonths: 36,
  workmanshipWarrantyMonths: 24,
  exclusions: [
    'Trabajos de albañilería, apertura/cierre de rozas estructurales, falso techo y reposición de alicatados.',
    'Pintura general de paramentos tras canalizaciones.',
    'Acometidas de compañía distribuidora y derechos de enganche oficiales.',
    'Tasas municipales, licencias de obra y fianzas de gestión de residuos.',
  ],
  paymentTerms:
    '40% a la firma del presupuesto en concepto de acopio de material; 40% al 50% de avance de ejecución; 20% a la finalización y entrega del certificado de instalación (Boletín / CIE).',
  extraWorksClause:
    'Cualquier modificación o partida no especificada en el presente presupuesto requerirá aprobación expresa y se facturará aparte conforme a tarifas vigentes.',
  customClauses: [],
};

const DEFAULT_ADMIN_SETTINGS: AdminSettings = {
  lockInstallerCompanyData: false,
  legalTermsTemplate: DEFAULT_LEGAL_TERMS,
  customPresets: [],
  laborRates: DEFAULT_LABOR_RATES,
  materialOverrides: [],
  installerCompanies: [],
  defaultInstallerCompanyId: null,
  suppliers: [],
  supplierPriceMatrix: {},
  activeSupplierSelections: {},
  baseMarketOverrides: {},
};

/**
 * Calculates SHA-256 hex hash using standard Web Crypto API
 */
export async function hashAdminPin(pin: string): Promise<string> {
  const trimmed = pin.trim();
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(trimmed);
    const buffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(buffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // Fallback for non-subtle crypto environments (e.g. Node tests if global crypto lacks subtle)
  // Simple non-reversible fallback representation
  let hash = 0;
  for (let i = 0; i < trimmed.length; i++) {
    hash = (hash << 5) - hash + trimmed.charCodeAt(i);
    hash |= 0;
  }
  return `fallback-${Math.abs(hash)}`;
}

const memoryStorage = new Map<string, string>();

function getStorageItem(key: string): string | null {
  if (typeof localStorage !== 'undefined') {
    return localStorage.getItem(key);
  }
  return memoryStorage.get(key) || null;
}

function setStorageItem(key: string, value: string): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(key, value);
  } else {
    memoryStorage.set(key, value);
  }
}

export class LocalAdminSettingsService {
  async isPinSet(): Promise<boolean> {
    return !!getStorageItem(ADMIN_PIN_KEY);
  }

  async setupPin(pin: string): Promise<void> {
    const hash = await hashAdminPin(pin);
    setStorageItem(ADMIN_PIN_KEY, hash);
  }

  async verifyPin(pin: string): Promise<boolean> {
    const storedHash = getStorageItem(ADMIN_PIN_KEY);
    if (!storedHash) return false;
    const computedHash = await hashAdminPin(pin);
    return storedHash === computedHash;
  }

  async changePin(currentPin: string, newPin: string): Promise<boolean> {
    const isValid = await this.verifyPin(currentPin);
    if (!isValid) return false;
    await this.setupPin(newPin);
    return true;
  }

  async getAdminSettings(): Promise<AdminSettings> {
    const raw = getStorageItem(ADMIN_STORAGE_KEY);
    if (!raw) return DEFAULT_ADMIN_SETTINGS;
    try {
      const parsed = JSON.parse(raw);
      const rawRates: LaborRateConfig[] = Array.isArray(parsed.laborRates)
        ? parsed.laborRates
        : DEFAULT_LABOR_RATES;
      const normalizedLaborRates: LaborRateConfig[] = rawRates.map((lr) => {
        const canonicalId = lr.id as CanonicalLaborRoleId;
        const withMat =
          lr.rateWithMaterials ??
          lr.hourlyRate ??
          DEFAULT_LABOR_WITH_MATERIALS_BY_ID[canonicalId] ??
          28;
        const laborOnly =
          lr.rateLaborOnly ?? DEFAULT_LABOR_ONLY_BY_ID[canonicalId] ?? 37;
        return {
          ...lr,
          hourlyRate: withMat,
          rateWithMaterials: withMat,
          rateLaborOnly: laborOnly,
        };
      });

      return {
        ...DEFAULT_ADMIN_SETTINGS,
        ...parsed,
        laborRates: normalizedLaborRates,
        legalTermsTemplate: {
          ...DEFAULT_LEGAL_TERMS,
          ...(parsed.legalTermsTemplate || {}),
        },
        installerCompanies: Array.isArray(parsed.installerCompanies)
          ? parsed.installerCompanies
          : [],
        defaultInstallerCompanyId:
          typeof parsed.defaultInstallerCompanyId === 'string'
            ? parsed.defaultInstallerCompanyId
            : null,
        suppliers: Array.isArray(parsed.suppliers) ? parsed.suppliers : [],
        supplierPriceMatrix:
          parsed.supplierPriceMatrix &&
          typeof parsed.supplierPriceMatrix === 'object'
            ? parsed.supplierPriceMatrix
            : {},
        activeSupplierSelections:
          parsed.activeSupplierSelections &&
          typeof parsed.activeSupplierSelections === 'object'
            ? parsed.activeSupplierSelections
            : {},
        baseMarketOverrides:
          parsed.baseMarketOverrides &&
          typeof parsed.baseMarketOverrides === 'object'
            ? parsed.baseMarketOverrides
            : {},
      };
    } catch {
      return DEFAULT_ADMIN_SETTINGS;
    }
  }

  async saveAdminSettings(
    settings: AdminSettings,
    options?: { preserveUpdatedAt?: boolean }
  ): Promise<void> {
    const nextSettings: AdminSettings = {
      ...settings,
      updatedAt:
        options?.preserveUpdatedAt && settings.updatedAt
          ? settings.updatedAt
          : new Date().toISOString(),
    };
    setStorageItem(ADMIN_STORAGE_KEY, JSON.stringify(nextSettings));
  }

  async getAllPresets(): Promise<RoomPreset[]> {
    const settings = await this.getAdminSettings();
    const custom = settings.customPresets || [];

    // Filter out builtin presets that might be overridden by custom ones
    const customIds = new Set(custom.map((c) => c.id));
    const nonOverriddenBuiltin = ROOM_PRESETS.filter((b) => !customIds.has(b.id));

    return [...nonOverriddenBuiltin, ...custom];
  }

  async saveCustomPreset(preset: RoomPreset): Promise<void> {
    const settings = await this.getAdminSettings();
    const existing = settings.customPresets || [];
    const updated = existing.filter((p) => p.id !== preset.id);
    updated.push(preset);

    await this.saveAdminSettings({
      ...settings,
      customPresets: updated,
    });
  }

  async deleteCustomPreset(presetId: string): Promise<void> {
    const settings = await this.getAdminSettings();
    const existing = settings.customPresets || [];
    const updated = existing.filter((p) => p.id !== presetId);

    await this.saveAdminSettings({
      ...settings,
      customPresets: updated,
    });
  }

  async listInstallerCompanies(): Promise<InstallerAgent[]> {
    const settings = await this.getAdminSettings();
    return settings.installerCompanies || [];
  }

  async getDefaultInstallerCompany(): Promise<InstallerAgent | null> {
    const settings = await this.getAdminSettings();
    const companies = settings.installerCompanies || [];
    if (companies.length === 0) return null;
    if (settings.defaultInstallerCompanyId) {
      const match = companies.find(
        (c) => c.id === settings.defaultInstallerCompanyId
      );
      if (match) return match;
    }
    return companies[0];
  }

  async saveInstallerCompany(
    company: InstallerAgent,
    setAsDefault = false
  ): Promise<AdminSettings> {
    const settings = await this.getAdminSettings();
    const existing = settings.installerCompanies || [];
    const idx = existing.findIndex((c) => c.id === company.id);
    const updatedCompanies =
      idx >= 0
        ? existing.map((c, i) => (i === idx ? company : c))
        : [...existing, company];

    const shouldBeDefault =
      setAsDefault ||
      updatedCompanies.length === 1 ||
      !settings.defaultInstallerCompanyId;

    const updatedSettings: AdminSettings = {
      ...settings,
      installerCompanies: updatedCompanies,
      defaultInstallerCompanyId: shouldBeDefault
        ? company.id
        : settings.defaultInstallerCompanyId,
    };
    await this.saveAdminSettings(updatedSettings);
    return updatedSettings;
  }

  async deleteInstallerCompany(companyId: string): Promise<AdminSettings> {
    const settings = await this.getAdminSettings();
    const existing = settings.installerCompanies || [];
    const updatedCompanies = existing.filter((c) => c.id !== companyId);

    let nextDefaultId = settings.defaultInstallerCompanyId ?? null;
    if (nextDefaultId === companyId) {
      nextDefaultId = updatedCompanies[0]?.id ?? null;
    }

    const updatedSettings: AdminSettings = {
      ...settings,
      installerCompanies: updatedCompanies,
      defaultInstallerCompanyId: nextDefaultId,
    };
    await this.saveAdminSettings(updatedSettings);
    return updatedSettings;
  }

  async setDefaultInstallerCompany(companyId: string): Promise<AdminSettings> {
    const settings = await this.getAdminSettings();
    const existing = settings.installerCompanies || [];
    const exists = existing.some((c) => c.id === companyId);
    const updatedSettings: AdminSettings = {
      ...settings,
      defaultInstallerCompanyId: exists
        ? companyId
        : settings.defaultInstallerCompanyId ?? null,
    };
    await this.saveAdminSettings(updatedSettings);
    return updatedSettings;
  }

  async reset(): Promise<void> {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(ADMIN_STORAGE_KEY);
      localStorage.removeItem(ADMIN_PIN_KEY);
    }
    memoryStorage.clear();
  }
}
