import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Copy,
  FolderOpen,
  Layers,
  MapPin,
  Plus,
  Search,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import type { Estimate, EstimateStatus } from '../../types/domain';
import { cn } from '../../lib/utils';
import { formatCurrency } from '../../lib/math/money';
import { normalizeEmail } from '../../lib/cloud/rbac';

export type EstimateFilterGroup = 'all' | 'draft' | 'sent' | 'approved' | 'rejected';

interface EstimatesManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  estimates: Estimate[];
  activeEstimateId: string | null;
  onSelectEstimate: (estimate: Estimate) => void;
  onCreateNew: () => void;
  onDuplicateEstimate: (id: string) => void;
  onDeleteEstimate: (id: string) => void;
  onChangeStatus: (id: string, status: EstimateStatus) => void;
  showModeBadge?: boolean;
  canViewAllEstimates?: boolean;
  canEditAllEstimates?: boolean;
  currentUserUid?: string | null;
}

const STEP_LABELS: Record<number, string> = {
  1: '1 Agentes',
  2: '2 Mediciones',
  3: '3 Márgenes',
  4: '4 Auditoría',
  5: '5 PDFs',
};

function mapStatusToGroup(
  status: Estimate['status']
): Exclude<EstimateFilterGroup, 'all'> {
  if (status === 'sent' || status === 'reviewed') return 'sent';
  if (status === 'approved' || status === 'in_progress' || status === 'completed') {
    return 'approved';
  }
  if (status === 'rejected') return 'rejected';
  return 'draft';
}

function getStatusBadgeClasses(status: Estimate['status']): string {
  const group = mapStatusToGroup(status);
  if (group === 'approved') {
    return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
  }
  if (group === 'sent') {
    return 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300';
  }
  if (group === 'rejected') {
    return 'border-destructive/30 bg-destructive/10 text-destructive';
  }
  return 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300';
}

