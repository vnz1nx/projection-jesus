import React, { useEffect, useMemo, useState } from 'react';
import { buildTextShadow, pxToCqw } from '@/components/projection/ProjectionStageCanvas';
import { useLiveStateSync } from '@/hooks/useLiveStateSync';
import type {
  ProjectionContent,
  StageAlert,
  StageOutputProfile,
  StageTimer,
} from '@shared/types';

export interface StageDisplaySurfaceProps {
  content: ProjectionContent | null;
  nextSlideText: string;
  profile: StageOutputProfile;
  stageTimer: StageTimer;
  stageAlert: StageAlert;
  blackout?: boolean;
  clearText?: boolean;
  cleanScreen?: boolean;
  hideBackground?: boolean;
  logoMode?: boolean;
  compact?: boolean;
  className?: string;
}

function computeTimerSeconds(timer: StageTimer, nowMs: number): number {
  if (!timer.running || !timer.startedAt) {
    return Math.max(0, Math.round(timer.seconds));
  }
  const elapsed = Math.floor(Math.max(0, nowMs - timer.startedAt) / 1000);
  if (timer.mode === 'countdown') {
    return Math.max(0, timer.seconds - elapsed);
  }
  return timer.seconds + elapsed;
}

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

function formatClock(nowMs: number): string {
  const date = new Date(nowMs);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

interface StageTelemetryClockProps {
  stageTimer: StageTimer;
  showTimer: boolean;
  showClock: boolean;
}

/** Relógio e cronômetro isolados em folha React.memo (tick 1s, sem re-renderizar o slide inteiro). */
const StageTelemetryClock = React.memo<StageTelemetryClockProps>(
  ({ stageTimer, showTimer, showClock }) => {
    const [nowMs, setNowMs] = useState<number>(() => Date.now());

    const needsTick = showClock || (showTimer && stageTimer.running);

    useEffect(() => {
      setNowMs(Date.now());
      if (!needsTick) return;

      const tick = () => {
        if (typeof document !== 'undefined' && document.hidden) return;
        setNowMs(Date.now());
      };

      const interval = window.setInterval(tick, 1000);
      const onVisibility = () => {
        if (!document.hidden) setNowMs(Date.now());
      };
      document.addEventListener('visibilitychange', onVisibility);
      return () => {
        window.clearInterval(interval);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    }, [needsTick, stageTimer.running, stageTimer.startedAt, stageTimer.seconds, stageTimer.mode]);

    if (!showTimer && !showClock) return null;

    const timerSeconds = computeTimerSeconds(stageTimer, nowMs);
    const timerFormatted = formatDuration(timerSeconds);
    const clockFormatted = formatClock(nowMs);

    const isCountdownOver =
      stageTimer.mode === 'countdown' && timerSeconds === 0 && stageTimer.running;
    const isCountdownWarn =
      stageTimer.mode === 'countdown' && timerSeconds > 0 && timerSeconds <= 180;

    const timerColor = isCountdownOver
      ? '#E5484D'
      : isCountdownWarn
        ? '#E5A93B'
        : stageTimer.running
          ? '#2EBF7E'
          : '#E2E8F0';

    return (
      <div className="flex shrink-0 items-center" style={{ gap: pxToCqw(28) }}>
        {showTimer && (
          <div className="flex items-center" style={{ gap: pxToCqw(12) }}>
            <span
              aria-hidden="true"
              style={{
                width: pxToCqw(12),
                height: pxToCqw(12),
                borderRadius: '9999px',
                backgroundColor: stageTimer.running ? timerColor : 'rgba(148, 163, 184, 0.45)',
              }}
            />
            <span
              style={{
                fontFamily: '"JetBrains Mono", monospace',
                fontSize: pxToCqw(38),
                fontWeight: 700,
                fontVariantNumeric: 'tabular-nums',
                color: timerColor,
                lineHeight: 1,
              }}
            >
              {timerFormatted}
            </span>
          </div>
        )}

        {showClock && (
          <span
            style={{
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: pxToCqw(36),
              fontWeight: 600,
              fontVariantNumeric: 'tabular-nums',
              color: 'rgba(248, 250, 252, 0.78)',
              lineHeight: 1,
              paddingLeft: showTimer ? pxToCqw(24) : 0,
              borderLeft: showTimer ? `${pxToCqw(2)} solid rgba(255,255,255,0.14)` : 'none',
            }}
          >
            {clockFormatted}
          </span>
        )}
      </div>
    );
  }
);

/**
 * Superfície de Tela de Retorno / Palco (100% independente do Telão).
 * Reutilizada na janela de Retorno e na mini-prévia do Painel de Saídas.
 */
export const StageDisplaySurface: React.FC<StageDisplaySurfaceProps> = React.memo(({
  content,
  nextSlideText,
  profile,
  stageTimer,
  stageAlert,
  blackout = false,
  clearText = false,
  cleanScreen = false,
  hideBackground = false,
  logoMode = false,
  compact = false,
  className = '',
}) => {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const slides = content?.slides ?? [];
  const hasSlides = slides.length > 0 && content?.kind !== 'empty';
  const activeIdx = hasSlides
    ? Math.max(0, Math.min(content?.activeSlideIndex ?? 0, slides.length - 1))
    : 0;
  const activeSlide = hasSlides ? slides[activeIdx] : null;
  const slideCounter = hasSlides ? `${activeIdx + 1} / ${slides.length}` : '0 / 0';

  const headerContext = useMemo(() => {
    if (!content || content.kind === 'empty') return 'Aguardando projeção';
    const pieces = [content.title];
    if (activeSlide?.reference) {
      pieces.push(activeSlide.reference);
    } else if (activeSlide?.label) {
      pieces.push(activeSlide.label);
    } else if (content.subtitle) {
      pieces.push(content.subtitle);
    }
    return pieces.filter(Boolean).join('  •  ');
  }, [content, activeSlide]);

  const showAlertBanner = Boolean(
    profile.showAlert && stageAlert.active && stageAlert.text.trim()
  );

  const textShadow = useMemo(
    () => buildTextShadow(profile.textShadow, profile.textOutline),
    [profile.textShadow, profile.textOutline]
  );

  const verticalJustify =
    profile.verticalAlign === 'top'
      ? 'flex-start'
      : profile.verticalAlign === 'bottom'
        ? 'flex-end'
        : 'center';

  const statusTag = blackout
    ? { label: 'Telão em Blackout', bg: '#E5484D', fg: '#FFFFFF' }
    : logoMode
      ? { label: 'Modo Logo no Telão', bg: '#E5A93B', fg: '#0D0F12' }
      : cleanScreen
        ? { label: 'Só Fundo (Tela Limpa)', bg: '#334155', fg: '#F8FAFC' }
        : clearText
          ? { label: 'Texto Oculto no Telão', bg: '#334155', fg: '#F8FAFC' }
          : hideBackground
            ? { label: 'Fundo Oculto no Telão', bg: '#334155', fg: '#F8FAFC' }
            : null;

  return (
    <div
      className={`relative flex flex-col overflow-hidden select-none ${
        compact ? 'aspect-video w-full' : 'h-full w-full'
      } ${className}`}
      style={{
        containerType: 'inline-size',
        backgroundColor: profile.backgroundColor || '#050507',
        color: profile.textColor || '#FFFFFF',
      }}
    >
      {/* Barra superior de telemetria de palco */}
      <header
        className="flex shrink-0 items-center justify-between border-b border-white/12"
        style={{
          paddingLeft: pxToCqw(profile.paddingX),
          paddingRight: pxToCqw(profile.paddingX),
          paddingTop: pxToCqw(24),
          paddingBottom: pxToCqw(22),
          backgroundColor: 'rgba(255, 255, 255, 0.03)',
          gap: pxToCqw(24),
        }}
      >
        <div className="flex min-w-0 items-center" style={{ gap: pxToCqw(18) }}>
          <span
            style={{
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: pxToCqw(24),
              fontWeight: 600,
              fontVariantNumeric: 'tabular-nums',
              color: '#0D0F12',
              backgroundColor: '#E5A93B',
              padding: `${pxToCqw(6)} ${pxToCqw(16)}`,
              borderRadius: pxToCqw(6),
              whiteSpace: 'nowrap',
            }}
          >
            {slideCounter}
          </span>

          <span
            className="truncate"
            style={{
              fontFamily: '"Plus Jakarta Sans", sans-serif',
              fontSize: pxToCqw(26),
              fontWeight: 600,
              color: 'rgba(241, 245, 249, 0.86)',
            }}
          >
            {headerContext}
          </span>

          {statusTag && (
            <span
              style={{
                fontFamily: '"Plus Jakarta Sans", sans-serif',
                fontSize: pxToCqw(20),
                fontWeight: 700,
                backgroundColor: statusTag.bg,
                color: statusTag.fg,
                padding: `${pxToCqw(5)} ${pxToCqw(14)}`,
                borderRadius: pxToCqw(6),
                whiteSpace: 'nowrap',
              }}
            >
              {statusTag.label}
            </span>
          )}
        </div>

        <StageTelemetryClock
          stageTimer={stageTimer}
          showTimer={profile.showTimer}
          showClock={profile.showClock}
        />
      </header>

      {/* Banner de Alerta / Recado Ao Vivo ao Palco */}
      {showAlertBanner && (
        <div
          role="status"
          className="shrink-0"
          style={{
            backgroundColor: '#E5A93B',
            color: '#0D0F12',
            paddingLeft: pxToCqw(profile.paddingX),
            paddingRight: pxToCqw(profile.paddingX),
            paddingTop: pxToCqw(18),
            paddingBottom: pxToCqw(18),
            borderBottom: `${pxToCqw(3)} solid rgba(0,0,0,0.22)`,
          }}
        >
          <div className="flex items-center" style={{ gap: pxToCqw(18) }}>
            <span
              style={{
                fontFamily: '"JetBrains Mono", monospace',
                fontSize: pxToCqw(20),
                fontWeight: 700,
                backgroundColor: '#0D0F12',
                color: '#E5A93B',
                padding: `${pxToCqw(4)} ${pxToCqw(12)}`,
                borderRadius: pxToCqw(4),
                flexShrink: 0,
              }}
            >
              AVISO
            </span>
            <p
              style={{
                margin: 0,
                fontFamily: '"Plus Jakarta Sans", sans-serif',
                fontSize: pxToCqw(34),
                fontWeight: 800,
                lineHeight: 1.18,
              }}
            >
              {stageAlert.text}
            </p>
          </div>
        </div>
      )}

      {/* Bloco Principal: Slide Atual em destaque máximo */}
      <section
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
        style={{
          justifyContent: verticalJustify,
          paddingLeft: pxToCqw(profile.paddingX),
          paddingRight: pxToCqw(profile.paddingX),
          paddingTop: pxToCqw(profile.paddingY),
          paddingBottom: pxToCqw(profile.paddingY),
        }}
      >
        {activeSlide && activeSlide.text.trim() ? (
          <div style={{ width: '100%', textAlign: profile.textAlign }}>
            <p
              style={{
                margin: 0,
                fontFamily: profile.fontFamily,
                fontSize: pxToCqw(profile.fontSize),
                fontWeight: profile.fontWeight,
                color: profile.textColor,
                lineHeight: 1.22,
                whiteSpace: 'pre-line',
                wordBreak: 'break-word',
                textShadow,
                transition: reducedMotion
                  ? undefined
                  : `opacity ${Math.max(0, profile.transitionMs)}ms ease`,
              }}
            >
              {activeSlide.text}
            </p>
          </div>
        ) : (
          <div
            style={{
              width: '100%',
              textAlign: profile.textAlign,
              fontFamily: '"Plus Jakarta Sans", sans-serif',
              fontSize: pxToCqw(36),
              fontWeight: 500,
              color: 'rgba(148, 163, 184, 0.5)',
            }}
          >
            Nenhum slide projetado no momento
          </div>
        )}
      </section>

      {/* Bloco Inferior: Próximo Slide para antecipação do pastor/louvor */}
      {profile.showNextSlide && (
        <footer
          className="shrink-0 border-t border-white/15"
          style={{
            backgroundColor: 'rgba(255, 255, 255, 0.035)',
            paddingLeft: pxToCqw(profile.paddingX),
            paddingRight: pxToCqw(profile.paddingX),
            paddingTop: pxToCqw(24),
            paddingBottom: pxToCqw(28),
            minHeight: '24%',
          }}
        >
          <div
            style={{
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: pxToCqw(20),
              fontWeight: 600,
              color: 'rgba(248, 250, 252, 0.52)',
              marginBottom: pxToCqw(10),
            }}
          >
            Próximo slide
          </div>
          {nextSlideText.trim() ? (
            <p
              style={{
                margin: 0,
                fontFamily: profile.fontFamily,
                fontSize: pxToCqw(profile.nextSlideSize),
                fontWeight: 600,
                color: profile.nextSlideColor || '#fbbf24',
                textAlign: profile.textAlign,
                lineHeight: 1.24,
                whiteSpace: 'pre-line',
                display: '-webkit-box',
                WebkitLineClamp: 3,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {nextSlideText}
            </p>
          ) : (
            <p
              style={{
                margin: 0,
                fontFamily: '"Plus Jakarta Sans", sans-serif',
                fontSize: pxToCqw(Math.max(22, Math.round(profile.nextSlideSize * 0.78))),
                fontWeight: 500,
                color: 'rgba(148, 163, 184, 0.42)',
                textAlign: profile.textAlign,
              }}
            >
              Fim da sequência atual
            </p>
          )}
        </footer>
      )}
    </div>
  );
});

export const StageOutputView: React.FC = () => {
  const { liveState } = useLiveStateSync();

  useEffect(() => {
    document.title = 'Projection Jesus — Retorno de Palco';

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

  return (
    <main className="h-screen w-screen overflow-hidden select-none">
      <StageDisplaySurface
        content={liveState.liveState}
        nextSlideText={liveState.nextSlideText}
        profile={liveState.outputs.stage}
        stageTimer={liveState.stageTimer}
        stageAlert={liveState.stageAlert}
        blackout={liveState.blackout}
        clearText={liveState.clearText}
        cleanScreen={liveState.cleanScreen}
        hideBackground={liveState.hideBackground}
        logoMode={liveState.logoMode}
        className="h-full w-full"
      />
    </main>
  );
};
