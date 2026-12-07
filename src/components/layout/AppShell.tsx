import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Plus,
  CheckCircle2,
  Clock,
  AlertCircle,
  Wrench,
  Lock,
  Unlock,
} from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';
import { Stepper } from './Stepper';
import { Step1ProjectAgents } from '../steps/Step1ProjectAgents';
import { Step2ScopeWorksheet } from '../steps/Step2ScopeWorksheet';
import { Step3MarginsAndTax } from '../steps/Step3MarginsAndTax';
import { Step4TechnicalAudit } from '../steps/Step4TechnicalAudit';
import { Step5PdfExport } from '../steps/Step5PdfExport';
import { AdminModal, type AdminTabId } from '../modals/AdminModal';
import type { Estimate, InstallerAgent } from '../../types/domain';
import {
  LocalEstimateRepository,
  LocalSettingsRepository,
} from '../../services/storage/local-repository';
import { LocalAdminSettingsService } from '../../services/storage/admin-settings';
import { applyAdminCostsToEstimate } from '../../lib/catalog/base-catalog';

const estimateRepo = new LocalEstimateRepository();
const settingsRepo = new LocalSettingsRepository();
const adminService = new LocalAdminSettingsService();

const ACTIVE_ESTIMATE_KEY = 'ribax_active_estimate_id';

function createEmptyEstimate(defaultInstaller?: InstallerAgent): Estimate {
  const now = new Date();
  const year = now.getFullYear();
  const randomSuffix = Math.floor(Math.random() * 900 + 100);

  return {
    id: `est-${Date.now()}`,
    version: 1,
    status: 'draft',
    project: {
      id: `proj-${Date.now()}`,
      referenceNumber: `PRE-${year}-${randomSuffix}`,
      title: '',
      description: '',
      siteAddress: '',
      city: '',
      postalCode: '',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      validUntilDays: 30,
    },
    client: {
      id: `cli-${Date.now()}`,
      name: '',
      nifCif: '',
      email: '',
      phone: '',
      address: '',
      city: '',
      postalCode: '',
    },
    installer: defaultInstaller ?? {
      id: `inst-${Date.now()}`,
      companyName: '',
      cif: '',
      installerNumber: '',
      specialties: ['electricidad', 'fontaneria', 'climatizacion'],
      email: '',
      phone: '',
      address: '',
      city: '',
      postalCode: '',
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
      commercialDiscountPercentage: 0,
      commercialDiscountAmount: 0,
      aeatIsNaturalPersonOrCommunity: true,
      aeatDwellingOverTwoYears: true,
    },
  };
}

