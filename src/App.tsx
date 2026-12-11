import { Suspense, lazy } from 'react';
import { FloorplanErrorBoundary } from './components/common/FloorplanErrorBoundary';
import { AppShell } from './components/layout/AppShell';

const FloorplanSandboxApp = lazy(() => import('./features/floorplan-sandbox/FloorplanSandboxApp'));

function isFloorplanSandboxRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('sandbox') === 'floorplan';
}

export function App() {
  if (isFloorplanSandboxRoute()) {
    return (
      <FloorplanErrorBoundary contextLabel="el Editor 2D/3D">
        <Suspense
          fallback={
            <div className="min-h-screen flex items-center justify-center bg-background text-foreground text-sm">
              Cargando editor paramétrico 2D...
            </div>
          }
        >
          <FloorplanSandboxApp />
        </Suspense>
      </FloorplanErrorBoundary>
    );
  }

  return <AppShell />;
}

export default App;
