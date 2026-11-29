import React, { useEffect, useMemo, useRef } from 'react';
import { BUILTIN_GENERATOR_MEDIA } from '@shared/defaults';
import type { GeneratorConfig, GeneratorId } from '@shared/types';

export interface ProceduralBackgroundProps {
  generatorId: GeneratorId;
  config?: GeneratorConfig | null;
  playbackRate?: number;
  paused?: boolean;
  visible?: boolean;
  compact?: boolean;
  className?: string;
}

interface ParticleSprites {
  sparkPrimary: HTMLCanvasElement;
  sparkAccent: HTMLCanvasElement;
  bokehPrimary: HTMLCanvasElement;
  bokehAccent: HTMLCanvasElement;
}

function createParticleSprite(
  color: [number, number, number],
  secondary: [number, number, number],
  bokeh: boolean
): HTMLCanvasElement {
  const size = 64;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const octx = off.getContext('2d');
  if (!octx) return off;
  const half = size / 2;
  const grad = octx.createRadialGradient(half, half, 0, half, half, half);
  if (bokeh) {
    grad.addColorStop(0, rgba(color, 0.65));
    grad.addColorStop(0.55, rgba(color, 0.25));
    grad.addColorStop(1, rgba(color, 0));
  } else {
    grad.addColorStop(0, rgba(color, 1));
    grad.addColorStop(0.45, rgba(secondary, 0.45));
    grad.addColorStop(1, rgba(color, 0));
  }
  octx.fillStyle = grad;
  octx.fillRect(0, 0, size, size);
  return off;
}

interface ParticleSeed {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  driftAmp: number;
  driftFreq: number;
  phase: number;
  alpha: number;
  bokeh: boolean;
  warmTint: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const cleaned = hex.replace('#', '').trim();
  if (cleaned.length === 3) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  } else if (cleaned.length >= 6) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return [18, 22, 34];
}

