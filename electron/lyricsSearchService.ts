import { DatabaseService, normalizeForSearch } from './db';
import type { OnlineLyricResult, Song, SongSlide } from '../src/shared/types';

interface LrcLibRawItem {
  id: number;
  name?: string;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
}

interface LyricsOvhSuggestResponse {
  data?: Array<{
    id?: number;
    title?: string;
    title_short?: string;
    duration?: number;
    artist?: { name?: string };
    album?: { title?: string };
  }>;
}

const USER_AGENT = 'ProjectionJesus/1.0 (https://github.com/projection-jesus)';

export function formatLyricsIntoSlides(rawLyrics: string): SongSlide[] {
  const normalized = rawLyrics.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return [{ label: 'Slide 1', text: '' }];
  }

  // Divide por parágrafos (linha em branco) quando disponível
  let blocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  // Se vier tudo em um único bloco contínuo, agrupa de 4 em 4 linhas
  if (blocks.length === 1) {
    const lines = blocks[0]
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length > 5) {
      blocks = [];
      for (let i = 0; i < lines.length; i += 4) {
        blocks.push(lines.slice(i, i + 4).join('\n'));
      }
    }
  }

  // Quebra blocos muito longos (> 6 linhas) para legibilidade confortável no telão
  const refinedBlocks: string[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length > 6) {
      for (let i = 0; i < lines.length; i += 4) {
        refinedBlocks.push(lines.slice(i, i + 4).join('\n'));
      }
    } else if (lines.length > 0) {
      refinedBlocks.push(lines.join('\n'));
    }
  }

  // Detecta estrofes repetidas para sugerir rótulo "Refrão"
  const frequency = new Map<string, number>();
  for (const block of refinedBlocks) {
    const key = normalizeForSearch(block);
    frequency.set(key, (frequency.get(key) ?? 0) + 1);
  }

  let verseCounter = 0;
  return refinedBlocks.map((block) => {
    const lines = block.split('\n');
    const firstLine = lines[0] ?? '';

    // Verifica rótulo explícito entre colchetes, ex: [Refrão] ou [Chorus]
    const bracketMatch = firstLine.match(/^\[([^\]]+)\]\s*$/);
    if (bracketMatch && lines.length > 1) {
      return {
        label: bracketMatch[1].trim(),
        text: lines.slice(1).join('\n').trim(),
      };
    }

    const key = normalizeForSearch(block);
    if ((frequency.get(key) ?? 0) >= 2) {
      return {
        label: 'Refrão',
        text: block,
      };
    }

    verseCounter++;
    return {
      label: `Estrofe ${verseCounter}`,
      text: block,
    };
  });
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs: number): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export class LyricsSearchService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Busca online de letras no Main Process (sem CORS):
   * 1. Primária: LRCLIB (/api/search?q=...), descartando lyricsfile/syncedLyrics gigantes
   * 2. Fallback: lyrics.ovh (/suggest + /v1/<artist>/<title>) se LRCLIB vier vazio ou fora do ar
   */
  public async searchOnline(query: string): Promise<OnlineLyricResult[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const lrcResults = await this.searchLrcLib(trimmed);
    if (lrcResults.length > 0) {
      return lrcResults;
    }

    return this.searchLyricsOvhFallback(trimmed);
  }

  private async searchLrcLib(query: string): Promise<OnlineLyricResult[]> {
    const url = `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`;
    const items = await fetchJsonWithTimeout<LrcLibRawItem[]>(url, 8000);
    if (!Array.isArray(items) || items.length === 0) return [];

    // Deduplica por (trackName, artistName), priorizando letras já divididas em estrofes (\n\n)
    const dedup = new Map<string, OnlineLyricResult>();

    for (const item of items) {
      if (item.instrumental) continue;
      const lyrics = typeof item.plainLyrics === 'string' ? item.plainLyrics.trim() : '';
      if (!lyrics) continue;

      const title = (item.trackName || item.name || '').trim();
      const artist = (item.artistName || 'Artista Desconhecido').trim();
      const album = (item.albumName || '').trim();
      if (!title) continue;

      const dedupKey = `${normalizeForSearch(title)}::${normalizeForSearch(artist)}`;
      const candidate: OnlineLyricResult = {
        id: `lrclib-${item.id}`,
        title,
        artist,
        album,
        lyrics,
        source: 'LRCLIB',
        durationSec: typeof item.duration === 'number' ? Math.round(item.duration) : undefined,
      };

      const existing = dedup.get(dedupKey);
      if (!existing) {
        dedup.set(dedupKey, candidate);
      } else {
        // Prefere resultado que contém quebras de estrofe (\n\n) e letra mais completa
        const existingHasStanzas = existing.lyrics.includes('\n\n');
        const candidateHasStanzas = candidate.lyrics.includes('\n\n');
        if ((!existingHasStanzas && candidateHasStanzas) ||
            (existingHasStanzas === candidateHasStanzas && candidate.lyrics.length > existing.lyrics.length)) {
          dedup.set(dedupKey, candidate);
        }
      }
    }

    return Array.from(dedup.values()).slice(0, 15);
  }

  private async searchLyricsOvhFallback(query: string): Promise<OnlineLyricResult[]> {
    const suggestUrl = `https://api.lyrics.ovh/suggest/${encodeURIComponent(query)}`;
    const suggest = await fetchJsonWithTimeout<LyricsOvhSuggestResponse>(suggestUrl, 5000);
    const candidates = suggest?.data?.slice(0, 3) ?? [];
    if (candidates.length === 0) return [];

    const fetched = await Promise.all(
      candidates.map(async (item, idx): Promise<OnlineLyricResult | null> => {
        const artist = item.artist?.name?.trim();
        const title = (item.title_short || item.title || '').trim();
        if (!artist || !title) return null;

        const lyricUrl = `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`;
        const data = await fetchJsonWithTimeout<{ lyrics?: string }>(lyricUrl, 5000);
        const lyrics = data?.lyrics?.trim();
        if (!lyrics) return null;

        return {
          id: `lyricsovh-${item.id ?? idx}`,
          title,
          artist,
          album: item.album?.title?.trim() ?? '',
          lyrics,
          source: 'Lyrics.ovh',
          durationSec: item.duration,
        };
      })
    );

    return fetched.filter((x): x is OnlineLyricResult => x !== null);
  }

  public importOnlineResult(result: OnlineLyricResult): Song {
    const slides = formatLyricsIntoSlides(result.lyrics);
    return this.db.saveSong({
      title: result.title,
      artist: result.artist,
      key_signature: '',
      tags: ['online', result.source.toLowerCase()],
      slides,
      background_media_id: 'gen-aurora',
      source: 'online',
    });
  }
}
