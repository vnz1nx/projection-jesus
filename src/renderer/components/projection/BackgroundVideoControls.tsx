import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  FastForward,
  Image as ImageIcon,
  Lock,
  Play,
  Repeat,
  Rewind,
  SlidersHorizontal,
  Sparkles,
  Unlock,
} from 'lucide-react';
import { DEFAULT_BACKGROUND_VIDEO_TELEMETRY } from '@shared/defaults';
import type {
  BackgroundPlaybackState,
  BackgroundVideoTelemetry,
  MediaItem,
} from '@shared/types';

// Barramento local leve usado apenas fora do Electron (modo prévia web),
// mantendo atualizações de tempo isoladas do root de ControlConsoleView.
const localTelemetryListeners = new Set<(telemetry: BackgroundVideoTelemetry) => void>();
let lastLocalTelemetry: BackgroundVideoTelemetry = { ...DEFAULT_BACKGROUND_VIDEO_TELEMETRY };

export function emitLocalVideoTelemetry(telemetry: BackgroundVideoTelemetry): void {
  lastLocalTelemetry = telemetry;
  localTelemetryListeners.forEach((listener) => listener(telemetry));
}

function subscribeLocalVideoTelemetry(
  listener: (telemetry: BackgroundVideoTelemetry) => void
): () => void {
  localTelemetryListeners.add(listener);
  return () => {
    localTelemetryListeners.delete(listener);
  };
}

