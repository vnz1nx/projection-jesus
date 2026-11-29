import { app, dialog, protocol } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import type { DatabaseService } from './db';
import type { MediaAppearanceConfig, MediaImportKind, MediaItem } from '../src/shared/types';

const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.mkv']);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif']);
const MEDIA_STAT_CACHE_TTL_MS = 60_000;
const DEFAULT_VIDEO_CHUNK_BYTES = 2 * 1024 * 1024;

/** Detecta automaticamente se um arquivo selecionado é vídeo ou imagem pela extensão. */
export function detectMediaKindByExtension(filePath: string): 'video' | 'image' | null {
  const ext = path.extname(filePath).toLowerCase();
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (IMAGE_EXTS.has(ext)) return 'image';
  return null;
}

/** Constrói filtros do seletor de arquivos unificado (imagens e/ou vídeos). */
export function buildMediaImportFilters(kind: MediaImportKind = 'any'): Electron.FileFilter[] {
  const isAny = kind === 'any' || kind === 'all';
  const filters: Electron.FileFilter[] = [];
  if (isAny) {
    filters.push({
      name: 'Fundos (Imagens e Vídeos)',
      extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm', 'mov', 'm4v'],
    });
  }
  if (isAny || kind === 'video') {
    filters.push({ name: 'Vídeos', extensions: ['mp4', 'webm', 'mov', 'm4v', 'mkv'] });
  }
  if (isAny || kind === 'image') {
    filters.push({ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] });
  }
  return filters;
}

export interface ParsedByteRange {
  start: number;
  end: number;
}

export interface CachedMediaFileMeta {
  filePath: string;
  mimeType: string;
  size: number;
  checkedAt: number;
}

/**
 * Parser RFC 7233 para cabeçalho HTTP Range (`bytes=start-end`, `bytes=start-`, `bytes=-suffix`).
 */
export function parseByteRange(
  rangeHeader: string,
  fileSize: number,
  defaultChunkSize?: number
): ParsedByteRange | 'invalid' | null {
  if (fileSize <= 0) return 'invalid';
  const match = rangeHeader.match(/bytes=(\d*)-(\d*)/i);
  if (!match) return null;

  const rawStart = match[1];
  const rawEnd = match[2];
  if (!rawStart && !rawEnd) return 'invalid';

  if (!rawStart && rawEnd) {
    // Suffix byte-range: últimos N bytes do arquivo
    const suffixLength = parseInt(rawEnd, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return 'invalid';
    return {
      start: Math.max(0, fileSize - suffixLength),
      end: fileSize - 1,
    };
  }

  const start = parseInt(rawStart, 10);
  if (!Number.isFinite(start) || start < 0 || start >= fileSize) {
    return 'invalid';
  }

  let end: number;
  if (rawEnd) {
    const parsedEnd = parseInt(rawEnd, 10);
    if (!Number.isFinite(parsedEnd) || parsedEnd < start) {
      return 'invalid';
    }
    end = Math.min(parsedEnd, fileSize - 1);
  } else {
    end =
      defaultChunkSize && defaultChunkSize > 0
        ? Math.min(start + defaultChunkSize - 1, fileSize - 1)
        : fileSize - 1;
  }

  return { start, end };
}

export function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.mp4':
    case '.m4v':
      return 'video/mp4';
    case '.webm':
      return 'video/webm';
    case '.mov':
      return 'video/quicktime';
    case '.mkv':
      return 'video/x-matroska';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.bmp':
      return 'image/bmp';
    case '.avif':
      return 'image/avif';
    default:
      return 'application/octet-stream';
  }
}

export class MediaService {
  private mediaDir = '';
  private fileMetaCache = new Map<string, CachedMediaFileMeta>();

  constructor(private readonly db: DatabaseService) {}

  public init(): void {
    this.mediaDir = path.join(app.getPath('userData'), 'media');
    fs.mkdirSync(this.mediaDir, { recursive: true });
  }

  public getMediaDirectory(): string {
    return this.mediaDir;
  }

  public invalidateCache(mediaId?: string): void {
    if (mediaId) {
      this.fileMetaCache.delete(mediaId);
    } else {
      this.fileMetaCache.clear();
    }
  }

  /**
   * Resolve metadados de arquivo de mídia com cache em memória + `fs.promises.stat` assíncrono,
   * evitando consultas repetidas no banco e `existsSync`/`statSync` na main thread a cada chunk.
   */
  public async resolveMediaFile(mediaId: string): Promise<CachedMediaFileMeta | null> {
    const now = Date.now();
    const cached = this.fileMetaCache.get(mediaId);
    if (cached && now - cached.checkedAt < MEDIA_STAT_CACHE_TTL_MS) {
      return cached;
    }

    const item = this.db.getMedia(mediaId);
    if (!item || !item.file_path) {
      this.fileMetaCache.delete(mediaId);
      return null;
    }

    try {
      const stat = await fs.promises.stat(item.file_path);
      if (!stat.isFile()) {
        this.fileMetaCache.delete(mediaId);
        return null;
      }
      const meta: CachedMediaFileMeta = {
        filePath: item.file_path,
        mimeType: item.mime_type || getMimeType(item.file_path),
        size: stat.size,
        checkedAt: now,
      };
      this.fileMetaCache.set(mediaId, meta);
      return meta;
    } catch {
      this.fileMetaCache.delete(mediaId);
      return null;
    }
  }

