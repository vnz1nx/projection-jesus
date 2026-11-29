import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import type { DatabaseService } from './db';
import { getMimeType, parseByteRange, type CachedMediaFileMeta } from './mediaService';
import type { LiveState, MediaItem } from '../src/shared/types';

export interface OverlayServerOptions {
  port: number;
  distDir: string;
  devServerUrl?: string;
  db: DatabaseService;
  getLiveState: () => LiveState;
  onClientsChanged?: () => void;
}

const STATIC_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.json': 'application/json; charset=utf-8',
};

const OVERLAY_MEDIA_CACHE_TTL_MS = 60_000;

export class OverlayServer {
  private server: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private clients = new Set<WebSocket>();
  private mediaFileCache = new Map<string, CachedMediaFileMeta>();
  private port: number;
  private running = false;

  constructor(private readonly options: OverlayServerOptions) {
    this.port = options.port;
  }

  public invalidateMediaCache(mediaId?: string): void {
    if (mediaId) {
      this.mediaFileCache.delete(mediaId);
    } else {
      this.mediaFileCache.clear();
    }
  }

  public getStatus(): {
    running: boolean;
    port: number;
    url: string;
    wsUrl: string;
    clients: number;
  } {
    return {
      running: this.running,
      port: this.port,
      url: `http://127.0.0.1:${this.port}/overlay`,
      wsUrl: `ws://127.0.0.1:${this.port}/ws`,
      clients: this.clients.size,
    };
  }

  private adaptMediaForHttp(media: MediaItem | null): MediaItem | null {
    if (!media) return null;
    if (media.kind === 'generator') return media;
    return {
      ...media,
      media_url: `http://127.0.0.1:${this.port}/api/media/${encodeURIComponent(media.id)}`,
    };
  }

  private adaptLiveStateForOverlay(state: LiveState): LiveState {
    return {
      ...state,
      backgroundMedia: this.adaptMediaForHttp(state.backgroundMedia),
      previewBackgroundMedia: this.adaptMediaForHttp(state.previewBackgroundMedia),
    };
  }

  public async start(port?: number): Promise<void> {
    const prevPort = this.port;
    const targetPort = port ?? this.port;
    if (this.server) {
      await this.stop();
    }

    const server = http.createServer((req, res) => {
      this.handleHttpRequest(req, res);
    });

    this.port = targetPort;

    await new Promise<void>((resolve, reject) => {
      const onListenError = (err: Error) => {
        this.running = false;
        this.port = prevPort;
        try {
          server.close();
        } catch {
          // ignore
        }
        reject(err);
      };

      server.once('error', onListenError);
      server.listen(targetPort, '127.0.0.1', () => {
        server.removeListener('error', onListenError);
        server.on('error', (err) => {
          console.error('[OverlayServer] Erro no servidor HTTP:', err);
        });

        // Cria o WebSocketServer somente após o bind HTTP ter sucesso para evitar erro não tratado em EADDRINUSE
        const wss = new WebSocketServer({ server, path: '/ws' });
        wss.on('error', (err) => {
          console.error('[OverlayServer] Erro no WebSocketServer:', err);
        });

        wss.on('connection', (ws) => {
          this.clients.add(ws);
          this.options.onClientsChanged?.();

          // Envia estado atual assim que o OBS Browser Source conecta
          try {
            const payload = this.adaptLiveStateForOverlay(this.options.getLiveState());
            ws.send(JSON.stringify({ type: 'live-state', payload }));
          } catch (err) {
            console.error('[OverlayServer] Erro ao enviar estado inicial:', err);
          }

          ws.on('close', () => {
            this.clients.delete(ws);
            this.options.onClientsChanged?.();
          });

          ws.on('error', () => {
            this.clients.delete(ws);
            this.options.onClientsChanged?.();
          });
        });

        this.server = server;
        this.wss = wss;
        this.running = true;
        resolve();
      });
    });
  }

  public async stop(): Promise<void> {
    this.running = false;
    for (const client of this.clients) {
      try {
        client.close(1001, 'Overlay desativado');
        client.terminate();
      } catch {
        // ignore
      }
    }
    this.clients.clear();

    if (this.wss) {
      const wssToClose = this.wss;
      this.wss = null;
      try {
        wssToClose.close();
      } catch {
        // ignore
      }
    }

    if (this.server) {
      const serverToClose = this.server;
      this.server = null;
      await new Promise<void>((resolve) => {
        serverToClose.close(() => resolve());
        // Garante parada imediata mesmo com conexões HTTP keep-alive abertas
        serverToClose.closeIdleConnections?.();
        serverToClose.closeAllConnections?.();
      });
    }
  }

