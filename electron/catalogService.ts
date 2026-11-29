import { dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {
  DatabaseService,
  stripBom,
  type RawBibleBookJson,
} from './db';
import type {
  CatalogDownloadProgress,
  OnboardingCatalogItem,
  SongInput,
  SongSlide,
} from '../src/shared/types';

interface CatalogDefinition {
  id: string;
  category: 'bible' | 'hymnal';
  code: string;
  name: string;
  description: string;
  language: string;
  sizeLabel: string;
  sourceUrl: string;
  fallbackUrls?: string[];
  bundled?: boolean;
}

const CATALOG_ITEMS: CatalogDefinition[] = [
  // Bíblias PT-BR e EN (URLs verificadas com HTTP 200)
  {
    id: 'bible:pt_acf',
    category: 'bible',
    code: 'pt_acf',
    name: 'Almeida Corrigida Fiel (ACF)',
    description: 'Tradução clássica e fiel em português — já embutida no Projection Jesus.',
    language: 'pt-BR',
    sizeLabel: '3,9 MB',
    sourceUrl: 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/pt_acf.json',
    bundled: true,
  },
  {
    id: 'bible:pt_nvi',
    category: 'bible',
    code: 'pt_nvi',
    name: 'Nova Versão Internacional (NVI)',
    description: 'Linguagem contemporânea e fluida, muito utilizada em cultos e estudos.',
    language: 'pt-BR',
    sizeLabel: '3,9 MB',
    sourceUrl: 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/pt_nvi.json',
  },
  {
    id: 'bible:pt_ara',
    category: 'bible',
    code: 'pt_ara',
    name: 'Almeida Revista e Atualizada (ARA)',
    description: 'Tradução tradicional atualizada amplamente usada nas igrejas brasileiras.',
    language: 'pt-BR',
    sizeLabel: '3,8 MB',
    sourceUrl: 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/pt_ara.json',
  },
  {
    id: 'bible:pt_arc',
    category: 'bible',
    code: 'pt_arc',
    name: 'Almeida Revista e Corrigida (ARC)',
    description: 'Texto clássico de João Ferreira de Almeida em linguagem reverente.',
    language: 'pt-BR',
    sizeLabel: '3,8 MB',
    sourceUrl: 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/pt_arc.json',
  },
  {
    id: 'bible:pt_ntlh',
    category: 'bible',
    code: 'pt_ntlh',
    name: 'Nova Tradução na Linguagem de Hoje (NTLH)',
    description: 'Tradução de fácil leitura, excelente para jovens e evangelismo.',
    language: 'pt-BR',
    sizeLabel: '4,1 MB',
    sourceUrl: 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/pt_ntlh.json',
  },
  {
    id: 'bible:pt_naa',
    category: 'bible',
    code: 'pt_naa',
    name: 'Nova Almeida Atualizada (NAA)',
    description: 'Revisão moderna da tradição Almeida com vocabulário atual.',
    language: 'pt-BR',
    sizeLabel: '4,0 MB',
    sourceUrl: 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/pt_naa.json',
  },
  {
    id: 'bible:pt_nvt',
    category: 'bible',
    code: 'pt_nvt',
    name: 'Nova Versão Transformadora (NVT)',
    description: 'Clareza textual e fidelidade aos originais em português atual.',
    language: 'pt-BR',
    sizeLabel: '3,9 MB',
    sourceUrl: 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/pt_nvt.json',
  },
  {
    id: 'bible:pt_aa',
    category: 'bible',
    code: 'pt_aa',
    name: 'Almeida Revisada Imprensa Bíblica (AA)',
    description: 'Edição Almeida Revisada amplamente difundida em bases abertas.',
    language: 'pt-BR',
    sizeLabel: '3,8 MB',
    sourceUrl: 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/pt_aa.json',
  },
  {
    id: 'bible:pt_tb',
    category: 'bible',
    code: 'pt_tb',
    name: 'Tradução Brasileira (TB)',
    description: 'Primeira tradução da Bíblia feita integralmente no Brasil.',
    language: 'pt-BR',
    sizeLabel: '3,8 MB',
    sourceUrl: 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/pt_tb.json',
  },
  {
    id: 'bible:pt_blivre',
    category: 'bible',
    code: 'pt_blivre',
    name: 'Bíblia Livre (Domínio Público)',
    description: 'Tradução aberta em domínio público (CC-BY), 100% livre para igrejas.',
    language: 'pt-BR',
    sizeLabel: '3,8 MB',
    sourceUrl: 'https://github.com/damarals/biblias/releases/latest/download/BLIVRE.json',
  },
  {
    id: 'bible:en_kjv',
    category: 'bible',
    code: 'en_kjv',
    name: 'King James Version (KJV)',
    description: 'Clássica tradução em inglês para cultos bilíngues e estudos.',
    language: 'en-US',
    sizeLabel: '4,1 MB',
    sourceUrl: 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/en_kjv.json',
  },

  // Hinários
  {
    id: 'hymnal:harpa_crista',
    category: 'hymnal',
    code: 'harpa_crista',
    name: 'Harpa Cristã Completa (640 Hinos)',
    description: 'Todos os 640 hinos com estrofes e coros prontos para projeção offline.',
    language: 'pt-BR',
    sizeLabel: '516 KB',
    sourceUrl:
      'https://raw.githubusercontent.com/DanielLiberato/Harpa-Crista-JSON-640-Hinos-Completa/main/harpa_crista_640_hinos.json',
    fallbackUrls: [
      'https://raw.githubusercontent.com/manda-vai/harpa-crista-digital/main/src/data/harpa_crista_640_hinos.json',
    ],
  },
];

interface RawHarpaHymn {
  hino?: string;
  coro?: string;
  verses?: Record<string, string>;
}

function cleanHarpaText(raw: string): string {
  return raw
    .replace(/\s*<br\s*\/?>\s*/gi, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parseHarpaJsonToSongs(rawJson: unknown): SongInput[] {
  if (!rawJson || typeof rawJson !== 'object') {
    throw new Error('Formato de arquivo da Harpa Cristã inválido.');
  }

  const record = rawJson as Record<string, RawHarpaHymn>;
  // Ignora metadados como chave "-1" e mantém somente chaves numéricas de hinos
  const numericKeys = Object.keys(record)
    .filter((k) => /^\d+$/.test(k))
    .sort((a, b) => Number(a) - Number(b));

  const songs: SongInput[] = [];

  for (const numKey of numericKeys) {
    const entry = record[numKey];
    if (!entry || typeof entry !== 'object') continue;

    const rawTitle = String(entry.hino || `${numKey} - Hino ${numKey}`).trim();
    const cleanTitle = rawTitle.replace(/^\d+\s*-\s*/, '').trim() || rawTitle;
    const displayTitle = `${numKey.padStart(3, '0')} - ${cleanTitle}`;
    const coro = entry.coro ? cleanHarpaText(String(entry.coro)) : '';

    const verseEntries = entry.verses && typeof entry.verses === 'object'
      ? Object.entries(entry.verses)
          .filter(([vk, vv]) => /^\d+$/.test(vk) && typeof vv === 'string' && vv.trim().length > 0)
          .sort((a, b) => Number(a[0]) - Number(b[0]))
      : [];

    const slides: SongSlide[] = [];
    for (let i = 0; i < verseEntries.length; i++) {
      const [verseNum, verseRaw] = verseEntries[i];
      const verseText = cleanHarpaText(verseRaw);
      if (verseText) {
        slides.push({
          label: `Estrofe ${verseNum}`,
          text: verseText,
        });
      }
      // Intercala o coro após cada estrofe para navegação linear com seta no culto
      if (coro) {
        slides.push({
          label: 'Coro',
          text: coro,
        });
      }
    }

    if (slides.length === 0 && coro) {
      slides.push({ label: 'Coro', text: coro });
    }

    if (slides.length === 0) continue;

    songs.push({
      id: `harpa-${numKey}`,
      title: displayTitle,
      artist: 'Harpa Cristã',
      key_signature: '',
      tags: ['harpa cristã', 'hinário', `hino ${numKey}`],
      slides,
      background_media_id: 'gen-aurora',
      source: 'harpa',
    });
  }

  return songs;
}

export class CatalogService {
  constructor(
    private readonly db: DatabaseService,
    private readonly emitProgress: (progress: CatalogDownloadProgress) => void
  ) {}

  public listCatalog(): OnboardingCatalogItem[] {
    const installedBibles = new Map(
      this.db.listBibleVersions().map((v) => [v.code, v])
    );
    const harpaCount = this.db.countSongsBySource('harpa');

    return CATALOG_ITEMS.map((item) => {
      if (item.category === 'bible') {
        const installed = installedBibles.get(item.code);
        return {
          id: item.id,
          category: item.category,
          code: item.code,
          name: item.name,
          description: item.description,
          language: item.language,
          sizeLabel: item.sizeLabel,
          sourceUrl: item.sourceUrl,
          installed: Boolean(installed && installed.verse_count > 0),
          itemCount: installed?.verse_count ?? 0,
          bundled: item.bundled,
        };
      }

      return {
        id: item.id,
        category: item.category,
        code: item.code,
        name: item.name,
        description: item.description,
        language: item.language,
        sizeLabel: item.sizeLabel,
        sourceUrl: item.sourceUrl,
        installed: harpaCount >= 600,
        itemCount: harpaCount,
        bundled: item.bundled,
      };
    });
  }

  private async fetchTextWithProgress(
    itemId: string,
    urls: string[],
    label: string
  ): Promise<string> {
    let lastError: Error | null = null;

    for (const url of urls) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 35000);
      try {
        this.emitProgress({
          itemId,
          status: 'downloading',
          progress: 5,
          message: `Baixando ${label}...`,
        });

        const response = await fetch(url, {
          redirect: 'follow',
          signal: controller.signal,
          headers: {
            'User-Agent': 'ProjectionJesus/1.0 (https://github.com/projection-jesus)',
            Accept: 'application/json, text/plain, */*',
          },
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status} ao baixar ${url}`);
        }

        const totalBytes = Number(response.headers.get('content-length') || 0);
        if (!response.body) {
          const text = await response.text();
          this.emitProgress({
            itemId,
            status: 'downloading',
            progress: 70,
            message: `Download concluído (${label}).`,
          });
          return text;
        }

        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let received = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.byteLength;
            const pct = totalBytes > 0
              ? Math.min(70, Math.round((received / totalBytes) * 65) + 5)
              : Math.min(65, 10 + Math.round(received / 100000) * 5);

            this.emitProgress({
              itemId,
              status: 'downloading',
              progress: pct,
              message: `Baixando ${label}... (${(received / 1024 / 1024).toFixed(1)} MB)`,
            });
          }
        }

        const combined = Buffer.concat(chunks.map((c) => Buffer.from(c)));
        return combined.toString('utf8');
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
      } finally {
        clearTimeout(timeout);
      }
    }

    throw lastError ?? new Error(`Falha ao baixar ${label}.`);
  }

  public async installCatalogItem(
    itemId: string
  ): Promise<{ ok: boolean; importedCount: number; message: string }> {
    const def = CATALOG_ITEMS.find((c) => c.id === itemId);
    if (!def) {
      throw new Error(`Item de catálogo desconhecido: ${itemId}`);
    }

    const urls = [def.sourceUrl, ...(def.fallbackUrls ?? [])];

    try {
      const rawText = await this.fetchTextWithProgress(itemId, urls, def.name);

      this.emitProgress({
        itemId,
        status: 'parsing',
        progress: 75,
        message: `Validando dados de ${def.name}...`,
      });

      const parsed = JSON.parse(stripBom(rawText));

      if (def.category === 'bible') {
        if (!Array.isArray(parsed) || parsed.length === 0) {
          throw new Error('JSON da Bíblia inválido (esperado array de livros).');
        }
        this.emitProgress({
          itemId,
          status: 'importing',
          progress: 85,
          message: `Indexando versículos de ${def.name} no banco local...`,
        });

        const count = this.db.importBibleData(
          {
            code: def.code,
            name: def.name,
            language: def.language,
            sourceUrl: def.sourceUrl,
          },
          parsed as RawBibleBookJson[],
          true
        );

        const message = `${def.name} instalada (${count.toLocaleString('pt-BR')} versículos).`;
        this.emitProgress({
          itemId,
          status: 'done',
          progress: 100,
          message,
        });
        return { ok: true, importedCount: count, message };
      }

      // Hinário: Harpa Cristã
      this.emitProgress({
        itemId,
        status: 'importing',
        progress: 85,
        message: 'Importando 640 hinos da Harpa Cristã...',
      });

      const songs = parseHarpaJsonToSongs(parsed);
      if (songs.length === 0) {
        throw new Error('Nenhum hino encontrado no arquivo baixado.');
      }

      const importedCount = this.db.bulkImportSongs(songs);
      const message = `Harpa Cristã instalada com ${importedCount} hinos completos!`;
      this.emitProgress({
        itemId,
        status: 'done',
        progress: 100,
        message,
      });

      return { ok: true, importedCount, message };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.emitProgress({
        itemId,
        status: 'error',
        progress: 0,
        message: `Erro ao instalar ${def.name}`,
        error: errorMsg,
      });
      throw err;
    }
  }

  public async importLocalBibleDialog(): Promise<{
    ok: boolean;
    versionCode?: string;
    verseCount?: number;
    canceled?: boolean;
  }> {
    const result = await dialog.showOpenDialog({
      title: 'Importar Bíblia em JSON',
      properties: ['openFile'],
      filters: [{ name: 'Arquivos JSON', extensions: ['json'] }],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, canceled: true };
    }

    const filePath = result.filePaths[0];
    const raw = stripBom(fs.readFileSync(filePath, 'utf8'));
    const parsed = JSON.parse(raw);

    if (!Array.isArray(parsed) || parsed.length === 0 || !Array.isArray(parsed[0]?.chapters)) {
      throw new Error(
        'Formato de JSON não reconhecido. Esperado array de livros [{ abbrev, name, chapters: [[...]] }].'
      );
    }

    const baseName = path.basename(filePath, '.json');
    const code = baseName.toLowerCase().replace(/[^a-z0-9_]+/g, '_');
    const displayName = baseName.toUpperCase();

    const verseCount = this.db.importBibleData(
      {
        code,
        name: `Importada (${displayName})`,
        language: 'pt-BR',
        sourceUrl: null,
      },
      parsed as RawBibleBookJson[],
      true
    );

    return { ok: true, versionCode: code, verseCount };
  }

  public async importLocalHymnalOrSongsDialog(): Promise<{
    ok: boolean;
    importedCount?: number;
    canceled?: boolean;
  }> {
    const result = await dialog.showOpenDialog({
      title: 'Importar Hinário ou Músicas em JSON',
      properties: ['openFile'],
      filters: [{ name: 'Arquivos JSON', extensions: ['json'] }],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, canceled: true };
    }

    const filePath = result.filePaths[0];
    const raw = stripBom(fs.readFileSync(filePath, 'utf8'));
    const parsed = JSON.parse(raw);

    let songs: SongInput[] = [];

    if (Array.isArray(parsed)) {
      // Array de músicas no formato nativo ou simples ({ title, artist, lyrics | slides })
      songs = parsed
        .filter((item) => item && typeof item === 'object' && item.title)
        .map((item) => {
          const slides: SongSlide[] = Array.isArray(item.slides)
            ? item.slides
            : typeof item.lyrics === 'string'
              ? item.lyrics
                  .split(/\n{2,}/)
                  .map((block: string, idx: number) => ({
                    label: `Slide ${idx + 1}`,
                    text: block.trim(),
                  }))
                  .filter((s: SongSlide) => s.text.length > 0)
              : [];

          return {
            title: String(item.title),
            artist: String(item.artist || ''),
            key_signature: String(item.key_signature || ''),
            tags: Array.isArray(item.tags) ? item.tags.map(String) : ['importado'],
            slides: slides.length > 0 ? slides : [{ label: 'Slide 1', text: '' }],
            source: 'import',
          } satisfies SongInput;
        });
    } else if (parsed && typeof parsed === 'object') {
      // Formato Harpa Cristã ({ "1": { hino, coro, verses } })
      songs = parseHarpaJsonToSongs(parsed);
    }

    if (songs.length === 0) {
      throw new Error('Nenhuma música ou hino válido encontrado no JSON selecionado.');
    }

    const importedCount = this.db.bulkImportSongs(songs);
    return { ok: true, importedCount };
  }
}
