import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Plus,
  CheckCircle2,
  Clock,
  AlertCircle,
  Wrench,
  Lock,
  Unlock,
  FolderOpen,
  Cloud,
  CloudOff,
  RefreshCw,
  LogOut,
  Settings,
  UserCheck,
  Users,
  ChevronDown,
} from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';
import { Stepper } from './Stepper';
import { AuthGateScreen } from '../auth/AuthGateScreen';
import { Step1ProjectAgents } from '../steps/Step1ProjectAgents';
import { Step2ScopeWorksheet } from '../steps/Step2ScopeWorksheet';
import { Step3MarginsAndTax } from '../steps/Step3MarginsAndTax';
import { Step4TechnicalAudit } from '../steps/Step4TechnicalAudit';
import { Step5PdfExport } from '../steps/Step5PdfExport';
import { AdminModal, type AdminTabId } from '../modals/AdminModal';
import { EstimatesManagerModal } from '../modals/EstimatesManagerModal';
import type {
  Estimate,
  EstimateStatus,
  EstimateStepNumber,
  InstallerAgent,
  UserProfileRecord,
} from '../../types/domain';
import {
  LocalEstimateRepository,
  LocalSettingsRepository,
} from '../../services/storage/local-repository';
import {
  LocalAdminSettingsService,
} from '../../services/storage/admin-settings';
import { applyAdminCostsToEstimate } from '../../lib/catalog/base-catalog';
import {
  assignEstimateOwnership,
  canEditAllEstimates,
  canEditEstimate,
  canEditSharedAdminConfig,
  canUserAccessAdminTab,
  canViewAllEstimates,
  deleteEstimateFromCloud,
  ensureUserProfileInCloud,
  filterEstimatesForUser,
  formatCloudAuthError,
  getStoredFirebaseConfig,
  getUserRoleLabel,
  normalizeEmail,
  pushAdminSettingsToCloud,
  pushEstimateToCloud,
  signInWithGoogleCloud,
  signOutCloud,
  subscribeToCloudAuth,
  switchGoogleAccountCloud,
  syncAllWithCloud,
  type CloudSyncStatus,
  type CloudUserProfile,
} from '../../lib/cloud/firebase-sync';
import {
  clearLocalOfflineSession,
  enterLocalOfflineSession,
  hasLocalOfflineSession,
  shouldShowAuthGate,
} from '../../lib/cloud/auth-gate';
import { cn } from '../../lib/utils';

const estimateRepo = new LocalEstimateRepository();
const settingsRepo = new LocalSettingsRepository();
const adminService = new LocalAdminSettingsService();

const ACTIVE_ESTIMATE_KEY = 'ribax_active_estimate_id';

