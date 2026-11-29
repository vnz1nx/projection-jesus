import React, { Suspense, lazy, useMemo } from 'react';

// Carregamento sob demanda por janela: Telão, Retorno e OBS não baixam nem alocam
// o bundle completo do ControlConsoleView (reduz RAM e tempo de abertura em PCs fracos).
const ControlConsoleView = lazy(() =>
  import('./views/ControlConsoleView').then((m) => ({ default: m.ControlConsoleView }))
);
const MainOutputView = lazy(() =>
  import('./views/MainOutputView').then((m) => ({ default: m.MainOutputView }))
);
const StageOutputView = lazy(() =>
  import('./views/StageOutputView').then((m) => ({ default: m.StageOutputView }))
);
const OverlayOutputView = lazy(() =>
  import('./views/OverlayOutputView').then((m) => ({ default: m.OverlayOutputView }))
);

type AppViewMode = 'control' | 'main' | 'stage' | 'overlay';

function resolveViewMode(): AppViewMode {
  if (typeof window !== 'undefined' && window.__PJ_OVERLAY_CONFIG__) {
    return 'overlay';
  }
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view');
  if (view === 'main' || view === 'stage' || view === 'overlay' || view === 'control') {
    return view;
  }
  return 'control';
}

export function App() {
  const viewMode = useMemo<AppViewMode>(() => resolveViewMode(), []);

  let content: React.ReactNode;
  switch (viewMode) {
    case 'main':
      content = <MainOutputView />;
      break;
    case 'stage':
      content = <StageOutputView />;
      break;
    case 'overlay':
      content = <OverlayOutputView />;
      break;
    case 'control':
    default:
      content = <ControlConsoleView />;
      break;
  }

  return <Suspense fallback={null}>{content}</Suspense>;
}
