import { useEffect, useMemo, useState } from 'react';
import { createInitialLiveState } from '@shared/defaults';
import type { LiveState, MediaItem } from '@shared/types';

export interface UseLiveStateSyncResult {
  liveState: LiveState;
  connected: boolean;
  httpBase: string;
  isElectron: boolean;
}

interface OverlayConnectionConfig {
  wsUrl: string;
  httpBase: string;
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function getOverlayConnectionConfig(): OverlayConnectionConfig {
  if (typeof window === 'undefined') {
    return {
      wsUrl: 'ws://127.0.0.1:4310/ws',
      httpBase: 'http://127.0.0.1:4310',
    };
  }

  const injected = window.__PJ_OVERLAY_CONFIG__;
  const params = new URLSearchParams(window.location.search);
  const queryWsUrl = params.get('wsUrl')?.trim();
  const queryHttpBase = params.get('httpBase')?.trim();

  const defaultHttpBase =
    window.location.origin && window.location.origin !== 'null'
      ? window.location.origin
      : 'http://127.0.0.1:4310';

  const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const defaultWsUrl = window.location.host
    ? `${wsProtocol}//${window.location.host}/ws`
    : 'ws://127.0.0.1:4310/ws';

  const httpBase = trimTrailingSlash(injected?.httpBase || queryHttpBase || defaultHttpBase);
  const wsUrl = injected?.wsUrl || queryWsUrl || defaultWsUrl;

  return { wsUrl, httpBase };
}

/**
 * Resolve a URL segura de uma mídia (vídeo ou imagem) tanto dentro do Electron (pj-media://)
 * quanto em fontes externas como OBS Browser Source (/api/media/:id).
 */
export function resolveMediaUrl(
  media: MediaItem | null | undefined,
  httpBase?: string
): string | null {
  if (!media || media.kind === 'generator') {
    return null;
  }

  const encodedId = encodeURIComponent(media.id);

  if (typeof window !== 'undefined' && window.pjApi) {
    return `pj-media://media/${encodedId}`;
  }

  const resolvedBase = httpBase
    ? trimTrailingSlash(httpBase)
    : getOverlayConnectionConfig().httpBase;

  if (resolvedBase) {
    return `${resolvedBase}/api/media/${encodedId}`;
  }

  return media.media_url ?? null;
}

// Cache leve em memória para miniaturas de vídeo (JPEG 240x135 ~10-15KB cada),
// geradas por fila sequencial (1 decoder por vez) para evitar pico de RAM em PCs fracos.
const VIDEO_THUMB_WIDTH = 240;
const VIDEO_THUMB_HEIGHT = 135;
const VIDEO_THUMB_MAX_ENTRIES = 120;
const videoThumbnailCache = new Map<string, string>();
const failedThumbnailUrls = new Set<string>();
const thumbnailListeners = new Map<string, Set<(dataUrl: string | null) => void>>();
const thumbnailQueue: string[] = [];
let thumbnailQueueRunning = false;

export function getCachedVideoThumbnail(mediaUrl: string | null): string | null {
  if (!mediaUrl) return null;
  return videoThumbnailCache.get(mediaUrl) ?? null;
}

export function invalidateVideoThumbnail(mediaUrl: string | null): void {
  if (!mediaUrl) return;
  videoThumbnailCache.delete(mediaUrl);
  failedThumbnailUrls.delete(mediaUrl);
}

function captureSingleVideoPoster(mediaUrl: string): Promise<string | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);

  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    if (mediaUrl.startsWith('http://') || mediaUrl.startsWith('https://')) {
      video.crossOrigin = 'anonymous';
    }

    let settled = false;
    const cleanup = () => {
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // ignore
      }
    };

    const finish = (result: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      cleanup();
      resolve(result);
    };

    const drawFrame = () => {
      try {
        const vw = video.videoWidth || VIDEO_THUMB_WIDTH;
        const vh = video.videoHeight || VIDEO_THUMB_HEIGHT;
        if (vw <= 0 || vh <= 0) {
          finish(null);
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = VIDEO_THUMB_WIDTH;
        canvas.height = VIDEO_THUMB_HEIGHT;
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) {
          finish(null);
          return;
        }
        const targetRatio = VIDEO_THUMB_WIDTH / VIDEO_THUMB_HEIGHT;
        const srcRatio = vw / vh;
        let sx = 0;
        let sy = 0;
        let sw = vw;
        let sh = vh;
        if (srcRatio > targetRatio) {
          sw = vh * targetRatio;
          sx = (vw - sw) / 2;
        } else {
          sh = vw / targetRatio;
          sy = (vh - sh) / 2;
        }
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, VIDEO_THUMB_WIDTH, VIDEO_THUMB_HEIGHT);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        finish(dataUrl);
      } catch {
        finish(null);
      }
    };

    const timeoutId = window.setTimeout(() => finish(null), 4500);

    video.onloadedmetadata = () => {
      const dur = video.duration;
      const seekTarget = Number.isFinite(dur) && dur > 0.4 ? Math.min(1.0, dur * 0.12) : 0;
      if (seekTarget > 0.05) {
        try {
          video.currentTime = seekTarget;
          return;
        } catch {
          // fallback para loadeddata
        }
      }
      if (video.readyState >= 2) {
        drawFrame();
      }
    };

    video.onseeked = () => {
      drawFrame();
    };

    video.onloadeddata = () => {
      if (video.currentTime <= 0.05) {
        drawFrame();
      }
    };

    video.onerror = () => finish(null);
    video.src = mediaUrl;
    try {
      video.load();
    } catch {
      finish(null);
    }
  });
}

