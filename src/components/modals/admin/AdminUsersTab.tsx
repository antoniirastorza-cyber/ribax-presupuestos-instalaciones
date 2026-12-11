import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Crown,
  Loader2,
  MailPlus,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import type {
  PendingUserInvite,
  UserPermissions,
  UserProfileRecord,
  UserRole,
} from '../../../types/domain';
import { cn } from '../../../lib/utils';
import {
  deletePendingInviteInCloud,
  formatCloudAuthError,
  getDefaultPermissionsForRole,
  getUserRoleLabel,
  isRootSuperAdminEmail,
  normalizeUserPermissions,
  savePendingInviteInCloud,
  subscribeToAllUsersInCloud,
  subscribeToPendingInvitesInCloud,
  updateUserProfileAccessInCloud,
} from '../../../lib/cloud/firebase-sync';

interface AdminUsersTabProps {
  currentProfile: UserProfileRecord;
  onNotify?: (message: string) => void;
}

const PERMISSION_OPTIONS: Array<{
  key: keyof UserPermissions;
  label: string;
  hint: string;
}> = [
  {
    key: 'canViewAllEstimates',
    label: 'Ver todos los presupuestos',
    hint: 'Consultar expedientes creados por cualquier usuario',
  },
  {
    key: 'canEditAllEstimates',
    label: 'Editar presupuestos ajenos',
    hint: 'Modificar, cambiar estado o borrar obras de otros',
  },
  {
    key: 'canAccessAdminCatalog',
    label: 'Catálogo y Tarifas',
    hint: 'Editar tarifas €/h, Base Mercado, proveedores y presets',
  },
  {
    key: 'canAccessAdminCompanies',
    label: 'Empresas y Legales',
    hint: 'Editar empresas instaladoras, logos y garantías',
  },
  {
    key: 'canAccessCloudAndAi',
    label: 'IA, Nube y Seguridad',
    hint: 'Configurar clave Gemini, Firebase y reglas Firestore',
  },
  {
    key: 'canManageUsers',
    label: 'Gestionar Usuarios',
    hint: 'Asignar roles, permisos y pre-autorizaciones',
  },
];

