import { useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Edit3,
  ImagePlus,
  Plus,
  Save,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { Discipline, InstallerAgent } from '../../../types/domain';
import { cn } from '../../../lib/utils';
import { validateSpanishTaxId } from '../../../lib/validation/spanish-tax-id';
import { processLogoFileToDataUrl } from '../../../lib/media/logo-processor';
import {
  LocalAdminSettingsService,
  type AdminSettings,
} from '../../../services/storage/admin-settings';
import { DictationInput } from '../../ui/SmartInputs';

interface AdminCompaniesTabProps {
  settings: AdminSettings;
  adminService: LocalAdminSettingsService;
  onSettingsUpdated: (updated: AdminSettings, message: string) => void;
}

function createEmptyCompanyDraft(): InstallerAgent {
  return {
    id: `inst-co-${Date.now()}`,
    companyName: '',
    cif: '',
    installerNumber: '',
    specialties: ['electricidad', 'fontaneria', 'climatizacion'],
    email: '',
    phone: '',
    address: '',
    city: '',
    postalCode: '',
    bankAccount: '',
    logoDataUrl: undefined,
    logoWidthPx: undefined,
    logoHeightPx: undefined,
  };
}

export function AdminCompaniesTab({
  settings,
  adminService,
  onSettingsUpdated,
}: AdminCompaniesTabProps) {
  const companies = settings.installerCompanies ?? [];
  const defaultId = settings.defaultInstallerCompanyId ?? null;

  const [editingCompany, setEditingCompany] = useState<InstallerAgent | null>(
    null
  );
  const [setAsDefaultOnSave, setSetAsDefaultOnSave] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isProcessingLogo, setIsProcessingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const openNewForm = () => {
    setEditingCompany(createEmptyCompanyDraft());
    setSetAsDefaultOnSave(companies.length === 0);
    setFormError(null);
  };

  const openEditForm = (company: InstallerAgent) => {
    setEditingCompany({
      ...company,
      specialties: [...(company.specialties || [])],
    });
    setSetAsDefaultOnSave(company.id === defaultId);
    setFormError(null);
  };

  const toggleSpecialty = (disc: Discipline) => {
    if (!editingCompany) return;
    const current = editingCompany.specialties || [];
    const exists = current.includes(disc);
    setEditingCompany({
      ...editingCompany,
      specialties: exists
        ? current.filter((d) => d !== disc)
        : [...current, disc],
    });
  };

  const handleLogoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editingCompany) return;

    setIsProcessingLogo(true);
    setFormError(null);
    try {
      const processed = await processLogoFileToDataUrl(file);
      setEditingCompany({
        ...editingCompany,
        logoDataUrl: processed.dataUrl,
        logoWidthPx: processed.widthPx,
        logoHeightPx: processed.heightPx,
      });
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'No se pudo procesar el logo.'
      );
    } finally {
      setIsProcessingLogo(false);
    }
  };

  const handleSaveCompany = async () => {
    if (!editingCompany) return;
    if (!editingCompany.companyName.trim()) {
      setFormError('La razón social o nombre comercial es obligatorio.');
      return;
    }

    const cifCheck = validateSpanishTaxId(editingCompany.cif);
    if (!editingCompany.cif.trim() || !cifCheck.isValid) {
      setFormError(
        cifCheck.errorMessage || 'Introduce un CIF/NIF válido para la empresa.'
      );
      return;
    }

    const normalized: InstallerAgent = {
      ...editingCompany,
      companyName: editingCompany.companyName.trim(),
      cif: cifCheck.formatted || editingCompany.cif.trim().toUpperCase(),
      installerNumber: editingCompany.installerNumber.trim(),
      email: editingCompany.email.trim(),
      phone: editingCompany.phone.trim(),
      address: editingCompany.address.trim(),
      city: editingCompany.city.trim(),
      postalCode: editingCompany.postalCode.trim(),
      bankAccount: editingCompany.bankAccount?.trim() || '',
    };

    const updated = await adminService.saveInstallerCompany(
      normalized,
      setAsDefaultOnSave
    );
    setEditingCompany(null);
    setFormError(null);
    onSettingsUpdated(
      updated,
      `Empresa "${normalized.companyName}" guardada correctamente.`
    );
  };

  const handleSetDefault = async (companyId: string, name: string) => {
    const updated = await adminService.setDefaultInstallerCompany(companyId);
    onSettingsUpdated(
      updated,
      `"${name}" establecida como empresa principal por defecto.`
    );
  };

  const handleDelete = async (companyId: string, name: string) => {
    const updated = await adminService.deleteInstallerCompany(companyId);
    if (editingCompany?.id === companyId) {
      setEditingCompany(null);
    }
    onSettingsUpdated(updated, `Empresa "${name}" eliminada.`);
  };

  const cifValidation = editingCompany
    ? validateSpanishTaxId(editingCompany.cif)
    : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-bold flex items-center gap-2">
            <Building2 className="w-4 h-4 text-primary" />
            Empresas Instaladoras Autorizadas y Logotipos
          </h4>
          <p className="text-xs text-muted-foreground">
            Gestiona una o varias empresas con su logo corporativo. La marcada como principal se cargará automáticamente en cada presupuesto nuevo y en los 3 PDFs.
          </p>
        </div>

        <button
          type="button"
          onClick={openNewForm}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 shrink-0 shadow-xs"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Nueva Empresa</span>
        </button>
      </div>

      {/* FORMULARIO DE ALTA / EDICIÓN */}
      {editingCompany && (
        <div className="p-4 sm:p-5 rounded-xl border border-primary/30 bg-primary/5 space-y-4">
          <div className="flex items-center justify-between border-b border-primary/15 pb-2.5">
            <span className="text-xs font-bold text-primary uppercase tracking-wider">
              {companies.some((c) => c.id === editingCompany.id)
                ? 'Editar Empresa Instaladora'
                : 'Alta de Nueva Empresa Instaladora'}
            </span>
            <button
              type="button"
              onClick={() => {
                setEditingCompany(null);
                setFormError(null);
              }}
              className="p-1 rounded text-muted-foreground hover:text-foreground"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {formError && (
            <div className="p-3 rounded-lg border border-destructive/40 bg-destructive/10 text-destructive text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Bloque de Logo Corporativo */}
          <div className="p-3.5 rounded-xl border border-border bg-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-24 h-14 rounded-lg border border-dashed border-border bg-muted/30 flex items-center justify-center overflow-hidden shrink-0">
                {editingCompany.logoDataUrl ? (
                  <img
                    src={editingCompany.logoDataUrl}
                    alt="Vista previa logo empresa"
                    className="max-w-full max-h-full object-contain p-1"
                  />
                ) : (
                  <Building2 className="w-6 h-6 text-muted-foreground/60" />
                )}
              </div>
              <div className="space-y-0.5 min-w-0">
                <span className="text-xs font-bold block text-foreground">
                  Logotipo Corporativo para PDFs
                </span>
                <span className="text-[11px] text-muted-foreground block">
                  PNG, JPG, WebP o SVG. Se optimiza automáticamente manteniendo proporciones sin deformar.
                </span>
                {editingCompany.logoDataUrl && (
                  <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 block">
                    Listo ({editingCompany.logoWidthPx || '?'}×{editingCompany.logoHeightPx || '?'} px)
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={handleLogoFileChange}
                className="hidden"
                aria-label="Seleccionar archivo de logo"
              />
              <button
                type="button"
                disabled={isProcessingLogo}
                onClick={() => logoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground"
              >
                <ImagePlus className="w-3.5 h-3.5 text-primary" />
                <span>
                  {isProcessingLogo
                    ? 'Procesando...'
                    : editingCompany.logoDataUrl
                    ? 'Cambiar Logo'
                    : 'Subir Logo'}
                </span>
              </button>
              {editingCompany.logoDataUrl && (
                <button
                  type="button"
                  onClick={() =>
                    setEditingCompany({
                      ...editingCompany,
                      logoDataUrl: undefined,
                      logoWidthPx: undefined,
                      logoHeightPx: undefined,
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-destructive/30 text-destructive hover:bg-destructive/10 text-xs font-semibold"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Quitar</span>
                </button>
              )}
            </div>
          </div>

          {/* Campos Fiscales y Contacto */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-6">
              <label className="text-[11px] font-semibold block mb-1">
                Razón Social / Nombre Comercial *
              </label>
              <DictationInput
                value={editingCompany.companyName}
                onChange={(val) =>
                  setEditingCompany({ ...editingCompany, companyName: val })
                }
                placeholder="ej. RIBAX Instalaciones Técnicas S.L."
              />
            </div>

            <div className="sm:col-span-3">
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-semibold">CIF / NIF *</label>
                {editingCompany.cif && cifValidation && (
                  <span
                    className={cn(
                      'text-[10px] font-bold',
                      cifValidation.isValid
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-destructive'
                    )}
                  >
                    {cifValidation.isValid ? 'Válido' : 'Inválido'}
                  </span>
                )}
              </div>
              <input
                type="text"
                value={editingCompany.cif}
                onChange={(e) =>
                  setEditingCompany({
                    ...editingCompany,
                    cif: e.target.value.toUpperCase(),
                  })
                }
                placeholder="B12345674"
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-mono uppercase focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="text-[11px] font-semibold block mb-1">
                N.º Instalador (REBT/RITE/Gas)
              </label>
              <input
                type="text"
                value={editingCompany.installerNumber}
                onChange={(e) =>
                  setEditingCompany({
                    ...editingCompany,
                    installerNumber: e.target.value,
                  })
                }
                placeholder="REBT-28/4412"
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="text-[11px] font-semibold block mb-1">Teléfono</label>
              <DictationInput
                value={editingCompany.phone}
                onChange={(val) =>
                  setEditingCompany({ ...editingCompany, phone: val })
                }
                placeholder="91 234 56 78"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="text-[11px] font-semibold block mb-1">Email</label>
              <input
                type="email"
                value={editingCompany.email}
                onChange={(e) =>
                  setEditingCompany({ ...editingCompany, email: e.target.value })
                }
                placeholder="contacto@empresa.es"
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="text-[11px] font-semibold block mb-1">
                IBAN (opcional para PDF Cliente)
              </label>
              <input
                type="text"
                value={editingCompany.bankAccount || ''}
                onChange={(e) =>
                  setEditingCompany({
                    ...editingCompany,
                    bankAccount: e.target.value,
                  })
                }
                placeholder="ES00 0000 0000..."
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-mono focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div className="sm:col-span-6">
              <label className="text-[11px] font-semibold block mb-1">
                Dirección Fiscal
              </label>
              <DictationInput
                value={editingCompany.address}
                onChange={(val) =>
                  setEditingCompany({ ...editingCompany, address: val })
                }
                placeholder="Polígono Industrial Nave 12"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="text-[11px] font-semibold block mb-1">Ciudad</label>
              <DictationInput
                value={editingCompany.city}
                onChange={(val) =>
                  setEditingCompany({ ...editingCompany, city: val })
                }
                placeholder="Madrid"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="text-[11px] font-semibold block mb-1">
                Cód. Postal
              </label>
              <input
                type="text"
                value={editingCompany.postalCode}
                onChange={(e) =>
                  setEditingCompany({
                    ...editingCompany,
                    postalCode: e.target.value,
                  })
                }
                placeholder="28021"
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-mono focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>

          {/* Especialidades */}
          <div>
            <span className="text-[11px] font-semibold block mb-1.5">
              Especialidades Habilitadas
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(['electricidad', 'fontaneria', 'climatizacion'] as Discipline[]).map(
                (disc) => {
                  const selected = (editingCompany.specialties || []).includes(
                    disc
                  );
                  const labelMap: Record<Discipline, string> = {
                    electricidad: 'Electricidad',
                    fontaneria: 'Fontanería',
                    climatizacion: 'Climatización',
                    general: 'General',
                  };
                  return (
                    <button
                      key={disc}
                      type="button"
                      onClick={() => toggleSpecialty(disc)}
                      className={cn(
                        'py-2 px-2.5 rounded-lg border text-xs font-semibold transition-colors',
                        selected
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background border-border text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {labelMap[disc]}
                    </button>
                  );
                }
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-primary/15">
            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={setAsDefaultOnSave}
                onChange={(e) => setSetAsDefaultOnSave(e.target.checked)}
                className="w-4 h-4 rounded accent-primary"
              />
              <span>Marcar como empresa principal por defecto</span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingCompany(null);
                  setFormError(null);
                }}
                className="px-3.5 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveCompany}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Guardar Empresa</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LISTADO DE EMPRESAS GUARDADAS */}
      {companies.length === 0 ? (
        <div className="p-6 rounded-xl border border-dashed border-border text-center space-y-2">
          <Building2 className="w-8 h-8 text-muted-foreground mx-auto opacity-60" />
          <p className="text-xs sm:text-sm font-medium text-foreground">
            Aún no hay empresas instaladoras registradas en Administración.
          </p>
          <p className="text-xs text-muted-foreground">
            Pulsa &quot;Nueva Empresa&quot; para guardar tu razón social, CIF, nº instalador y logo corporativo.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {companies.map((company) => {
            const isDefault =
              company.id === defaultId ||
              (!defaultId && companies[0]?.id === company.id);

            return (
              <div
                key={company.id}
                className={cn(
                  'p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors',
                  isDefault
                    ? 'border-primary/40 bg-primary/5'
                    : 'border-border bg-card'
                )}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-16 h-11 rounded-lg border border-border bg-background flex items-center justify-center overflow-hidden shrink-0">
                    {company.logoDataUrl ? (
                      <img
                        src={company.logoDataUrl}
                        alt={`Logo ${company.companyName}`}
                        className="max-w-full max-h-full object-contain p-0.5"
                      />
                    ) : (
                      <Building2 className="w-5 h-5 text-muted-foreground" />
                    )}
                  </div>

                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-foreground truncate">
                        {company.companyName}
                      </span>
                      {isDefault && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-primary text-primary-foreground">
                          <Star className="w-2.5 h-2.5 fill-current" />
                          Principal por defecto
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground font-mono truncate">
                      CIF: {company.cif || '-'} · Carné: {company.installerNumber || '-'}
                      {company.city ? ` · ${company.city}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {!isDefault && (
                    <button
                      type="button"
                      onClick={() =>
                        handleSetDefault(company.id, company.companyName)
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-primary" />
                      <span>Hacer principal</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditForm(company)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Editar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(company.id, company.companyName)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-destructive/10 hover:text-destructive text-xs font-semibold text-muted-foreground"
                    title="Eliminar empresa"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