  public broadcastLiveState(state: LiveState): void {
    if (this.clients.size === 0) return;
    const message = JSON.stringify({
      type: 'live-state',
      payload: this.adaptLiveStateForOverlay(state),
    });

    for (const client of this.clients) {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.send(message);
        } catch {
          // ignore broken socket
        }
      }
    }
  }

  private handleHttpRequest(req: IncomingMessage, res: ServerResponse): void {
    const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${this.port}`);
    const pathname = reqUrl.pathname;

    // Cabeçalhos CORS permissivos para permitir acesso pelo OBS / navegadores locais
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    // 1. Estado atual em JSON
    if (pathname === '/api/state') {
      const state = this.adaptLiveStateForOverlay(this.options.getLiveState());
      const body = JSON.stringify(state);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(body);
      return;
    }

    // 2. Streaming de vídeos/imagens locais com HTTP Range para o OBS
    if (pathname.startsWith('/api/media/')) {
      const mediaId = decodeURIComponent(pathname.slice('/api/media/'.length));
      void this.serveMediaFile(mediaId, req, res);
      return;
    }

    // 3. Rota principal do Overlay OBS (/ ou /overlay)
    if (pathname === '/' || pathname === '/overlay') {
      if (this.options.devServerUrl) {
        const wsUrl = encodeURIComponent(`ws://127.0.0.1:${this.port}/ws`);
        const httpBase = encodeURIComponent(`http://127.0.0.1:${this.port}`);
        res.writeHead(302, {
          Location: `${this.options.devServerUrl}/?view=overlay&wsUrl=${wsUrl}&httpBase=${httpBase}`,
        });
        res.end();
        return;
      }

      const indexPath = path.join(this.options.distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        let html = fs.readFileSync(indexPath, 'utf8');
        const injected = `<script>window.__PJ_OVERLAY_CONFIG__=${JSON.stringify({
          view: 'overlay',
          wsUrl: `ws://127.0.0.1:${this.port}/ws`,
          httpBase: `http://127.0.0.1:${this.port}`,
        })};</script>`;
        html = html.replace('</head>', `${injected}</head>`);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(html);
        return;
      }

      // Fallback mínimo caso o dist ainda não exista
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><html><body style="background:transparent;color:#fff;font-family:sans-serif">Overlay aguardando build do renderer.</body></html>'
      );
      return;
    }

    // 4. Assets estáticos do bundle Vite em produção (dist/*)
    const safeRel = path.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, '');
    const assetPath = path.join(this.options.distDir, safeRel);
    if (
      assetPath.startsWith(this.options.distDir) &&
      fs.existsSync(assetPath) &&
      fs.statSync(assetPath).isFile()
    ) {
      const ext = path.extname(assetPath).toLowerCase();
      const mime = STATIC_MIME[ext] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime });
      fs.createReadStream(assetPath).pipe(res);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Não encontrado');
  }

  private async resolveOverlayMediaMeta(mediaId: string): Promise<CachedMediaFileMeta | null> {
    const now = Date.now();
    const cached = this.mediaFileCache.get(mediaId);
    if (cached && now - cached.checkedAt < OVERLAY_MEDIA_CACHE_TTL_MS) {
      return cached;
    }

    const item = this.options.db.getMedia(mediaId);
    if (!item || !item.file_path) {
      this.mediaFileCache.delete(mediaId);
      return null;
    }

    try {
      const stat = await fs.promises.stat(item.file_path);
      if (!stat.isFile()) {
        this.mediaFileCache.delete(mediaId);
        return null;
      }
      const meta: CachedMediaFileMeta = {
        filePath: item.file_path,
        mimeType: item.mime_type || getMimeType(item.file_path),
        size: stat.size,
        checkedAt: now,
      };
      this.mediaFileCache.set(mediaId, meta);
      return meta;
    } catch {
      this.mediaFileCache.delete(mediaId);
      return null;
    }
  }

  private async serveMediaFile(
    mediaId: string,
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<void> {
    try {
      const meta = await this.resolveOverlayMediaMeta(mediaId);
      if (!meta) {
        if (!res.headersSent) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Mídia não encontrada');
        }
        return;
      }

      const { filePath, size: fileSize, mimeType: contentType } = meta;
      const range = req.headers.range;

      const pipeFileStream = (stream: fs.ReadStream) => {
        res.once('close', () => {
          stream.destroy();
        });
        stream.once('error', (err: NodeJS.ErrnoException) => {
          if (err?.code === 'ENOENT') {
            this.mediaFileCache.delete(mediaId);
          }
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Erro ao ler mídia');
          } else {
            res.destroy();
          }
        });
        stream.pipe(res);
      };

      if (range) {
        const parsedRange = parseByteRange(range, fileSize);
        if (parsedRange === 'invalid') {
          res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
          res.end();
          return;
        }
        if (parsedRange) {
          res.writeHead(206, {
            'Content-Type': contentType,
            'Content-Range': `bytes ${parsedRange.start}-${parsedRange.end}/${fileSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': parsedRange.end - parsedRange.start + 1,
            'Cache-Control': 'public, max-age=3600',
          });
          pipeFileStream(
            fs.createReadStream(filePath, { start: parsedRange.start, end: parsedRange.end })
          );
          return;
        }
      }

      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': fileSize,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=3600',
      });
      pipeFileStream(fs.createReadStream(filePath));
    } catch (err) {
      console.error('[OverlayServer] Erro ao servir mídia:', err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Erro interno ao servir mídia');
      }
    }
  }
}
