import { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Cloud,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Key,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { cn } from '../../../lib/utils';
import {
  FIRESTORE_SECURITY_RULES_SNIPPET,
  clearFirebaseConfig,
  getStoredFirebaseConfig,
  hasCustomFirebaseConfigOverride,
  parseFirebaseConfigInput,
  saveFirebaseConfig,
  type CloudSyncStatus,
  type CloudUserProfile,
} from '../../../lib/cloud/firebase-sync';
import {
  clearGeminiApiKey,
  getConfiguredGeminiApiKey,
  isGeminiKeyFromEnv,
  saveGeminiApiKey,
  testGeminiApiKey,
} from '../../../services/ai/audit-assistant';
import {
  LocalAdminSettingsService,
  type AdminSettings,
} from '../../../services/storage/admin-settings';

interface AdminAiSystemTabProps {
  settings: AdminSettings;
  adminService: LocalAdminSettingsService;
  onToggleLockInstaller: (locked: boolean) => void;
  onSettingsUpdated: (updated: AdminSettings, message: string) => void;
  onAiConfigUpdated?: () => void;
  onLockAndClose: () => void;
  cloudUser?: CloudUserProfile | null;
  cloudStatus?: CloudSyncStatus;
  onCloudConfigChanged?: () => void;
  onCloudSignIn?: () => Promise<void> | void;
  onCloudSignOut?: () => Promise<void> | void;
  onCloudSyncNow?: () => Promise<void> | void;
}

export function AdminAiSystemTab({
  settings,
  adminService,
  onToggleLockInstaller,
  onSettingsUpdated,
  onAiConfigUpdated,
  onLockAndClose,
  cloudUser = null,
  cloudStatus = 'unconfigured',
  onCloudConfigChanged,
  onCloudSignIn,
  onCloudSignOut,
  onCloudSyncNow,
}: AdminAiSystemTabProps) {
  // Gemini API Key centralizada
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [hasConfiguredKey, setHasConfiguredKey] = useState(false);
  const [showKeyText, setShowKeyText] = useState(false);
  const [isTestingKey, setIsTestingKey] = useState(false);
  const [aiMessage, setAiMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Configuración Firebase Cloud Sync (PC <-> Tablet)
  const storedFb = getStoredFirebaseConfig();
  const [firebaseConfigInput, setFirebaseConfigInput] = useState(() =>
    storedFb ? JSON.stringify(storedFb, null, 2) : ''
  );
  const [hasFirebaseConfig, setHasFirebaseConfig] = useState(Boolean(storedFb));
  const [isCustomOverride, setIsCustomOverride] = useState(() =>
    hasCustomFirebaseConfigOverride()
  );
  const [cloudMessage, setCloudMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [rulesCopied, setRulesCopied] = useState(false);
  const [isCloudBusy, setIsCloudBusy] = useState(false);

  // Cambio de PIN
  const [newPinInput, setNewPinInput] = useState('');

  const envKeyActive = isGeminiKeyFromEnv();

  useEffect(() => {
    let active = true;
    async function load() {
      const key = await getConfiguredGeminiApiKey();
      if (!active) return;
      setApiKeyInput(key);
      setHasConfiguredKey(Boolean(key));
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const handleSaveKey = async () => {
    if (!apiKeyInput.trim()) return;
    await saveGeminiApiKey(apiKeyInput);
    setHasConfiguredKey(true);
    setAiMessage({
      type: 'success',
      text: 'Clave API de Gemini guardada localmente. Ya está disponible en Paso 2 y Paso 4.',
    });
    onAiConfigUpdated?.();
  };

  const handleTestKey = async () => {
    setIsTestingKey(true);
    setAiMessage(null);
    const res = await testGeminiApiKey(apiKeyInput);
    setAiMessage({
      type: res.ok ? 'success' : 'error',
      text: res.message,
    });
    setIsTestingKey(false);
  };

  const handleClearKey = async () => {
    await clearGeminiApiKey();
    const afterKey = await getConfiguredGeminiApiKey();
    setApiKeyInput(afterKey);
    setHasConfiguredKey(Boolean(afterKey));
    setAiMessage({
      type: 'success',
      text: envKeyActive
        ? 'Clave local eliminada (sigue activa la variable de entorno VITE_GEMINI_API_KEY).'
        : 'Clave API de Gemini eliminada del almacenamiento local.',
    });
    onAiConfigUpdated?.();
  };

  const handleSaveFirebaseConfig = () => {
    setCloudMessage(null);
    try {
      const parsed = parseFirebaseConfigInput(firebaseConfigInput);
      saveFirebaseConfig(parsed);
      setFirebaseConfigInput(JSON.stringify(parsed, null, 2));
      setHasFirebaseConfig(true);
      setIsCustomOverride(true);
      setCloudMessage({
        type: 'success',
        text: `Configuración de Firebase (${parsed.projectId}) guardada localmente. Ya puedes conectar con Google.`,
      });
      onCloudConfigChanged?.();
    } catch (err) {
      setCloudMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Error al validar la configuración Firebase.',
      });
    }
  };

  const handleClearFirebaseConfig = () => {
    clearFirebaseConfig();
    const afterEnv = getStoredFirebaseConfig();
    setFirebaseConfigInput(JSON.stringify(afterEnv, null, 2));
    setHasFirebaseConfig(true);
    setIsCustomOverride(false);
    setCloudMessage({
      type: 'success',
      text: 'Configuración personalizada eliminada. Restaurado proyecto base ribax-web por defecto.',
    });
    onCloudConfigChanged?.();
  };

  const handleCopyFirestoreRules = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(FIRESTORE_SECURITY_RULES_SNIPPET);
      }
      setRulesCopied(true);
      setTimeout(() => setRulesCopied(false), 2500);
    } catch {
      setCloudMessage({
        type: 'error',
        text: 'No se pudo copiar automáticamente; selecciona el bloque de reglas y cópialo manualmente.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* 0. SINCRONIZACIÓN NUBE FIREBASE (PC <-> TABLET) */}
      <div className="p-4 sm:p-5 rounded-xl border border-sky-500/30 bg-sky-500/5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-sky-500/15">
          <div className="flex items-center gap-2">
            <Cloud className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <h4 className="text-sm font-bold text-foreground">
              Sincronización en la Nube (Firebase + Google · PC ↔ Tablet)
            </h4>
          </div>

          <span
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border',
              cloudUser
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                : hasFirebaseConfig
                  ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                  : 'bg-muted text-muted-foreground border-border'
            )}
          >
            {cloudUser ? (
              <>
                <CheckCircle2 className="w-3 h-3" />
                <span>Conectado: {cloudUser.email || cloudUser.displayName || 'Google'}</span>
              </>
            ) : hasFirebaseConfig ? (
              <span>
                {isCustomOverride
                  ? `Override personalizado (${cloudStatus})`
                  : 'Proyecto base ribax-web listo'}
              </span>
            ) : (
              <span>No configurado (Modo Local-First)</span>
            )}
          </span>
        </div>

        <p className="text-xs text-muted-foreground">
          Opcional: pega aquí el bloque de configuración web pública (<code className="font-mono">firebaseConfig</code>) de tu proyecto Firebase gratuito para sincronizar presupuestos, planos 2D/3D y tarifas de Admin entre ordenador y tablet. Sin cuenta todo sigue funcionando 100% en local.
        </p>

        <div className="space-y-2">
          <label
            htmlFor="admin-firebase-config"
            className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block"
          >
            Configuración Web Pública de Firebase (JSON o snippet JS de Firebase Console)
          </label>
          <textarea
            id="admin-firebase-config"
            rows={5}
            value={firebaseConfigInput}
            onChange={(e) => setFirebaseConfigInput(e.target.value)}
            placeholder={`{\n  "apiKey": "AIzaSy...",\n  "authDomain": "tu-proyecto.firebaseapp.com",\n  "projectId": "tu-proyecto",\n  "appId": "1:123456:web:abc..."\n}`}
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-mono focus:outline-none focus:ring-2 focus:ring-ring"
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!firebaseConfigInput.trim()}
              onClick={handleSaveFirebaseConfig}
              className="px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 disabled:opacity-50"
            >
              Guardar Config Firebase
            </button>

            {hasFirebaseConfig && !cloudUser && onCloudSignIn && (
              <button
                type="button"
                disabled={isCloudBusy}
                onClick={async () => {
                  setIsCloudBusy(true);
                  setCloudMessage(null);
                  try {
                    await onCloudSignIn();
                  } catch (err) {
                    setCloudMessage({
                      type: 'error',
                      text: err instanceof Error ? err.message : 'No se pudo conectar con Google.',
                    });
                  } finally {
                    setIsCloudBusy(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-sky-500/40 bg-sky-500/15 text-sky-800 dark:text-sky-200 text-xs font-bold hover:bg-sky-500/25 disabled:opacity-50"
              >
                {isCloudBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Cloud className="w-3.5 h-3.5" />}
                <span>Conectar con Google</span>
              </button>
            )}

            {cloudUser && onCloudSyncNow && (
              <button
                type="button"
                disabled={isCloudBusy}
                onClick={async () => {
                  setIsCloudBusy(true);
                  try {
                    await onCloudSyncNow();
                    setCloudMessage({
                      type: 'success',
                      text: 'Sincronización completa realizada con Firestore.',
                    });
                  } catch (err) {
                    setCloudMessage({
                      type: 'error',
                      text: err instanceof Error ? err.message : 'Error al sincronizar.',
                    });
                  } finally {
                    setIsCloudBusy(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-bold hover:bg-emerald-500/25"
              >
                <RefreshCw className={cn('w-3.5 h-3.5', isCloudBusy && 'animate-spin')} />
                <span>Sincronizar ahora</span>
              </button>
            )}

            {cloudUser && onCloudSignOut && (
              <button
                type="button"
                onClick={() => void onCloudSignOut()}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Cerrar sesión</span>
              </button>
            )}

            {isCustomOverride && (
              <button
                type="button"
                onClick={handleClearFirebaseConfig}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-destructive/30 text-destructive hover:bg-destructive/10 text-xs font-semibold"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Restaurar ribax-web por defecto</span>
              </button>
            )}
          </div>
        </div>

        {cloudMessage && (
          <div
            className={cn(
              'p-3 rounded-lg border text-xs',
              cloudMessage.type === 'success'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                : 'border-destructive/40 bg-destructive/10 text-destructive'
            )}
          >
            {cloudMessage.text}
          </div>
        )}

        {/* Reglas de seguridad Firestore */}
        <div className="p-3 rounded-xl border border-border bg-card space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold flex items-center gap-1.5 text-foreground">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              Reglas de Seguridad Firestore (RBAC Multi-usuario + Superadmins raíz)
            </span>
            <button
              type="button"
              onClick={handleCopyFirestoreRules}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-primary/30 bg-primary/10 text-primary text-[11px] font-bold hover:bg-primary/20"
            >
              <Copy className="w-3 h-3" />
              <span>
                {rulesCopied ? '¡Reglas copiadas!' : 'Copiar Reglas de Seguridad Firestore'}
              </span>
            </button>
          </div>
          <pre className="p-2.5 rounded-lg bg-muted/60 text-[11px] font-mono text-foreground overflow-x-auto leading-relaxed">
            {FIRESTORE_SECURITY_RULES_SNIPPET}
          </pre>
          <p className="text-[11px] text-muted-foreground">
            Recuerda añadir tu dominio (<code className="font-mono">localhost</code> y{' '}
            <code className="font-mono">antoniirastorza-cyber.github.io</code>) en{' '}
            <strong>Firebase Console → Authentication → Settings → Authorized domains</strong>.
          </p>
        </div>
      </div>

      {/* 1. CLAVE API DE GEMINI CENTRALIZADA */}
      <div className="p-4 sm:p-5 rounded-xl border border-primary/25 bg-primary/5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-primary/15">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" />
            <h4 className="text-sm font-bold text-foreground">
              Inteligencia Artificial (Clave API de Google Gemini)
            </h4>
          </div>

          <span
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border',
              hasConfiguredKey
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                : 'bg-muted text-muted-foreground border-border'
            )}
          >
            {hasConfiguredKey ? (
              <>
                <CheckCircle2 className="w-3 h-3" />
                <span>IA Disponible</span>
              </>
            ) : (
              <span>IA No configurada</span>
            )}
          </span>
        </div>

        <p className="text-xs text-muted-foreground">
          La clave se almacena únicamente en el navegador (IndexedDB) y habilita tanto el Analizador de Planos (Paso 2) como la Revisión Complementaria de Auditoría (Paso 4).
        </p>

        {envKeyActive && (
          <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-800 dark:text-emerald-300">
            Clave detectada automáticamente desde variable de entorno <code className="font-mono">VITE_GEMINI_API_KEY</code>.
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="admin-gemini-key"
              className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5"
            >
              <Key className="w-3.5 h-3.5 text-primary" />
              Clave API de Gemini
            </label>
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs text-primary hover:underline font-medium"
            >
              <span>Obtener clave en Google AI Studio</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <input
                id="admin-gemini-key"
                type={showKeyText ? 'text' : 'password'}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="AIzaSy..."
                className="w-full pr-9 pl-3 py-2 rounded-lg border border-border bg-background text-xs font-mono focus:outline-none focus:ring-2 focus:ring-ring"
              />
              <button
                type="button"
                onClick={() => setShowKeyText((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label={showKeyText ? 'Ocultar clave' : 'Mostrar clave'}
              >
                {showKeyText ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>

            <button
              type="button"
              disabled={!apiKeyInput.trim() || envKeyActive}
              onClick={handleSaveKey}
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 disabled:opacity-50"
            >
              Guardar Clave
            </button>

            <button
              type="button"
              disabled={!apiKeyInput.trim() || isTestingKey}
              onClick={handleTestKey}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold disabled:opacity-50"
            >
              {isTestingKey && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Probar</span>
            </button>

            {hasConfiguredKey && !envKeyActive && (
              <button
                type="button"
                onClick={handleClearKey}
                className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg border border-destructive/30 text-destructive hover:bg-destructive/10 text-xs font-semibold"
                title="Borrar clave guardada"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Borrar</span>
              </button>
            )}
          </div>
        </div>

        {aiMessage && (
          <div
            className={cn(
              'p-3 rounded-lg border text-xs',
              aiMessage.type === 'success'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                : 'border-destructive/40 bg-destructive/10 text-destructive'
            )}
          >
            {aiMessage.text}
          </div>
        )}
      </div>

      {/* 2. BLOQUEO DE EMPRESA INSTALADORA */}
      <div className="p-4 rounded-xl border border-border bg-muted/20 flex items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-primary" />
            <span className="text-xs font-bold">
              Bloqueo de Empresa Instaladora:
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Impide cambiar la empresa instaladora seleccionada en el Paso 1 salvo que el modo Administrador esté desbloqueado.
          </p>
        </div>

        <label className="relative inline-flex items-center cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={settings.lockInstallerCompanyData}
            onChange={(e) => onToggleLockInstaller(e.target.checked)}
            className="sr-only peer"
          />
          <div className="w-11 h-6 bg-muted peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-border after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
        </label>
      </div>

      {/* 3. CAMBIO DE PIN */}
      <div className="p-4 rounded-xl border border-border bg-muted/20 space-y-3">
        <span className="text-xs font-bold block">
          Cambiar PIN de Administrador
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={newPinInput}
            onChange={(e) => setNewPinInput(e.target.value.replace(/\D/g, ''))}
            placeholder="Nuevo PIN (4-6 dígitos)"
            className="px-3 py-2 rounded-lg border border-border bg-background text-xs font-mono"
          />
          <button
            type="button"
            disabled={newPinInput.trim().length < 4}
            onClick={async () => {
              if (newPinInput.trim().length >= 4) {
                await adminService.setupPin(newPinInput);
                setNewPinInput('');
                onSettingsUpdated(settings, 'PIN actualizado con éxito.');
              }
            }}
            className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold disabled:opacity-50"
          >
            Actualizar PIN
          </button>
        </div>
      </div>

      {/* 4. BLOQUEAR SESIÓN ADMIN */}
      <div className="pt-2 flex justify-start">
        <button
          type="button"
          onClick={onLockAndClose}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-muted-foreground hover:text-foreground"
        >
          <Lock className="w-3.5 h-3.5" />
          <span>Bloquear Modo Admin y Salir</span>
        </button>
      </div>
    </div>
  );
}
