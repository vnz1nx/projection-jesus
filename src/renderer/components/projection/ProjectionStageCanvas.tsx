import React, { useEffect, useMemo, useRef, useState } from 'react';
import appLogoUrl from '../../assets/logo.png';
import { DEFAULT_BACKGROUND_PLAYBACK } from '@shared/defaults';
import { ProceduralBackground } from '@/components/canvas/ProceduralBackground';
import { resolveMediaUrl, useVideoThumbnail } from '@/hooks/useLiveStateSync';
import type {
  BackgroundEffects,
  BackgroundPlaybackState,
  BackgroundVideoTelemetry,
  IdleScreenMode,
  LiveCardOverlay,
  MainOutputProfile,
  MediaItem,
  ProjectionContent,
  ProjectionSlide,
} from '@shared/types';

export interface ProjectionStageCanvasProps {
  content: ProjectionContent | null;
  backgroundMedia: MediaItem | null;
  backgroundPlayback?: BackgroundPlaybackState;
  effects: BackgroundEffects;
  liveCard: LiveCardOverlay;
  profile: MainOutputProfile;
  blackout?: boolean;
  clearText?: boolean;
  hideBackground?: boolean;
  cleanScreen?: boolean;
  idleScreenMode?: IdleScreenMode;
  logoMode?: boolean;
  mediaBaseUrl?: string;
  className?: string;
  compact?: boolean;
  /** Quando true, vídeos renderizam miniatura JPEG leve em vez de abrir decoder 1080p extra */
  staticVideoPoster?: boolean;
  /** Pausa temporariamente a reprodução/animação em mini-monitores ocultos ou sob modais */
  suspendPlayback?: boolean;
  /** Reporta telemetria de tempo/duração do vídeo ativo (~300ms + eventos discretos) */
  reportTelemetry?: boolean;
  onVideoTelemetry?: (telemetry: BackgroundVideoTelemetry) => void;
  churchName?: string;
  logoSubtitle?: string;
}

/** Converte medida de referência (base 1920px de largura) para Container Query Width (cqw) fiel em qualquer escala. */
export function pxToCqw(px: number): string {
  return `${((px / 1920) * 100).toFixed(4)}cqw`;
}

function colorWithAlpha(hexOrColor: string, opacity: number): string {
  const clamped = Math.max(0, Math.min(1, opacity));
  const cleaned = hexOrColor.trim();
  if (cleaned.startsWith('#')) {
    const raw = cleaned.slice(1);
    if (raw.length === 3) {
      const r = parseInt(raw[0] + raw[0], 16);
      const g = parseInt(raw[1] + raw[1], 16);
      const b = parseInt(raw[2] + raw[2], 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        return `rgba(${r}, ${g}, ${b}, ${clamped.toFixed(3)})`;
      }
    } else if (raw.length >= 6) {
      const r = parseInt(raw.slice(0, 2), 16);
      const g = parseInt(raw.slice(2, 4), 16);
      const b = parseInt(raw.slice(4, 6), 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        return `rgba(${r}, ${g}, ${b}, ${clamped.toFixed(3)})`;
      }
    }
  }
  return `rgba(0, 0, 0, ${clamped.toFixed(3)})`;
}

export function buildTextShadow(
  enabled: boolean,
  outline: boolean,
  outlineColor = 'rgba(0,0,0,0.92)'
): string | undefined {
  const parts: string[] = [];
  if (outline) {
    const stroke = pxToCqw(2.2);
    const col = outlineColor.trim() || 'rgba(0,0,0,0.92)';
    parts.push(
      `-${stroke} -${stroke} 0 ${col}`,
      `${stroke} -${stroke} 0 ${col}`,
      `-${stroke} ${stroke} 0 ${col}`,
      `${stroke} ${stroke} 0 ${col}`,
      `0 ${stroke} 0 ${col}`,
      `0 -${stroke} 0 ${col}`,
      `${stroke} 0 0 ${col}`,
      `-${stroke} 0 0 ${col}`
    );
  }
  if (enabled) {
    parts.push(
      `0 ${pxToCqw(5)} ${pxToCqw(22)} rgba(0,0,0,0.82)`,
      `0 ${pxToCqw(2)} ${pxToCqw(6)} rgba(0,0,0,0.92)`
    );
  }
  return parts.length > 0 ? parts.join(', ') : undefined;
}

interface LiveCardRendererProps {
  card: LiveCardOverlay;
  visible: boolean;
  transitionMs: number;
  offsetBottomCqw?: number;
  compact?: boolean;
}