function rgba(rgb: [number, number, number], alpha: number): string {
  const clamped = Math.max(0, Math.min(1, alpha));
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamped.toFixed(4)})`;
}

function getDefaultConfig(generatorId: GeneratorId): GeneratorConfig {
  const matched = BUILTIN_GENERATOR_MEDIA.find((item) => item.generator_id === generatorId);
  return (
    matched?.generator_config ?? {
      colors: ['#090d1a', '#1b2038', '#b45309', '#e5a93b'],
      speed: 1,
      intensity: 0.85,
    }
  );
}

// Gerador determinístico leve para partículas consistentes entre quadros e saídas
function createParticles(count: number): ParticleSeed[] {
  const items: ParticleSeed[] = [];
  let seed = 7919;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < count; i++) {
    const bokeh = i < 16;
    items.push({
      x: next(),
      y: next(),
      radius: bokeh ? 0.018 + next() * 0.036 : 0.0018 + next() * 0.0042,
      speedY: bokeh ? 0.009 + next() * 0.014 : 0.016 + next() * 0.028,
      driftAmp: bokeh ? 0.02 + next() * 0.03 : 0.01 + next() * 0.022,
      driftFreq: 0.25 + next() * 0.55,
      phase: next() * Math.PI * 2,
      alpha: bokeh ? 0.08 + next() * 0.12 : 0.22 + next() * 0.45,
      bokeh,
      warmTint: next(),
    });
  }
  return items;
}

function drawAurora(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  palette: [number, number, number][],
  intensity: number
) {
  const [c0, c1, c2, c3] = palette;

  // Base noturna profunda de alta legibilidade
  const baseGrad = ctx.createLinearGradient(0, 0, w * 0.25, h);
  baseGrad.addColorStop(0, rgba(c0, 1));
  baseGrad.addColorStop(0.55, rgba(c1, 0.96));
  baseGrad.addColorStop(1, rgba(c0, 1));
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Véus orgânicos lentos estilo aurora litúrgica
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  const ribbons = [
    { color: c2, yBase: 0.34, amp: 0.14, freq: 1.7, phase: 0.0, height: 0.46, alpha: 0.28 * intensity },
    { color: c3, yBase: 0.52, amp: 0.11, freq: 2.2, phase: 1.8, height: 0.38, alpha: 0.2 * intensity },
    { color: c1, yBase: 0.24, amp: 0.09, freq: 1.3, phase: 3.4, height: 0.5, alpha: 0.32 * intensity },
    { color: c2, yBase: 0.68, amp: 0.08, freq: 1.9, phase: 4.9, height: 0.34, alpha: 0.16 * intensity },
  ];

  const steps = 28;
  for (const r of ribbons) {
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = u * w;
      const wave =
        Math.sin(u * Math.PI * r.freq + t * 0.36 + r.phase) * r.amp +
        Math.cos(u * Math.PI * (r.freq * 0.6) - t * 0.22 + r.phase) * (r.amp * 0.45);
      const y = (r.yBase + wave) * h;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }

    for (let i = steps; i >= 0; i--) {
      const u = i / steps;
      const x = u * w;
      const wave =
        Math.sin(u * Math.PI * r.freq + t * 0.36 + r.phase + 0.6) * (r.amp * 0.85) +
        Math.cos(u * Math.PI * (r.freq * 0.5) - t * 0.18) * (r.amp * 0.3);
      const y = (r.yBase + r.height + wave) * h;
      ctx.lineTo(x, y);
    }
    ctx.closePath();

    const ribbonGrad = ctx.createLinearGradient(0, (r.yBase - 0.12) * h, 0, (r.yBase + r.height + 0.1) * h);
    ribbonGrad.addColorStop(0, rgba(r.color, 0));
    ribbonGrad.addColorStop(0.45, rgba(r.color, r.alpha));
    ribbonGrad.addColorStop(1, rgba(r.color, 0));
    ctx.fillStyle = ribbonGrad;
    ctx.fill();
  }

  // Halo difuso suave no horizonte superior
  const glowX = w * (0.5 + Math.sin(t * 0.18) * 0.18);
  const glowY = h * (0.28 + Math.cos(t * 0.14) * 0.08);
  const glow = ctx.createRadialGradient(glowX, glowY, 0, glowX, glowY, Math.max(w, h) * 0.58);
  glow.addColorStop(0, rgba(c3, 0.18 * intensity));
  glow.addColorStop(0.5, rgba(c2, 0.08 * intensity));
  glow.addColorStop(1, rgba(c0, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  ctx.restore();
}

function drawWaves(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  palette: [number, number, number][],
  intensity: number
) {
  const [c0, c1, c2, c3] = palette;

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, rgba(c0, 1));
  bg.addColorStop(0.6, rgba(c1, 1));
  bg.addColorStop(1, rgba(c0, 1));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Brilho sereno de profundidade
  const mist = ctx.createRadialGradient(
    w * (0.5 + Math.cos(t * 0.15) * 0.15),
    h * 0.2,
    0,
    w * 0.5,
    h * 0.35,
    w * 0.72
  );
  mist.addColorStop(0, rgba(c3, 0.16 * intensity));
  mist.addColorStop(0.55, rgba(c2, 0.09 * intensity));
  mist.addColorStop(1, rgba(c0, 0));
  ctx.fillStyle = mist;
  ctx.fillRect(0, 0, w, h);

  // 5 camadas fluidas translúcidas com ritmo sereno
  const layers = [
    { y: 0.36, amp: 0.055, freq: 1.6, speed: 0.28, color: c2, alpha: 0.18 * intensity },
    { y: 0.48, amp: 0.068, freq: 2.1, speed: -0.22, color: c3, alpha: 0.14 * intensity },
    { y: 0.6, amp: 0.05, freq: 1.4, speed: 0.34, color: c2, alpha: 0.22 * intensity },
    { y: 0.72, amp: 0.044, freq: 2.5, speed: -0.26, color: c1, alpha: 0.36 * intensity },
    { y: 0.82, amp: 0.036, freq: 1.8, speed: 0.19, color: c0, alpha: 0.45 * intensity },
  ];

  const segments = 36;
  for (let idx = 0; idx < layers.length; idx++) {
    const layer = layers[idx];
    ctx.beginPath();
    ctx.moveTo(0, h);

    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const x = u * w;
      const yOffset =
        Math.sin(u * Math.PI * layer.freq + t * layer.speed + idx * 1.3) * layer.amp +
        Math.cos(u * Math.PI * (layer.freq * 0.65) - t * layer.speed * 0.7 + idx) *
          (layer.amp * 0.45);
      ctx.lineTo(x, (layer.y + yOffset) * h);
    }

    ctx.lineTo(w, h);
    ctx.closePath();

    const waveGrad = ctx.createLinearGradient(0, (layer.y - layer.amp) * h, 0, h);
    waveGrad.addColorStop(0, rgba(layer.color, layer.alpha));
    waveGrad.addColorStop(0.55, rgba(layer.color, layer.alpha * 0.45));
    waveGrad.addColorStop(1, rgba(c0, 0.1));
    ctx.fillStyle = waveGrad;
    ctx.fill();

    // Filete luminoso sutil na crista da onda
    if (idx < 3) {
      ctx.beginPath();
      for (let i = 0; i <= segments; i++) {
        const u = i / segments;
        const x = u * w;
        const yOffset =
          Math.sin(u * Math.PI * layer.freq + t * layer.speed + idx * 1.3) * layer.amp +
          Math.cos(u * Math.PI * (layer.freq * 0.65) - t * layer.speed * 0.7 + idx) *
            (layer.amp * 0.45);
        if (i === 0) ctx.moveTo(x, (layer.y + yOffset) * h);
        else ctx.lineTo(x, (layer.y + yOffset) * h);
      }
      ctx.strokeStyle = rgba(c3, 0.14 * intensity);
      ctx.lineWidth = Math.max(1, h * 0.0022);
      ctx.stroke();
    }
  }
}

function drawParticles(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  palette: [number, number, number][],
  intensity: number,
  particles: ParticleSeed[],
  sprites: ParticleSprites | null
) {
  const [c0, c1, c2] = palette;

  const base = ctx.createLinearGradient(0, 0, w * 0.35, h);
  base.addColorStop(0, rgba(c0, 1));
  base.addColorStop(0.6, rgba(c1, 1));
  base.addColorStop(1, rgba(c0, 1));
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // Claridade quente discreta vinda da base
  const warmGlow = ctx.createRadialGradient(
    w * (0.5 + Math.sin(t * 0.12) * 0.1),
    h * 0.85,
    0,
    w * 0.5,
    h * 0.75,
    Math.max(w, h) * 0.68
  );
  warmGlow.addColorStop(0, rgba(c2, 0.24 * intensity));
  warmGlow.addColorStop(0.55, rgba(c1, 0.12 * intensity));
  warmGlow.addColorStop(1, rgba(c0, 0));
  ctx.fillStyle = warmGlow;
  ctx.fillRect(0, 0, w, h);

  const minDim = Math.min(w, h);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  for (const p of particles) {
    const rawY = (p.y - t * p.speedY) % 1;
    const yNorm = rawY < 0 ? rawY + 1 : rawY;
    const xNorm = p.x + Math.sin(t * p.driftFreq + p.phase) * p.driftAmp;

    const px = (((xNorm % 1) + 1) % 1) * w;
    const py = yNorm * h;
    const r = Math.max(1.4, p.radius * minDim);

    // Suaviza entrada/saída nas bordas verticais e pulsação leve
    const edgeFade = Math.sin(yNorm * Math.PI);
    const twinkle = 0.68 + 0.32 * Math.sin(t * (1.1 + p.driftFreq) + p.phase);
    const alpha = Math.min(1, p.alpha * edgeFade * twinkle * intensity);
    if (alpha <= 0.008) continue;

    if (sprites) {
      const sprite = p.bokeh
        ? p.warmTint > 0.45
          ? sprites.bokehAccent
          : sprites.bokehPrimary
        : p.warmTint > 0.45
          ? sprites.sparkAccent
          : sprites.sparkPrimary;
      ctx.globalAlpha = alpha;
      ctx.drawImage(sprite, px - r, py - r, r * 2, r * 2);
    }
  }

  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawGradient(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  palette: [number, number, number][],
  intensity: number
) {
  const [c0, c1, c2, c3] = palette;

  ctx.fillStyle = rgba(c0, 1);
  ctx.fillRect(0, 0, w, h);

  const pools = [
    {
      x: 0.24 + Math.sin(t * 0.22) * 0.14,
      y: 0.28 + Math.cos(t * 0.18) * 0.12,
      r: 0.68,
      color: c1,
      alpha: 0.85 * intensity,
    },
    {
      x: 0.78 + Math.cos(t * 0.17 + 1.4) * 0.14,
      y: 0.72 + Math.sin(t * 0.21 + 0.8) * 0.12,
      r: 0.72,
      color: c2,
      alpha: 0.78 * intensity,
    },
    {
      x: 0.62 + Math.sin(t * 0.13 + 2.6) * 0.18,
      y: 0.26 + Math.sin(t * 0.16 + 1.1) * 0.14,
      r: 0.56,
      color: c3,
      alpha: 0.52 * intensity,
    },
    {
      x: 0.3 + Math.cos(t * 0.15 + 3.8) * 0.14,
      y: 0.76 + Math.cos(t * 0.19 + 2.2) * 0.1,
      r: 0.6,
      color: c1,
      alpha: 0.65 * intensity,
    },
  ];

  const diag = Math.max(w, h);
  for (const pool of pools) {
    const cx = pool.x * w;
    const cy = pool.y * h;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, pool.r * diag);
    grad.addColorStop(0, rgba(pool.color, pool.alpha));
    grad.addColorStop(0.6, rgba(pool.color, pool.alpha * 0.28));
    grad.addColorStop(1, rgba(c0, 0));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
}

const ProceduralBackgroundImpl: React.FC<ProceduralBackgroundProps> = ({
  generatorId,
  config,
  playbackRate = 1,
  paused = false,
  visible = true,
  compact = false,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particles = useMemo(() => createParticles(compact ? 24 : 44), [compact]);

  const resolvedConfig = useMemo<GeneratorConfig>(() => {
    const fallback = getDefaultConfig(generatorId);
    if (!config) return fallback;
    return {
      colors: config.colors && config.colors.length >= 4 ? config.colors : fallback.colors,
      speed: typeof config.speed === 'number' ? config.speed : fallback.speed,
      intensity: typeof config.intensity === 'number' ? config.intensity : fallback.intensity,
      accent: config.accent ?? fallback.accent,
      description: config.description ?? fallback.description,
    };
  }, [generatorId, config]);

  const colorKey = resolvedConfig.colors.join('|');
  const palette = useMemo<[number, number, number][]>(() => {
    const cols = resolvedConfig.colors;
    return [
      hexToRgb(cols[0] ?? '#090d1a'),
      hexToRgb(cols[1] ?? '#1b2038'),
      hexToRgb(cols[2] ?? '#b45309'),
      hexToRgb(cols[3] ?? '#e5a93b'),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colorKey]);

  const particleSprites = useMemo<ParticleSprites | null>(() => {
    if (generatorId !== 'particles' || typeof document === 'undefined') return null;
    const [, , c2, c3] = palette;
    return {
      sparkPrimary: createParticleSprite(c2, c2, false),
      sparkAccent: createParticleSprite(c3, c2, false),
      bokehPrimary: createParticleSprite(c2, c2, true),
      bokehAccent: createParticleSprite(c3, c2, true),
    };
  }, [generatorId, palette]);

  const speedRef = useRef<number>(resolvedConfig.speed * playbackRate);
  speedRef.current = Math.max(0.05, resolvedConfig.speed * playbackRate);

  const pausedRef = useRef<boolean>(paused);
  pausedRef.current = paused;

  const visibleRef = useRef<boolean>(visible);
  visibleRef.current = visible;

  const elapsedRef = useRef<number>(4.2);
  const syncLoopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const motionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let reducedMotion = motionQuery?.matches ?? false;
    let isDocHidden = typeof document !== 'undefined' ? document.hidden : false;
    let isIntersecting = true;

    const maxW = compact ? 384 : 960;
    const maxH = compact ? 216 : 540;
    const minFrameMs = 1000 / (compact ? 15 : 30);

    let rafId: number | null = null;
    let lastTickMs = performance.now();
    let lastRenderMs = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      // DPR=1 e resolução interna limitada reduzem CPU/RAM drasticamente em PCs fracos
      const targetW = Math.max(160, Math.min(maxW, Math.round(rect.width)));
      const targetH = Math.max(90, Math.min(maxH, Math.round(rect.height)));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    const renderFrame = (timeSec: number) => {
      const w = canvas.width;
      const h = canvas.height;
      if (w === 0 || h === 0) return;
      const intensity = Math.max(0.2, Math.min(1.25, resolvedConfig.intensity));

      switch (generatorId) {
        case 'aurora':
          drawAurora(ctx, w, h, timeSec, palette, intensity);
          break;
        case 'waves':
          drawWaves(ctx, w, h, timeSec, palette, intensity);
          break;
        case 'particles':
          drawParticles(ctx, w, h, timeSec, palette, intensity, particles, particleSprites);
          break;
        case 'gradient':
        default:
          drawGradient(ctx, w, h, timeSec, palette, intensity);
          break;
      }
    };

    const shouldAnimate = () =>
      !reducedMotion && !pausedRef.current && visibleRef.current && !isDocHidden && isIntersecting;

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const tick = (now: number) => {
      rafId = null;
      if (!shouldAnimate()) return;

      if (now - lastRenderMs >= minFrameMs - 1) {
        const dt = Math.min(0.1, Math.max(0, (now - lastTickMs) / 1000));
        lastTickMs = now;
        lastRenderMs = now;
        elapsedRef.current += dt * speedRef.current;
        renderFrame(elapsedRef.current);
      }

      if (shouldAnimate()) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const syncLoop = () => {
      if (shouldAnimate()) {
        if (rafId === null) {
          lastTickMs = performance.now();
          lastRenderMs = 0;
          rafId = window.requestAnimationFrame(tick);
        }
      } else {
        stopLoop();
      }
    };

    syncLoopRef.current = syncLoop;

    resize();
    renderFrame(elapsedRef.current);

    const resizeObserver = new ResizeObserver(() => {
      resize();
      if (!shouldAnimate()) {
        renderFrame(elapsedRef.current);
      }
    });
    resizeObserver.observe(canvas);

    let intersectionObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          isIntersecting = entry ? entry.isIntersecting : true;
          syncLoop();
        },
        { threshold: 0.01 }
      );
      intersectionObserver.observe(canvas);
    }

    const handleVisibility = () => {
      isDocHidden = document.hidden;
      syncLoop();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    const handleMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      if (reducedMotion) {
        stopLoop();
        renderFrame(elapsedRef.current);
      } else {
        syncLoop();
      }
    };

    if (motionQuery) {
      motionQuery.addEventListener('change', handleMotionChange);
    }

    syncLoop();

    return () => {
      syncLoopRef.current = null;
      resizeObserver.disconnect();
      intersectionObserver?.disconnect();
      document.removeEventListener('visibilitychange', handleVisibility);
      if (motionQuery) {
        motionQuery.removeEventListener('change', handleMotionChange);
      }
      stopLoop();
    };
  }, [generatorId, palette, resolvedConfig.intensity, particles, particleSprites, compact]);

  // Pausa/retoma RAF sem recriar o canvas ou zerar elapsed
  useEffect(() => {
    syncLoopRef.current?.();
  }, [paused, visible]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`block h-full w-full ${className}`}
    />
  );
};

export const ProceduralBackground = React.memo(
  ProceduralBackgroundImpl,
  (prev, next) =>
    prev.generatorId === next.generatorId &&
    prev.playbackRate === next.playbackRate &&
    prev.paused === next.paused &&
    prev.visible === next.visible &&
    prev.compact === next.compact &&
    prev.className === next.className &&
    prev.config?.speed === next.config?.speed &&
    prev.config?.intensity === next.config?.intensity &&
    (prev.config?.colors?.join('|') ?? '') === (next.config?.colors?.join('|') ?? '')
);