function createEmptyEstimate(
  defaultInstaller?: InstallerAgent,
  owner?: { uid: string; email?: string | null; displayName?: string | null } | null
): Estimate {
  const now = new Date();
  const year = now.getFullYear();
  const randomSuffix = Math.floor(Math.random() * 900 + 100);

  return {
    id: `est-${Date.now()}`,
    version: 1,
    status: 'draft',
    lastActiveStep: 1,
    ...(owner
      ? {
          ownerUid: owner.uid,
          ownerEmail: normalizeEmail(owner.email) || undefined,
          ownerName:
            (owner.displayName ?? '').trim() ||
            normalizeEmail(owner.email) ||
            owner.uid,
        }
      : {}),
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
  const [currentStep, setCurrentStep] = useState<EstimateStepNumber>(1);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [savedEstimates, setSavedEstimates] = useState<Estimate[]>([]);
  const [isEstimatesModalOpen, setIsEstimatesModalOpen] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [isLoading, setIsLoading] = useState(true);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [adminInitialTab, setAdminInitialTab] = useState<AdminTabId>('companies');
  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);
  const [isInstallerLocked, setIsInstallerLocked] = useState(false);
  const [adminSettingsVersion, setAdminSettingsVersion] = useState(0);
  const [installerCompanies, setInstallerCompanies] = useState<InstallerAgent[]>([]);
  const [defaultInstallerCompanyId, setDefaultInstallerCompanyId] = useState<string | null>(null);

  // Cloud sync states (Firebase Auth + Firestore)
  const [cloudConfigVersion, setCloudConfigVersion] = useState(0);
  const [hasCloudConfig, setHasCloudConfig] = useState<boolean>(() =>
    Boolean(getStoredFirebaseConfig())
  );
  const [cloudUser, setCloudUser] = useState<CloudUserProfile | null>(null);
  const [cloudProfile, setCloudProfile] = useState<UserProfileRecord | null>(null);
  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus>(() =>
    getStoredFirebaseConfig() ? 'signed_out' : 'unconfigured'
  );
  const [cloudLastSyncedAt, setCloudLastSyncedAt] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [isCloudMenuOpen, setIsCloudMenuOpen] = useState(false);
  const [isMobileMoreMenuOpen, setIsMobileMoreMenuOpen] = useState(false);
  const [authReady, setAuthReady] = useState<boolean>(
    () => !getStoredFirebaseConfig()
  );
  const [localOfflineAccepted, setLocalOfflineAccepted] = useState<boolean>(() =>
    hasLocalOfflineSession()
  );
  const [isAuthBusy, setIsAuthBusy] = useState(false);

  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cloudPushTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const estimateRef = useRef<Estimate | null>(null);
  const cloudUserRef = useRef<CloudUserProfile | null>(null);
  const cloudProfileRef = useRef<UserProfileRecord | null>(null);
  const deletedEstimateIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    estimateRef.current = estimate;
  }, [estimate]);

  useEffect(() => {
    cloudUserRef.current = cloudUser;
  }, [cloudUser]);

  useEffect(() => {
    cloudProfileRef.current = cloudProfile;
  }, [cloudProfile]);

  const refreshSavedEstimates = useCallback(async () => {
    try {
      const list = await estimateRepo.listEstimates();
      setSavedEstimates(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const openAdminAtTab = useCallback((tab: AdminTabId) => {
    setAdminInitialTab(tab);
    setIsAdminModalOpen(true);
    setIsCloudMenuOpen(false);
    setIsMobileMoreMenuOpen(false);
  }, []);

  const scheduleCloudEstimatePush = useCallback((est: Estimate) => {
    const user = cloudUserRef.current;
    const profile = cloudProfileRef.current;
    if (!user || !profile || !profile.active || !getStoredFirebaseConfig()) return;
    if (!canEditEstimate(est, profile)) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setCloudStatus('offline');
      return;
    }

    if (cloudPushTimeoutRef.current) {
      clearTimeout(cloudPushTimeoutRef.current);
    }

    cloudPushTimeoutRef.current = setTimeout(async () => {
      try {
        setCloudStatus('syncing');
        await pushEstimateToCloud(profile, est);
        setCloudStatus('synced');
        setCloudLastSyncedAt(new Date().toISOString());
        setCloudError(null);
      } catch (err) {
        console.warn('Error sincronizando presupuesto con la nube:', err);
        setCloudStatus(
          typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error'
        );
        setCloudError(formatCloudAuthError(err));
      }
    }, 1500);
  }, []);

  const handleCloudSyncNow = useCallback(
    async (explicitProfile?: UserProfileRecord | null) => {
      let targetProfile = explicitProfile ?? cloudProfileRef.current;
      if (!targetProfile && cloudUserRef.current) {
        targetProfile = await ensureUserProfileInCloud(cloudUserRef.current);
        setCloudProfile(targetProfile);
        cloudProfileRef.current = targetProfile;
      }
      if (!targetProfile || !getStoredFirebaseConfig()) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setCloudStatus('offline');
        return;
      }

      setCloudStatus('syncing');
      setCloudError(null);

      try {
        const [localList, localAdmin] = await Promise.all([
          estimateRepo.listEstimates(),
          adminService.getAdminSettings(),
        ]);
        const result = await syncAllWithCloud(
          targetProfile,
          localList,
          localAdmin,
          deletedEstimateIdsRef.current
        );

        for (const remoteEst of result.toSaveLocally) {
          await estimateRepo.save(remoteEst);
        }

        const currentActive = estimateRef.current;
        if (currentActive) {
          const matchedMerged = result.mergedEstimates.find(
            (m) => m.id === currentActive.id
          );
          if (
            matchedMerged &&
            result.toSaveLocally.some((s) => s.id === currentActive.id)
          ) {
            setEstimate(matchedMerged);
            if (matchedMerged.lastActiveStep) {
              setCurrentStep(matchedMerged.lastActiveStep);
            }
          }
        }

        if (!result.adminChangedLocally && result.mergedAdmin) {
          await adminService.saveAdminSettings(result.mergedAdmin, {
            preserveUpdatedAt: true,
          });
          setInstallerCompanies(result.mergedAdmin.installerCompanies ?? []);
          setDefaultInstallerCompanyId(
            result.mergedAdmin.defaultInstallerCompanyId ?? null
          );
          setIsInstallerLocked(result.mergedAdmin.lockInstallerCompanyData);
          setAdminSettingsVersion((v) => v + 1);
        }

        const allStored = await estimateRepo.listEstimates();
        setSavedEstimates(allStored);

        const activeNow = estimateRef.current;
        const canStillViewActive = activeNow
          ? filterEstimatesForUser([activeNow], targetProfile).length > 0
          : false;

        if (!canStillViewActive) {
          const visibleForUser = filterEstimatesForUser(allStored, targetProfile);
          if (visibleForUser.length > 0) {
            const nextEst = visibleForUser[0];
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(ACTIVE_ESTIMATE_KEY, nextEst.id);
            }
            setEstimate(nextEst);
            setCurrentStep(nextEst.lastActiveStep ?? 1);
          } else {
            const [settings, defaultAdminCompany] = await Promise.all([
              settingsRepo.getSettings(),
              adminService.getDefaultInstallerCompany(),
            ]);
            const fresh = createEmptyEstimate(
              defaultAdminCompany ?? settings.defaultInstallerProfile,
              targetProfile
            );
            await estimateRepo.save(fresh);
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(ACTIVE_ESTIMATE_KEY, fresh.id);
            }
            setEstimate(fresh);
            setCurrentStep(1);
            setSavedEstimates(await estimateRepo.listEstimates());
          }
        }

        setCloudStatus('synced');
        setCloudLastSyncedAt(result.syncedAt);
      } catch (err) {
        console.error('Error en sincronización completa con la nube:', err);
        setCloudStatus(
          typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error'
        );
        setCloudError(formatCloudAuthError(err));
      }
    },
    []
  );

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

        const activeId =
          typeof localStorage !== 'undefined'
            ? localStorage.getItem(ACTIVE_ESTIMATE_KEY)
            : null;

        let loaded: Estimate | null = null;
        if (activeId) {
          loaded = await estimateRepo.getById(activeId);
        }

        if (!loaded) {
          const list = await estimateRepo.listEstimates();
          if (list.length > 0) {
            loaded = list[0];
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
        setCurrentStep(loaded.lastActiveStep ?? 1);
        await refreshSavedEstimates();
      } catch (err) {
        console.error('Error al inicializar repositorio local:', err);
        setEstimate((prev) => prev ?? createEmptyEstimate());
        setSaveStatus('error');
      } finally {
        setIsLoading(false);
      }
    }

    init();
  }, [refreshSavedEstimates]);

  // Subscribe lazily to Firebase Auth when configured
  useEffect(() => {
    if (!hasCloudConfig) {
      return () => {};
    }
    let active = true;
    let unsubscribeAuth: (() => void) | undefined;
    const readyFallbackTimer = setTimeout(() => {
      if (active) {
        setAuthReady(true);
      }
    }, 2500);

    subscribeToCloudAuth((user) => {
      if (!active) return;
      clearTimeout(readyFallbackTimer);
      setAuthReady(true);
      setCloudUser(user);
      cloudUserRef.current = user;
      if (user) {
        clearLocalOfflineSession();
        setLocalOfflineAccepted(false);
        ensureUserProfileInCloud(user)
          .then((profile) => {
            if (!active) return;
            setCloudProfile(profile);
            cloudProfileRef.current = profile;
            void handleCloudSyncNow(profile);
          })
          .catch((err) => {
            if (!active) return;
            console.warn('Error cargando perfil RBAC de usuario:', err);
            setCloudStatus('error');
            setCloudError(formatCloudAuthError(err));
          });
      } else {
        setCloudProfile(null);
        cloudProfileRef.current = null;
        setCloudStatus('signed_out');
      }
    })
      .then((unsub) => {
        if (!active) {
          unsub();
          return;
        }
        unsubscribeAuth = unsub;
      })
      .catch((err) => {
        if (!active) return;
        clearTimeout(readyFallbackTimer);
        setAuthReady(true);
        console.warn('Error inicializando listener Firebase:', err);
        setCloudStatus('error');
        setCloudError(formatCloudAuthError(err));
      });

    return () => {
      active = false;
      clearTimeout(readyFallbackTimer);
      unsubscribeAuth?.();
    };
  }, [hasCloudConfig, cloudConfigVersion, handleCloudSyncNow]);

  // Listen to browser online / offline events for cloud indicator
  useEffect(() => {
    if (typeof window === 'undefined') return () => {};
    const handleOffline = () => {
      if (cloudUserRef.current) {
        setCloudStatus('offline');
      }
    };
    const handleOnline = () => {
      if (cloudProfileRef.current) {
        void handleCloudSyncNow(cloudProfileRef.current);
      }
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [handleCloudSyncNow]);

  // Debounced auto-save function
  const triggerAutoSave = useCallback(
    (est: Estimate) => {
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
          await refreshSavedEstimates();
          setSaveStatus('saved');
          scheduleCloudEstimatePush(est);
        } catch (error) {
          console.error('Error al autoguardar presupuesto:', error);
          setSaveStatus('error');
        }
      }, 400);
    },
    [refreshSavedEstimates, scheduleCloudEstimatePush]
  );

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

  // Persist current step on active estimate
  const handleSelectStep = useCallback(
    (nextStepNumber: number) => {
      const clampedStep = Math.max(1, Math.min(5, Math.round(nextStepNumber))) as EstimateStepNumber;
      setCurrentStep(clampedStep);
      handleUpdateEstimate((prev) => ({
        ...prev,
        lastActiveStep: clampedStep,
        project: {
          ...prev.project,
          updatedAt: new Date().toISOString(),
        },
      }));
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [handleUpdateEstimate]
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
  const handleReplaceEstimate = useCallback(
    async (imported: Estimate) => {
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
        if (imported.lastActiveStep) {
          setCurrentStep(imported.lastActiveStep);
        }
        await refreshSavedEstimates();
        setSaveStatus('saved');
        scheduleCloudEstimatePush(imported);
      } catch (error) {
        console.error('Error al importar presupuesto en IndexedDB:', error);
        setSaveStatus('error');
        throw error;
      }
    },
    [refreshSavedEstimates, scheduleCloudEstimatePush]
  );

  const flushActiveEstimateNow = useCallback(async () => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    const current = estimateRef.current;
    if (current) {
      await estimateRepo.save(current);
      scheduleCloudEstimatePush(current);
    }
  }, [scheduleCloudEstimatePush]);

  // Start a new estimate (saving the current one first automatically)
  const handleNewEstimate = async () => {
    await flushActiveEstimateNow();

    const [settings, defaultAdminCompany] = await Promise.all([
      settingsRepo.getSettings(),
      adminService.getDefaultInstallerCompany(),
    ]);
    const newEst = createEmptyEstimate(
      defaultAdminCompany ?? settings.defaultInstallerProfile,
      cloudProfileRef.current ?? cloudUserRef.current
    );
    await estimateRepo.save(newEst);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVE_ESTIMATE_KEY, newEst.id);
    }
    setEstimate(newEst);
    setCurrentStep(1);
    await refreshSavedEstimates();
    scheduleCloudEstimatePush(newEst);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Open an estimate from Mis Presupuestos at its lastActiveStep
  const handleOpenSavedEstimate = async (selected: Estimate) => {
    await flushActiveEstimateNow();
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVE_ESTIMATE_KEY, selected.id);
    }
    setEstimate(selected);
    setCurrentStep(selected.lastActiveStep ?? 1);
    setIsEstimatesModalOpen(false);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleDuplicateSavedEstimate = async (id: string) => {
    await flushActiveEstimateNow();
    const duplicated = await estimateRepo.duplicateEstimate(id);
    if (duplicated) {
      const actor = cloudProfileRef.current ?? cloudUserRef.current;
      let finalDup = duplicated;
      if (actor && duplicated.ownerUid !== actor.uid) {
        finalDup = assignEstimateOwnership(
          { ...duplicated, ownerUid: undefined, ownerEmail: undefined, ownerName: undefined },
          { uid: actor.uid, email: actor.email, displayName: actor.displayName }
        );
        await estimateRepo.save(finalDup);
      }
      await refreshSavedEstimates();
      scheduleCloudEstimatePush(finalDup);
    } else {
      await refreshSavedEstimates();
    }
  };

  const handleUpdateSavedEstimateStatus = async (
    id: string,
    status: EstimateStatus
  ) => {
    const target = await estimateRepo.getById(id);
    if (target && !canEditEstimate(target, cloudProfileRef.current)) {
      return;
    }
    const updated = await estimateRepo.updateEstimateStatus(id, status);
    await refreshSavedEstimates();
    if (updated) {
      if (estimateRef.current?.id === updated.id) {
        setEstimate(updated);
      }
      scheduleCloudEstimatePush(updated);
    }
  };

  const handleDeleteSavedEstimate = async (id: string) => {
    const target = await estimateRepo.getById(id);
    if (target && !canEditEstimate(target, cloudProfileRef.current)) {
      return;
    }
    deletedEstimateIdsRef.current.add(id);
    await estimateRepo.deleteEstimate(id);
    if (cloudUserRef.current) {
      void deleteEstimateFromCloud(cloudUserRef.current.uid, id).catch(() => {});
    }
    const remainingAll = await refreshSavedEstimates();
    const remainingVisible = filterEstimatesForUser(
      remainingAll,
      cloudProfileRef.current
    );
    if (estimateRef.current?.id === id) {
      if (remainingVisible.length > 0) {
        const next = remainingVisible[0];
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(ACTIVE_ESTIMATE_KEY, next.id);
        }
        setEstimate(next);
        setCurrentStep(next.lastActiveStep ?? 1);
      } else {
        await handleNewEstimate();
      }
    }
  };

  const handleContinueOffline = () => {
    enterLocalOfflineSession();
    setLocalOfflineAccepted(true);
    setCloudError(null);
  };

  const handleCloudSignIn = async () => {
    setIsAuthBusy(true);
    setCloudError(null);
    setCloudStatus('syncing');
    try {
      const user = await signInWithGoogleCloud();
      clearLocalOfflineSession();
      setLocalOfflineAccepted(false);
      setCloudUser(user);
      cloudUserRef.current = user;
      const profile = await ensureUserProfileInCloud(user);
      setCloudProfile(profile);
      cloudProfileRef.current = profile;
      await handleCloudSyncNow(profile);
    } catch (err) {
      const friendly = formatCloudAuthError(err);
      setCloudError(friendly);
      setCloudStatus(cloudUserRef.current ? 'error' : 'signed_out');
      throw new Error(friendly);
    } finally {
      setIsAuthBusy(false);
    }
  };

  const handleSwitchCloudAccount = async () => {
    setIsCloudMenuOpen(false);
    await flushActiveEstimateNow();
    setIsAuthBusy(true);
    setCloudError(null);
    try {
      const previousUid = cloudUserRef.current?.uid ?? null;
      const nextUser = await switchGoogleAccountCloud();
      if (cloudPushTimeoutRef.current) {
        clearTimeout(cloudPushTimeoutRef.current);
        cloudPushTimeoutRef.current = null;
      }
      clearLocalOfflineSession();
      setLocalOfflineAccepted(false);
      setCloudUser(nextUser);
      cloudUserRef.current = nextUser;
      if (previousUid && previousUid !== nextUser.uid && typeof localStorage !== 'undefined') {
        localStorage.removeItem(ACTIVE_ESTIMATE_KEY);
      }
      const nextProfile = await ensureUserProfileInCloud(nextUser);
      setCloudProfile(nextProfile);
      cloudProfileRef.current = nextProfile;
      await handleCloudSyncNow(nextProfile);
    } catch (err) {
      const friendly = formatCloudAuthError(err);
      setCloudError(friendly);
    } finally {
      setIsAuthBusy(false);
    }
  };

  const handleCloudSignOut = async () => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    if (cloudPushTimeoutRef.current) {
      clearTimeout(cloudPushTimeoutRef.current);
      cloudPushTimeoutRef.current = null;
    }
    if (estimateRef.current) {
      await estimateRepo.save(estimateRef.current).catch(() => {});
    }

    await signOutCloud();
    clearLocalOfflineSession();
    setLocalOfflineAccepted(false);
    setCloudUser(null);
    cloudUserRef.current = null;
    setCloudProfile(null);
    cloudProfileRef.current = null;
    setCloudLastSyncedAt(null);
    setCloudError(null);
    setCloudStatus(getStoredFirebaseConfig() ? 'signed_out' : 'unconfigured');
    setIsCloudMenuOpen(false);
    setIsEstimatesModalOpen(false);
    setIsAdminModalOpen(false);

    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(ACTIVE_ESTIMATE_KEY);
    }

    const defaultCo =
      (defaultInstallerCompanyId
        ? installerCompanies.find((c) => c.id === defaultInstallerCompanyId)
        : undefined) ?? installerCompanies[0];
    setEstimate(createEmptyEstimate(defaultCo));
    setCurrentStep(1);
    await refreshSavedEstimates();
  };

  const effectiveAuthReady = !hasCloudConfig || authReady;
  const visibleEstimates = filterEstimatesForUser(savedEstimates, cloudProfile);

  if (isLoading || !estimate || !effectiveAuthReady) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-6">
        <div className="flex items-center gap-3 text-muted-foreground animate-pulse">
          <Clock className="w-5 h-5 animate-spin" />
          <span className="text-sm font-medium">Cargando RIBAX Presupuestos...</span>
        </div>
      </div>
    );
  }

  if (
    shouldShowAuthGate({
      hasCloudConfig,
      authReady: effectiveAuthReady,
      cloudUser,
      localOfflineAccepted,
    })
  ) {
    return (
      <AuthGateScreen
        hasCloudConfig={hasCloudConfig}
        isAuthenticating={isAuthBusy}
        errorMessage={cloudError}
        onSignInWithGoogle={() => handleCloudSignIn().catch(() => {})}
        onContinueOffline={handleContinueOffline}
      />
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* CABECERA CORPORATIVA */}
      <header className="sticky top-0 z-30 bg-card/95 backdrop-blur-xs border-b border-border shadow-xs">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-1.5 sm:gap-4">
          {/* Logo y Marca */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-primary text-primary-foreground flex items-center justify-center font-bold text-lg shadow-xs shrink-0">
              <Wrench className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="font-extrabold tracking-tight text-sm sm:text-lg">RIBAX</span>
                <span className="text-[10px] md:text-xs px-1.5 md:px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold border border-primary/20 whitespace-nowrap shrink-0">
                  <span className="md:hidden">V2</span>
                  <span className="hidden md:inline">Presupuestos V2</span>
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground hidden md:block truncate">
                Electricidad • Fontanería • Climatización RITE / REBT / CTE
              </p>
            </div>
          </div>

          {/* Indicador de Guardado y Acciones */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {/* Estado de Guardado en IndexedDB */}
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground mr-1">
              {saveStatus === 'saving' && (
                <>
                  <Clock className="w-3.5 h-3.5 animate-spin text-amber-500" />
                  <span className="hidden xl:inline text-amber-600 dark:text-amber-400 font-medium">Guardando...</span>
                </>
              )}
              {saveStatus === 'saved' && (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  <span className="hidden xl:inline text-emerald-600 dark:text-emerald-400 font-medium">Guardado</span>
                </>
              )}
              {saveStatus === 'error' && (
                <>
                  <AlertCircle className="w-3.5 h-3.5 text-destructive" />
                  <span className="hidden xl:inline text-destructive font-medium">Error</span>
                </>
              )}
            </div>

            {/* Botón Mis Presupuestos */}
            <button
              type="button"
              onClick={() => {
                void refreshSavedEstimates();
                setIsEstimatesModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring shadow-xs"
              title="Abrir gestor multi-obra Mis Presupuestos"
            >
              <FolderOpen className="w-3.5 h-3.5 text-primary" />
              <span className="hidden sm:inline">Mis Presupuestos</span>
              <span className="px-1.5 py-0.2 rounded-full bg-primary/15 text-primary font-mono text-[10px] font-bold">
                {visibleEstimates.length}
              </span>
            </button>

            {/* Botón Nuevo Presupuesto */}
            <button
              type="button"
              onClick={handleNewEstimate}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring shadow-xs"
              title="Guardar expediente actual e iniciar un nuevo presupuesto"
            >
              <Plus className="w-3.5 h-3.5 text-primary" />
              <span className="hidden md:inline">Nuevo</span>
            </button>

            {/* Control Sincronización Nube (PC <-> Tablet) */}
            <div className="relative">
              {!hasCloudConfig ? (
                <button
                  type="button"
                  onClick={() => openAdminAtTab('ai_security')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground text-xs font-semibold transition-colors shadow-xs"
                  title="Configurar sincronización en la nube Firebase (PC y Tablet)"
                >
                  <Cloud className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Nube</span>
                </button>
              ) : !cloudUser ? (
                <button
                  type="button"
                  onClick={() => void handleCloudSignIn().catch(() => {})}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-800 dark:text-sky-200 text-xs font-bold transition-colors shadow-xs"
                  title={cloudError || 'Conectar cuenta Google para sincronizar ordenador y tablet'}
                >
                  <Cloud className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  <span className="hidden sm:inline">Conectar Nube (Google)</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMoreMenuOpen(false);
                    setIsCloudMenuOpen((v) => !v);
                  }}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors shadow-xs',
                    cloudStatus === 'synced'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : cloudStatus === 'syncing'
                        ? 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                        : cloudStatus === 'offline'
                          ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                          : 'border-destructive/30 bg-destructive/10 text-destructive'
                  )}
                  title={cloudUser.email || 'Sincronización Nube'}
                >
                  {cloudUser.photoURL ? (
                    <img
                      src={cloudUser.photoURL}
                      alt={cloudUser.displayName || 'Google'}
                      className="w-4 h-4 rounded-full object-cover"
                    />
                  ) : cloudStatus === 'offline' ? (
                    <CloudOff className="w-3.5 h-3.5" />
                  ) : (
                    <Cloud className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden lg:inline">
                    {cloudStatus === 'synced'
                      ? 'Nube sincronizada ✓'
                      : cloudStatus === 'syncing'
                        ? 'Sincronizando...'
                        : cloudStatus === 'offline'
                          ? 'Sin conexión · Local'
                          : 'Error Nube'}
                  </span>
                </button>
              )}

              {isCloudMenuOpen && cloudUser && (
                <div className="absolute right-0 mt-2 w-72 rounded-xl border border-border bg-card shadow-xl p-3 space-y-2.5 z-40">
                  <div className="space-y-0.5 pb-2 border-b border-border">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-foreground truncate">
                        {cloudUser.displayName || 'Cuenta Google'}
                      </p>
                      {cloudProfile && (
                        <span
                          className={cn(
                            'text-[10px] font-bold px-2 py-0.2 rounded-full border shrink-0',
                            !cloudProfile.active
                              ? 'border-destructive/30 bg-destructive/10 text-destructive'
                              : cloudProfile.role === 'superadmin'
                                ? 'border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : cloudProfile.role === 'admin'
                                  ? 'border-sky-500/30 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                  : 'border-border bg-muted text-muted-foreground'
                          )}
                        >
                          {!cloudProfile.active
                            ? 'Suspendido'
                            : getUserRoleLabel(cloudProfile.role)}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {cloudUser.email}
                    </p>
                    {cloudLastSyncedAt && (
                      <p className="text-[10px] text-emerald-600 dark:text-emerald-400">
                        Última sinc.:{' '}
                        {new Date(cloudLastSyncedAt).toLocaleTimeString('es-ES', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    )}
                    {cloudError && (
                      <p className="text-[11px] text-destructive pt-1">{cloudError}</p>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCloudSyncNow(cloudProfile)}
                      className="w-full inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90"
                    >
                      <RefreshCw
                        className={cn(
                          'w-3.5 h-3.5',
                          cloudStatus === 'syncing' && 'animate-spin'
                        )}
                      />
                      <span>Sincronizar ahora</span>
                    </button>
                    {canUserAccessAdminTab('users', cloudProfile) && (
                      <button
                        type="button"
                        onClick={() => openAdminAtTab('users')}
                        className="w-full inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold"
                      >
                        <Users className="w-3.5 h-3.5 text-primary" />
                        <span>Usuarios y Permisos</span>
                      </button>
                    )}
                    {canUserAccessAdminTab('ai_security', cloudProfile) && (
                      <button
                        type="button"
                        onClick={() => openAdminAtTab('ai_security')}
                        className="w-full inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold"
                      >
                        <Settings className="w-3.5 h-3.5" />
                        <span>Configurar Nube / Reglas</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isAuthBusy}
                      onClick={() => void handleSwitchCloudAccount()}
                      className="w-full inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold disabled:opacity-60"
                    >
                      <UserCheck className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                      <span>Cambiar cuenta</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCloudSignOut()}
                      className="w-full inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-destructive/30 text-destructive hover:bg-destructive/10 text-xs font-semibold"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Cerrar sesión</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Botón Admin Panel con PIN (visible inline en >=768px) */}
            <button
              type="button"
              onClick={() => openAdminAtTab('companies')}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring shadow-xs"
              title="Panel de Administración: Empresas, Catálogo, IA, Nube y Condiciones Legales"
            >
              {isAdminUnlocked ? (
                <>
                  <Unlock className="w-3.5 h-3.5 text-emerald-500" />
                  <span className="text-emerald-600 dark:text-emerald-400">Admin</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5 text-muted-foreground" />
                  <span>Admin</span>
                </>
              )}
            </button>

            {/* Conmutador de Modo Claro / Oscuro (visible inline en >=768px) */}
            <div className="hidden md:block">
              <ThemeToggle />
            </div>

            {/* Menú compacto "Más ▾" en móvil (<768px) para Admin y Tema */}
            <div className="relative md:hidden">
              <button
                type="button"
                onClick={() => {
                  setIsCloudMenuOpen(false);
                  setIsMobileMoreMenuOpen((v) => !v);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring shadow-xs"
                aria-expanded={isMobileMoreMenuOpen}
                aria-label="Más opciones"
              >
                <span>Más</span>
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
              </button>

              {isMobileMoreMenuOpen && (
                <div className="absolute right-0 mt-2 w-48 rounded-xl border border-border bg-card shadow-xl p-2 space-y-1.5 z-40">
                  <button
                    type="button"
                    onClick={() => openAdminAtTab('companies')}
                    className="w-full inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-xs font-semibold transition-colors"
                  >
                    {isAdminUnlocked ? (
                      <>
                        <Unlock className="w-3.5 h-3.5 text-emerald-500" />
                        <span className="text-emerald-600 dark:text-emerald-400">Admin</span>
                      </>
                    ) : (
                      <>
                        <Lock className="w-3.5 h-3.5 text-muted-foreground" />
                        <span>Admin</span>
                      </>
                    )}
                  </button>
                  <ThemeToggle
                    label="Tema"
                    className="w-full justify-start bg-background py-2"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* STEPPER DE 5 PASOS */}
      <Stepper currentStep={currentStep} onSelectStep={handleSelectStep} />

      {/* CONTENIDO PRINCIPAL SEGÚN EL PASO */}
      <main className="flex-1">
        {currentStep === 1 && (
          <Step1ProjectAgents
            estimate={estimate}
            onUpdateEstimate={handleUpdateEstimate}
            onSaveInstallerAsDefault={handleSaveInstallerAsDefault}
            onNextStep={() => handleSelectStep(2)}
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
            onNextStep={() => handleSelectStep(3)}
            onPrevStep={() => handleSelectStep(1)}
            adminSettingsRefreshKey={adminSettingsVersion}
          />
        )}

        {currentStep === 3 && (
          <Step3MarginsAndTax
            estimate={estimate}
            onUpdateEstimate={handleUpdateEstimate}
            onPrevStep={() => handleSelectStep(2)}
            onNextStep={() => handleSelectStep(4)}
          />
        )}

        {currentStep === 4 && (
          <Step4TechnicalAudit
            estimate={estimate}
            onUpdateEstimate={handleUpdateEstimate}
            onNavigateToStep={(stepId) => handleSelectStep(stepId)}
            onPrevStep={() => handleSelectStep(3)}
            onNextStep={() => handleSelectStep(5)}
            onOpenAdminAi={() => openAdminAtTab('ai_security')}
            adminSettingsRefreshKey={adminSettingsVersion}
          />
        )}

        {currentStep === 5 && (
          <Step5PdfExport
            estimate={estimate}
            onReplaceEstimate={handleReplaceEstimate}
            onNavigateToStep={(stepId) => handleSelectStep(stepId)}
            onPrevStep={() => handleSelectStep(4)}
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

      {/* MODAL GESTOR MULTI-OBRA MIS PRESUPUESTOS */}
      <EstimatesManagerModal
        isOpen={isEstimatesModalOpen}
        onClose={() => setIsEstimatesModalOpen(false)}
        estimates={visibleEstimates}
        activeEstimateId={estimate.id}
        onSelectEstimate={(est) => {
          void handleOpenSavedEstimate(est);
        }}
        onCreateNew={() => {
          void handleNewEstimate();
        }}
        onDuplicateEstimate={(id) => {
          void handleDuplicateSavedEstimate(id);
        }}
        onDeleteEstimate={(id) => {
          void handleDeleteSavedEstimate(id);
        }}
        onChangeStatus={(id, status) => {
          void handleUpdateSavedEstimateStatus(id, status);
        }}
        canViewAllEstimates={canViewAllEstimates(cloudProfile)}
        canEditAllEstimates={canEditAllEstimates(cloudProfile)}
        currentUserUid={cloudProfile?.uid ?? cloudUser?.uid ?? null}
      />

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
        onAdminSettingsSaved={(updatedSettings) => {
          const profile = cloudProfileRef.current;
          if (profile && canEditSharedAdminConfig(profile) && getStoredFirebaseConfig()) {
            void pushAdminSettingsToCloud(profile, updatedSettings).catch(() => {});
          }
        }}
        cloudUser={cloudUser}
        cloudProfile={cloudProfile}
        cloudStatus={cloudStatus}
        onCloudConfigChanged={() => {
          const nextCfg = getStoredFirebaseConfig();
          setHasCloudConfig(Boolean(nextCfg));
          if (!nextCfg) {
            setCloudUser(null);
            setCloudProfile(null);
            cloudProfileRef.current = null;
            setCloudStatus('unconfigured');
          } else {
            setCloudStatus((prev) =>
              prev === 'unconfigured' ? 'signed_out' : prev
            );
          }
          setCloudConfigVersion((v) => v + 1);
        }}
        onCloudSignIn={handleCloudSignIn}
        onCloudSignOut={handleCloudSignOut}
        onCloudSyncNow={async () => {
          await handleCloudSyncNow(cloudProfileRef.current);
        }}
      />
    </div>
  );
}
