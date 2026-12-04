import { describe, it, expect, beforeEach } from 'vitest';
import {
  LocalEstimateRepository,
  LocalMaterialRepository,
  LocalSettingsRepository,
  LocalBackupService,
} from '../src/services/storage/local-repository';
import type { Estimate, MaterialResource } from '../src/types/domain';

describe('Repositorio Local Desacoplado REA (local-repository.ts)', () => {
  let estimateRepo: LocalEstimateRepository;
  let materialRepo: LocalMaterialRepository;
  let settingsRepo: LocalSettingsRepository;
  let backupService: LocalBackupService;

  beforeEach(() => {
    estimateRepo = new LocalEstimateRepository();
    materialRepo = new LocalMaterialRepository();
    settingsRepo = new LocalSettingsRepository();
    backupService = new LocalBackupService(estimateRepo, materialRepo, settingsRepo);
  });

  const dummyEstimate: Estimate = {
    id: 'est-2026-001',
    version: 1,
    status: 'draft',
    project: {
      id: 'proj-001',
      referenceNumber: 'OBRA-2026-101',
      title: 'Reforma integral vivienda calle Mayor',
      siteAddress: 'Calle Mayor 12, 3ºB',
      city: 'Madrid',
      postalCode: '28013',
      createdAt: '2026-11-23T00:00:00.000Z',
      updatedAt: '2026-11-23T00:00:00.000Z',
      validUntilDays: 30,
    },
    client: {
      id: 'cli-001',
      name: 'Carlos Mendoza',
      nifCif: '12345678Z',
      email: 'carlos@example.com',
      phone: '600112233',
      address: 'Calle Mayor 12',
      city: 'Madrid',
      postalCode: '28013',
    },
    installer: {
      id: 'inst-001',
      companyName: 'Instalaciones Técnicas Ribax S.L.',
      cif: 'B12345678',
      installerNumber: 'ELEC-28/9988',
      specialties: ['electricidad', 'climatizacion', 'fontaneria'],
      email: 'info@ribax.es',
      phone: '912345678',
      address: 'Polígono Industrial Nave 4',
      city: 'Getafe',
      postalCode: '28906',
    },
    chapters: [],
    financials: {
      directCost: 0,
      indirectCostPercentage: 5,
      indirectCostAmount: 0,
      overheadPercentage: 13,
      overheadAmount: 0,
      industrialProfitPercentage: 6,
      industrialProfitAmount: 0,
      netTaxBase: 0,
      vatType: 'general_21',
      vatPercentage: 21,
      vatAmount: 0,
      totalWithTax: 0,
      materialCostTotal: 0,
      materialCostRatio: 0,
      isAeatReduced10Valid: true,
      clientSuppliedMaterials: false,
    },
  };

  it('guarda, recupera y lista presupuestos respetando el contrato de dominio', async () => {
    await estimateRepo.save(dummyEstimate);

    const retrieved = await estimateRepo.getById('est-2026-001');
    expect(retrieved).toBeDefined();
    expect(retrieved?.project.title).toBe('Reforma integral vivienda calle Mayor');
    expect(retrieved?.client.nifCif).toBe('12345678Z');

    const list = await estimateRepo.listAll();
    expect(list.length).toBeGreaterThanOrEqual(1);
    expect(list.some((e) => e.id === 'est-2026-001')).toBe(true);
  });

  it('gestiona el catálogo de materiales y búsqueda por término', async () => {
    const mat: MaterialResource = {
      id: 'mat-test-1',
      code: 'TUB-MULTI-20',
      name: 'Tubo multicapa aislado 20mm',
      unit: 'm',
      discipline: 'fontaneria',
      kind: 'material',
      costPrice: 2.5,
      supplierDiscount: 10,
      wasteRatio: 1.05,
      brand: 'Barbi',
    };

    await materialRepo.save(mat);

    const searchResults = await materialRepo.search('multicapa');
    expect(searchResults.length).toBe(1);
    expect(searchResults[0].name).toContain('Tubo multicapa');
  });

  it('permite exportar e importar copias de respaldo JSON sin pérdida de datos', async () => {
    await estimateRepo.save(dummyEstimate);
    const backup = await backupService.exportBackup();

    expect(backup.version).toBe('1.0.0');
    expect(backup.estimates.length).toBeGreaterThanOrEqual(1);

    // Creamos un nuevo repositorio limpio y restauramos
    const cleanRepo = new LocalEstimateRepository();
    const cleanMaterialRepo = new LocalMaterialRepository();
    const cleanSettingsRepo = new LocalSettingsRepository();
    const cleanBackupService = new LocalBackupService(cleanRepo, cleanMaterialRepo, cleanSettingsRepo);

    await cleanBackupService.importBackup(backup);
    const restored = await cleanRepo.getById('est-2026-001');
    expect(restored).toBeDefined();
    expect(restored?.project.referenceNumber).toBe('OBRA-2026-101');
  });
});
