import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Building2,
  CheckCircle2,
  FileCheck,
  Lock,
  Plus,
  Save,
  ShieldCheck,
  Sliders,
  Trash2,
  Unlock,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import type {
  Estimate,
  InstallerAgent,
  LegalTerms,
  UserProfileRecord,
} from '../../types/domain';
import {
  getUserRoleLabel,
  getVisibleAdminTabs,
  hasAnyAdminEditPermission,
  type CloudSyncStatus,
  type CloudUserProfile,
} from '../../lib/cloud/firebase-sync';
import type { RoomPreset } from '../../lib/configurator/room-generator';
import {
  DEFAULT_LEGAL_TERMS,
  LocalAdminSettingsService,
  type AdminSettings,
} from '../../services/storage/admin-settings';
import { DictationInput, DictationTextarea, NumericInput } from '../ui/SmartInputs';
import { AdminCompaniesTab } from './admin/AdminCompaniesTab';
import { AdminCatalogTab, type CatalogApplySummary } from './admin/AdminCatalogTab';
import { AdminAiSystemTab } from './admin/AdminAiSystemTab';
import { AdminGlossaryTab } from './admin/AdminGlossaryTab';
import { AdminUsersTab } from './admin/AdminUsersTab';

export type AdminTabId =
  | 'companies'
  | 'rates'
  | 'terms'
  | 'presets'
  | 'users'
  | 'ai_security'
  | 'glossary';

interface AdminModalProps {
  isOpen: boolean;
  onClose: () => void;
  isAdminUnlocked: boolean;
  onUnlockSuccess: () => void;
  onLock: () => void;
  currentEstimate: Estimate | null;
  initialTab?: AdminTabId;
  onUpdateEstimateTerms?: (terms: LegalTerms) => void;
  onLockInstallerChange?: (locked: boolean) => void;
  onCompaniesUpdated?: (
    companies: InstallerAgent[],
    defaultCompanyId: string | null
  ) => void;
  onApplyCatalogToEstimate?: (
    updatedSettings: AdminSettings
  ) => CatalogApplySummary | void;
  onAiConfigUpdated?: () => void;
  onAdminSettingsSaved?: (updatedSettings: AdminSettings) => void;
  cloudUser?: CloudUserProfile | null;
  cloudProfile?: UserProfileRecord | null;
  cloudStatus?: CloudSyncStatus;
  onCloudConfigChanged?: () => void;
  onCloudSignIn?: () => Promise<void> | void;
  onCloudSignOut?: () => Promise<void> | void;
  onCloudSyncNow?: () => Promise<void> | void;
}

const adminService = new LocalAdminSettingsService();