/** Placa Ao Vivo (Título / Nome / Descrição) reutilizada no Telão e no Overlay OBS. */
export const LiveCardSurface: React.FC<LiveCardRendererProps> = React.memo(
  ({ card, visible, transitionMs, offsetBottomCqw = 0, compact = false }) => {
    const hasContent = Boolean(
      card.title.trim() || card.name.trim() || card.description.trim()
    );
    const isShown = visible && card.enabled && hasContent;

    const positionStyle: React.CSSProperties = useMemo(() => {
      const edgeX = pxToCqw(76);
      const edgeY = pxToCqw(68);
      const bottomEdge = offsetBottomCqw > 0 ? `calc(${edgeY} + ${offsetBottomCqw}cqw)` : edgeY;

      switch (card.position) {
        case 'top-left':
          return { top: edgeY, left: edgeX, alignItems: 'flex-start' };
        case 'bottom-center':
          return {
            bottom: bottomEdge,
            left: '50%',
            transform: `translateX(-50%) translateY(${isShown ? '0' : pxToCqw(16)})`,
            alignItems: 'center',
            textAlign: 'center',
          };
        case 'center':
          return {
            top: '50%',
            left: '50%',
            transform: `translate(-50%, -50%) scale(${isShown ? 1 : 0.97})`,
            alignItems: 'center',
            textAlign: 'center',
          };
        case 'bottom-left':
        default:
          return {
            bottom: bottomEdge,
            left: edgeX,
            transform: `translateY(${isShown ? '0' : pxToCqw(16)})`,
            alignItems: 'flex-start',
          };
      }
    }, [card.position, isShown, offsetBottomCqw]);

    const cardSurfaceStyle: React.CSSProperties = useMemo(() => {
      const padX = pxToCqw(32);
      const padY = pxToCqw(22);
      const radius = pxToCqw(10);

      if (card.style === 'solid') {
        return {
          padding: `${padY} ${padX}`,
          borderRadius: radius,
          backgroundColor: '#11141B',
          border: `${pxToCqw(1.5)} solid rgba(255,255,255,0.12)`,
          borderLeft: `${pxToCqw(6)} solid #E5A93B`,
          boxShadow: `0 ${pxToCqw(18)} ${pxToCqw(44)} rgba(0,0,0,0.62)`,
        };
      }

      if (card.style === 'editorial') {
        return {
          padding: `${pxToCqw(24)} ${pxToCqw(36)}`,
          borderRadius: pxToCqw(4),
          background: 'linear-gradient(135deg, rgba(16, 15, 14, 0.92), rgba(26, 22, 18, 0.88))',
          borderTop: `${pxToCqw(2.5)} solid #E5A93B`,
          borderBottom: `${pxToCqw(1)} solid rgba(229,169,59,0.28)`,
          boxShadow: `0 ${pxToCqw(20)} ${pxToCqw(48)} rgba(0,0,0,0.68)`,
        };
      }

      // glass: evita backdrop-filter pesado quando oculto ou em mini-prévias sobre vídeo
      const enableBlur = isShown && !compact;
      return {
        padding: `${padY} ${padX}`,
        borderRadius: radius,
        backgroundColor: enableBlur ? 'rgba(13, 15, 18, 0.74)' : 'rgba(13, 15, 18, 0.88)',
        backdropFilter: enableBlur ? `blur(${pxToCqw(18)})` : undefined,
        WebkitBackdropFilter: enableBlur ? `blur(${pxToCqw(18)})` : undefined,
        border: `${pxToCqw(1.5)} solid rgba(255,255,255,0.14)`,
        borderLeft: `${pxToCqw(5)} solid #E5A93B`,
        boxShadow: `0 ${pxToCqw(16)} ${pxToCqw(40)} rgba(0,0,0,0.5)`,
      };
    }, [card.style, isShown, compact]);

    const isEditorial = card.style === 'editorial';

    return (
      <div
        className="pointer-events-none absolute z-30 flex flex-col"
        style={{
          ...positionStyle,
          maxWidth: card.position === 'center' ? '74%' : '56%',
          opacity: isShown ? 1 : 0,
          transition: `opacity ${transitionMs}ms ease, transform ${transitionMs}ms ease`,
        }}
        aria-hidden={!isShown}
      >
        <div style={cardSurfaceStyle}>
          {card.title.trim() && (
            <div
              style={{
                fontFamily: '"Plus Jakarta Sans", sans-serif',
                fontSize: pxToCqw(20),
                fontWeight: 600,
                letterSpacing: '0.08em',
                color: '#E5A93B',
                lineHeight: 1.2,
                marginBottom: pxToCqw(6),
              }}
            >
              {card.title}
            </div>
          )}
          {card.name.trim() && (
            <div
              style={{
                fontFamily: isEditorial
                  ? '"Merriweather", Georgia, serif'
                  : '"Plus Jakarta Sans", sans-serif',
                fontSize: pxToCqw(38),
                fontWeight: 700,
                color: '#F8FAFC',
                lineHeight: 1.16,
                letterSpacing: isEditorial ? '-0.01em' : '-0.015em',
              }}
            >
              {card.name}
            </div>
          )}
          {card.description.trim() && (
            <div
              style={{
                fontFamily: '"Plus Jakarta Sans", sans-serif',
                fontSize: pxToCqw(23),
                fontWeight: 500,
                color: 'rgba(241, 245, 249, 0.82)',
                lineHeight: 1.32,
                marginTop: pxToCqw(8),
              }}
            >
              {card.description}
            </div>
          )}
        </div>
      </div>
    );
  }
);