async function drainThumbnailQueue(): Promise<void> {
  if (thumbnailQueueRunning) return;
  thumbnailQueueRunning = true;
  try {
    while (thumbnailQueue.length > 0) {
      const url = thumbnailQueue.shift();
      if (!url) continue;

      let result = videoThumbnailCache.get(url) ?? null;
      if (!result && !failedThumbnailUrls.has(url)) {
        result = await captureSingleVideoPoster(url);
        if (result) {
          if (videoThumbnailCache.size >= VIDEO_THUMB_MAX_ENTRIES) {
            const oldest = videoThumbnailCache.keys().next().value;
            if (oldest !== undefined) {
              videoThumbnailCache.delete(oldest);
            }
          }
          videoThumbnailCache.set(url, result);
        } else {
          failedThumbnailUrls.add(url);
        }
      }

      const listeners = thumbnailListeners.get(url);
      if (listeners) {
        thumbnailListeners.delete(url);
        listeners.forEach((cb) => cb(result));
      }
    }
  } finally {
    thumbnailQueueRunning = false;
  }
}

export function requestVideoThumbnail(
  mediaUrl: string,
  onDone: (dataUrl: string | null) => void
): () => void {
  const cached = videoThumbnailCache.get(mediaUrl);
  if (cached) {
    onDone(cached);
    return () => {};
  }
  if (failedThumbnailUrls.has(mediaUrl)) {
    onDone(null);
    return () => {};
  }

  let set = thumbnailListeners.get(mediaUrl);
  if (!set) {
    set = new Set();
    thumbnailListeners.set(mediaUrl, set);
    if (!thumbnailQueue.includes(mediaUrl)) {
      thumbnailQueue.push(mediaUrl);
    }
  }
  set.add(onDone);
  void drainThumbnailQueue();

  return () => {
    const current = thumbnailListeners.get(mediaUrl);
    if (!current) return;
    current.delete(onDone);
    if (current.size === 0) {
      thumbnailListeners.delete(mediaUrl);
      const idx = thumbnailQueue.indexOf(mediaUrl);
      if (idx !== -1) thumbnailQueue.splice(idx, 1);
    }
  };
}

/**
 * Hook leve que obtém uma miniatura JPEG estática do vídeo usando fila sequencial (1 por vez),
 * sem montar múltiplos <video> simultâneos no DOM.
 */