function formatDateTimeEs(iso?: string): string {
  if (!iso) return 'Sin registro';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Sin registro';
  return d.toLocaleDateString('es-ES', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getInitials(name?: string, email?: string): string {
  const source = (name || email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function getRoleBadgeClasses(role: UserRole): string {
  if (role === 'superadmin') {
    return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
  }
  if (role === 'admin') {
    return 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30';
  }
  return 'bg-muted text-muted-foreground border-border';
}

export function AdminUsersTab({
  currentProfile,
  onNotify,
}: AdminUsersTabProps) {
  const [users, setUsers] = useState<UserProfileRecord[]>([]);
  const [invites, setInvites] = useState<PendingUserInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [savingUid, setSavingUid] = useState<string | null>(null);
  const [rowSavedUid, setRowSavedUid] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Formulario Pre-autorizar correo
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('admin');
  const [invitePerms, setInvitePerms] = useState<UserPermissions>(() =>
    getDefaultPermissionsForRole('admin')
  );
  const [isSavingInvite, setIsSavingInvite] = useState(false);

  useEffect(() => {
    let active = true;
    let unsubUsers: (() => void) | undefined;
    let unsubInvites: (() => void) | undefined;

    Promise.all([
      subscribeToAllUsersInCloud(
        (list) => {
          if (!active) return;
          setUsers(list);
          setLoading(false);
          setLoadError(null);
        },
        (err) => {
          if (!active) return;
          setLoading(false);
          setLoadError(formatCloudAuthError(err));
        }
      ),
      subscribeToPendingInvitesInCloud(
        (list) => {
          if (!active) return;
          setInvites(list);
        },
        () => {
          // Optional invite read error is non-blocking if users loaded
        }
      ),
    ])
      .then(([uUnsub, iUnsub]) => {
        if (!active) {
          uUnsub();
          iUnsub();
          return;
        }
        unsubUsers = uUnsub;
        unsubInvites = iUnsub;
      })
      .catch((err) => {
        if (!active) return;
        setLoading(false);
        setLoadError(formatCloudAuthError(err));
      });

    return () => {
      active = false;
      unsubUsers?.();
      unsubInvites?.();
    };
  }, []);

  const filteredUsers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.email.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        getUserRoleLabel(u.role).toLowerCase().includes(q)
    );
  }, [users, searchTerm]);

  const markRowSaved = (uid: string, msg: string) => {
    setRowSavedUid(uid);
    onNotify?.(msg);
    setTimeout(() => {
      setRowSavedUid((prev) => (prev === uid ? null : prev));
    }, 2200);
  };

  const handleUpdateUser = async (
    target: UserProfileRecord,
    patch: {
      role?: UserRole;
      permissions?: UserPermissions;
      active?: boolean;
    },
    successText: string
  ) => {
    setSavingUid(target.uid);
    setActionError(null);
    try {
      await updateUserProfileAccessInCloud(target, patch);
      markRowSaved(target.uid, successText);
    } catch (err) {
      setActionError(formatCloudAuthError(err));
    } finally {
      setSavingUid((prev) => (prev === target.uid ? null : prev));
    }
  };

  const handleInviteRoleChange = (nextRole: UserRole) => {
    setInviteRole(nextRole);
    setInvitePerms(getDefaultPermissionsForRole(nextRole));
  };

  const handleCreateInvite = async () => {
    setActionError(null);
    setIsSavingInvite(true);
    try {
      const saved = await savePendingInviteInCloud({
        email: inviteEmail,
        displayName: inviteName,
        role: inviteRole,
        permissions: invitePerms,
        active: true,
        invitedByEmail: currentProfile.email,
      });
      setInviteEmail('');
      setInviteName('');
      setInviteRole('admin');
      setInvitePerms(getDefaultPermissionsForRole('admin'));
      onNotify?.(
        `Pre-autorización guardada para ${saved.email} (${getUserRoleLabel(saved.role)}).`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : formatCloudAuthError(err)
      );
    } finally {
      setIsSavingInvite(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabecera informativa */}
      <div className="p-4 rounded-xl border border-primary/25 bg-primary/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <h4 className="text-sm font-bold flex items-center gap-2 text-foreground">
            <Users className="w-4 h-4 text-primary" />
            <span>Control de Acceso Multi-usuario y Permisos Granulares (RBAC)</span>
          </h4>
          <p className="text-xs text-muted-foreground">
            Asigna roles (<strong className="text-foreground">Superadministrador</strong>,{' '}
            <strong className="text-foreground">Administrador</strong> o{' '}
            <strong className="text-foreground">Usuario</strong>) y permisos exactos en tiempo real. Los Superadministradores Raíz están protegidos frente a cambios o suspensiones.
          </p>
        </div>
        <span className="text-[11px] font-mono font-bold px-2.5 py-1 rounded-full bg-card border border-border text-foreground shrink-0">
          {users.length} usuario(s) en nube
        </span>
      </div>

      {actionError && (
        <div className="p-3 rounded-xl border border-destructive/40 bg-destructive/10 text-destructive text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* 1. PRE-AUTORIZAR CORREO ANTES DEL PRIMER ACCESO */}
      <div className="p-4 sm:p-5 rounded-xl border border-border bg-muted/20 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h5 className="text-xs sm:text-sm font-bold flex items-center gap-1.5 text-foreground">
              <MailPlus className="w-4 h-4 text-primary" />
              <span>Pre-autorizar correo / Añadir usuario antes de su primer acceso</span>
            </h5>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Cuando esa persona inicie sesión con Google por primera vez, recibirá automáticamente el rol y permisos configurados aquí.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label
              htmlFor="rbac-invite-email"
              className="text-[11px] font-semibold text-muted-foreground block mb-1"
            >
              Correo electrónico Google *
            </label>
            <input
              id="rbac-invite-email"
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="instalador@empresa.com"
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div>
            <label
              htmlFor="rbac-invite-name"
              className="text-[11px] font-semibold text-muted-foreground block mb-1"
            >
              Nombre orientativo (opcional)
            </label>
            <input
              id="rbac-invite-name"
              type="text"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              placeholder="Ej. Oficial Eléctrico / Oficina"
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div>
            <label
              htmlFor="rbac-invite-role"
              className="text-[11px] font-semibold text-muted-foreground block mb-1"
            >
              Rol inicial
            </label>
            <select
              id="rbac-invite-role"
              value={inviteRole}
              onChange={(e) => handleInviteRoleChange(e.target.value as UserRole)}
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="user">Usuario estándar</option>
              <option value="admin">Administrador</option>
              <option value="superadmin">Superadministrador</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {PERMISSION_OPTIONS.map((opt) => {
            const lockedSuper = inviteRole === 'superadmin';
            return (
              <label
                key={opt.key}
                className={cn(
                  'p-2.5 rounded-lg border border-border bg-card flex items-start gap-2 text-xs',
                  lockedSuper ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer hover:bg-muted/30'
                )}
              >
                <input
                  type="checkbox"
                  disabled={lockedSuper}
                  checked={invitePerms[opt.key]}
                  onChange={(e) =>
                    setInvitePerms((prev) =>
                      normalizeUserPermissions(inviteRole, {
                        ...prev,
                        [opt.key]: e.target.checked,
                      })
                    )
                  }
                  className="mt-0.5 rounded text-primary focus:ring-primary"
                />
                <div className="min-w-0">
                  <span className="font-semibold text-foreground block">{opt.label}</span>
                  <span className="text-[10px] text-muted-foreground block">{opt.hint}</span>
                </div>
              </label>
            );
          })}
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={isSavingInvite || !inviteEmail.trim()}
            onClick={() => void handleCreateInvite()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 disabled:opacity-50"
          >
            {isSavingInvite ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <MailPlus className="w-3.5 h-3.5" />
            )}
            <span>Guardar Pre-autorización</span>
          </button>
        </div>

        {invites.length > 0 && (
          <div className="pt-3 border-t border-border space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
              Correos pre-autorizados pendientes ({invites.length})
            </span>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {invites.map((inv) => (
                <div
                  key={inv.email}
                  className="p-2.5 rounded-lg border border-border bg-card flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-foreground truncate">
                        {inv.email}
                      </span>
                      <span
                        className={cn(
                          'text-[10px] font-bold px-2 py-0.2 rounded-full border',
                          getRoleBadgeClasses(inv.role)
                        )}
                      >
                        {getUserRoleLabel(inv.role)}
                      </span>
                    </div>
                    {inv.displayName && (
                      <span className="text-[11px] text-muted-foreground block truncate">
                        {inv.displayName}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void deletePendingInviteInCloud(inv.email)}
                    className="p-1 rounded text-muted-foreground hover:text-destructive shrink-0"
                    title="Eliminar pre-autorización"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 2. LISTADO EN TIEMPO REAL DE USUARIOS REGISTRADOS */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <h5 className="text-xs sm:text-sm font-bold flex items-center gap-1.5 text-foreground">
            <Shield className="w-4 h-4 text-primary" />
            <span>Usuarios Registrados en Firestore ({users.length})</span>
          </h5>

          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar usuario o email..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        </div>

        {loading ? (
          <div className="p-6 rounded-xl border border-border bg-card flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin text-primary" />
            <span>Cargando usuarios registrados en Firestore...</span>
          </div>
        ) : loadError ? (
          <div className="p-4 rounded-xl border border-destructive/40 bg-destructive/10 text-destructive text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong className="block">No se pudo leer la colección users en Firestore</strong>
              <span>{loadError}</span>
            </div>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-6 rounded-xl border border-dashed border-border bg-card text-center text-xs text-muted-foreground">
            No hay usuarios que coincidan con el filtro actual.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredUsers.map((user) => {
              const isRoot = isRootSuperAdminEmail(user.email);
              const isSelf = user.uid === currentProfile.uid;
              const isLockedPerms = isRoot || user.role === 'superadmin';
              const isBusy = savingUid === user.uid;
              const isSaved = rowSavedUid === user.uid;

              return (
                <div
                  key={user.uid}
                  className={cn(
                    'p-4 rounded-xl border bg-card space-y-3 transition-all',
                    !user.active
                      ? 'border-destructive/40 bg-destructive/5'
                      : isRoot
                        ? 'border-amber-500/35 bg-amber-500/5'
                        : 'border-border'
                  )}
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    {/* Identidad del usuario */}
                    <div className="flex items-center gap-3 min-w-0">
                      {user.photoURL ? (
                        <img
                          src={user.photoURL}
                          alt={user.displayName}
                          className="w-10 h-10 rounded-full object-cover border border-border shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-primary/15 text-primary font-bold text-xs flex items-center justify-center border border-primary/25 shrink-0">
                          {getInitials(user.displayName, user.email)}
                        </div>
                      )}

                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs sm:text-sm font-bold text-foreground truncate">
                            {user.displayName}
                          </span>
                          {isSelf && (
                            <span className="text-[10px] font-bold px-2 py-0.2 rounded-full bg-primary text-primary-foreground">
                              Tú
                            </span>
                          )}
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.2 rounded-full border',
                              getRoleBadgeClasses(user.role)
                            )}
                          >
                            {user.role === 'superadmin' && (
                              <Crown className="w-2.5 h-2.5" />
                            )}
                            <span>{getUserRoleLabel(user.role)}</span>
                          </span>
                          {isRoot && (
                            <span className="text-[10px] font-bold px-2 py-0.2 rounded-full bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40">
                              Superadmin Raíz · Protegido
                            </span>
                          )}
                          {!user.active && (
                            <span className="text-[10px] font-bold px-2 py-0.2 rounded-full bg-destructive/15 text-destructive border border-destructive/30">
                              Suspendido
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground font-mono truncate">
                          {user.email || user.uid} · Último acceso: {formatDateTimeEs(user.lastLoginAt)}
                        </p>
                      </div>
                    </div>

                    {/* Controles rápidos: estado, rol y feedback */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {isBusy && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>Guardando...</span>
                        </span>
                      )}
                      {!isBusy && isSaved && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Guardado ✓</span>
                        </span>
                      )}

                      <button
                        type="button"
                        disabled={isRoot || isSelf || isBusy}
                        onClick={() =>
                          void handleUpdateUser(
                            user,
                            { active: !user.active },
                            `${user.email} ${!user.active ? 'reactivado' : 'suspendido'}.`
                          )
                        }
                        title={
                          isRoot
                            ? 'Superadministrador Raíz permanente'
                            : isSelf
                              ? 'No puedes suspender tu propia cuenta'
                              : user.active
                                ? 'Suspender acceso nube de este usuario'
                                : 'Reactivar acceso nube'
                        }
                        className={cn(
                          'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors disabled:opacity-50',
                          user.active
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                            : 'border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/20'
                        )}
                      >
                        {user.active ? (
                          <>
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Activo</span>
                          </>
                        ) : (
                          <>
                            <UserX className="w-3.5 h-3.5" />
                            <span>Suspendido</span>
                          </>
                        )}
                      </button>

                      <select
                        aria-label={`Rol de ${user.email}`}
                        disabled={isRoot || isBusy}
                        value={user.role}
                        onChange={(e) => {
                          const nextRole = e.target.value as UserRole;
                          const nextPerms = getDefaultPermissionsForRole(nextRole);
                          void handleUpdateUser(
                            user,
                            { role: nextRole, permissions: nextPerms },
                            `Rol de ${user.email} actualizado a ${getUserRoleLabel(nextRole)}.`
                          );
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
                      >
                        <option value="user">Usuario estándar</option>
                        <option value="admin">Administrador</option>
                        <option value="superadmin">Superadministrador</option>
                      </select>
                    </div>
                  </div>

                  {/* Permisos granulares */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-border/70">
                    {PERMISSION_OPTIONS.map((opt) => (
                      <label
                        key={opt.key}
                        className={cn(
                          'px-2.5 py-1.5 rounded-lg border border-border bg-background flex items-center gap-2 text-[11px]',
                          isLockedPerms || isBusy
                            ? 'opacity-75 cursor-not-allowed'
                            : 'cursor-pointer hover:bg-muted/40'
                        )}
                        title={opt.hint}
                      >
                        <input
                          type="checkbox"
                          disabled={isLockedPerms || isBusy}
                          checked={user.permissions[opt.key]}
                          onChange={(e) => {
                            const nextPerms = normalizeUserPermissions(
                              user.role,
                              {
                                ...user.permissions,
                                [opt.key]: e.target.checked,
                              },
                              user.email
                            );
                            void handleUpdateUser(
                              user,
                              { permissions: nextPerms },
                              `Permisos actualizados para ${user.email}.`
                            );
                          }}
                          className="rounded text-primary focus:ring-primary"
                        />
                        <span className="font-medium text-foreground truncate">
                          {opt.label}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