export function formatVideoTime(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '00:00';
  const safe = Math.floor(totalSeconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export interface BackgroundVideoControlsProps {
  backgroundMedia: MediaItem | null;
  playback: BackgroundPlaybackState;
  compact?: boolean;
  onTogglePaused: (paused?: boolean) => void;
  onSeek: (seconds: number) => void;
  onStep: (deltaSeconds: number) => void;
  onToggleLoop?: (loop: boolean) => void;
  onEditMedia?: (media: MediaItem) => void;
}

const STEP_DELTAS = [-10, -5, 5, 10] as const;

/**
 * Controles dedicados do Fundo Ativo (Vídeos, Fundos Animados e Imagens).
 * Componente folha React.memo: assina `events.onBackgroundTime` internamente para que
 * atualizações de tempo NUNCA re-renderizem o ControlConsoleView inteiro.
 */
export const BackgroundVideoControls = React.memo<BackgroundVideoControlsProps>(
  ({
    backgroundMedia,
    playback,
    compact = false,
    onTogglePaused,
    onSeek,
    onStep,
    onToggleLoop,
    onEditMedia,
  }) => {
    const isVideo = backgroundMedia?.kind === 'video';
    const isGenerator = backgroundMedia?.kind === 'generator';
    const isImage = backgroundMedia?.kind === 'image';
    const mediaId = isVideo ? backgroundMedia.id : null;

    const [telemetry, setTelemetry] = useState<BackgroundVideoTelemetry>(() => ({
      ...DEFAULT_BACKGROUND_VIDEO_TELEMETRY,
      mediaId,
      paused: playback.paused,
    }));
    const [menuOpen, setMenuOpen] = useState(false);
    const [scrubbingValue, setScrubbingValue] = useState<number | null>(null);
    const [minInput, setMinInput] = useState('0');
    const [secInput, setSecInput] = useState('00');

    const popoverRef = useRef<HTMLDivElement | null>(null);
    const lastScrubFlushRef = useRef<number>(0);

    // Assinatura isolada de telemetria de tempo (~2-4Hz do MainOutputView -> apenas este componente folha)
    useEffect(() => {
      if (!isVideo || !mediaId) {
        setMenuOpen(false);
        setScrubbingValue(null);
        return;
      }

      let disposed = false;

      if (window.pjApi?.live?.getBackgroundTime) {
        void window.pjApi.live
          .getBackgroundTime()
          .then((initial) => {
            if (!disposed && initial && initial.mediaId === mediaId) {
              setTelemetry(initial);
            }
          })
          .catch(() => {
            // ignora se ainda não hidratado
          });
      } else if (lastLocalTelemetry.mediaId === mediaId) {
        setTelemetry(lastLocalTelemetry);
      }

      if (window.pjApi?.events?.onBackgroundTime) {
        const unsub = window.pjApi.events.onBackgroundTime((next) => {
          if (disposed) return;
          if (!next.mediaId || next.mediaId === mediaId) {
            setTelemetry(next);
          }
        });
        return () => {
          disposed = true;
          unsub();
        };
      }

      const unsubLocal = subscribeLocalVideoTelemetry((next) => {
        if (disposed) return;
        if (!next.mediaId || next.mediaId === mediaId) {
          setTelemetry(next);
        }
      });
      return () => {
        disposed = true;
        unsubLocal();
      };
    }, [isVideo, mediaId]);

    // Fecha menu de tempo com Esc (sem vazar para ClearAll do Console) ou clique fora
    useEffect(() => {
      if (!menuOpen) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setMenuOpen(false);
        }
      };
      const onMouseDown = (e: MouseEvent) => {
        if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
          setMenuOpen(false);
        }
      };
      window.addEventListener('keydown', onKeyDown, true);
      window.addEventListener('mousedown', onMouseDown);
      return () => {
        window.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('mousedown', onMouseDown);
      };
    }, [menuOpen]);

    const currentSeconds =
      scrubbingValue !== null
        ? scrubbingValue
        : telemetry.mediaId === mediaId
          ? telemetry.currentTime
          : 0;
    const durationSeconds =
      telemetry.mediaId === mediaId && Number.isFinite(telemetry.duration) && telemetry.duration > 0
        ? telemetry.duration
        : 0;

    const handleToggleMenu = useCallback(() => {
      setMenuOpen((prev) => {
        const nextOpen = !prev;
        if (nextOpen) {
          const safeSec = Math.max(0, Math.floor(currentSeconds));
          setMinInput(String(Math.floor(safeSec / 60)));
          setSecInput(String(safeSec % 60).padStart(2, '0'));
        }
        return nextOpen;
      });
    }, [currentSeconds]);

    const handleScrubChange = useCallback(
      (value: number) => {
        setScrubbingValue(value);
        const now = performance.now();
        if (now - lastScrubFlushRef.current >= 85) {
          lastScrubFlushRef.current = now;
          onSeek(value);
        }
      },
      [onSeek]
    );

    const handleScrubCommit = useCallback(
      (value: number) => {
        setScrubbingValue(null);
        lastScrubFlushRef.current = performance.now();
        onSeek(value);
      },
      [onSeek]
    );

    const handleJumpExactTime = useCallback(
      (e: React.FormEvent) => {
        e.preventDefault();
        const mins = Math.max(0, Number.parseInt(minInput, 10) || 0);
        const secs = Math.max(0, Math.min(59, Number.parseInt(secInput, 10) || 0));
        const rawTarget = mins * 60 + secs;
        const clampedTarget =
          durationSeconds > 0 ? Math.min(Math.max(0, rawTarget), durationSeconds) : rawTarget;
        onSeek(clampedTarget);
      },
      [minInput, secInput, durationSeconds, onSeek]
    );

    if (!backgroundMedia) return null;

    const isFrozen = playback.paused;

    // 1. Fundo Animado (Procedural Generator)
    if (isGenerator) {
      return (
        <div className="shrink-0 rounded-md border border-white/10 bg-chassis/85 px-2 py-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                aria-pressed={isFrozen}
                onClick={() => onTogglePaused(!isFrozen)}
                title={
                  isFrozen
                    ? 'Destravar animação do fundo para voltar ao movimento'
                    : 'Travar quadro atual do fundo animado como imagem estática'
                }
                className={`inline-flex shrink-0 items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-semibold transition-colors ${
                  isFrozen
                    ? 'border-gold bg-gold text-[#0D0F12] hover:opacity-90'
                    : 'border-white/12 bg-elevated text-ink hover:border-gold/55 hover:text-gold'
                }`}
              >
                {isFrozen ? (
                  <>
                    <Unlock className="h-3 w-3" aria-hidden="true" />
                    <span>Destravar</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    <span>{compact ? 'Travar Fundo' : 'Travar Fundo (Estático)'}</span>
                  </>
                )}
              </button>

              {isFrozen ? (
                <span className="shrink-0 rounded bg-gold/18 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-gold">
                  ESTÁTICO
                </span>
              ) : (
                <span
                  className="inline-flex min-w-0 items-center gap-1 truncate text-[11px] text-ink-secondary"
                  title={backgroundMedia.name}
                >
                  <Sparkles className="h-3 w-3 shrink-0 text-gold" aria-hidden="true" />
                  <span className="truncate">{backgroundMedia.name}</span>
                </span>
              )}
            </div>

            {onEditMedia && (
              <button
                type="button"
                onClick={() => onEditMedia(backgroundMedia)}
                title="Abrir editor de cor, filtros e estilo de letra para este fundo"
                className="inline-flex shrink-0 items-center gap-1 rounded border border-white/12 bg-elevated px-2 py-1 text-[11px] font-semibold text-ink-secondary transition-colors hover:border-gold/55 hover:text-gold"
              >
                <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                <span>{compact ? 'Editar' : 'Editar Fundo'}</span>
              </button>
            )}
          </div>
        </div>
      );
    }

    // 2. Imagem Estática
    if (isImage) {
      return (
        <div className="shrink-0 rounded-md border border-white/10 bg-chassis/85 px-2 py-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="inline-flex min-w-0 items-center gap-1.5 truncate text-[11px] font-medium text-ink-secondary"
                title={backgroundMedia.name}
              >
                <ImageIcon className="h-3.5 w-3.5 shrink-0 text-gold" aria-hidden="true" />
                <span className="truncate">
                  {compact ? 'Imagem Estática' : `Imagem Estática · ${backgroundMedia.name}`}
                </span>
              </span>

              <button
                type="button"
                aria-pressed={isFrozen}
                onClick={() => onTogglePaused(!isFrozen)}
                title={
                  isFrozen
                    ? 'Destravar estado estático do fundo'
                    : 'Travar imagem estática no fundo ativo'
                }
                className={`inline-flex shrink-0 items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition-colors ${
                  isFrozen
                    ? 'border-gold bg-gold text-[#0D0F12] hover:opacity-90'
                    : 'border-white/12 bg-elevated text-ink-secondary hover:border-gold/55 hover:text-gold'
                }`}
              >
                {isFrozen ? (
                  <>
                    <Unlock className="h-3 w-3" aria-hidden="true" />
                    <span>Destravar</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    <span>Travar</span>
                  </>
                )}
              </button>

              {isFrozen && (
                <span className="shrink-0 rounded bg-gold/18 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-gold">
                  ESTÁTICO
                </span>
              )}
            </div>

            {onEditMedia && (
              <button
                type="button"
                onClick={() => onEditMedia(backgroundMedia)}
                title="Abrir editor de cor, enquadramento e estilo de letra para esta imagem"
                className="inline-flex shrink-0 items-center gap-1 rounded border border-white/12 bg-elevated px-2 py-1 text-[11px] font-semibold text-ink-secondary transition-colors hover:border-gold/55 hover:text-gold"
              >
                <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                <span>{compact ? 'Editar' : 'Editar Imagem'}</span>
              </button>
            )}
          </div>
        </div>
      );
    }

    // 3. Vídeo de Fundo (controle completo de freeze, scrubber, tempo preciso, loop e editor)
    const maxSlider = durationSeconds > 0 ? durationSeconds : Math.max(60, currentSeconds + 1);

    return (
      <div
        ref={popoverRef}
        className="relative shrink-0 rounded-md border border-white/10 bg-chassis/85 px-2 py-1.5"
      >
        {/* Linha principal: Travar Fundo (Estático) + Scrubber + MM:SS / MM:SS + Tempo + Editar Vídeo */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={isFrozen}
            onClick={() => onTogglePaused(!isFrozen)}
            title={
              isFrozen
                ? 'Destravar vídeo de fundo para voltar a reproduzir em movimento'
                : 'Travar o quadro atual do vídeo como imagem estática atrás das letras e versículos'
            }
            className={`inline-flex shrink-0 items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-semibold transition-colors ${
              isFrozen
                ? 'border-gold bg-gold text-[#0D0F12] hover:opacity-90'
                : 'border-white/12 bg-elevated text-ink hover:border-gold/55 hover:text-gold'
            }`}
          >
            {isFrozen ? (
              <>
                <Unlock className="h-3 w-3" aria-hidden="true" />
                <span>Destravar</span>
              </>
            ) : (
              <>
                <Lock className="h-3 w-3" aria-hidden="true" />
                <span>{compact ? 'Travar' : 'Travar Fundo (Estático)'}</span>
              </>
            )}
          </button>

          {isFrozen && (
            <span className="shrink-0 rounded bg-gold/18 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-gold">
              ESTÁTICO
            </span>
          )}

          {/* Scrubber + Tempo MM:SS / MM:SS */}
          <div className="flex min-w-[130px] flex-1 items-center gap-2">
            <input
              type="range"
              aria-label="Linha do tempo do vídeo de fundo"
              min={0}
              max={maxSlider}
              step={0.25}
              value={Math.min(maxSlider, Math.max(0, currentSeconds))}
              onChange={(e) => handleScrubChange(Number(e.target.value))}
              onMouseUp={(e) => handleScrubCommit(Number(e.currentTarget.value))}
              onTouchEnd={(e) => handleScrubCommit(Number(e.currentTarget.value))}
              onKeyUp={(e) => handleScrubCommit(Number(e.currentTarget.value))}
              className="studio-slider flex-1"
            />
            <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-ink-secondary">
              {formatVideoTime(currentSeconds)}
              <span className="text-ink-muted"> / {formatVideoTime(durationSeconds)}</span>
            </span>
          </div>

          <button
            type="button"
            aria-expanded={menuOpen}
            onClick={handleToggleMenu}
            title="Abrir controle preciso de tempo (-10s, -5s, +5s, +10s, Min:Seg e Loop)"
            className={`inline-flex shrink-0 items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition-colors ${
              menuOpen
                ? 'border-gold/60 bg-gold/15 text-gold'
                : 'border-white/12 bg-elevated text-ink-secondary hover:border-white/25 hover:text-ink'
            }`}
          >
            <span>Tempo</span>
            {menuOpen ? (
              <ChevronUp className="h-3 w-3" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            )}
          </button>

          {onEditMedia && (
            <button
              type="button"
              onClick={() => onEditMedia(backgroundMedia)}
              title="Abrir editor de cor, velocidade, filtros e estilo de letra para este vídeo"
              className="inline-flex shrink-0 items-center gap-1 rounded border border-white/12 bg-elevated px-2 py-1 text-[11px] font-semibold text-ink-secondary transition-colors hover:border-gold/55 hover:text-gold"
            >
              <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
              <span>{compact ? 'Editar' : 'Editar Vídeo'}</span>
            </button>
          )}
        </div>

        {/* Menu expandido de Controle Preciso de Tempo (-10s, -5s, +5s, +10s, Min:Seg + Ir, Play/Travar, Loop) */}
        {menuOpen && (
          <div className="mt-2 space-y-2 border-t border-white/10 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Passos rápidos */}
              <div className="flex items-center gap-1">
                {STEP_DELTAS.map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    onClick={() => onStep(delta)}
                    className="inline-flex items-center gap-0.5 rounded border border-white/12 bg-elevated px-2 py-1 font-mono text-[11px] font-semibold tabular-nums text-ink transition-colors hover:border-gold/55 hover:text-gold"
                    title={`${delta > 0 ? 'Avançar' : 'Voltar'} ${Math.abs(delta)} segundos`}
                  >
                    {delta < 0 ? (
                      <Rewind className="h-2.5 w-2.5 opacity-75" aria-hidden="true" />
                    ) : (
                      <FastForward className="h-2.5 w-2.5 opacity-75" aria-hidden="true" />
                    )}
                    <span>{delta > 0 ? `+${delta}s` : `${delta}s`}</span>
                  </button>
                ))}
              </div>

              {/* Ações Play/Travar + Loop */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onTogglePaused(!isFrozen)}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition-colors ${
                    isFrozen
                      ? 'border-tally-preview/50 bg-tally-preview/15 text-tally-preview hover:bg-tally-preview/25'
                      : 'border-gold/50 bg-gold/15 text-gold hover:bg-gold/25'
                  }`}
                >
                  {isFrozen ? (
                    <>
                      <Play className="h-3 w-3" aria-hidden="true" />
                      <span>Reproduzir</span>
                    </>
                  ) : (
                    <>
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      <span>Travar Estático</span>
                    </>
                  )}
                </button>

                {onToggleLoop && (
                  <button
                    type="button"
                    aria-pressed={playback.loop}
                    onClick={() => onToggleLoop(!playback.loop)}
                    title={playback.loop ? 'Loop contínuo ativo' : 'Loop desativado'}
                    className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                      playback.loop
                        ? 'border-gold/45 bg-gold/12 text-gold'
                        : 'border-white/12 bg-elevated text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Repeat className="h-3 w-3" aria-hidden="true" />
                    <span>Loop</span>
                  </button>
                )}
              </div>
            </div>

            {/* Entrada exata Min : Seg + Ir */}
            <form
              onSubmit={handleJumpExactTime}
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-medium text-ink-secondary">Ir para:</span>
                <label className="inline-flex items-center gap-1 text-[10px] text-ink-muted">
                  <span>Min</span>
                  <input
                    type="number"
                    min={0}
                    max={999}
                    value={minInput}
                    onChange={(e) => setMinInput(e.target.value)}
                    aria-label="Minutos do vídeo de fundo"
                    className="w-12 rounded border border-white/12 bg-well px-1.5 py-0.5 text-center font-mono text-xs tabular-nums text-ink"
                  />
                </label>
                <span className="font-mono text-xs font-semibold text-ink-muted">:</span>
                <label className="inline-flex items-center gap-1 text-[10px] text-ink-muted">
                  <span>Seg</span>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    value={secInput}
                    onChange={(e) => setSecInput(e.target.value)}
                    aria-label="Segundos do vídeo de fundo"
                    className="w-12 rounded border border-white/12 bg-well px-1.5 py-0.5 text-center font-mono text-xs tabular-nums text-ink"
                  />
                </label>
                <button
                  type="submit"
                  className="rounded bg-gold px-2.5 py-1 text-[11px] font-semibold text-[#0D0F12] transition-opacity hover:opacity-90"
                >
                  Ir
                </button>
              </div>

              <span className="text-[10px] text-ink-muted">
                {isFrozen
                  ? 'Quadro congelado permanece fixo ao trocar músicas e versículos.'
                  : 'Ajuste o ponto exato e clique em Travar Estático para congelar.'}
              </span>
            </form>
          </div>
        )}
      </div>
    );
  }
);