interface BackgroundVideoElementProps {
  mediaId: string | null;
  mediaUrl: string;
  playbackRate: number;
  paused: boolean;
  seekTime: number | null;
  seekSeq: number;
  loop: boolean;
  objectFit: 'cover' | 'contain';
  reportTelemetry: boolean;
  onVideoTelemetry?: (telemetry: BackgroundVideoTelemetry) => void;
}

/**
 * Elemento <video> isolado com chave EXCLUSIVA por mediaId/URL.
 * Mantém reprodução contínua ou frame congelado (estático) sem nunca desmontar ao trocar slides/músicas/menus ou editar aparência.
 */
const BackgroundVideoElement = React.memo<BackgroundVideoElementProps>(
  ({
    mediaId,
    mediaUrl,
    playbackRate,
    paused,
    seekTime,
    seekSeq,
    loop,
    objectFit,
    reportTelemetry,
    onVideoTelemetry,
  }) => {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const lastAppliedSeekSeqRef = useRef<number>(0);
    const pendingSeekRef = useRef<number | null>(null);
    const pausedRef = useRef<boolean>(paused);
    pausedRef.current = paused;

    const rateRef = useRef<number>(Math.max(0.25, Math.min(2, playbackRate || 1)));
    rateRef.current = Math.max(0.25, Math.min(2, playbackRate || 1));

    const telemetryCbRef = useRef(onVideoTelemetry);
    telemetryCbRef.current = onVideoTelemetry;

    const reportEnabledRef = useRef(reportTelemetry);
    reportEnabledRef.current = reportTelemetry;

    const lastTelemetryEmitRef = useRef<number>(0);

    const emitTelemetry = (el: HTMLVideoElement, force: boolean) => {
      if (!reportEnabledRef.current || !telemetryCbRef.current) return;
      const now = performance.now();
      if (!force && now - lastTelemetryEmitRef.current < 300) return;
      lastTelemetryEmitRef.current = now;
      const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
      const currentTime = Number.isFinite(el.currentTime) && el.currentTime >= 0 ? el.currentTime : 0;
      telemetryCbRef.current({
        mediaId,
        currentTime,
        duration,
        paused: el.paused || pausedRef.current,
        ready: el.readyState >= 1,
      });
    };

    const applySeekToElement = (el: HTMLVideoElement, targetSeconds: number) => {
      const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null;
      const clamped =
        duration !== null
          ? Math.max(0, Math.min(targetSeconds, Math.max(0, duration - 0.05)))
          : Math.max(0, targetSeconds);
      try {
        el.currentTime = clamped;
      } catch {
        // Ignora se o buffer ainda não estiver pronto
      }
    };

    // Atualiza taxa de reprodução sem reiniciar o vídeo
    useEffect(() => {
      const el = videoRef.current;
      if (!el) return;
      try {
        el.playbackRate = rateRef.current;
      } catch {
        // Alguns codecs aplicam em loadedmetadata
      }
    }, [playbackRate]);

    // Sincroniza loop
    useEffect(() => {
      const el = videoRef.current;
      if (!el) return;
      el.loop = loop;
    }, [loop]);

    // Sincroniza Freeze (paused) <-> Play mantendo o frame exato atual
    useEffect(() => {
      const el = videoRef.current;
      if (!el) return;
      if (paused) {
        el.pause();
      } else {
        void el.play().catch(() => {
          // Autoplay bloqueado até interação; será retomado assim que possível
        });
      }
      emitTelemetry(el, true);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [paused]);

    // Sincroniza Seek preciso (preservando estado paused/estático!)
    useEffect(() => {
      if (seekTime === null || seekSeq <= 0 || seekSeq === lastAppliedSeekSeqRef.current) {
        return;
      }
      lastAppliedSeekSeqRef.current = seekSeq;
      const el = videoRef.current;
      if (!el) {
        pendingSeekRef.current = seekTime;
        return;
      }
      if (el.readyState >= 1) {
        pendingSeekRef.current = null;
        applySeekToElement(el, seekTime);
        emitTelemetry(el, true);
      } else {
        pendingSeekRef.current = seekTime;
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [seekTime, seekSeq]);

    // Emite telemetria imediatamente se reportTelemetry for ativado depois da montagem
    useEffect(() => {
      if (!reportTelemetry) return;
      const el = videoRef.current;
      if (el && el.readyState >= 1) {
        emitTelemetry(el, true);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reportTelemetry]);

    return (
      <video
        ref={videoRef}
        src={mediaUrl}
        autoPlay={!paused}
        loop={loop}
        muted
        playsInline
        preload="auto"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          try {
            el.playbackRate = rateRef.current;
          } catch {
            // ignore
          }
          if (pendingSeekRef.current !== null) {
            const target = pendingSeekRef.current;
            pendingSeekRef.current = null;
            applySeekToElement(el, target);
          }
          if (pausedRef.current) {
            el.pause();
          } else {
            void el.play().catch(() => {});
          }
          emitTelemetry(el, true);
        }}
        onTimeUpdate={(e) => emitTelemetry(e.currentTarget, false)}
        onSeeked={(e) => emitTelemetry(e.currentTarget, true)}
        onPause={(e) => emitTelemetry(e.currentTarget, true)}
        onPlay={(e) => emitTelemetry(e.currentTarget, true)}
        onDurationChange={(e) => emitTelemetry(e.currentTarget, true)}
        className={`h-full w-full ${objectFit === 'contain' ? 'object-contain' : 'object-cover'}`}
      />
    );
  }
);

interface StaticVideoPosterFallbackProps {
  mediaUrl: string;
  mediaName: string;
  objectFit: 'cover' | 'contain';
}

const StaticVideoPosterFallback = React.memo<StaticVideoPosterFallbackProps>(
  ({ mediaUrl, mediaName, objectFit }) => {
    const poster = useVideoThumbnail(mediaUrl, true);
    if (poster) {
      return (
        <img
          src={poster}
          alt={mediaName}
          className={`h-full w-full ${objectFit === 'contain' ? 'object-contain' : 'object-cover'}`}
          draggable={false}
          decoding="async"
        />
      );
    }
    return (
      <div
        className="h-full w-full"
        style={{
          background: 'radial-gradient(circle at 50% 35%, #161a24 0%, #090b10 100%)',
        }}
      />
    );
  }
);

interface BackgroundMediaLayerProps {
  mediaId: string | null;
  mediaKind: MediaItem['kind'] | null;
  mediaName: string;
  mediaUrl: string | null;
  generatorId: MediaItem['generator_id'];
  generatorConfig: MediaItem['generator_config'];
  bgVisible: boolean;
  brightness: number;
  contrast: number;
  dim: number;
  blur: number;
  saturation: number;
  playbackRate: number;
  tintColor: string;
  tintOpacity: number;
  vignette: number;
  objectFit: 'cover' | 'contain';
  playbackPaused: boolean;
  seekTime: number | null;
  seekSeq: number;
  loop: boolean;
  reducedMotion: boolean;
  compact: boolean;
  staticVideoPoster: boolean;
  suspendPlayback: boolean;
  canvasSuspended: boolean;
  reportTelemetry: boolean;
  onVideoTelemetry?: (telemetry: BackgroundVideoTelemetry) => void;
}

/**
 * Camada de Fundo 100% isolada por React.memo:
 * NUNCA recebe texto/slides/clearText/logo/liveCard como props mutáveis de desmontagem.
 * Mantém o <video> montado o tempo todo (usa opacidade CSS para ocultar), garantindo zero reinícios.
 */
const BackgroundMediaLayerImpl: React.FC<BackgroundMediaLayerProps> = ({
  mediaId,
  mediaKind,
  mediaName,
  mediaUrl,
  generatorId,
  generatorConfig,
  bgVisible,
  brightness,
  contrast,
  dim,
  blur,
  saturation,
  playbackRate,
  tintColor,
  tintOpacity,
  vignette,
  objectFit,
  playbackPaused,
  seekTime,
  seekSeq,
  loop,
  reducedMotion,
  compact,
  staticVideoPoster,
  suspendPlayback,
  canvasSuspended,
  reportTelemetry,
  onVideoTelemetry,
}) => {
  const prevWasVideoRef = useRef<boolean>(false);

  // Se saiu de um vídeo para imagem/gerador/sem fundo, avisa telemetria que não há mais vídeo ativo
  useEffect(() => {
    const isVideo = mediaKind === 'video' && Boolean(mediaUrl) && !staticVideoPoster;
    if (prevWasVideoRef.current && !isVideo && reportTelemetry && onVideoTelemetry) {
      onVideoTelemetry({
        mediaId: null,
        currentTime: 0,
        duration: 0,
        paused: false,
        ready: false,
      });
    }
    prevWasVideoRef.current = isVideo;
  }, [mediaKind, mediaUrl, staticVideoPoster, reportTelemetry, onVideoTelemetry]);

  const bgFilterStyle = useMemo<React.CSSProperties>(() => {
    const filters: string[] = [];
    if (Math.abs((brightness ?? 1) - 1) > 0.01) {
      filters.push(`brightness(${brightness})`);
    }
    if (Math.abs((contrast ?? 1) - 1) > 0.01) {
      filters.push(`contrast(${contrast})`);
    }
    if (Math.abs((saturation ?? 1) - 1) > 0.01) {
      filters.push(`saturate(${saturation})`);
    }
    if (blur > 0.05) {
      filters.push(`blur(${pxToCqw(blur)})`);
    }
    const scale = blur > 0.05 && objectFit === 'cover' ? 1.06 : 1;
    return {
      filter: filters.length > 0 ? filters.join(' ') : undefined,
      transform: scale > 1 ? `scale(${scale})` : undefined,
      transition: reducedMotion ? undefined : 'filter 180ms ease, transform 180ms ease',
    };
  }, [brightness, contrast, blur, saturation, objectFit, reducedMotion]);

  const effectiveVideoPaused = playbackPaused || suspendPlayback;
  const hasExplicitTintOverlay = tintOpacity > 0.005;

  return (
    <div
      className="absolute inset-0 overflow-hidden"
      style={{
        opacity: bgVisible ? 1 : 0,
        transition: reducedMotion ? undefined : 'opacity 180ms ease',
      }}
    >
      {/* Camada 1: Mídia de fundo (sempre montada para a mesma mídia, zero reinício) */}
      <div className="absolute inset-0 overflow-hidden bg-black" style={bgFilterStyle}>
        {mediaKind === 'generator' && generatorId ? (
          <ProceduralBackground
            key={mediaId ?? generatorId}
            generatorId={generatorId}
            config={generatorConfig}
            playbackRate={playbackRate}
            paused={playbackPaused || suspendPlayback}
            visible={bgVisible && !canvasSuspended}
            compact={compact}
          />
        ) : mediaKind === 'video' && mediaUrl ? (
          staticVideoPoster ? (
            <StaticVideoPosterFallback
              key={mediaId ?? mediaUrl}
              mediaUrl={mediaUrl}
              mediaName={mediaName}
              objectFit={objectFit}
            />
          ) : (
            <BackgroundVideoElement
              key={mediaId ?? mediaUrl}
              mediaId={mediaId}
              mediaUrl={mediaUrl}
              playbackRate={playbackRate}
              paused={effectiveVideoPaused}
              seekTime={seekTime}
              seekSeq={seekSeq}
              loop={loop}
              objectFit={objectFit}
              reportTelemetry={reportTelemetry}
              onVideoTelemetry={onVideoTelemetry}
            />
          )
        ) : mediaKind === 'image' && mediaUrl ? (
          <img
            key={mediaId ?? mediaUrl}
            src={mediaUrl}
            alt={mediaName}
            className={`h-full w-full ${objectFit === 'contain' ? 'object-contain' : 'object-cover'}`}
            draggable={false}
          />
        ) : (
          <div
            className="h-full w-full"
            style={{
              background: 'radial-gradient(circle at 50% 35%, #161a24 0%, #090b10 100%)',
            }}
          />
        )}
      </div>

      {/* Camada 2a: Escurecimento (dim) */}
      {dim > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10"
          style={{
            backgroundColor: hasExplicitTintOverlay ? '#000000' : tintColor || '#090d16',
            opacity: Math.max(0, Math.min(0.95, dim)),
            transition: reducedMotion
              ? undefined
              : 'opacity 180ms ease, background-color 180ms ease',
          }}
        />
      )}

      {/* Camada 2b: Filtro de Cor / Tingimento dedicado (quando tintOpacity > 0 na mídia) */}
      {hasExplicitTintOverlay && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10"
          style={{
            backgroundColor: tintColor || '#090d16',
            opacity: Math.max(0, Math.min(0.85, tintOpacity)),
            transition: reducedMotion
              ? undefined
              : 'opacity 180ms ease, background-color 180ms ease',
          }}
        />
      )}

      {/* Camada 3: Vinheta radial para reforçar foco nas letras */}
      {vignette > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10"
          style={{
            background: `radial-gradient(ellipse at center, rgba(0,0,0,0) 38%, rgba(0,0,0,${Math.min(
              0.94,
              vignette * 0.92
            ).toFixed(3)}) 100%)`,
          }}
        />
      )}
    </div>
  );
};