  private createManagedStream(
    mediaId: string,
    filePath: string,
    signal: AbortSignal | undefined,
    range?: ParsedByteRange
  ): ReadableStream {
    const nodeStream = range
      ? fs.createReadStream(filePath, { start: range.start, end: range.end })
      : fs.createReadStream(filePath);

    const onAbort = () => {
      nodeStream.destroy();
    };

    if (signal) {
      if (signal.aborted) {
        nodeStream.destroy();
      } else {
        signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    const cleanup = () => {
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
    };

    nodeStream.once('close', cleanup);
    nodeStream.once('end', cleanup);
    nodeStream.once('error', (err: NodeJS.ErrnoException) => {
      cleanup();
      if (err?.code === 'ENOENT') {
        this.fileMetaCache.delete(mediaId);
      }
    });

    return Readable.toWeb(nodeStream) as ReadableStream;
  }

  /**
   * Registra protocolo seguro pj-media:// com suporte completo a HTTP Range requests
   * para streaming suave e seek instantâneo em vídeos MP4/WebM no Electron.
   */
  public registerProtocol(): void {
    protocol.handle('pj-media', async (request) => {
      try {
        const parsedUrl = new URL(request.url);
        // Formato esperado: pj-media://media/<id>
        const segments = parsedUrl.pathname.split('/').filter(Boolean);
        const mediaId = decodeURIComponent(segments[segments.length - 1] || '');
        if (!mediaId) {
          return new Response('Media ID ausente', { status: 400 });
        }

        const meta = await this.resolveMediaFile(mediaId);
        if (!meta) {
          return new Response('Mídia não encontrada', { status: 404 });
        }

        const { filePath, size: fileSize, mimeType: contentType } = meta;
        const rangeHeader = request.headers.get('range');

        if (rangeHeader) {
          const parsedRange = parseByteRange(rangeHeader, fileSize, DEFAULT_VIDEO_CHUNK_BYTES);
          if (parsedRange === 'invalid') {
            return new Response(null, {
              status: 416,
              headers: { 'Content-Range': `bytes */${fileSize}` },
            });
          }
          if (parsedRange) {
            const chunkSize = parsedRange.end - parsedRange.start + 1;
            const webStream = this.createManagedStream(
              mediaId,
              filePath,
              request.signal,
              parsedRange
            );

            return new Response(webStream, {
              status: 206,
              headers: {
                'Content-Type': contentType,
                'Content-Range': `bytes ${parsedRange.start}-${parsedRange.end}/${fileSize}`,
                'Accept-Ranges': 'bytes',
                'Content-Length': String(chunkSize),
                'Cache-Control': 'public, max-age=3600',
              },
            });
          }
        }

        const webStream = this.createManagedStream(mediaId, filePath, request.signal);

        return new Response(webStream, {
          status: 200,
          headers: {
            'Content-Type': contentType,
            'Content-Length': String(fileSize),
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'public, max-age=3600',
          },
        });
      } catch (err) {
        console.error('[MediaService] Erro ao servir pj-media:', err);
        return new Response('Erro interno ao ler mídia', { status: 500 });
      }
    });
  }

  public async importWithDialog(kind: MediaImportKind = 'any'): Promise<MediaItem[]> {
    const filters = buildMediaImportFilters(kind);
    const title =
      kind === 'video'
        ? 'Importar vídeos de fundo'
        : kind === 'image'
          ? 'Importar imagens de fundo'
          : 'Importar fundo (imagem ou vídeo)';

    const result = await dialog.showOpenDialog({
      title,
      properties: ['openFile', 'multiSelections'],
      filters,
    });

    if (result.canceled || result.filePaths.length === 0) {
      return [];
    }

    const imported: MediaItem[] = [];
    for (const sourcePath of result.filePaths) {
      const ext = path.extname(sourcePath).toLowerCase();
      const mediaKind = detectMediaKindByExtension(sourcePath);

      if (!mediaKind) continue;

      const id = crypto.randomUUID();
      const baseName = path.basename(sourcePath, ext);
      const safeFileName = `${id}${ext}`;
      const destPath = path.join(this.mediaDir, safeFileName);

      // Copia de forma assíncrona para userData/media sem travar a main thread
      await fs.promises.copyFile(sourcePath, destPath);

      const saved = this.db.addMedia({
        id,
        kind: mediaKind,
        name: baseName,
        file_path: destPath,
        mime_type: getMimeType(destPath),
      });
      imported.push(saved);
    }

    return imported;
  }

  public updateAppearance(
    id: string,
    appearance: MediaAppearanceConfig | null
  ): MediaItem | null {
    return this.db.updateMediaAppearance(id, appearance);
  }

  public deleteMedia(id: string): boolean {
    const removed = this.db.deleteMedia(id);
    if (!removed) return false;
    this.fileMetaCache.delete(id);

    // Remove cópia interna de forma assíncrona se estiver dentro da pasta gerenciada userData/media
    if (removed.file_path && removed.file_path.startsWith(this.mediaDir)) {
      void fs.promises.unlink(removed.file_path).catch((err: NodeJS.ErrnoException) => {
        if (err?.code !== 'ENOENT') {
          console.warn('[MediaService] Não foi possível apagar arquivo de mídia:', err);
        }
      });
    }
    return true;
  }
}
