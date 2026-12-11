import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';
import {
  FLOORPLAN_CHUNK_RELOAD_KEY,
  isChunkLoadError,
} from '../../lib/navigation/chunk-error';

interface FloorplanErrorBoundaryProps {
  children: ReactNode;
  contextLabel?: string;
  onReset?: () => void;
}

interface FloorplanErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isChunkError: boolean;
  retryNonce: number;
}

export class FloorplanErrorBoundary extends Component<
  FloorplanErrorBoundaryProps,
  FloorplanErrorBoundaryState
> {
  public state: FloorplanErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    isChunkError: false,
    retryNonce: 0,
  };

  public static getDerivedStateFromError(
    error: Error
  ): Partial<FloorplanErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage:
        error?.message || 'Error inesperado al renderizar el editor 2D/3D.',
      isChunkError: isChunkLoadError(error),
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[FloorplanErrorBoundary]', error, info);
    if (isChunkLoadError(error) && typeof window !== 'undefined') {
      try {
        const alreadyReloaded =
          window.sessionStorage?.getItem(FLOORPLAN_CHUNK_RELOAD_KEY) === '1';
        if (!alreadyReloaded) {
          window.sessionStorage?.setItem(FLOORPLAN_CHUNK_RELOAD_KEY, '1');
          window.location.reload();
        }
      } catch {
        // noop
      }
    }
  }

  private handleRetry = (): void => {
    if (this.state.isChunkError && typeof window !== 'undefined') {
      try {
        window.sessionStorage?.removeItem(FLOORPLAN_CHUNK_RELOAD_KEY);
      } catch {
        // noop
      }
      window.location.reload();
      return;
    }

    this.props.onReset?.();
    this.setState((prev) => ({
      hasError: false,
      errorMessage: '',
      isChunkError: false,
      retryNonce: prev.retryNonce + 1,
    }));
  };

  private handleHardReload = (): void => {
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage?.removeItem(FLOORPLAN_CHUNK_RELOAD_KEY);
      } catch {
        // noop
      }
      window.location.reload();
    }
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return (
        <div key={this.state.retryNonce} className="contents">
          {this.props.children}
        </div>
      );
    }

    const label = this.props.contextLabel || 'el Editor 2D/3D';

    return (
      <div className="min-h-[340px] w-full rounded-xl border border-destructive/30 bg-card text-foreground p-6 flex flex-col items-center justify-center text-center gap-4">
        <div className="w-11 h-11 rounded-full bg-destructive/10 text-destructive flex items-center justify-center">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <div className="max-w-md space-y-1.5">
          <h3 className="text-sm font-bold">
            No se pudo cargar {label}
          </h3>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {this.state.isChunkError
              ? 'Se ha publicado una nueva versión de RIBAX o falló la descarga temporal del módulo. Recarga la vista para recuperar la última versión.'
              : 'Se produjo un error al inicializar la geometría del plano. Los datos del presupuesto siguen guardados de forma segura.'}
          </p>
          {this.state.errorMessage && (
            <p className="text-[11px] font-mono text-muted-foreground/80 bg-muted/60 rounded-md px-2.5 py-1.5 break-words">
              {this.state.errorMessage}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={this.handleRetry}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 shadow-xs"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reintentar / Recargar vista 2D-3D</span>
          </button>
          <button
            type="button"
            onClick={this.handleHardReload}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Recargar aplicación</span>
          </button>
        </div>
      </div>
    );
  }
}