const BackgroundMediaLayer = React.memo(
  BackgroundMediaLayerImpl,
  (prev, next) =>
    prev.mediaId === next.mediaId &&
    prev.mediaKind === next.mediaKind &&
    prev.mediaName === next.mediaName &&
    prev.mediaUrl === next.mediaUrl &&
    prev.generatorId === next.generatorId &&
    prev.generatorConfig?.speed === next.generatorConfig?.speed &&
    prev.generatorConfig?.intensity === next.generatorConfig?.intensity &&
    (prev.generatorConfig?.colors?.join('|') ?? '') ===
      (next.generatorConfig?.colors?.join('|') ?? '') &&
    prev.bgVisible === next.bgVisible &&
    prev.brightness === next.brightness &&
    prev.contrast === next.contrast &&
    prev.dim === next.dim &&
    prev.blur === next.blur &&
    prev.saturation === next.saturation &&
    prev.playbackRate === next.playbackRate &&
    prev.tintColor === next.tintColor &&
    prev.tintOpacity === next.tintOpacity &&
    prev.vignette === next.vignette &&
    prev.objectFit === next.objectFit &&
    prev.playbackPaused === next.playbackPaused &&
    prev.seekTime === next.seekTime &&
    prev.seekSeq === next.seekSeq &&
    prev.loop === next.loop &&
    prev.reducedMotion === next.reducedMotion &&
    prev.compact === next.compact &&
    prev.staticVideoPoster === next.staticVideoPoster &&
    prev.suspendPlayback === next.suspendPlayback &&
    prev.canvasSuspended === next.canvasSuspended &&
    prev.reportTelemetry === next.reportTelemetry &&
    prev.onVideoTelemetry === next.onVideoTelemetry
);