function formatDateTimeEs(iso?: string): string {
  if (!iso) return 'Sin fecha';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Sin fecha';
  return d.toLocaleDateString('es-ES', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isModeBEstimate(est: Estimate): boolean {
  if (est.activeMeasurementMode === 'modeB') return true;
  if (!est.floorplanProject) return false;
  return (
    est.floorplanProject.rooms.length > 0 ||
    est.floorplanProject.mepElements.length > 0
  );
}

export function EstimatesManagerModal({
  isOpen,
  onClose,
  estimates,
  activeEstimateId,
  onSelectEstimate,
  onCreateNew,
  onDuplicateEstimate,
  onDeleteEstimate,
  onChangeStatus,
  showModeBadge = true,
  canViewAllEstimates = false,
  canEditAllEstimates = false,
  currentUserUid = null,
}: EstimatesManagerModalProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<EstimateFilterGroup>('all');
  const [ownerFilter, setOwnerFilter] = useState<string>('all');

  const ownerOptions = useMemo(() => {
    if (!canViewAllEstimates) return [];
    const byEmail = new Map<string, { email: string; label: string; count: number }>();
    for (const est of estimates) {
      const email = normalizeEmail(est.ownerEmail);
      if (!email) continue;
      const existing = byEmail.get(email);
      if (existing) {
        existing.count += 1;
      } else {
        const label = est.ownerName?.trim()
          ? `${est.ownerName.trim()} (${email})`
          : email;
        byEmail.set(email, { email, label, count: 1 });
      }
    }
    return Array.from(byEmail.values()).sort((a, b) =>
      a.email.localeCompare(b.email, 'es')
    );
  }, [canViewAllEstimates, estimates]);

  const counts = useMemo(() => {
    const map: Record<EstimateFilterGroup, number> = {
      all: estimates.length,
      draft: 0,
      sent: 0,
      approved: 0,
      rejected: 0,
    };
    for (const est of estimates) {
      map[mapStatusToGroup(est.status)] += 1;
    }
    return map;
  }, [estimates]);

  const filteredEstimates = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return estimates.filter((est) => {
      if (statusFilter !== 'all' && mapStatusToGroup(est.status) !== statusFilter) {
        return false;
      }
      if (
        canViewAllEstimates &&
        ownerFilter !== 'all' &&
        normalizeEmail(est.ownerEmail) !== ownerFilter
      ) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        est.project.referenceNumber,
        est.project.title,
        est.project.siteAddress,
        est.project.city,
        est.client.name,
        est.client.nifCif,
        est.ownerEmail,
        est.ownerName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [estimates, searchTerm, statusFilter, canViewAllEstimates, ownerFilter]);

  if (!isOpen) return null;

  const filterOptions: Array<{ id: EstimateFilterGroup; label: string }> = [
    { id: 'all', label: 'Todos' },
    { id: 'draft', label: 'Borrador' },
    { id: 'sent', label: 'Enviado' },
    { id: 'approved', label: 'Aceptado' },
    { id: 'rejected', label: 'Rechazado' },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Gestor de Mis Presupuestos"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-background/80 backdrop-blur-xs overflow-hidden"
    >
      <div className="relative w-full max-w-5xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col animate-in fade-in zoom-in-95">
        {/* Cabecera */}
        <div className="p-5 border-b border-border bg-muted/30 flex items-start justify-between gap-4 shrink-0">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <FolderOpen className="w-4 h-4" />
              </div>
              <h2 className="text-lg font-bold text-foreground">
                Mis Presupuestos ({estimates.length})
              </h2>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Gestiona múltiples obras en paralelo, cambia estados, duplica presupuestos base o retoma exactamente en el paso donde lo dejaste.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onCreateNew();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 shadow-2xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nuevo Presupuesto</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
              aria-label="Cerrar gestor de presupuestos"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Buscador y filtros por estado */}
        <div className="p-4 border-b border-border bg-card space-y-3 shrink-0">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por cliente, código PRE-..., obra o dirección..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-border bg-background text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {canViewAllEstimates && ownerOptions.length > 0 && (
                <div className="inline-flex items-center gap-1.5 mr-1">
                  <Users className="w-3.5 h-3.5 text-primary shrink-0" />
                  <select
                    aria-label="Filtrar presupuestos por usuario"
                    value={ownerFilter}
                    onChange={(e) => setOwnerFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    <option value="all">
                      Todos los usuarios ({estimates.length})
                    </option>
                    {ownerOptions.map((opt) => (
                      <option key={opt.email} value={opt.email}>
                        {opt.label} ({opt.count})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {filterOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={cn(
                    'px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap',
                    statusFilter === opt.id
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background border-border text-muted-foreground hover:text-foreground'
                  )}
                >
                  {opt.label} ({counts[opt.id]})
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Lista de presupuestos */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-3 bg-muted/10">
          {filteredEstimates.length === 0 ? (
            <div className="p-8 rounded-xl border border-dashed border-border bg-card text-center space-y-2">
              <p className="text-sm font-semibold text-foreground">
                No hay presupuestos que coincidan con tu búsqueda o filtro.
              </p>
              <p className="text-xs text-muted-foreground">
                Prueba limpiando el texto de búsqueda o inicia un nuevo expediente.
              </p>
            </div>
          ) : (
            filteredEstimates.map((est) => {
              const isActive = est.id === activeEstimateId;
              const lastStep = est.lastActiveStep ?? 1;
              const itemsCount = est.chapters.reduce(
                (acc, ch) => acc + ch.items.length,
                0
              );
              const statusGroup = mapStatusToGroup(est.status);
              const isModeB = showModeBadge && isModeBEstimate(est);
              const isForeign =
                Boolean(currentUserUid && est.ownerUid && est.ownerUid !== currentUserUid);
              const canModify =
                !currentUserUid ||
                !est.ownerUid ||
                est.ownerUid === currentUserUid ||
                Boolean(canEditAllEstimates);
              const ownerLabel =
                est.ownerName?.trim() || est.ownerEmail?.trim() || '';

              return (
                <div
                  key={est.id}
                  className={cn(
                    'p-4 rounded-xl border bg-card transition-all space-y-3',
                    isActive
                      ? 'border-primary ring-1 ring-primary/30 bg-primary/5'
                      : 'border-border hover:border-primary/40'
                  )}
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-muted text-foreground border border-border">
                          {est.project.referenceNumber || 'SIN-REF'}
                        </span>
                        {isActive && (
                          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-primary text-primary-foreground">
                            Activo
                          </span>
                        )}
                        {showModeBadge && (
                          <span
                            className={cn(
                              'text-[10px] font-bold px-2 py-0.5 rounded-full border',
                              isModeB
                                ? 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/30'
                                : 'bg-muted text-muted-foreground border-border'
                            )}
                          >
                            {isModeB ? 'Modo B · 2D/3D' : 'Modo A'}
                          </span>
                        )}
                        <select
                          aria-label={`Estado de ${est.project.referenceNumber}`}
                          value={statusGroup}
                          disabled={!canModify}
                          onChange={(e) =>
                            onChangeStatus(est.id, e.target.value as EstimateStatus)
                          }
                          className={cn(
                            'text-[11px] font-bold px-2 py-0.5 rounded-full border focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-65 disabled:cursor-not-allowed',
                            canModify ? 'cursor-pointer' : '',
                            getStatusBadgeClasses(est.status)
                          )}
                        >
                          <option value="draft">Borrador</option>
                          <option value="sent">Enviado</option>
                          <option value="approved">Aceptado</option>
                          <option value="rejected">Rechazado</option>
                        </select>
                        {canViewAllEstimates && ownerLabel && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300">
                            Propietario: {ownerLabel}
                          </span>
                        )}
                        {isForeign && !canModify && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border border-border bg-muted text-muted-foreground">
                            Solo lectura
                          </span>
                        )}
                      </div>

                      <h3 className="text-sm sm:text-base font-bold text-foreground truncate">
                        {est.project.title?.trim() || 'Obra sin título especificado'}
                      </h3>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <User className="w-3.5 h-3.5 text-primary/80" />
                          <span>
                            {est.client.name?.trim() || 'Cliente pendiente'}
                          </span>
                        </span>
                        {(est.project.siteAddress || est.project.city) && (
                          <span className="inline-flex items-center gap-1 truncate max-w-xs">
                            <MapPin className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">
                              {[est.project.siteAddress, est.project.city]
                                .filter(Boolean)
                                .join(', ')}
                            </span>
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1">
                          <Layers className="w-3.5 h-3.5" />
                          <span>
                            {est.chapters.length} cap. · {itemsCount} part.
                          </span>
                        </span>
                        <span>
                          Act.: {formatDateTimeEs(est.project.updatedAt || est.project.createdAt)}
                        </span>
                      </div>
                    </div>

                    {/* Totales + Acciones */}
                    <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row sm:items-center lg:items-end xl:items-center justify-between gap-3 shrink-0 border-t lg:border-t-0 pt-2.5 lg:pt-0 border-border">
                      <div className="text-left sm:text-right">
                        <div className="text-[11px] text-muted-foreground">
                          Base:{' '}
                          <span className="font-mono font-semibold text-foreground">
                            {formatCurrency(est.financials.netTaxBase)}
                          </span>
                        </div>
                        <div className="text-sm font-black font-mono text-primary">
                          Total: {formatCurrency(est.financials.totalWithTax)}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectEstimate(est)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 shadow-2xs"
                        >
                          <span>
                            Continuar en Paso {STEP_LABELS[lastStep] ?? lastStep}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => onDuplicateEstimate(est.id)}
                          title="Duplicar presupuesto como nuevo borrador"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground"
                        >
                          <Copy className="w-3.5 h-3.5 text-primary" />
                          <span>Duplicar</span>
                        </button>

                        {canModify && (
                          <button
                            type="button"
                            onClick={() => {
                              const ref = est.project.referenceNumber || est.id;
                              const ok =
                                typeof window === 'undefined' ||
                                window.confirm(
                                  `¿Eliminar definitivamente el presupuesto ${ref}? Esta acción no se puede deshacer.`
                                );
                              if (ok) {
                                onDeleteEstimate(est.id);
                              }
                            }}
                            title="Eliminar presupuesto"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-destructive/30 text-destructive hover:bg-destructive/10 text-xs font-semibold"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Eliminar</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
