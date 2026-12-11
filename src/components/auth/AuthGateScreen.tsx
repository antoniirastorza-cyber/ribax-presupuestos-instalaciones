import {
  AlertCircle,
  Cloud,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { ThemeToggle } from '../layout/ThemeToggle';

export interface AuthGateScreenProps {
  hasCloudConfig: boolean;
  isAuthenticating: boolean;
  errorMessage: string | null;
  onSignInWithGoogle: () => void | Promise<void>;
  onContinueOffline: () => void;
}

export function AuthGateScreen({
  hasCloudConfig,
  isAuthenticating,
  errorMessage,
  onSignInWithGoogle,
  onContinueOffline,
}: AuthGateScreenProps) {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-5 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shadow-xs">
            <Wrench className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-extrabold tracking-tight text-base sm:text-lg">
                RIBAX
              </span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold border border-primary/20">
                Presupuestos V2
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Electricidad · Fontanería · Climatización RITE / REBT / CTE
            </p>
          </div>
        </div>

        <ThemeToggle />
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <section
          aria-label="Acceso a RIBAX Presupuestos V2"
          className="w-full max-w-md rounded-2xl border border-border bg-card shadow-lg p-6 sm:p-8 space-y-6"
        >
          <div className="space-y-2 text-center">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center">
              <Cloud className="w-6 h-6" />
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              RIBAX Presupuestos V2
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Electricidad · Fontanería · Climatización RITE / REBT / CTE
            </p>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="space-y-3">
            {hasCloudConfig && (
              <button
                type="button"
                disabled={isAuthenticating}
                onClick={() => void onSignInWithGoogle()}
                className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl bg-primary text-primary-foreground text-sm font-bold shadow-xs hover:opacity-95 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {isAuthenticating ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Cloud className="w-4 h-4" />
                )}
                <span>
                  {isAuthenticating
                    ? 'Abriendo selector de cuenta Google...'
                    : 'Iniciar sesión con Google (Nube PC ↔ Tablet)'}
                </span>
              </button>
            )}

            <button
              type="button"
              disabled={isAuthenticating}
              onClick={onContinueOffline}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-border bg-background hover:bg-muted text-foreground text-xs sm:text-sm font-semibold transition-colors disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <HardDrive className="w-4 h-4 text-muted-foreground" />
              <span>Continuar sin conexión (Modo Local en este equipo)</span>
            </button>
          </div>

          <div className="rounded-xl border border-border/80 bg-muted/40 p-3.5 text-[11px] text-muted-foreground flex items-start gap-2.5 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <p>
              Los Superadministradores (<span className="font-semibold text-foreground">mery25wery@gmail.com</span> y{' '}
              <span className="font-semibold text-foreground">antoni.irastorza@gmail.com</span>) y los usuarios autorizados sincronizan sus obras, catálogo y planos 2D/3D automáticamente entre ordenador y tablet. Si entras en modo local, podrás conectar la nube en cualquier momento desde la cabecera.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