interface SlideSnapshot {
  key: string;
  text: string;
  reference: string;
  isBible: boolean;
}

function buildSlideSnapshot(content: ProjectionContent | null): SlideSnapshot | null {
  if (!content || content.kind === 'empty' || content.kind === 'media') {
    return null;
  }
  const activeSlide: ProjectionSlide | undefined =
    content.slides[content.activeSlideIndex] ?? content.slides[0];
  if (!activeSlide || !activeSlide.text.trim()) {
    return null;
  }
  const isBible = content.kind === 'bible';
  const reference =
    activeSlide.reference?.trim() ||
    (isBible ? [content.title, content.subtitle].filter(Boolean).join(' — ') : '');

  return {
    key: `${content.itemId ?? content.kind}:${content.activeSlideIndex}:${activeSlide.text}`,
    text: activeSlide.text,
    reference,
    isBible,
  };
}

export const ProjectionStageCanvas: React.FC<ProjectionStageCanvasProps> = React.memo(
  ({
    content,
    backgroundMedia,
    backgroundPlayback = DEFAULT_BACKGROUND_PLAYBACK,
    effects,
    liveCard,
    profile,
    blackout = false,
    clearText = false,
    hideBackground = false,
    cleanScreen = false,
    idleScreenMode = 'background',
    logoMode = false,
    mediaBaseUrl,
    className = '',
    compact = false,
    staticVideoPoster = false,
    suspendPlayback = false,
    reportTelemetry = false,
    onVideoTelemetry,
    churchName = 'Projection Jesus',
    logoSubtitle = 'Adoração e Palavra',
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

    const resolvedTransitionMs = reducedMotion ? 0 : Math.max(0, profile.transitionMs);

    // Mescla aparência salva da mídia com os efeitos globais (sem nunca desmontar o <video>)
    const appearance = backgroundMedia?.appearance ?? null;
    const effectiveBrightness = appearance?.brightness ?? 1;
    const effectiveContrast = appearance?.contrast ?? 1;
    const effectiveSaturation = appearance?.saturation ?? effects.saturation ?? 1;
    const effectiveDim = appearance?.dim ?? effects.dim ?? 0;
    const effectiveBlur = appearance?.blur ?? effects.blur ?? 0;
    const effectiveVignette = appearance?.vignette ?? effects.vignette ?? 0;
    const effectiveTintColor = appearance?.tintColor ?? effects.tintColor ?? '#090d16';
    const effectiveTintOpacity = appearance?.tintOpacity ?? 0;
    const effectiveObjectFit: 'cover' | 'contain' = appearance?.objectFit ?? 'cover';
    const effectivePlaybackRate = appearance?.playbackRate ?? effects.playbackRate ?? 1;

    // Depende apenas dos campos estáveis de identidade da mídia (nunca da referência do objeto inteiro)
    const mediaId = backgroundMedia?.id ?? null;
    const mediaKind = backgroundMedia?.kind ?? null;
    const mediaRawUrl = backgroundMedia?.media_url ?? null;
    const mediaUrl = useMemo(
      () =>
        mediaId && mediaKind
          ? resolveMediaUrl(
              {
                id: mediaId,
                kind: mediaKind,
                media_url: mediaRawUrl,
              } as MediaItem,
              mediaBaseUrl
            )
          : null,
      [mediaId, mediaKind, mediaRawUrl, mediaBaseUrl]
    );

    const targetSnapshot = useMemo(() => buildSlideSnapshot(content), [content]);

    // Cross-fade limpo de 2 camadas (sem piscar ao trocar de slide)
    const [currentSlide, setCurrentSlide] = useState<SlideSnapshot | null>(targetSnapshot);
    const [previousSlide, setPreviousSlide] = useState<SlideSnapshot | null>(null);
    const [incomingVisible, setIncomingVisible] = useState<boolean>(true);

    useEffect(() => {
      const nextKey = targetSnapshot?.key ?? '';
      const currKey = currentSlide?.key ?? '';
      if (nextKey === currKey) return;

      if (resolvedTransitionMs <= 20) {
        setPreviousSlide(null);
        setCurrentSlide(targetSnapshot);
        setIncomingVisible(true);
        return;
      }

      setPreviousSlide(currentSlide);
      setCurrentSlide(targetSnapshot);
      setIncomingVisible(false);

      const frameId = window.requestAnimationFrame(() => {
        setIncomingVisible(true);
      });
      const clearId = window.setTimeout(() => {
        setPreviousSlide(null);
      }, resolvedTransitionMs + 40);

      return () => {
        window.cancelAnimationFrame(frameId);
        window.clearTimeout(clearId);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [targetSnapshot?.key, resolvedTransitionMs]);

    // Ocioso: nada projetado ainda (ou limpo) -> só o fundo escolhido, sem placeholders
    const isIdle = !content || content.kind === 'empty';
    const idleLogo = isIdle && idleScreenMode === 'logo';
    const bgVisible =
      profile.showBackground && !hideBackground && !(isIdle && idleScreenMode === 'black');
    const showMainText = !blackout && !clearText && !cleanScreen && !logoMode && !idleLogo;
    const showLogoScreen = !blackout && (logoMode || idleLogo);

    // Mescla estilo de texto da mídia quando overrideTextStyle estiver ativo
    const overrideText = Boolean(appearance?.overrideTextStyle);
    const effectiveFontFamily = (overrideText && appearance?.fontFamily) || profile.fontFamily;
    const effectiveFontSize = (overrideText && appearance?.fontSize) || profile.fontSize;
    const effectiveFontWeight = (overrideText && appearance?.fontWeight) || profile.fontWeight;
    const effectiveTextColor = (overrideText && appearance?.textColor) || profile.textColor;
    const effectiveTextAlign = (overrideText && appearance?.textAlign) || profile.textAlign;
    const effectiveVerticalAlign =
      (overrideText && appearance?.verticalAlign) || profile.verticalAlign;
    const effectiveTextShadow =
      overrideText && appearance?.textShadow !== undefined
        ? appearance.textShadow
        : profile.textShadow;
    const effectiveTextOutline =
      overrideText && appearance?.textOutline !== undefined
        ? appearance.textOutline
        : profile.textOutline;
    const effectiveOutlineColor =
      (overrideText && appearance?.textOutlineColor) || 'rgba(0,0,0,0.92)';
    const effectiveTextBgColor = (overrideText && appearance?.textBgColor) || '#000000';
    const effectiveTextBgOpacity =
      overrideText && appearance?.textBgOpacity !== undefined ? appearance.textBgOpacity : 0;

    const justifyContent =
      effectiveVerticalAlign === 'top'
        ? 'flex-start'
        : effectiveVerticalAlign === 'bottom'
          ? 'flex-end'
          : 'center';

    const alignItems =
      effectiveTextAlign === 'left'
        ? 'flex-start'
        : effectiveTextAlign === 'right'
          ? 'flex-end'
          : 'center';

    const textShadow = useMemo(
      () => buildTextShadow(effectiveTextShadow, effectiveTextOutline, effectiveOutlineColor),
      [effectiveTextShadow, effectiveTextOutline, effectiveOutlineColor]
    );

    const hasTextBox = effectiveTextBgOpacity > 0.01;
    const textBoxStyle = useMemo<React.CSSProperties | undefined>(() => {
      if (!hasTextBox) return undefined;
      return {
        display: 'inline-block',
        maxWidth: '100%',
        backgroundColor: colorWithAlpha(effectiveTextBgColor, effectiveTextBgOpacity),
        padding: `${pxToCqw(24)} ${pxToCqw(40)}`,
        borderRadius: pxToCqw(16),
      };
    }, [hasTextBox, effectiveTextBgColor, effectiveTextBgOpacity]);

    const renderSlideLayer = (snapshot: SlideSnapshot | null, opacity: number, keySuffix: string) => {
      if (!snapshot) return null;
      return (
        <div
          key={`${snapshot.key}-${keySuffix}`}
          className="absolute inset-0 flex flex-col"
          style={{
            justifyContent,
            alignItems,
            paddingLeft: pxToCqw(profile.paddingX),
            paddingRight: pxToCqw(profile.paddingX),
            paddingTop: pxToCqw(profile.paddingY),
            paddingBottom: pxToCqw(profile.paddingY),
            opacity,
            transition: `opacity ${resolvedTransitionMs}ms ease`,
          }}
        >
          <div
            className="max-w-full"
            style={{
              textAlign: effectiveTextAlign,
              width: hasTextBox ? 'auto' : '100%',
              ...(textBoxStyle ?? {}),
            }}
          >
            <p
              style={{
                margin: 0,
                fontFamily: effectiveFontFamily,
                fontSize: pxToCqw(effectiveFontSize),
                fontWeight: effectiveFontWeight,
                color: effectiveTextColor,
                lineHeight: 1.24,
                whiteSpace: 'pre-line',
                wordBreak: 'break-word',
                textShadow,
              }}
            >
              {snapshot.text}
            </p>

            {snapshot.reference && (
              <div
                style={{
                  marginTop: pxToCqw(28),
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: pxToCqw(14),
                  fontFamily: '"Plus Jakarta Sans", sans-serif',
                  fontSize: pxToCqw(Math.max(24, Math.round(effectiveFontSize * 0.44))),
                  fontWeight: 600,
                  color: '#F3D28B',
                  letterSpacing: '0.03em',
                  textShadow: `0 ${pxToCqw(2)} ${pxToCqw(10)} rgba(0,0,0,0.88)`,
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    display: 'inline-block',
                    width: pxToCqw(28),
                    height: pxToCqw(2.5),
                    backgroundColor: '#E5A93B',
                    borderRadius: pxToCqw(2),
                  }}
                />
                <span>{snapshot.reference}</span>
              </div>
            )}
          </div>
        </div>
      );
    };

    return (
      <div
        className={`relative overflow-hidden bg-black select-none ${
          compact ? 'aspect-video w-full' : 'h-full w-full'
        } ${className}`}
        style={{ containerType: 'inline-size' }}
      >
        {/* Camada 1-3: Fundo isolado por React.memo (nunca desmonta <video> em trocas de texto/blackout/aparência) */}
        <BackgroundMediaLayer
          mediaId={mediaId}
          mediaKind={mediaKind}
          mediaName={backgroundMedia?.name ?? ''}
          mediaUrl={mediaUrl}
          generatorId={backgroundMedia?.generator_id ?? null}
          generatorConfig={backgroundMedia?.generator_config ?? null}
          bgVisible={bgVisible}
          brightness={effectiveBrightness}
          contrast={effectiveContrast}
          dim={effectiveDim}
          blur={effectiveBlur}
          saturation={effectiveSaturation}
          playbackRate={effectivePlaybackRate}
          tintColor={effectiveTintColor}
          tintOpacity={effectiveTintOpacity}
          vignette={effectiveVignette}
          objectFit={effectiveObjectFit}
          playbackPaused={backgroundPlayback.paused}
          seekTime={backgroundPlayback.seekTime}
          seekSeq={backgroundPlayback.seekSeq}
          loop={backgroundPlayback.loop}
          reducedMotion={reducedMotion}
          compact={compact}
          staticVideoPoster={staticVideoPoster}
          suspendPlayback={suspendPlayback}
          canvasSuspended={blackout || suspendPlayback}
          reportTelemetry={reportTelemetry}
          onVideoTelemetry={onVideoTelemetry}
        />

        {/* Camada 4: Conteúdo textual principal com cross-fade */}
        <div
          className="pointer-events-none absolute inset-0 z-20"
          style={{
            opacity: showMainText ? 1 : 0,
            transition: `opacity ${resolvedTransitionMs}ms ease`,
          }}
        >
          {previousSlide && renderSlideLayer(previousSlide, incomingVisible ? 0 : 1, 'prev')}
          {currentSlide && renderSlideLayer(currentSlide, incomingVisible ? 1 : 0, 'curr')}
        </div>

        {/* Camada 5: Tela de Logo elegante */}
        <div
          className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center text-center"
          style={{
            padding: pxToCqw(96),
            opacity: showLogoScreen ? 1 : 0,
            transition: `opacity ${resolvedTransitionMs}ms ease`,
          }}
          aria-hidden={!showLogoScreen}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: pxToCqw(20),
            }}
          >
            {/* Logo oficial Projection Jesus (Pão e Vinho — Anime Luminoso) */}
            <div
              style={{
                width: pxToCqw(164),
                height: pxToCqw(164),
                borderRadius: pxToCqw(36),
                overflow: 'hidden',
                border: `${pxToCqw(2.5)} solid rgba(229, 169, 59, 0.55)`,
                boxShadow: `0 ${pxToCqw(18)} ${pxToCqw(48)} rgba(0, 0, 0, 0.72), 0 0 ${pxToCqw(32)} rgba(229, 169, 59, 0.24)`,
                backgroundColor: '#0D0F12',
              }}
            >
              <img
                src={appLogoUrl}
                alt="Projection Jesus"
                draggable={false}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: 'block',
                }}
              />
            </div>

            <div
              style={{
                fontFamily: '"Merriweather", Georgia, serif',
                fontSize: pxToCqw(62),
                fontWeight: 700,
                color: '#F8FAFC',
                letterSpacing: '-0.015em',
                lineHeight: 1.15,
                textShadow: `0 ${pxToCqw(6)} ${pxToCqw(28)} rgba(0,0,0,0.75)`,
              }}
            >
              {churchName || 'Projection Jesus'}
            </div>

            {logoSubtitle && (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: pxToCqw(16),
                  fontFamily: '"Plus Jakarta Sans", sans-serif',
                  fontSize: pxToCqw(24),
                  fontWeight: 500,
                  color: 'rgba(243, 210, 139, 0.9)',
                  letterSpacing: '0.1em',
                  textShadow: `0 ${pxToCqw(2)} ${pxToCqw(10)} rgba(0,0,0,0.8)`,
                }}
              >
                <span
                  style={{
                    width: pxToCqw(36),
                    height: pxToCqw(1.5),
                    backgroundColor: 'rgba(229,169,59,0.55)',
                  }}
                />
                <span>{logoSubtitle}</span>
                <span
                  style={{
                    width: pxToCqw(36),
                    height: pxToCqw(1.5),
                    backgroundColor: 'rgba(229,169,59,0.55)',
                  }}
                />
              </div>
            )}
          </div>
        </div>

        {/* Camada 6: Placa Ao Vivo (Título / Nome / Descrição) */}
        <LiveCardSurface
          card={liveCard}
          visible={!blackout && !cleanScreen}
          transitionMs={resolvedTransitionMs}
          compact={compact}
        />

        {/* Camada 7: Cortina Blackout (mantém o vídeo montado sem engasgar ao voltar) */}
        <div
          aria-hidden={!blackout}
          className="pointer-events-none absolute inset-0 z-40 bg-black"
          style={{
            opacity: blackout ? 1 : 0,
            transition: `opacity ${resolvedTransitionMs}ms ease`,
          }}
        />
      </div>
    );
  }
);