export function useVideoThumbnail(mediaUrl: string | null, enabled = true): string | null {
  const [poster, setPoster] = useState<string | null>(() =>
    mediaUrl ? getCachedVideoThumbnail(mediaUrl) : null
  );

  useEffect(() => {
    if (!mediaUrl || !enabled) {
      setPoster(mediaUrl ? getCachedVideoThumbnail(mediaUrl) : null);
      return;
    }
    const cached = getCachedVideoThumbnail(mediaUrl);
    if (cached) {
      setPoster(cached);
      return;
    }
    setPoster(null);
    return requestVideoThumbnail(mediaUrl, (dataUrl) => {
      setPoster(dataUrl);
    });
  }, [mediaUrl, enabled]);

  return poster;
}

/**
 * Sincroniza o LiveState em tempo real via IPC (Electron) ou HTTP + WebSocket (OBS Browser Source).
 */
export function useLiveStateSync(): UseLiveStateSyncResult {
  const isElectron = typeof window !== 'undefined' && Boolean(window.pjApi);
  const overlayConfig = useMemo(() => getOverlayConnectionConfig(), []);

  const [liveState, setLiveState] = useState<LiveState>(() => createInitialLiveState());
  const [connected, setConnected] = useState<boolean>(isElectron);

  useEffect(() => {
    let disposed = false;

    if (isElectron && window.pjApi) {
      setConnected(true);

      window.pjApi.live
        .getState()
        .then((initial) => {
          if (!disposed && initial) {
            setLiveState(initial);
          }
        })
        .catch((err) => {
          console.error('[useLiveStateSync] Erro ao obter estado inicial via IPC:', err);
        });

      const unsubscribe = window.pjApi.events.onLiveState((nextState) => {
        if (!disposed && nextState) {
          setLiveState(nextState);
        }
      });

      return () => {
        disposed = true;
        unsubscribe();
      };
    }

    // Modo externo (OBS Browser Source ou navegador): hidratação HTTP + WebSocket com reconexão exponencial
    const abortController = new AbortController();
    const { httpBase, wsUrl } = overlayConfig;

    fetch(`${httpBase}/api/state`, {
      cache: 'no-store',
      signal: abortController.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: LiveState | null) => {
        if (!disposed && data && typeof data === 'object' && 'outputs' in data) {
          setLiveState(data);
        }
      })
      .catch(() => {
        // Silencioso enquanto aguarda servidor/WS ficar disponível
      });

    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const scheduleReconnect = () => {
      if (disposed) return;
      const delay = Math.min(8000, 500 * Math.pow(2, attempt));
      attempt = Math.min(attempt + 1, 5);
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connectSocket();
      }, delay);
    };

    const connectSocket = () => {
      if (disposed) return;
      try {
        socket = new WebSocket(wsUrl);
      } catch {
        setConnected(false);
        scheduleReconnect();
        return;
      }

      socket.onopen = () => {
        if (disposed) return;
        attempt = 0;
        setConnected(true);
      };

      socket.onmessage = (event) => {
        if (disposed) return;
        try {
          const parsed = JSON.parse(String(event.data)) as {
            type?: string;
            payload?: LiveState;
          };
          if (parsed?.type === 'live-state' && parsed.payload) {
            setLiveState(parsed.payload);
          }
        } catch {
          // Ignora pacotes inválidos
        }
      };

      socket.onerror = () => {
        // onclose tratará o agendamento de reconexão
      };

      socket.onclose = () => {
        if (disposed) return;
        setConnected(false);
        socket = null;
        scheduleReconnect();
      };
    };

    connectSocket();

    return () => {
      disposed = true;
      abortController.abort();
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (socket) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        try {
          socket.close();
        } catch {
          // ignore
        }
      }
    };
  }, [isElectron, overlayConfig]);

  return {
    liveState,
    connected,
    httpBase: isElectron ? '' : overlayConfig.httpBase,
    isElectron,
  };
}
