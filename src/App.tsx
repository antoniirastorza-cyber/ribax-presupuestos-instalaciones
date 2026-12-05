import { Suspense, lazy } from 'react';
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
      <Suspense
        fallback={
          <div className="min-h-screen flex items-center justify-center bg-background text-foreground text-sm">
            Cargando editor paramétrico 2D...
          </div>
        }
      >
        <FloorplanSandboxApp />
      </Suspense>
    );
  }

  return <AppShell />;
}

export default App;
