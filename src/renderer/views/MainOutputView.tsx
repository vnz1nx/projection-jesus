import React, { useCallback, useEffect } from 'react';
import { ProjectionStageCanvas } from '@/components/projection/ProjectionStageCanvas';
import { useLiveStateSync } from '@/hooks/useLiveStateSync';
import type { BackgroundVideoTelemetry } from '@shared/types';

export const MainOutputView: React.FC = () => {
  const { liveState, httpBase, isElectron } = useLiveStateSync();

  useEffect(() => {
    document.title = 'Projection Jesus — Telão';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.fullscreenElement) {
        window.close();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleVideoTelemetry = useCallback((telemetry: BackgroundVideoTelemetry) => {
    window.pjApi?.live?.reportBackgroundTime?.(telemetry);
  }, []);

  return (
    <main className="h-screen w-screen overflow-hidden bg-black select-none">
      <ProjectionStageCanvas
        content={liveState.liveState}
        backgroundMedia={liveState.backgroundMedia}
        backgroundPlayback={liveState.backgroundPlayback}
        effects={liveState.effects}
        liveCard={liveState.liveCard}
        profile={liveState.outputs.main}
        blackout={liveState.blackout}
        clearText={liveState.clearText}
        hideBackground={liveState.hideBackground}
        cleanScreen={liveState.cleanScreen}
        idleScreenMode={liveState.idleScreenMode}
        logoMode={liveState.logoMode}
        mediaBaseUrl={httpBase}
        reportTelemetry={isElectron}
        onVideoTelemetry={handleVideoTelemetry}
        churchName={liveState.churchName}
        logoSubtitle={liveState.logoSubtitle}
        className="h-full w-full"
      />
    </main>
  );
};