export function AppShell() {
  const [currentStep, setCurrentStep] = useState(1);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [isLoading, setIsLoading] = useState(true);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [adminInitialTab, setAdminInitialTab] = useState<AdminTabId>('companies');
  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);
  const [isInstallerLocked, setIsInstallerLocked] = useState(false);
  const [adminSettingsVersion, setAdminSettingsVersion] = useState(0);
  const [installerCompanies, setInstallerCompanies] = useState<InstallerAgent[]>([]);
  const [defaultInstallerCompanyId, setDefaultInstallerCompanyId] = useState<string | null>(null);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const openAdminAtTab = useCallback((tab: AdminTabId) => {
    setAdminInitialTab(tab);
    setIsAdminModalOpen(true);
  }, []);

  // Load active estimate from IndexedDB on startup
  useEffect(() => {
    async function init() {
      try {
        setIsLoading(true);
        const settings = await settingsRepo.getSettings();
        let adminSettings = await adminService.getAdminSettings();
        setIsInstallerLocked(adminSettings.lockInstallerCompanyData);

        // Migrate legacy defaultInstallerProfile into centralized Admin companies list once
        if (
          (adminSettings.installerCompanies?.length ?? 0) === 0 &&
          settings.defaultInstallerProfile?.companyName?.trim()
        ) {
          adminSettings = await adminService.saveInstallerCompany(
            settings.defaultInstallerProfile,
            true
          );
        }

        const companies = adminSettings.installerCompanies ?? [];
        const defId = adminSettings.defaultInstallerCompanyId ?? null;
        setInstallerCompanies(companies);
        setDefaultInstallerCompanyId(defId);

        const defaultCompany =
          (defId ? companies.find((c) => c.id === defId) : undefined) ??
          companies[0] ??
          settings.defaultInstallerProfile;

        const activeId = typeof localStorage !== 'undefined' ? localStorage.getItem(ACTIVE_ESTIMATE_KEY) : null;

        let loaded: Estimate | null = null;
        if (activeId) {
          loaded = await estimateRepo.getById(activeId);
        }

        if (!loaded) {
          const list = await estimateRepo.listAll();
          if (list.length > 0) {
            loaded = list[list.length - 1];
          }
        }

        if (!loaded) {
          loaded = createEmptyEstimate(defaultCompany);
          await estimateRepo.save(loaded);
        } else if (
          !loaded.installer?.companyName?.trim() &&
          defaultCompany?.companyName?.trim()
        ) {
          loaded = {
            ...loaded,
            installer: { ...defaultCompany },
          };
          await estimateRepo.save(loaded);
        }

        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(ACTIVE_ESTIMATE_KEY, loaded.id);
        }
        setEstimate(loaded);
      } catch (err) {
        console.error('Error al inicializar repositorio local:', err);
        setEstimate((prev) => prev ?? createEmptyEstimate());
        setSaveStatus('error');
      } finally {
        setIsLoading(false);
      }
    }

    init();
  }, []);

  // Debounced auto-save function
  const triggerAutoSave = useCallback((est: Estimate) => {
    setSaveStatus('saving');
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }

    saveTimeoutRef.current = setTimeout(async () => {
      try {
        await estimateRepo.save(est);
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(ACTIVE_ESTIMATE_KEY, est.id);
        }
        setSaveStatus('saved');
      } catch (error) {
        console.error('Error al autoguardar presupuesto:', error);
        setSaveStatus('error');
      }
    }, 400);
  }, []);

  // Update estimate handler
  const handleUpdateEstimate = useCallback(
    (updater: (prev: Estimate) => Estimate) => {
      setEstimate((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        triggerAutoSave(next);
        return next;
      });
    },
    [triggerAutoSave]
  );

  // Save installer profile as default in settings
  const handleSaveInstallerAsDefault = async () => {
    if (!estimate) return;
    try {
      const currentSettings = await settingsRepo.getSettings();
      await settingsRepo.saveSettings({
        ...currentSettings,
        defaultInstallerProfile: estimate.installer,
      });
    } catch (err) {
      console.error('Error al guardar perfil de instalador:', err);
    }
  };

  // Replace active estimate (e.g. JSON backup import) and persist immediately
  const handleReplaceEstimate = useCallback(async (imported: Estimate) => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    setSaveStatus('saving');
    try {
      await estimateRepo.save(imported);
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ACTIVE_ESTIMATE_KEY, imported.id);
      }
      setEstimate(imported);
      setSaveStatus('saved');
    } catch (error) {
      console.error('Error al importar presupuesto en IndexedDB:', error);
      setSaveStatus('error');
      throw error;
    }
  }, []);

  // Start a new estimate
  const handleNewEstimate = async () => {
    const confirmMsg =
      '¿Deseas iniciar un nuevo presupuesto? El presupuesto actual quedará guardado en tu historial local.';
    if (typeof window !== 'undefined' && !window.confirm(confirmMsg)) {
      return;
    }

    const [settings, defaultAdminCompany] = await Promise.all([
      settingsRepo.getSettings(),
      adminService.getDefaultInstallerCompany(),
    ]);
    const newEst = createEmptyEstimate(
      defaultAdminCompany ?? settings.defaultInstallerProfile
    );
    await estimateRepo.save(newEst);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVE_ESTIMATE_KEY, newEst.id);
    }
    setEstimate(newEst);
    setCurrentStep(1);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  if (isLoading || !estimate) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-6">
        <div className="flex items-center gap-3 text-muted-foreground animate-pulse">
          <Clock className="w-5 h-5 animate-spin" />
          <span className="text-sm font-medium">Cargando base de datos local de presupuestos...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* CABECERA CORPORATIVA */}
      <header className="sticky top-0 z-30 bg-card/95 backdrop-blur-xs border-b border-border shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Logo y Marca */}
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-primary text-primary-foreground flex items-center justify-center font-bold text-lg shadow-xs">
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold tracking-tight text-base sm:text-lg">RIBAX</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold border border-primary/20">
                  Presupuestos V1
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground hidden sm:block">
                Electricidad • Fontanería • Climatización RITE / REBT / CTE
              </p>
            </div>
          </div>

          {/* Indicador de Guardado y Acciones */}
          <div className="flex items-center gap-2 sm:gap-4">
            {/* Estado de Guardado en IndexedDB */}
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {saveStatus === 'saving' && (
                <>
                  <Clock className="w-3.5 h-3.5 animate-spin text-amber-500" />
                  <span className="hidden md:inline text-amber-600 dark:text-amber-400 font-medium">Guardando...</span>
                </>
              )}
              {saveStatus === 'saved' && (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  <span className="hidden md:inline text-emerald-600 dark:text-emerald-400 font-medium">Guardado</span>
                </>
              )}
              {saveStatus === 'error' && (
                <>
                  <AlertCircle className="w-3.5 h-3.5 text-destructive" />
                  <span className="hidden md:inline text-destructive font-medium">Error al guardar</span>
                </>
              )}
            </div>

            {/* Botón Nuevo Presupuesto */}
            <button
              type="button"
              onClick={handleNewEstimate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring shadow-xs"
              title="Iniciar un nuevo presupuesto"
            >
              <Plus className="w-3.5 h-3.5 text-primary" />
              <span className="hidden sm:inline">Nuevo</span>
            </button>

            {/* Botón Admin Panel con PIN */}
            <button
              type="button"
              onClick={() => openAdminAtTab('companies')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring shadow-xs"
              title="Panel de Administración: Empresas, Catálogo, IA y Condiciones Legales"
            >
              {isAdminUnlocked ? (
                <>
                  <Unlock className="w-3.5 h-3.5 text-emerald-500" />
                  <span className="hidden sm:inline text-emerald-600 dark:text-emerald-400">Admin</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5 text-muted-foreground" />
                  <span className="hidden sm:inline">Admin</span>
                </>
              )}
            </button>

            {/* Conmutador de Modo Claro / Oscuro */}
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* STEPPER DE 5 PASOS */}
      <Stepper currentStep={currentStep} onSelectStep={setCurrentStep} />

      {/* CONTENIDO PRINCIPAL SEGÚN EL PASO */}
      <main className="flex-1">
        {currentStep === 1 && (
          <Step1ProjectAgents
            estimate={estimate}
            onUpdateEstimate={handleUpdateEstimate}
            onSaveInstallerAsDefault={handleSaveInstallerAsDefault}
            onNextStep={() => {
              setCurrentStep(2);
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            isAdminUnlocked={isAdminUnlocked}
            isInstallerLocked={isInstallerLocked}
            installerCompanies={installerCompanies}
            defaultInstallerCompanyId={defaultInstallerCompanyId}
            onOpenAdminCompanies={() => openAdminAtTab('companies')}
          />
        )}

        {currentStep === 2 && (
          <Step2ScopeWorksheet
            estimate={estimate}
            onUpdateEstimate={handleUpdateEstimate}
            onNextStep={() => {
              setCurrentStep(3);
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            onPrevStep={() => {
              setCurrentStep(1);
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            adminSettingsRefreshKey={adminSettingsVersion}
          />
        )}

        {currentStep === 3 && (
          <Step3MarginsAndTax
            estimate={estimate}
            onUpdateEstimate={handleUpdateEstimate}
            onPrevStep={() => {
              setCurrentStep(2);
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            onNextStep={() => {
              setCurrentStep(4);
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
          />
        )}

        {currentStep === 4 && (
          <Step4TechnicalAudit
            estimate={estimate}
            onUpdateEstimate={handleUpdateEstimate}
            onNavigateToStep={(stepId) => {
              setCurrentStep(stepId);
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            onPrevStep={() => {
              setCurrentStep(3);
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            onNextStep={() => {
              setCurrentStep(5);
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            onOpenAdminAi={() => openAdminAtTab('ai_security')}
            adminSettingsRefreshKey={adminSettingsVersion}
          />
        )}

        {currentStep === 5 && (
          <Step5PdfExport
            estimate={estimate}
            onReplaceEstimate={handleReplaceEstimate}
            onNavigateToStep={(stepId) => {
              setCurrentStep(stepId);
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            onPrevStep={() => {
              setCurrentStep(4);
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            adminSettingsRefreshKey={adminSettingsVersion}
          />
        )}
      </main>

      {/* PIE DE PÁGINA */}
      <footer className="border-t border-border bg-card py-4 px-6 text-center text-xs text-muted-foreground">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>RIBAX Presupuestos e Instalaciones • Arquitectura REA</span>
          <span>Presupuesto activo: <code className="font-mono text-foreground font-semibold">{estimate.project.referenceNumber}</code></span>
        </div>
      </footer>

      {/* MODAL DE ADMINISTRACIÓN CENTRALIZADO */}
      <AdminModal
        isOpen={isAdminModalOpen}
        onClose={() => {
          setIsAdminModalOpen(false);
          setAdminSettingsVersion((v) => v + 1);
        }}
        isAdminUnlocked={isAdminUnlocked}
        onUnlockSuccess={() => setIsAdminUnlocked(true)}
        onLock={() => setIsAdminUnlocked(false)}
        currentEstimate={estimate}
        initialTab={adminInitialTab}
        onUpdateEstimateTerms={(terms) => {
          handleUpdateEstimate((prev) => ({
            ...prev,
            legalTerms: terms,
          }));
          setAdminSettingsVersion((v) => v + 1);
        }}
        onLockInstallerChange={(locked) => {
          setIsInstallerLocked(locked);
        }}
        onCompaniesUpdated={(companies, defaultId) => {
          setInstallerCompanies(companies);
          setDefaultInstallerCompanyId(defaultId);
          setAdminSettingsVersion((v) => v + 1);

          const defaultCo =
            (defaultId ? companies.find((c) => c.id === defaultId) : undefined) ??
            companies[0];

          handleUpdateEstimate((prev) => {
            const matched = companies.find((c) => c.id === prev.installer.id);
            if (matched) {
              return { ...prev, installer: { ...matched } };
            }
            if (!prev.installer.companyName?.trim() && defaultCo) {
              return { ...prev, installer: { ...defaultCo } };
            }
            return prev;
          });
        }}
        onApplyCatalogToEstimate={(updatedSettings) => {
          const previewRes = applyAdminCostsToEstimate(estimate, updatedSettings, {
            restoreBaseCatalogPrices: true,
          });
          handleUpdateEstimate((prev) =>
            applyAdminCostsToEstimate(prev, updatedSettings, {
              restoreBaseCatalogPrices: true,
            }).estimate
          );
          setAdminSettingsVersion((v) => v + 1);
          return {
            updatedCount: previewRes.updatedCount,
            updatedComponentCount: previewRes.updatedComponentCount,
            averageDiscountPct: previewRes.averageDiscountPct,
          };
        }}
        onAiConfigUpdated={() => {
          setAdminSettingsVersion((v) => v + 1);
        }}
      />
    </div>
  );
}