export function AdminModal({
  isOpen,
  onClose,
  isAdminUnlocked,
  onUnlockSuccess,
  onLock,
  currentEstimate,
  initialTab = 'companies',
  onUpdateEstimateTerms,
  onLockInstallerChange,
  onCompaniesUpdated,
  onApplyCatalogToEstimate,
  onAiConfigUpdated,
  onAdminSettingsSaved,
  cloudUser,
  cloudProfile = null,
  cloudStatus,
  onCloudConfigChanged,
  onCloudSignIn,
  onCloudSignOut,
  onCloudSyncNow,
}: AdminModalProps) {
  const [tabOverride, setTabOverride] = useState<AdminTabId | null>(null);
  const visibleTabIds = getVisibleAdminTabs(cloudProfile ?? null);
  const requestedTab = tabOverride ?? initialTab;
  const activeTab: AdminTabId = visibleTabIds.includes(requestedTab)
    ? requestedTab
    : visibleTabIds[0];
  const isEffectivelyUnlocked = Boolean(cloudProfile) || isAdminUnlocked;
  const isSuspendedCloudUser = Boolean(cloudProfile && !cloudProfile.active);
  const isReadOnlyUser = Boolean(
    cloudProfile && cloudProfile.active && !hasAnyAdminEditPermission(cloudProfile)
  );

  // PIN states
  const [hasPinConfigured, setHasPinConfigured] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  // Settings states
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [legalTerms, setLegalTerms] = useState<LegalTerms>(
    currentEstimate?.legalTerms || DEFAULT_LEGAL_TERMS
  );
  const [presetsList, setPresetsList] = useState<RoomPreset[]>([]);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const currentEstimateTermsRef = useRef(currentEstimate?.legalTerms);
  useEffect(() => {
    currentEstimateTermsRef.current = currentEstimate?.legalTerms;
  }, [currentEstimate?.legalTerms]);

  // New preset form states
  const [showNewPresetForm, setShowNewPresetForm] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetProfile, setNewPresetProfile] = useState<
    'vivienda' | 'comunidad' | 'industrial'
  >('vivienda');
  const [newPresetIsWet, setNewPresetIsWet] = useState(false);
  const [newPresetSockets, setNewPresetSockets] = useState(3);
  const [newPresetDoubleSockets, setNewPresetDoubleSockets] = useState(1);
  const [newPresetLights, setNewPresetLights] = useState(1);
  const [newPresetSwitches, setNewPresetSwitches] = useState(1);
  const [newPresetMeters, setNewPresetMeters] = useState(15);

  const showToast = (msg: string) => {
    setSaveSuccessMsg(msg);
    setTimeout(() => setSaveSuccessMsg(null), 3500);
  };

  const handleCloseModal = () => {
    setTabOverride(null);
    setPinInput('');
    setPinConfirm('');
    setPinError(null);
    onClose();
  };

  // Check PIN and load settings on open
  useEffect(() => {
    let active = true;
    async function init() {
      const pinSet = await adminService.isPinSet();
      const s = await adminService.getAdminSettings();
      const p = await adminService.getAllPresets();
      if (!active) return;
      setHasPinConfigured(pinSet);
      setSettings(s);
      setLegalTerms(
        currentEstimateTermsRef.current || s.legalTermsTemplate || DEFAULT_LEGAL_TERMS
      );
      setPresetsList(p);
    }
    if (isOpen) {
      init();
    }
    return () => {
      active = false;
    };
  }, [isOpen]);

  const handleVerifyOrSetupPin = async () => {
    setPinError(null);
    if (!pinInput.trim() || pinInput.trim().length < 4) {
      setPinError('El PIN debe tener entre 4 y 6 dígitos numéricos.');
      return;
    }

    if (!hasPinConfigured) {
      if (pinInput !== pinConfirm) {
        setPinError('Los dos PIN introducidos no coinciden.');
        return;
      }
      await adminService.setupPin(pinInput);
      setHasPinConfigured(true);
      setPinInput('');
      setPinConfirm('');
      onUnlockSuccess();
    } else {
      const ok = await adminService.verifyPin(pinInput);
      if (ok) {
        setPinInput('');
        onUnlockSuccess();
      } else {
        setPinError('PIN incorrecto. Inténtalo de nuevo.');
      }
    }
  };

  const handleSettingsUpdated = (updated: AdminSettings, message: string) => {
    setSettings(updated);
    onCompaniesUpdated?.(
      updated.installerCompanies ?? [],
      updated.defaultInstallerCompanyId ?? null
    );
    onAdminSettingsSaved?.(updated);
    showToast(message);
  };

  const handleSaveLegalTerms = async () => {
    if (!settings) return;
    const updated: AdminSettings = {
      ...settings,
      legalTermsTemplate: legalTerms,
    };
    await adminService.saveAdminSettings(updated);
    const saved = await adminService.getAdminSettings();
    setSettings(saved);
    onUpdateEstimateTerms?.(legalTerms);
    onAdminSettingsSaved?.(saved);
    showToast('Condiciones legales y garantías guardadas con éxito.');
  };

  const handleToggleLockInstaller = async (locked: boolean) => {
    if (!settings) return;
    const updated: AdminSettings = {
      ...settings,
      lockInstallerCompanyData: locked,
    };
    await adminService.saveAdminSettings(updated);
    const saved = await adminService.getAdminSettings();
    setSettings(saved);
    onLockInstallerChange?.(locked);
    onAdminSettingsSaved?.(saved);
    showToast(
      locked
        ? 'Bloqueo activado: la empresa instaladora solo se cambia en modo Admin.'
        : 'Bloqueo desactivado: los usuarios pueden cambiar de empresa en el Paso 1.'
    );
  };

  const handleCreateNewPreset = async () => {
    if (!newPresetName.trim()) return;

    const newPreset: RoomPreset = {
      id: `custom-${Date.now()}`,
      name: newPresetName.trim(),
      profile: newPresetProfile,
      isWetZone: newPresetIsWet,
      defaultElectrical: {
        simpleSockets: newPresetSockets,
        doubleSockets: newPresetDoubleSockets,
        lightPoints: newPresetLights,
        switchesPerLightPoint: newPresetSwitches,
        metersCableRun: newPresetMeters,
      },
      defaultPlumbing: {
        waterPointsColdHot: newPresetIsWet ? 2 : 0,
        drainPoints: newPresetIsWet ? 2 : 0,
        stopValves: newPresetIsWet ? 1 : 0,
        metersPipeRun: newPresetIsWet ? 8 : 0,
      },
      defaultHvac: {
        splitUnits: 0,
        metersRefrigerantLine: 0,
        grillesCount: 0,
      },
    };

    await adminService.saveCustomPreset(newPreset);
    const [updatedPresets, updatedSettings] = await Promise.all([
      adminService.getAllPresets(),
      adminService.getAdminSettings(),
    ]);
    setPresetsList(updatedPresets);
    setSettings(updatedSettings);
    onAdminSettingsSaved?.(updatedSettings);
    setShowNewPresetForm(false);
    setNewPresetName('');
    showToast(`Preset "${newPreset.name}" añadido con éxito.`);
  };

  const handleDeletePreset = async (presetId: string) => {
    await adminService.deleteCustomPreset(presetId);
    const [updatedPresets, updatedSettings] = await Promise.all([
      adminService.getAllPresets(),
      adminService.getAdminSettings(),
    ]);
    setPresetsList(updatedPresets);
    setSettings(updatedSettings);
    onAdminSettingsSaved?.(updatedSettings);
  };

  if (!isOpen) return null;

  const companiesCount = settings?.installerCompanies?.length ?? 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Panel de Administración Centralizado"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-background/80 backdrop-blur-xs overflow-hidden"
    >
      <div className="relative w-full max-w-6xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col animate-in fade-in zoom-in-95">
        {/* Cabecera */}
        <div className="p-5 border-b border-border bg-muted/30 flex items-start justify-between gap-4 shrink-0">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                {isEffectivelyUnlocked ? (
                  <Unlock className="w-4 h-4 text-emerald-500" />
                ) : (
                  <Lock className="w-4 h-4" />
                )}
              </div>
              <h2 className="text-lg font-bold">
                Panel de Administración Centralizado
              </h2>
              <span
                className={`text-xs px-2.5 py-0.5 rounded-full font-semibold border ${
                  isSuspendedCloudUser
                    ? 'bg-destructive/10 text-destructive border-destructive/30'
                    : isEffectivelyUnlocked
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                      : 'bg-muted text-muted-foreground border-border'
                }`}
              >
                {cloudProfile
                  ? `${getUserRoleLabel(cloudProfile.role)}${!cloudProfile.active ? ' (Suspendido)' : ''}`
                  : isAdminUnlocked
                    ? 'Modo Desbloqueado'
                    : 'Protegido con PIN'}
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Empresas instaladoras y logos, catálogo base multiproveedor, clave API de Gemini, garantías legales y guía de conceptos REA/AEAT.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCloseModal}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
            aria-label="Cerrar panel de administración"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* PANTALLA 1: SOLICITAR PIN (solo en modo local sin sesión RBAC) */}
        {!isEffectivelyUnlocked ? (
          <div className="p-8 max-w-md mx-auto w-full space-y-6 text-center">
            <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
              <ShieldCheck className="w-7 h-7" />
            </div>

            <div>
              <h3 className="text-base font-bold">
                {hasPinConfigured
                  ? 'Introduce el PIN de Administrador'
                  : 'Crea tu PIN de Administrador'}
              </h3>
              <p className="text-xs text-muted-foreground mt-1">
                {hasPinConfigured
                  ? 'Acceso protegido para gestionar empresas, logos, tarifas de proveedores, clave IA y condiciones legales.'
                  : 'Define un PIN numérico de 4 a 6 dígitos para proteger la administración (hash SHA-256 local).'}
              </p>
            </div>

            <div className="space-y-3">
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                placeholder="PIN (4-6 dígitos)"
                className="w-full text-center tracking-widest text-xl font-mono px-4 py-2.5 rounded-xl border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary"
                autoFocus
              />

              {!hasPinConfigured && (
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={pinConfirm}
                  onChange={(e) =>
                    setPinConfirm(e.target.value.replace(/\D/g, ''))
                  }
                  placeholder="Repite el PIN para confirmar"
                  className="w-full text-center tracking-widest text-xl font-mono px-4 py-2.5 rounded-xl border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary"
                />
              )}

              {pinError && (
                <p className="text-xs text-destructive flex items-center justify-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {pinError}
                </p>
              )}

              <button
                type="button"
                onClick={handleVerifyOrSetupPin}
                className="w-full py-2.5 rounded-xl bg-primary text-primary-foreground text-xs sm:text-sm font-bold hover:opacity-90 transition-opacity shadow-xs"
              >
                {hasPinConfigured
                  ? 'Desbloquear Panel'
                  : 'Crear PIN y Acceder'}
              </button>
            </div>
          </div>
        ) : (
          /* PANTALLA 2: MODO DESBLOQUEADO CON 6 PESTAÑAS */
          <div className="flex-1 flex flex-col overflow-hidden">
            {saveSuccessMsg && (
              <div className="mx-5 mt-4 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs flex items-center gap-2 shrink-0">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{saveSuccessMsg}</span>
              </div>
            )}

            {isSuspendedCloudUser && (
              <div className="mx-5 mt-4 p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs flex items-center gap-2 shrink-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>
                  Tu cuenta está suspendida por un Superadministrador. Solo puedes consultar la guía técnica y tus datos locales.
                </span>
              </div>
            )}

            {isReadOnlyUser && settings && (
              <div className="mx-5 mt-4 p-3.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs space-y-1 shrink-0">
                <div className="font-bold text-foreground">
                  Perfil Usuario Estándar — Tarifas y Empresa Compartida en Solo Lectura
                </div>
                <p className="text-muted-foreground">
                  Las tarifas oficiales de mano de obra, catálogo, empresas instaladoras y claves se gestionan por los administradores. Empresa activa:{' '}
                  <strong className="text-foreground">
                    {settings.installerCompanies?.[0]?.companyName || 'Pendiente de configurar'}
                  </strong>
                  .
                </p>
              </div>
            )}

            {/* Barra de pestañas filtrada por RBAC */}
            <div className="px-5 pt-3 border-b border-border flex items-center gap-1.5 overflow-x-auto shrink-0">
              {(
                [
                  {
                    id: 'companies' as AdminTabId,
                    label: `Empresas Instaladoras (${companiesCount})`,
                    icon: Building2,
                  },
                  {
                    id: 'rates' as AdminTabId,
                    label: 'Catálogo y Tarifas',
                    icon: Wrench,
                  },
                  {
                    id: 'terms' as AdminTabId,
                    label: 'Garantías y Legales',
                    icon: FileCheck,
                  },
                  {
                    id: 'presets' as AdminTabId,
                    label: `Presets (${presetsList.length})`,
                    icon: Sliders,
                  },
                  {
                    id: 'users' as AdminTabId,
                    label: 'Usuarios y Permisos',
                    icon: Users,
                  },
                  {
                    id: 'ai_security' as AdminTabId,
                    label: 'IA, Nube y Seguridad',
                    icon: ShieldCheck,
                  },
                  {
                    id: 'glossary' as AdminTabId,
                    label: 'Guía de Conceptos',
                    icon: BookOpen,
                  },
                ] as const
              )
                .filter((tab) => visibleTabIds.includes(tab.id))
                .map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTabOverride(tab.id)}
                    className={`px-3 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-all whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-primary text-primary bg-primary/5'
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <Icon className="w-3.5 h-3.5" />
                      {tab.label}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Contenido de pestaña activa */}
            <div className="p-5 overflow-y-auto space-y-6 flex-1">
              {activeTab === 'companies' && settings && (
                <AdminCompaniesTab
                  settings={settings}
                  adminService={adminService}
                  onSettingsUpdated={handleSettingsUpdated}
                />
              )}

              {activeTab === 'rates' && settings && (
                <AdminCatalogTab
                  settings={settings}
                  adminService={adminService}
                  onSettingsUpdated={handleSettingsUpdated}
                  onApplyToActiveEstimate={onApplyCatalogToEstimate}
                />
              )}

              {activeTab === 'terms' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground mb-1">
                        Validez de la Oferta (días):
                      </label>
                      <NumericInput
                        mode="integer"
                        min={1}
                        max={180}
                        value={legalTerms.validityDays}
                        onChange={(val) =>
                          setLegalTerms({ ...legalTerms, validityDays: val })
                        }
                        suffix="días"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground mb-1">
                        Garantía de Equipos / Materiales:
                      </label>
                      <NumericInput
                        mode="integer"
                        min={12}
                        max={120}
                        value={legalTerms.equipmentWarrantyMonths}
                        onChange={(val) =>
                          setLegalTerms({
                            ...legalTerms,
                            equipmentWarrantyMonths: val,
                          })
                        }
                        suffix="meses"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground mb-1">
                        Garantía Mano de Obra:
                      </label>
                      <NumericInput
                        mode="integer"
                        min={6}
                        max={120}
                        value={legalTerms.workmanshipWarrantyMonths}
                        onChange={(val) =>
                          setLegalTerms({
                            ...legalTerms,
                            workmanshipWarrantyMonths: val,
                          })
                        }
                        suffix="meses"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground mb-1">
                      Cláusula de Modificaciones y Trabajos Adicionales fuera de Presupuesto:
                    </label>
                    <DictationTextarea
                      rows={2}
                      value={legalTerms.extraWorksClause}
                      onChange={(val) =>
                        setLegalTerms({ ...legalTerms, extraWorksClause: val })
                      }
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground mb-1">
                      Forma y Plazos de Pago:
                    </label>
                    <DictationTextarea
                      rows={2}
                      value={legalTerms.paymentTerms}
                      onChange={(val) =>
                        setLegalTerms({ ...legalTerms, paymentTerms: val })
                      }
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground mb-1">
                      Exclusiones Expresas del Presupuesto (una por línea):
                    </label>
                    <DictationTextarea
                      rows={4}
                      value={legalTerms.exclusions.join('\n')}
                      onChange={(val) =>
                        setLegalTerms({
                          ...legalTerms,
                          exclusions: val
                            .split('\n')
                            .filter((l) => l.trim().length > 0),
                        })
                      }
                      placeholder="Indica qué trabajos quedan excluidos (albañilería, licencias, etc.)"
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={handleSaveLegalTerms}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs sm:text-sm font-bold hover:opacity-90 shadow-xs"
                    >
                      <Save className="w-4 h-4" />
                      <span>Guardar Condiciones Legales</span>
                    </button>
                  </div>
                </div>
              )}

              {activeTab === 'presets' && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-sm font-bold">
                        Catálogo de Presets de Estancia en 1 Clic
                      </h4>
                      <p className="text-xs text-muted-foreground">
                        Personaliza los valores predeterminados para electricistas, fontaneros y climatizadores.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowNewPresetForm(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-primary/30 bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Nuevo Preset</span>
                    </button>
                  </div>

                  {showNewPresetForm && (
                    <div className="p-4 rounded-xl border border-primary/30 bg-primary/5 space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-primary">
                          Añadir Preset de Estancia
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowNewPresetForm(false)}
                          className="text-xs text-muted-foreground hover:text-foreground"
                        >
                          Cancelar
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="sm:col-span-2">
                          <label className="text-[11px] font-semibold block mb-1">
                            Nombre de la Estancia:
                          </label>
                          <DictationInput
                            value={newPresetName}
                            onChange={setNewPresetName}
                            placeholder="ej. Terraza Exterior, Sala Servidores..."
                          />
                        </div>

                        <div>
                          <label className="text-[11px] font-semibold block mb-1">
                            Categoría:
                          </label>
                          <select
                            value={newPresetProfile}
                            onChange={(e) =>
                              setNewPresetProfile(
                                e.target.value as
                                  | 'vivienda'
                                  | 'comunidad'
                                  | 'industrial'
                              )
                            }
                            className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-background"
                          >
                            <option value="vivienda">Vivienda</option>
                            <option value="comunidad">Comunidad</option>
                            <option value="industrial">Industrial</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex items-center gap-4 text-xs">
                        <label className="flex items-center gap-2 cursor-pointer font-medium">
                          <input
                            type="checkbox"
                            checked={newPresetIsWet}
                            onChange={(e) => setNewPresetIsWet(e.target.checked)}
                            className="rounded text-primary"
                          />
                          <span>Zona Húmeda / IP44</span>
                        </label>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 text-xs">
                        <div>
                          <label className="text-[10px] text-muted-foreground block">
                            Enchufes Simples:
                          </label>
                          <NumericInput
                            mode="integer"
                            value={newPresetSockets}
                            onChange={setNewPresetSockets}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-muted-foreground block">
                            Enchufes Dobles:
                          </label>
                          <NumericInput
                            mode="integer"
                            value={newPresetDoubleSockets}
                            onChange={setNewPresetDoubleSockets}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-muted-foreground block">
                            Puntos de Luz:
                          </label>
                          <NumericInput
                            mode="integer"
                            value={newPresetLights}
                            onChange={setNewPresetLights}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-muted-foreground block">
                            Mecanismos/Pto:
                          </label>
                          <NumericInput
                            mode="integer"
                            min={1}
                            max={5}
                            value={newPresetSwitches}
                            onChange={setNewPresetSwitches}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-muted-foreground block">
                            Metros Cable:
                          </label>
                          <NumericInput
                            mode="integer"
                            value={newPresetMeters}
                            onChange={setNewPresetMeters}
                            suffix="m"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end pt-2">
                        <button
                          type="button"
                          onClick={handleCreateNewPreset}
                          disabled={!newPresetName.trim()}
                          className="px-4 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold disabled:opacity-50"
                        >
                          Guardar Preset
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-72 overflow-y-auto">
                    {presetsList.map((preset) => {
                      const isCustom = preset.id.startsWith('custom-');
                      return (
                        <div
                          key={preset.id}
                          className="p-3 rounded-xl border border-border bg-card flex items-start justify-between gap-2"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-xs text-foreground truncate">
                                {preset.name}
                              </span>
                              {preset.isWetZone && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/10 text-amber-600 font-bold">
                                  IP44
                                </span>
                              )}
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-muted text-muted-foreground uppercase">
                                {preset.profile}
                              </span>
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                              {preset.defaultElectrical.simpleSockets} enchufes •{' '}
                              {preset.defaultElectrical.lightPoints} luces (
                              {preset.defaultElectrical.switchesPerLightPoint}{' '}
                              mando) •{' '}
                              {preset.defaultElectrical.metersCableRun}m cable
                            </p>
                          </div>

                          {isCustom && (
                            <button
                              type="button"
                              onClick={() => handleDeletePreset(preset.id)}
                              className="p-1 rounded text-muted-foreground hover:text-destructive"
                              title="Eliminar preset personalizado"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeTab === 'users' &&
                visibleTabIds.includes('users') &&
                cloudProfile && (
                  <AdminUsersTab
                    currentProfile={cloudProfile}
                    onNotify={showToast}
                  />
                )}

              {activeTab === 'ai_security' &&
                visibleTabIds.includes('ai_security') &&
                settings && (
                <AdminAiSystemTab
                  settings={settings}
                  adminService={adminService}
                  onToggleLockInstaller={handleToggleLockInstaller}
                  onSettingsUpdated={handleSettingsUpdated}
                  onAiConfigUpdated={onAiConfigUpdated}
                  onLockAndClose={() => {
                    onLock();
                    handleCloseModal();
                  }}
                  cloudUser={cloudUser}
                  cloudStatus={cloudStatus}
                  onCloudConfigChanged={onCloudConfigChanged}
                  onCloudSignIn={onCloudSignIn}
                  onCloudSignOut={onCloudSignOut}
                  onCloudSyncNow={onCloudSyncNow}
                />
              )}

              {activeTab === 'glossary' && <AdminGlossaryTab />}
            </div>

            {/* Pie */}
            <div className="p-4 border-t border-border bg-muted/20 flex items-center justify-end shrink-0">
              <button
                type="button"
                onClick={handleCloseModal}
                className="px-4 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold"
              >
                Cerrar Panel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
