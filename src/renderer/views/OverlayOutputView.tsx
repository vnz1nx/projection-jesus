import React, { useEffect, useMemo, useState } from 'react';
import {
  buildTextShadow,
  LiveCardSurface,
  pxToCqw,
} from '@/components/projection/ProjectionStageCanvas';
import { useLiveStateSync } from '@/hooks/useLiveStateSync';
import type {
  LiveCardOverlay,
  OverlayOutputProfile,
  ProjectionContent,
} from '@shared/types';

export interface OverlayDisplaySurfaceProps {
  content: ProjectionContent | null;
  liveCard: LiveCardOverlay;
  profile: OverlayOutputProfile;
  blackout?: boolean;
  clearText?: boolean;
  cleanScreen?: boolean;
  logoMode?: boolean;
  compact?: boolean;
  className?: string;
}

function hexToRgba(hex: string, alpha: number): string {
  const cleaned = (hex || '#090b10').replace('#', '').trim();
  let r = 9;
  let g = 11;
  let b = 16;

  if (cleaned.length === 3) {
    r = parseInt(cleaned[0] + cleaned[0], 16) || 9;
    g = parseInt(cleaned[1] + cleaned[1], 16) || 11;
    b = parseInt(cleaned[2] + cleaned[2], 16) || 16;
  } else if (cleaned.length >= 6) {
    r = parseInt(cleaned.slice(0, 2), 16);
    g = parseInt(cleaned.slice(2, 4), 16);
    b = parseInt(cleaned.slice(4, 6), 16);
    if (Number.isNaN(r)) r = 9;
    if (Number.isNaN(g)) g = 11;
    if (Number.isNaN(b)) b = 16;
  }

  const clamped = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${clamped.toFixed(3)})`;
}

/**
 * Superfície 100% transparente de Overlay OBS (Lower-Third + Placa Ao Vivo).
 * Reutilizada na rota OBS (/overlay) e na prévia quadriculada do Painel de Saídas.
 */
export const OverlayDisplaySurface: React.FC<OverlayDisplaySurfaceProps> = React.memo(({
  content,
  liveCard,
  profile,
  blackout = false,
  clearText = false,
  cleanScreen = false,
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

  const transitionMs = reducedMotion ? 0 : Math.max(0, profile.transitionMs);

  const activeSlide = useMemo(() => {
    if (!content || content.kind === 'empty' || content.kind === 'media') {
      return null;
    }
    const slide = content.slides[content.activeSlideIndex] ?? content.slides[0];
    if (!slide || !slide.text.trim()) return null;
    const reference =
      slide.reference?.trim() ||
      (content.kind === 'bible'
        ? [content.title, content.subtitle].filter(Boolean).join(' — ')
        : '');
    return {
      text: slide.text,
      reference,
    };
  }, [content]);

  const showLyrics = Boolean(
    profile.enabled && !blackout && !clearText && !cleanScreen && !logoMode && activeSlide?.text
  );

  const showCard = Boolean(
    profile.enabled && profile.showCardOverlay && liveCard.enabled && !blackout && !cleanScreen
  );

  const textShadow = useMemo(
    () => buildTextShadow(profile.textShadow, profile.textOutline),
    [profile.textShadow, profile.textOutline]
  );

  const barBg = useMemo(
    () => hexToRgba(profile.barColor, profile.barOpacity),
    [profile.barColor, profile.barOpacity]
  );

  const containerPositionStyle: React.CSSProperties = useMemo(() => {
    const marginX = pxToCqw(profile.paddingX);
    const marginY = pxToCqw(profile.paddingY);

    switch (profile.position) {
      case 'top':
        return {
          top: marginY,
          left: marginX,
          right: marginX,
          transform: `translateY(${showLyrics ? '0' : `-${pxToCqw(14)}`})`,
        };
      case 'center':
        return {
          top: '50%',
          left: marginX,
          right: marginX,
          transform: `translateY(-50%) scale(${showLyrics ? 1 : 0.98})`,
        };
      case 'bottom':
      default:
        return {
          bottom: marginY,
          left: marginX,
          right: marginX,
          transform: `translateY(${showLyrics ? '0' : pxToCqw(14)})`,
        };
    }
  }, [profile.position, profile.paddingX, profile.paddingY, showLyrics]);

  const safeMaxLines = Math.max(1, Math.min(6, Math.round(profile.maxLines || 2)));

  // Evita colisão entre placa inferior e faixa lower-third inferior quando ambos estão ativos
  const cardBottomOffset =
    showLyrics &&
    profile.position === 'bottom' &&
    (liveCard.position === 'bottom-left' || liveCard.position === 'bottom-center')
      ? 14
      : 0;

  return (
    <div
      className={`relative overflow-hidden select-none ${
        compact ? 'aspect-video w-full' : 'h-full w-full'
      } ${className}`}
      style={{
        containerType: 'inline-size',
        backgroundColor: 'transparent',
      }}
    >
      {/* Legenda / Faixa Lower-Third para OBS */}
      <div
        className="pointer-events-none absolute z-20"
        style={{
          ...containerPositionStyle,
          opacity: showLyrics ? 1 : 0,
          transition: `opacity ${transitionMs}ms ease, transform ${transitionMs}ms ease`,
        }}
        aria-hidden={!showLyrics}
      >
        <div
          style={
            profile.lowerThirdEnabled
              ? {
                  width: '100%',
                  backgroundColor: barBg,
                  backdropFilter:
                    showLyrics && !compact && profile.barBlur > 0
                      ? `blur(${pxToCqw(profile.barBlur)})`
                      : undefined,
                  WebkitBackdropFilter:
                    showLyrics && !compact && profile.barBlur > 0
                      ? `blur(${pxToCqw(profile.barBlur)})`
                      : undefined,
                  borderRadius: pxToCqw(12),
                  border: `${pxToCqw(1.5)} solid rgba(255, 255, 255, 0.12)`,
                  borderTop: `${pxToCqw(2.5)} solid rgba(229, 169, 59, 0.72)`,
                  padding: `${pxToCqw(22)} ${pxToCqw(36)}`,
                  boxShadow: `0 ${pxToCqw(14)} ${pxToCqw(36)} rgba(0, 0, 0, 0.45)`,
                }
              : {
                  width: '100%',
                  padding: `${pxToCqw(10)} ${pxToCqw(18)}`,
                }
          }
        >
          <p
            style={{
              margin: 0,
              fontFamily: profile.fontFamily,
              fontSize: pxToCqw(profile.fontSize),
              fontWeight: profile.fontWeight,
              color: profile.textColor,
              textAlign: profile.textAlign,
              lineHeight: 1.26,
              whiteSpace: 'pre-line',
              wordBreak: 'break-word',
              textShadow,
              display: '-webkit-box',
              WebkitLineClamp: safeMaxLines,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {activeSlide?.text ?? ''}
          </p>

          {activeSlide?.reference && (
            <div
              style={{
                marginTop: pxToCqw(10),
                textAlign: profile.textAlign,
                fontFamily: '"Plus Jakarta Sans", sans-serif',
                fontSize: pxToCqw(Math.max(18, Math.round(profile.fontSize * 0.52))),
                fontWeight: 600,
                color: '#F3D28B',
                letterSpacing: '0.03em',
                textShadow: `0 ${pxToCqw(2)} ${pxToCqw(8)} rgba(0, 0, 0, 0.85)`,
              }}
            >
              {activeSlide.reference}
            </div>
          )}
        </div>
      </div>

      {/* Placa Título / Nome / Descrição no Overlay OBS */}
      <LiveCardSurface
        card={liveCard}
        visible={showCard}
        transitionMs={transitionMs}
        offsetBottomCqw={cardBottomOffset}
        compact={compact}
      />
    </div>
  );
});

export const OverlayOutputView: React.FC = () => {
  const { liveState } = useLiveStateSync();

  useEffect(() => {
    document.title = 'Projection Jesus — Overlay OBS';

    const htmlEl = document.documentElement;
    const bodyEl = document.body;
    const rootEl = document.getElementById('root');

    const prevHtmlBg = htmlEl.style.background;
    const prevBodyBg = bodyEl.style.background;
    const prevBodyBgColor = bodyEl.style.backgroundColor;
    const hadDarkClass = bodyEl.classList.contains('bg-zinc-950');
    const prevRootBg = rootEl?.style.background ?? '';

    // Garante canal alpha 100% transparente no Browser Source do OBS (sobrepõe var(--bg-chassis))
    htmlEl.style.setProperty('background', 'transparent', 'important');
    htmlEl.style.setProperty('background-color', 'transparent', 'important');
    bodyEl.style.setProperty('background', 'transparent', 'important');
    bodyEl.style.setProperty('background-color', 'transparent', 'important');
    bodyEl.classList.remove('bg-zinc-950');
    if (rootEl) {
      rootEl.style.setProperty('background', 'transparent', 'important');
      rootEl.style.setProperty('background-color', 'transparent', 'important');
    }

    return () => {
      htmlEl.style.background = prevHtmlBg;
      htmlEl.style.backgroundColor = '';
      bodyEl.style.background = prevBodyBg;
      bodyEl.style.backgroundColor = prevBodyBgColor;
      if (hadDarkClass) {
        bodyEl.classList.add('bg-zinc-950');
      }
      if (rootEl) {
        rootEl.style.background = prevRootBg;
        rootEl.style.backgroundColor = '';
      }
    };
  }, []);

  return (
    <main className="h-screen w-screen overflow-hidden bg-transparent select-none">
      <OverlayDisplaySurface
        content={liveState.liveState}
        liveCard={liveState.liveCard}
        profile={liveState.outputs.overlay}
        blackout={liveState.blackout}
        clearText={liveState.clearText}
        cleanScreen={liveState.cleanScreen}
        logoMode={liveState.logoMode}
        className="h-full w-full"
      />
    </main>
  );
};
