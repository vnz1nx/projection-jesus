import { dialog } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import type { SqlJsStatic } from 'sql.js';
import {
  CANONICAL_PT_BOOKS,
  DatabaseService,
  normalizeForSearch,
  stripBom,
  type RawBibleBookJson,
} from './db';
import { parseHarpaJsonToSongs } from './catalogService';
import { detectMediaKindByExtension, getMimeType, MediaService } from './mediaService';
import { sanitizeMediaAppearance } from '../src/shared/defaults';
import type {
  HolyricsImportProgress,
  HolyricsImportResult,
  MediaAppearanceConfig,
  MediaItem,
  SongInput,
  SongSlide,
} from '../src/shared/types';

const IGNORED_DIRS = new Set([
  'jre',
  'jdk',
  'lib',
  'bin',
  'cache',
  'temp',
  'tmp',
  'logs',
  'log',
  'update',
  'updates',
  'vlc',
  'node_modules',
  '.git',
  'crash',
  'thumbnails',
  'thumb',
  '.thumbnails',
  'jre64',
  'jre32',
]);

const MEDIA_HINT_DIRS = new Set([
  'media',
  'midia',
  'midias',
  'image',
  'images',
  'imagem',
  'imagens',
  'video',
  'videos',
  'background',
  'backgrounds',
  'fundo',
  'fundos',
  'theme',
  'themes',
  'tema',
  'temas',
  'photo',
  'photos',
  'foto',
  'fotos',
  'slides',
  'slide',
  'files',
]);

const SONG_HINT_DIRS = new Set([
  'song',
  'songs',
  'music',
  'musics',
  'musica',
  'musicas',
  'lyrics',
  'lyric',
  'letra',
  'letras',
  'hymn',
  'hymns',
  'hinario',
  'hinos',
  'files',
]);

const BIBLE_HINT_DIRS = new Set(['bible', 'bibles', 'biblia', 'biblias', 'files']);

const THEME_HINT_DIRS = new Set([
  'theme',
  'themes',
  'tema',
  'temas',
  'media',
  'background',
  'backgrounds',
  'fundo',
  'fundos',
  'config',
  'configs',
  'settings',
  'files',
]);

const SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'utf8');

function normalizeKey(value: string): string {
  return normalizeForSearch(value).replace(/[^a-z0-9]+/g, ' ').trim();
}

function normalizeFileStem(filePathOrName: string): string {
  const base = path.basename(filePathOrName);
  const ext = path.extname(base);
  return normalizeForSearch(ext ? base.slice(0, -ext.length) : base);
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function parseXmlAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const regex = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(attrText)) !== null) {
    attrs[match[1].toLowerCase()] = decodeXmlEntities(match[2] ?? match[3] ?? '');
  }
  return attrs;
}

/**
 * Leitor ZIP puro em Node.js (suporta arquivos armazenados e deflate via zlib),
 * usado para ler pacotes `.mufl` / `.hly` / `.zip` exportados pelo Holyrics sem dependências nativas.
 */
export function extractZipTextEntries(buffer: Buffer): Array<{ name: string; content: string }> {
  const entries: Array<{ name: string; content: string }> = [];
  if (buffer.length < 22) return entries;

  // Localiza End of Central Directory (0x06054b50) a partir do fim do buffer
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return entries;

  const centralDirSize = buffer.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  let pos = centralDirOffset;
  const end = Math.min(buffer.length, centralDirOffset + centralDirSize);

  while (pos + 46 <= end) {
    if (buffer.readUInt32LE(pos) !== 0x02014b50) break;
    const compression = buffer.readUInt16LE(pos + 10);
    const compressedSize = buffer.readUInt32LE(pos + 20);
    const nameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localHeaderOffset = buffer.readUInt32LE(pos + 42);
    const name = buffer.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');

    pos += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    if (localHeaderOffset + 30 > buffer.length) continue;
    if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;

    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) continue;

    const rawSlice = buffer.subarray(dataStart, dataEnd);
    try {
      let decoded: Buffer | null = null;
      if (compression === 0) {
        decoded = rawSlice;
      } else if (compression === 8) {
        decoded = zlib.inflateRawSync(rawSlice);
      }
      if (decoded) {
        entries.push({ name, content: stripBom(decoded.toString('utf8')) });
      }
    } catch {
      // Pula entrada corrompida ou não-texto
    }
  }

  return entries;
}

/**
 * Converte cor em formatos usados por Holyrics/Java (hex `#RGB`/`#RRGGBB`/`#AARRGGBB`,
 * `rgb(...)`/`rgba(...)` ou inteiro signed/unsigned ARGB de `java.awt.Color.getRGB()`)
 * para hex `#RRGGBB` + opacidade opcional.
 */
function parseColorValue(raw: unknown): { hex: string; alpha?: number } | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const unsigned = raw >>> 0;
    const a = (unsigned >>> 24) & 0xff;
    const r = (unsigned >>> 16) & 0xff;
    const g = (unsigned >>> 8) & 0xff;
    const b = unsigned & 0xff;
    const hex =
      '#' +
      [r, g, b]
        .map((c) => c.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
    // Inteiros RGB simples (sem byte alpha) têm a === 0 mas r/g/b > 0
    const alpha = raw < 0 || a > 0 ? Number((a / 255).toFixed(2)) : 1;
    return { hex, alpha };
  }

  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s) return null;

  if (/^#?[0-9a-fA-F]{6}$/.test(s)) {
    return { hex: `#${s.replace('#', '').toUpperCase()}` };
  }
  if (/^#?[0-9a-fA-F]{3}$/.test(s)) {
    const clean = s.replace('#', '');
    const expanded = clean
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase();
    return { hex: `#${expanded}` };
  }
  if (/^#?[0-9a-fA-F]{8}$/.test(s)) {
    const clean = s.replace('#', '').toUpperCase();
    // Java/Holyrics usa #AARRGGBB; extrai alpha do primeiro byte
    const a = parseInt(clean.slice(0, 2), 16);
    const hex = `#${clean.slice(2, 8)}`;
    return { hex, alpha: Number((a / 255).toFixed(2)) };
  }

  const rgbaMatch = s.match(
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([\d.]+))?\s*\)$/i
  );
  if (rgbaMatch) {
    const r = Math.min(255, Number(rgbaMatch[1]));
    const g = Math.min(255, Number(rgbaMatch[2]));
    const b = Math.min(255, Number(rgbaMatch[3]));
    const hex =
      '#' +
      [r, g, b]
        .map((c) => c.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
    const alpha = rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : undefined;
    return { hex, alpha: Number.isFinite(alpha) ? alpha : undefined };
  }

  return null;
}

function parseNormalizedScale(raw: unknown, defaultValue = 1): number | undefined {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.replace('%', '').trim()) : NaN;
  if (!Number.isFinite(n)) return undefined;
  // Escala percentual 0..200% -> 0..2
  if (n > 3 && n <= 250) {
    return Number((n / 100).toFixed(2));
  }
  // Escala -100..100 (offset) -> 0..2
  if (n < 0 && n >= -100) {
    return Number((defaultValue + n / 100).toFixed(2));
  }
  return n;
}

function parseNormalizedRatio(raw: unknown): number | undefined {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.replace('%', '').trim()) : NaN;
  if (!Number.isFinite(n)) return undefined;
  if (n > 1 && n <= 100) return Number((n / 100).toFixed(2));
  if (n > 100 && n <= 255) return Number((n / 255).toFixed(2));
  if (n >= 0 && n <= 1) return Number(n.toFixed(2));
  return undefined;
}

function parseBooleanValue(raw: unknown): boolean | undefined {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw !== 0;
  if (typeof raw === 'string') {
    const s = raw.trim().toLowerCase();
    if (['true', '1', 'yes', 'sim', 'on', 'bold'].includes(s)) return true;
    if (['false', '0', 'no', 'nao', 'não', 'off', 'normal'].includes(s)) return false;
  }
  return undefined;
}

function flattenObject(obj: Record<string, unknown>, prefix = '', out: Record<string, unknown> = {}): Record<string, unknown> {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    const lowerKey = key.toLowerCase();
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      flattenObject(v as Record<string, unknown>, key, out);
    } else if (v !== undefined && v !== null && v !== '') {
      out[lowerKey] = v;
      const leaf = k.toLowerCase();
      if (!(leaf in out)) {
        out[leaf] = v;
      }
    }
  }
  return out;
}

function parsePropertiesText(content: string): Record<string, unknown> {
  const flat: Record<string, unknown> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!') || line.startsWith(';')) continue;
    const eqIdx = line.search(/[=:]/);
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim().toLowerCase();
    const value = line.slice(eqIdx + 1).trim();
    if (key && value !== '') {
      flat[key] = value;
      const lastSegment = key.split('.').pop();
      if (lastSegment && !(lastSegment in flat)) {
        flat[lastSegment] = value;
      }
    }
  }
  return flat;
}

function pickFirst(flat: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    const lower = key.toLowerCase();
    if (flat[lower] !== undefined && flat[lower] !== null && flat[lower] !== '') {
      return flat[lower];
    }
  }
  return undefined;
}

export interface ParsedThemeEntry {
  targetMediaHints: string[];
  appearance: MediaAppearanceConfig;
}

/**
 * Interpreta arquivos de tema ou sidecar de edição de mídia do Holyrics (JSON, `.theme`, `.properties`, XML)
 * e converte os parâmetros para o `MediaAppearanceConfig` do Projection Jesus.
 */
export function parseHolyricsThemeAppearance(
  rawContent: string,
  fileName: string
): ParsedThemeEntry[] {
  const trimmed = stripBom(rawContent).trim();
  if (!trimmed) return [];

  const records: Array<{ hint?: string; flat: Record<string, unknown> }> = [];

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
            records.push({ flat: flattenObject(entry as Record<string, unknown>) });
          }
        }
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        // Suporte a mapa { "nome-da-midia": { brightness: ..., ... } }
        const values = Object.values(obj);
        const looksLikeMapOfAppearances =
          values.length > 0 &&
          values.every((v) => v && typeof v === 'object' && !Array.isArray(v)) &&
          !('font' in obj) &&
          !('background' in obj) &&
          !('brightness' in obj) &&
          !('textColor' in obj) &&
          !('text_color' in obj);

        if (looksLikeMapOfAppearances) {
          for (const [k, v] of Object.entries(obj)) {
            records.push({
              hint: k,
              flat: flattenObject(v as Record<string, unknown>),
            });
          }
        } else {
          records.push({ flat: flattenObject(obj) });
        }
      }
    } catch {
      return [];
    }
  } else if (trimmed.startsWith('<')) {
    // XML de tema simples (ex.: atributos ou tags <font>, <color>, <background>)
    const flat: Record<string, unknown> = {};
    const tagRegex = /<([a-zA-Z0-9_:-]+)([^>]*)>([^<]*)<\/\1>/g;
    let m: RegExpExecArray | null;
    while ((m = tagRegex.exec(trimmed)) !== null) {
      const tag = m[1].toLowerCase();
      const text = decodeXmlEntities(m[3]).trim();
      if (text) flat[tag] = text;
      const attrs = parseXmlAttributes(m[2]);
      for (const [ak, av] of Object.entries(attrs)) {
        flat[`${tag}.${ak}`] = av;
        if (!(ak in flat)) flat[ak] = av;
      }
    }
    if (Object.keys(flat).length > 0) {
      records.push({ flat });
    }
  } else if (trimmed.includes('=') || trimmed.includes(':')) {
    const flat = parsePropertiesText(trimmed);
    if (Object.keys(flat).length > 0) {
      records.push({ flat });
    }
  }

  const results: ParsedThemeEntry[] = [];
  const fileStem = normalizeFileStem(fileName);

  for (const rec of records) {
    const f = rec.flat;
    const appearance: MediaAppearanceConfig = {};
    let hasMediaEdit = false;
    let hasTextEdit = false;

    const brightness = parseNormalizedScale(
      pickFirst(f, ['brightness', 'video.brightness', 'image.brightness', 'background.brightness', 'brilho'])
    );
    if (brightness !== undefined) {
      appearance.brightness = brightness;
      hasMediaEdit = true;
    }

    const contrast = parseNormalizedScale(
      pickFirst(f, ['contrast', 'video.contrast', 'image.contrast', 'background.contrast', 'contraste'])
    );
    if (contrast !== undefined) {
      appearance.contrast = contrast;
      hasMediaEdit = true;
    }

    const saturation = parseNormalizedScale(
      pickFirst(f, ['saturation', 'video.saturation', 'image.saturation', 'background.saturation', 'saturacao'])
    );
    if (saturation !== undefined) {
      appearance.saturation = saturation;
      hasMediaEdit = true;
    }

    const dim = parseNormalizedRatio(
      pickFirst(f, [
        'dim',
        'darken',
        'background.dim',
        'background.darken',
        'background.overlay_opacity',
        'overlay_opacity',
        'escurecimento',
      ])
    );
    if (dim !== undefined) {
      appearance.dim = dim;
      hasMediaEdit = true;
    } else {
      // No Holyrics, background.opacity às vezes representa visibilidade do fundo (1 = claro, 0.4 = escurecido)
      const bgOpacity = parseNormalizedRatio(
        pickFirst(f, ['background.opacity', 'background_opacity', 'media.opacity'])
      );
      if (bgOpacity !== undefined && bgOpacity < 1) {
        appearance.dim = Number(Math.max(0, Math.min(0.9, 1 - bgOpacity)).toFixed(2));
        hasMediaEdit = true;
      }
    }

    const blurRaw = pickFirst(f, ['blur', 'background.blur', 'image.blur', 'video.blur', 'desfoque']);
    if (blurRaw !== undefined) {
      const blurNum = Number(blurRaw);
      if (Number.isFinite(blurNum)) {
        appearance.blur = Math.max(0, Math.min(24, blurNum));
        hasMediaEdit = true;
      }
    }

    const vignette = parseNormalizedRatio(pickFirst(f, ['vignette', 'background.vignette', 'vinheta']));
    if (vignette !== undefined) {
      appearance.vignette = vignette;
      hasMediaEdit = true;
    }

    const tintColorParsed = parseColorValue(
      pickFirst(f, [
        'tintcolor',
        'tint_color',
        'overlay_color',
        'background.overlay_color',
        'background.color_fill',
        'color_fill',
        'filter_color',
      ])
    );
    if (tintColorParsed) {
      appearance.tintColor = tintColorParsed.hex;
      const tintOp =
        parseNormalizedRatio(pickFirst(f, ['tintopacity', 'tint_opacity', 'filter_opacity'])) ??
        (tintColorParsed.alpha !== undefined && tintColorParsed.alpha < 1 ? tintColorParsed.alpha : 0.25);
      appearance.tintOpacity = Math.min(0.85, Math.max(0, tintOp));
      hasMediaEdit = true;
    }

    const scaleMode = String(
      pickFirst(f, ['objectfit', 'object_fit', 'scale_mode', 'background.scale_mode', 'fit', 'enquadramento']) ?? ''
    )
      .trim()
      .toLowerCase();
    if (scaleMode === 'contain' || scaleMode === 'fit' || scaleMode === 'inside') {
      appearance.objectFit = 'contain';
      hasMediaEdit = true;
    } else if (scaleMode === 'cover' || scaleMode === 'fill' || scaleMode === 'stretch') {
      appearance.objectFit = 'cover';
      hasMediaEdit = true;
    }

    const rateRaw = pickFirst(f, ['playbackrate', 'playback_rate', 'video.speed', 'speed', 'velocidade']);
    if (rateRaw !== undefined) {
      const rate = Number(rateRaw);
      if (Number.isFinite(rate) && rate > 0) {
        appearance.playbackRate = Math.max(0.25, Math.min(2, rate));
        hasMediaEdit = true;
      }
    }

    const startTimeRaw = pickFirst(f, ['starttime', 'start_time', 'video.start_time', 'video.start']);
    if (startTimeRaw !== undefined) {
      const st = Number(startTimeRaw);
      if (Number.isFinite(st) && st >= 0) {
        appearance.startTime = st;
        hasMediaEdit = true;
      }
    }

    const loopVal = parseBooleanValue(pickFirst(f, ['loop', 'video.loop', 'background.loop', 'repeat']));
    if (loopVal !== undefined) {
      appearance.loop = loopVal;
      hasMediaEdit = true;
    }

    const freezeVal = parseBooleanValue(pickFirst(f, ['freezeframe', 'freeze_frame', 'static', 'travar']));
    if (freezeVal !== undefined) {
      appearance.freezeFrame = freezeVal;
      hasMediaEdit = true;
    }

    // Propriedades de letra / texto vinculadas ao tema ou fundo
    const fontFamily = pickFirst(f, ['fontfamily', 'font_family', 'font.family', 'font.name', 'fontname']);
    if (typeof fontFamily === 'string' && fontFamily.trim()) {
      appearance.fontFamily = fontFamily.trim();
      hasTextEdit = true;
    }

    const fontSizeRaw = pickFirst(f, ['fontsize', 'font_size', 'font.size', 'text.size']);
    if (fontSizeRaw !== undefined) {
      const fsNum = Number(fontSizeRaw);
      if (Number.isFinite(fsNum) && fsNum >= 14) {
        appearance.fontSize = Math.max(24, Math.min(140, Math.round(fsNum)));
        hasTextEdit = true;
      }
    }

    const boldVal = parseBooleanValue(pickFirst(f, ['font.bold', 'bold', 'font.style']));
    const weightRaw = pickFirst(f, ['fontweight', 'font_weight', 'font.weight']);
    if (weightRaw !== undefined && Number.isFinite(Number(weightRaw))) {
      appearance.fontWeight = Number(weightRaw);
      hasTextEdit = true;
    } else if (boldVal !== undefined) {
      appearance.fontWeight = boldVal ? 700 : 400;
      hasTextEdit = true;
    }

    const textColorParsed = parseColorValue(
      pickFirst(f, ['textcolor', 'text_color', 'color.text_color', 'font.color', 'font_color'])
    );
    if (textColorParsed) {
      appearance.textColor = textColorParsed.hex;
      hasTextEdit = true;
    }

    const alignRaw = String(pickFirst(f, ['textalign', 'text_align', 'align', 'text.align']) ?? '')
      .trim()
      .toLowerCase();
    if (alignRaw === 'left' || alignRaw === 'esquerda') {
      appearance.textAlign = 'left';
      hasTextEdit = true;
    } else if (alignRaw === 'right' || alignRaw === 'direita') {
      appearance.textAlign = 'right';
      hasTextEdit = true;
    } else if (alignRaw === 'center' || alignRaw === 'centro') {
      appearance.textAlign = 'center';
      hasTextEdit = true;
    }

    const vAlignRaw = String(
      pickFirst(f, ['verticalalign', 'vertical_align', 'valign', 'text.valign']) ?? ''
    )
      .trim()
      .toLowerCase();
    if (vAlignRaw === 'top' || vAlignRaw === 'topo') {
      appearance.verticalAlign = 'top';
      hasTextEdit = true;
    } else if (vAlignRaw === 'bottom' || vAlignRaw === 'base' || vAlignRaw === 'inferior') {
      appearance.verticalAlign = 'bottom';
      hasTextEdit = true;
    } else if (vAlignRaw === 'center' || vAlignRaw === 'middle' || vAlignRaw === 'centro') {
      appearance.verticalAlign = 'center';
      hasTextEdit = true;
    }

    const shadowVal = parseBooleanValue(pickFirst(f, ['textshadow', 'text_shadow', 'shadow']));
    const shadowColor = parseColorValue(pickFirst(f, ['shadow_color', 'color.shadow_color']));
    if (shadowVal !== undefined) {
      appearance.textShadow = shadowVal;
      hasTextEdit = true;
    } else if (shadowColor) {
      appearance.textShadow = true;
      hasTextEdit = true;
    }

    const outlineVal = parseBooleanValue(pickFirst(f, ['textoutline', 'text_outline', 'outline', 'stroke']));
    const outlineColor = parseColorValue(
      pickFirst(f, ['textoutlinecolor', 'outline_color', 'color.outline_color', 'stroke_color'])
    );
    if (outlineVal !== undefined) {
      appearance.textOutline = outlineVal;
      hasTextEdit = true;
    }
    if (outlineColor) {
      appearance.textOutline = true;
      appearance.textOutlineColor = outlineColor.hex;
      hasTextEdit = true;
    }

    const textBgColor = parseColorValue(
      pickFirst(f, ['textbgcolor', 'text_bg_color', 'box_color', 'background_text_color'])
    );
    if (textBgColor) {
      appearance.textBgColor = textBgColor.hex;
      appearance.textBgOpacity =
        parseNormalizedRatio(pickFirst(f, ['textbgopacity', 'text_bg_opacity', 'box_opacity'])) ??
        (textBgColor.alpha !== undefined ? textBgColor.alpha : 0.45);
      hasTextEdit = true;
    }

    if (hasTextEdit) {
      const explicitOverride = parseBooleanValue(pickFirst(f, ['overridetextstyle', 'override_text_style']));
      appearance.overrideTextStyle = explicitOverride ?? true;
    }

    if (!hasMediaEdit && !hasTextEdit) continue;

    const sanitized = sanitizeMediaAppearance(appearance);
    if (!sanitized) continue;

    // Coleta pistas de qual mídia/fundo este tema ou edição referencia
    const hints = new Set<string>();
    if (rec.hint) hints.add(rec.hint);
    const mediaRefKeys = [
      'background.file_path',
      'background.file',
      'background.image',
      'background.video',
      'background.path',
      'background.url',
      'background_file',
      'backgroundfile',
      'backgroundimage',
      'backgroundvideo',
      'video.file_path',
      'video.file',
      'image.file_path',
      'image.file',
      'file_path',
      'filepath',
      'media',
      'medianame',
      'media_name',
      'mediafile',
      'media_file',
      'file',
    ];
    for (const key of mediaRefKeys) {
      const val = f[key];
      if (typeof val === 'string' && val.trim()) {
        hints.add(val.trim());
      }
    }
    // Se for arquivo sidecar (ex.: "ceu_dourado.appearance.json"), o próprio nome do arquivo é pista
    const cleanedStem = fileStem
      .replace(/(\.appearance|\.config|\.theme|\.settings)$/i, '')
      .trim();
    if (cleanedStem) {
      hints.add(cleanedStem);
    }

    results.push({
      targetMediaHints: Array.from(hints),
      appearance: sanitized,
    });
  }

  return results;
}

/**
 * Quebra texto puro de letra em slides com rótulos (Estrofe / Coro / Ponte),
 * suportando marcações comuns do Holyrics (`[Coro]`, `[Refrão]`, `[Verso 1]`, linhas em branco).
 */
export function parseHolyricsSongFromText(rawText: string, fallbackTitle: string, artist = ''): SongInput | null {
  const clean = stripBom(rawText).replace(/\r\n/g, '\n').trim();
  if (!clean) return null;

  const blocks = clean
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  if (blocks.length === 0) return null;

  let title = fallbackTitle.trim();
  let detectedArtist = artist.trim();
  const slides: SongSlide[] = [];
  let verseNum = 1;

  for (let i = 0; i < blocks.length; i++) {
    const lines = blocks[i]
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    // Cabeçalho opcional estilo "Título: ..." / "Artista: ..." no primeiro bloco
    if (i === 0 && lines.every((l) => /^(t[ií]tulo|title|artista|artist|autor|author|tom|key)\s*:/i.test(l))) {
      for (const l of lines) {
        const [k, ...rest] = l.split(':');
        const val = rest.join(':').trim();
        if (!val) continue;
        if (/^(t[ií]tulo|title)$/i.test(k.trim())) title = val;
        if (/^(artista|artist|autor|author)$/i.test(k.trim())) detectedArtist = val;
      }
      continue;
    }

    let label = '';
    let contentLines = lines;
    const first = lines[0];
    if (/^\[[^\]]{1,40}\]$/.test(first) || /^(coro|refr[aã]o|ponte|verso\s*\d*|estrofe\s*\d*|intro|final|bridge|chorus|verse\s*\d*):?$/i.test(first)) {
      label = first.replace(/^\[|\]$/g, '').replace(/:$/, '').trim();
      contentLines = lines.slice(1);
    }

    const text = contentLines.join('\n').trim();
    if (!text) continue;
    slides.push({
      label: label || `Estrofe ${verseNum++}`,
      text,
    });
  }

  if (slides.length === 0) return null;

  return {
    title: title || 'Música Importada',
    artist: detectedArtist,
    key_signature: '',
    tags: ['holyrics', 'importado'],
    slides,
    background_media_id: 'gen-aurora',
    source: 'import',
  };
}

function mapRawSongObject(obj: Record<string, unknown>, fallbackTitle = ''): SongInput | null {
  const title = String(obj.title ?? obj.titulo ?? obj.name ?? obj.nome ?? fallbackTitle).trim();
  const artist = String(obj.artist ?? obj.artista ?? obj.author ?? obj.autor ?? '').trim();
  const keySignature = String(obj.key_signature ?? obj.key ?? obj.tom ?? '').trim();

  let slides: SongSlide[] = [];

  // Formato Holyrics: paragraphs: [{ text, description }]
  if (Array.isArray(obj.paragraphs)) {
    slides = obj.paragraphs
      .map((p, idx) => {
        if (!p || typeof p !== 'object') return null;
        const rec = p as Record<string, unknown>;
        const text = String(rec.text ?? rec.lyric ?? rec.lyrics ?? '')
          .replace(/\r\n/g, '\n')
          .trim();
        if (!text) return null;
        const desc = String(rec.description ?? rec.label ?? rec.title ?? '').trim();
        return {
          label: desc || `Estrofe ${idx + 1}`,
          text,
        };
      })
      .filter((s): s is SongSlide => s !== null);
  } else if (Array.isArray(obj.slides)) {
    slides = obj.slides
      .map((s, idx) => {
        if (typeof s === 'string') {
          const text = s.trim();
          return text ? { label: `Slide ${idx + 1}`, text } : null;
        }
        if (s && typeof s === 'object') {
          const rec = s as Record<string, unknown>;
          const text = String(rec.text ?? rec.content ?? '').trim();
          if (!text) return null;
          return {
            label: String(rec.label ?? rec.description ?? `Slide ${idx + 1}`).trim(),
            text,
          };
        }
        return null;
      })
      .filter((s): s is SongSlide => s !== null);
  }

  if (slides.length === 0) {
    const rawLyrics = obj.lyrics ?? obj.lyric ?? obj.letra ?? obj.text ?? obj.content;
    if (typeof rawLyrics === 'string' && rawLyrics.trim()) {
      const fromText = parseHolyricsSongFromText(rawLyrics, title, artist);
      if (fromText) {
        slides = fromText.slides;
      }
    }
  }

  if (!title || slides.length === 0) return null;

  const rawTags = Array.isArray(obj.tags) ? obj.tags.map((t) => String(t).trim()).filter(Boolean) : [];
  const tags = Array.from(new Set([...rawTags, 'holyrics']));

  return {
    title,
    artist,
    key_signature: keySignature,
    tags,
    slides,
    background_media_id: 'gen-aurora',
    source: 'import',
  };
}

/**
 * Extrai músicas de JSONs do Holyrics (objeto único, array, `{ songs/musics }` ou Harpa JSON).
 */
export function parseHolyricsSongsFromJson(rawJson: unknown, fallbackTitle = ''): SongInput[] {
  if (!rawJson || typeof rawJson !== 'object') return [];

  if (Array.isArray(rawJson)) {
    const out: SongInput[] = [];
    for (const item of rawJson) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const mapped = mapRawSongObject(item as Record<string, unknown>);
        if (mapped) out.push(mapped);
      }
    }
    return out;
  }

  const obj = rawJson as Record<string, unknown>;
  // Formato Harpa JSON (chaves numéricas "1", "2", ...)
  if ('1' in obj && obj['1'] && typeof obj['1'] === 'object' && 'hino' in (obj['1'] as object)) {
    try {
      return parseHarpaJsonToSongs(obj);
    } catch {
      return [];
    }
  }

  const arrayProp = obj.songs ?? obj.musics ?? obj.musicas ?? obj.items ?? obj.data;
  if (Array.isArray(arrayProp)) {
    return parseHolyricsSongsFromJson(arrayProp, fallbackTitle);
  }

  const single = mapRawSongObject(obj, fallbackTitle);
  return single ? [single] : [];
}

/**
 * Parser de músicas em XML (OpenLyrics `<song>` e OpenSong `<song>`).
 */
export function parseOpenLyricsXml(xml: string, fallbackTitle: string): SongInput | null {
  const clean = stripBom(xml);
  if (!/<song[\s>]/i.test(clean)) return null;

  const titleMatch = clean.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const authorMatch = clean.match(/<author[^>]*>([\s\S]*?)<\/author>/i);
  const keyMatch = clean.match(/<key[^>]*>([\s\S]*?)<\/key>/i);

  const title = titleMatch ? decodeXmlEntities(titleMatch[1]).trim() : fallbackTitle;
  const artist = authorMatch ? decodeXmlEntities(authorMatch[1]).trim() : '';
  const keySignature = keyMatch ? decodeXmlEntities(keyMatch[1]).trim() : '';

  const slides: SongSlide[] = [];
  const verseRegex = /<verse([^>]*)>([\s\S]*?)<\/verse>/gi;
  let vm: RegExpExecArray | null;
  while ((vm = verseRegex.exec(clean)) !== null) {
    const attrs = parseXmlAttributes(vm[1]);
    const label = attrs.name || `Estrofe ${slides.length + 1}`;
    const body = vm[2]
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/lines>/gi, '\n')
      .replace(/<[^>]+>/g, '');
    const text = decodeXmlEntities(body)
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .join('\n');
    if (text) {
      slides.push({ label, text });
    }
  }

  // Fallback OpenSong: <lyrics>...</lyrics>
  if (slides.length === 0) {
    const lyricsMatch = clean.match(/<lyrics[^>]*>([\s\S]*?)<\/lyrics>/i);
    if (lyricsMatch) {
      const fromText = parseHolyricsSongFromText(decodeXmlEntities(lyricsMatch[1]), title, artist);
      if (fromText) {
        return { ...fromText, key_signature: keySignature };
      }
    }
  }

  if (!title || slides.length === 0) return null;

  return {
    title,
    artist,
    key_signature: keySignature,
    tags: ['holyrics', 'importado'],
    slides,
    background_media_id: 'gen-aurora',
    source: 'import',
  };
}

export interface ParsedBibleResult {
  code: string;
  name: string;
  language: string;
  books: RawBibleBookJson[];
}

/**
 * Parser nativo de Zefania XML (`<XMLBIBLE>`), formato oficial de Bíblias do Holyrics.
 */
export function parseZefaniaBibleXml(xml: string, fileName: string): ParsedBibleResult | null {
  const clean = stripBom(xml);
  const rootMatch = clean.match(/<xmlbible([^>]*)>/i);
  if (!rootMatch) return null;

  const rootAttrs = parseXmlAttributes(rootMatch[1]);
  const infoVersion = clean.match(/<version[^>]*>([\s\S]*?)<\/version>/i)?.[1];
  const infoTitle = clean.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const infoDesc = clean.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1];
  const infoLang = clean.match(/<language[^>]*>([\s\S]*?)<\/language>/i)?.[1];

  const baseName = path.basename(fileName, path.extname(fileName));
  const rawName = decodeXmlEntities(
    infoDesc || infoTitle || rootAttrs.biblename || infoVersion || baseName
  ).trim();
  const rawCode = decodeXmlEntities(infoVersion || rootAttrs.biblename || baseName)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);

  const languageRaw = decodeXmlEntities(infoLang || 'pt-BR').trim();
  const language = /^pt/i.test(languageRaw) ? 'pt-BR' : languageRaw || 'pt-BR';

  const booksByIdx = new Map<number, { abbrev: string; name: string; chapters: string[][] }>();
  const bookRegex = /<biblebook([^>]*)>([\s\S]*?)<\/biblebook>/gi;
  let bm: RegExpExecArray | null;
  let fallbackBookNum = 1;

  while ((bm = bookRegex.exec(clean)) !== null) {
    const bAttrs = parseXmlAttributes(bm[1]);
    const bNumber = Math.max(1, Number(bAttrs.bnumber || fallbackBookNum));
    fallbackBookNum = bNumber + 1;
    const bIdx = bNumber - 1;
    const canonical = CANONICAL_PT_BOOKS[bIdx];
    const bName = (bAttrs.bname || bAttrs.bshort || canonical?.name || `Livro ${bNumber}`).trim();
    const bAbbrev = (bAttrs.bshort || canonical?.abbrev || `b${bNumber}`).toLowerCase();

    const chapters: string[][] = [];
    const chapRegex = /<chapter([^>]*)>([\s\S]*?)<\/chapter>/gi;
    let cm: RegExpExecArray | null;
    let fallbackChapNum = 1;

    while ((cm = chapRegex.exec(bm[2])) !== null) {
      const cAttrs = parseXmlAttributes(cm[1]);
      const cNum = Math.max(1, Number(cAttrs.cnumber || fallbackChapNum));
      fallbackChapNum = cNum + 1;

      while (chapters.length < cNum) {
        chapters.push([]);
      }
      const verses = chapters[cNum - 1];

      const versRegex = /<vers([^>]*)>([\s\S]*?)<\/vers>/gi;
      let vm: RegExpExecArray | null;
      let fallbackVersNum = 1;

      while ((vm = versRegex.exec(cm[2])) !== null) {
        const vAttrs = parseXmlAttributes(vm[1]);
        const vNum = Math.max(1, Number(vAttrs.vnumber || fallbackVersNum));
        fallbackVersNum = vNum + 1;
        const text = decodeXmlEntities(vm[2].replace(/<[^>]+>/g, ''))
          .replace(/\s+/g, ' ')
          .trim();
        if (!text) continue;
        while (verses.length < vNum) {
          verses.push('');
        }
        verses[vNum - 1] = text;
      }
    }

    if (chapters.some((ch) => ch.some(Boolean))) {
      booksByIdx.set(bIdx, { abbrev: bAbbrev, name: bName, chapters });
    }
  }

  if (booksByIdx.size === 0) return null;

  const maxIdx = Math.max(...booksByIdx.keys());
  const books: RawBibleBookJson[] = [];
  for (let i = 0; i <= maxIdx; i++) {
    const entry = booksByIdx.get(i);
    if (entry) {
      books.push(entry);
    } else {
      const canonical = CANONICAL_PT_BOOKS[i];
      books.push({
        abbrev: canonical?.abbrev || `b${i + 1}`,
        name: canonical?.name || `Livro ${i + 1}`,
        chapters: [],
      });
    }
  }

  return {
    code: rawCode || `holyrics_${Date.now()}`,
    name: rawName || baseName,
    language,
    books,
  };
}

function parseBibleJsonContent(rawJson: unknown, fileName: string): ParsedBibleResult | null {
  let rawBooks: unknown = rawJson;
  let metaName = path.basename(fileName, path.extname(fileName));
  let metaCode = metaName;
  let metaLang = 'pt-BR';

  if (rawJson && typeof rawJson === 'object' && !Array.isArray(rawJson)) {
    const obj = rawJson as Record<string, unknown>;
    if (Array.isArray(obj.books)) {
      rawBooks = obj.books;
      if (typeof obj.name === 'string' && obj.name.trim()) metaName = obj.name.trim();
      if (typeof obj.code === 'string' && obj.code.trim()) metaCode = obj.code.trim();
      if (typeof obj.language === 'string' && obj.language.trim()) metaLang = obj.language.trim();
    }
  }

  if (!Array.isArray(rawBooks) || rawBooks.length === 0) return null;
  const first = rawBooks[0];
  if (!first || typeof first !== 'object' || !Array.isArray((first as RawBibleBookJson).chapters)) {
    return null;
  }

  const normalizedCode = metaCode
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);

  return {
    code: normalizedCode || `bible_${Date.now()}`,
    name: metaName,
    language: metaLang,
    books: rawBooks as RawBibleBookJson[],
  };
}

function isLikelyHolyricsDir(dirPath: string): boolean {
  try {
    if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) return false;
    const entries = fs.readdirSync(dirPath).map((e) => e.toLowerCase());
    return (
      entries.includes('files') ||
      entries.includes('holyrics') ||
      entries.some((e) => e.includes('holyrics')) ||
      entries.includes('media') ||
      entries.includes('bible') ||
      entries.includes('theme') ||
      entries.includes('themes') ||
      entries.includes('songs') ||
      entries.includes('music')
    );
  } catch {
    return false;
  }
}

/**
 * Detecta automaticamente a pasta instalada do Holyrics no Windows e no Linux.
 */
export function detectHolyricsDirectory(platform: NodeJS.Platform = process.platform): string | null {
  const home = os.homedir();
  const candidates: string[] = [];

  if (platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    candidates.push(
      'C:\\Holyrics\\Holyrics',
      'C:\\Holyrics',
      'D:\\Holyrics\\Holyrics',
      'D:\\Holyrics',
      'E:\\Holyrics\\Holyrics',
      'E:\\Holyrics',
      path.join(home, 'Holyrics', 'Holyrics'),
      path.join(home, 'Holyrics'),
      path.join(localAppData, 'Holyrics'),
      path.join(appData, 'Holyrics'),
      'C:\\Program Files\\Holyrics\\Holyrics',
      'C:\\Program Files\\Holyrics',
      'C:\\Program Files (x86)\\Holyrics\\Holyrics',
      'C:\\Program Files (x86)\\Holyrics'
    );
  } else {
    candidates.push(
      '/opt/Holyrics/Holyrics',
      '/opt/Holyrics',
      path.join(home, 'Holyrics', 'Holyrics'),
      path.join(home, 'Holyrics'),
      path.join(home, '.local', 'share', 'Holyrics'),
      path.join(home, 'Documentos', 'Holyrics'),
      path.join(home, 'Documents', 'Holyrics'),
      path.join(home, 'Área de trabalho', 'Holyrics'),
      path.join(home, 'Desktop', 'Holyrics')
    );
  }

  for (const candidate of candidates) {
    if (isLikelyHolyricsDir(candidate)) {
      // Se for a raiz (ex.: C:\Holyrics) e houver subpasta Holyrics\files, aponta direto para ela
      const nested = path.join(candidate, 'Holyrics');
      if (fs.existsSync(path.join(nested, 'files'))) {
        return nested;
      }
      return candidate;
    }
  }
  return null;
}

interface ScannedFile {
  fullPath: string;
  relPath: string;
  ext: string;
  dirSegments: string[];
  size: number;
}

async function scanDirectoryRecursive(rootDir: string, maxDepth = 10): Promise<ScannedFile[]> {
  const files: ScannedFile[] = [];

  async function walk(currentDir: string, depth: number): Promise<void> {
    if (depth > maxDepth) return;
    let dirents: fs.Dirent[];
    try {
      dirents = await fs.promises.readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const dirent of dirents) {
      const nameLower = dirent.name.toLowerCase();
      if (nameLower.startsWith('.')) continue;

      const fullPath = path.join(currentDir, dirent.name);
      if (dirent.isDirectory()) {
        if (IGNORED_DIRS.has(nameLower)) continue;
        await walk(fullPath, depth + 1);
      } else if (dirent.isFile()) {
        try {
          const stat = await fs.promises.stat(fullPath);
          const relPath = path.relative(rootDir, fullPath);
          const dirSegments = path
            .dirname(relPath)
            .split(path.sep)
            .filter((s) => s && s !== '.')
            .map((s) => s.toLowerCase());
          files.push({
            fullPath,
            relPath,
            ext: path.extname(dirent.name).toLowerCase(),
            dirSegments,
            size: stat.size,
          });
        } catch {
          // Ignora arquivo inacessível
        }
      }
    }
  }

  await walk(rootDir, 0);
  return files;
}

function hasAnySegment(segments: string[], hintSet: Set<string>): boolean {
  return segments.some((seg) => hintSet.has(seg));
}

export class HolyricsImportService {
  constructor(
    private readonly db: DatabaseService,
    private readonly mediaService: MediaService,
    private readonly emitProgress?: (progress: HolyricsImportProgress) => void
  ) {}

  private report(stage: HolyricsImportProgress['stage'], message: string, percent: number): void {
    this.emitProgress?.({ stage, message, percent });
  }

  public detectInstallation(): { found: boolean; path: string | null } {
    const foundPath = detectHolyricsDirectory();
    return { found: Boolean(foundPath), path: foundPath };
  }

  /**
   * Importação em 1 clique:
   * - `mode === 'auto'`: tenta localizar a pasta do Holyrics automaticamente; se não achar, abre seletor de pasta.
   * - `mode === 'folder'`: abre diretamente o seletor de pasta (útil para backups em pendrive).
   */
  public async importOneClick(
    mode: 'auto' | 'folder' = 'auto',
    explicitPath?: string
  ): Promise<HolyricsImportResult> {
    this.report('detecting', 'Procurando instalação do Holyrics...', 4);

    let sourceDir: string | null = explicitPath?.trim() || null;
    let detectedAutomatically = false;

    if (!sourceDir && mode === 'auto') {
      sourceDir = detectHolyricsDirectory();
      if (sourceDir) {
        detectedAutomatically = true;
      }
    }

    if (!sourceDir) {
      const picked = await dialog.showOpenDialog({
        title: 'Selecionar pasta do Holyrics (ou backup)',
        buttonLabel: 'Importar do Holyrics',
        properties: ['openDirectory'],
      });
      if (picked.canceled || picked.filePaths.length === 0) {
        return {
          ok: false,
          canceled: true,
          imagesImported: 0,
          videosImported: 0,
          appearancesApplied: 0,
          songsImported: 0,
          biblesImported: 0,
          bibleNames: [],
          skippedDuplicates: 0,
          warnings: [],
          message: 'Importação cancelada.',
        };
      }
      sourceDir = picked.filePaths[0];
    }

    return this.importFromDirectory(sourceDir, detectedAutomatically);
  }

  public async importFromDirectory(
    sourceDir: string,
    detectedAutomatically = false
  ): Promise<HolyricsImportResult> {
    const result: HolyricsImportResult = {
      ok: true,
      sourcePath: sourceDir,
      detectedAutomatically,
      imagesImported: 0,
      videosImported: 0,
      appearancesApplied: 0,
      songsImported: 0,
      biblesImported: 0,
      bibleNames: [],
      skippedDuplicates: 0,
      warnings: [],
      message: '',
    };

    try {
      this.report('scanning', `Analisando arquivos em ${path.basename(sourceDir)}...`, 12);
      const allFiles = await scanDirectoryRecursive(sourceDir);

      if (allFiles.length === 0) {
        result.ok = false;
        result.message = 'Nenhum arquivo encontrado na pasta selecionada.';
        this.report('done', result.message, 100);
        return result;
      }

      // 1) Imagens, vídeos e fundos
      this.report('media', 'Importando imagens, vídeos e fundos...', 25);
      const mediaLookup = await this.importMediaFiles(allFiles, result);

      // 2) Edições de imagens, vídeos, fundos e temas
      this.report('appearances', 'Aplicando edições de imagens, vídeos e temas...', 52);
      await this.importMediaAppearances(allFiles, mediaLookup, result);

      // 3) Letras e músicas (.json, .mufl, .xml, .txt, .sqlite/.db)
      this.report('songs', 'Importando letras e músicas...', 72);
      await this.importSongs(allFiles, result);

      // 4) Linguagens / versões da Bíblia (.xml Zefania, .json, .sqlite/.db)
      this.report('bibles', 'Importando traduções da Bíblia...', 88);
      await this.importBibles(allFiles, result);

      const parts: string[] = [];
      if (result.imagesImported > 0) parts.push(`${result.imagesImported} imagem(ns)`);
      if (result.videosImported > 0) parts.push(`${result.videosImported} vídeo(s)`);
      if (result.appearancesApplied > 0) parts.push(`${result.appearancesApplied} edição(ões) de mídia`);
      if (result.songsImported > 0) parts.push(`${result.songsImported} letra(s)`);
      if (result.biblesImported > 0) parts.push(`${result.biblesImported} Bíblia(s)`);

      if (parts.length > 0) {
        result.message = `Importação concluída: ${parts.join(', ')}.`;
      } else if (result.skippedDuplicates > 0) {
        result.message = `Todos os itens compatíveis já estavam importados (${result.skippedDuplicates} já existentes).`;
      } else {
        result.message =
          'Nenhum arquivo compatível foi importado desta pasta. Verifique se ela contém arquivos de mídia, músicas ou Bíblias do Holyrics.';
      }

      this.report('done', result.message, 100);
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro inesperado ao importar do Holyrics.';
      result.ok = false;
      result.message = msg;
      this.report('error', msg, 100);
      return result;
    }
  }

  private async importMediaFiles(
    allFiles: ScannedFile[],
    result: HolyricsImportResult
  ): Promise<Map<string, MediaItem>> {
    const existingMedia = this.db.listMedia();
    const existingKeys = new Set<string>();
    const mediaLookup = new Map<string, MediaItem>();

    const registerLookup = (item: MediaItem, originalFileName?: string) => {
      const stem = normalizeForSearch(item.name);
      if (stem) mediaLookup.set(stem, item);
      if (originalFileName) {
        mediaLookup.set(normalizeForSearch(originalFileName), item);
        mediaLookup.set(normalizeFileStem(originalFileName), item);
      }
      if (item.file_path) {
        mediaLookup.set(normalizeForSearch(path.basename(item.file_path)), item);
      }
    };

    for (const item of existingMedia) {
      existingKeys.add(`${item.kind}::${normalizeForSearch(item.name)}`);
      registerLookup(item);
    }

    const mediaDir = this.mediaService.getMediaDirectory();
    await fs.promises.mkdir(mediaDir, { recursive: true });

    for (const file of allFiles) {
      const mediaKind = detectMediaKindByExtension(file.fullPath);
      if (!mediaKind) continue;

      const baseFileName = path.basename(file.fullPath);
      const baseLower = baseFileName.toLowerCase();
      const inMediaFolder = file.dirSegments.length === 0 || hasAnySegment(file.dirSegments, MEDIA_HINT_DIRS);

      // Evita importar ícones/miniaturas minúsculas do próprio software Holyrics
      if (mediaKind === 'image') {
        if (file.size < 2048 && !inMediaFolder) continue;
        if (!inMediaFolder && /^(favicon|icon|logo_app|splash|btn_|ico_)/i.test(baseLower)) continue;
      }

      const displayName = path.basename(file.fullPath, file.ext).trim() || 'Mídia Holyrics';
      const dedupeKey = `${mediaKind}::${normalizeForSearch(displayName)}`;

      if (existingKeys.has(dedupeKey)) {
        result.skippedDuplicates++;
        const existingItem = mediaLookup.get(normalizeForSearch(displayName));
        if (existingItem) {
          registerLookup(existingItem, baseFileName);
        }
        continue;
      }

      const id = crypto.randomUUID();
      const destPath = path.join(mediaDir, `${id}${file.ext}`);
      try {
        await fs.promises.copyFile(file.fullPath, destPath);
        const saved = this.db.addMedia({
          id,
          kind: mediaKind,
          name: displayName,
          file_path: destPath,
          mime_type: getMimeType(destPath),
        });
        existingKeys.add(dedupeKey);
        registerLookup(saved, baseFileName);
        if (mediaKind === 'image') result.imagesImported++;
        else result.videosImported++;
      } catch {
        // Ignora arquivo bloqueado/corrompido
      }
    }

    return mediaLookup;
  }

  private async importMediaAppearances(
    allFiles: ScannedFile[],
    mediaLookup: Map<string, MediaItem>,
    result: HolyricsImportResult
  ): Promise<void> {
    const themeExtensions = new Set(['.json', '.theme', '.properties', '.cfg', '.xml']);
    const updatedMediaIds = new Set<string>();

    for (const file of allFiles) {
      if (!themeExtensions.has(file.ext)) continue;
      if (file.size === 0 || file.size > 2 * 1024 * 1024) continue;

      const inThemeOrMedia =
        file.dirSegments.length === 0 || hasAnySegment(file.dirSegments, THEME_HINT_DIRS);
      const isSidecar = mediaLookup.has(
        normalizeFileStem(file.fullPath).replace(/(\.appearance|\.config|\.theme|\.settings)$/i, '')
      );
      if (!inThemeOrMedia && !isSidecar) continue;

      let content: string;
      try {
        content = await fs.promises.readFile(file.fullPath, 'utf8');
      } catch {
        continue;
      }

      // Ignora XMLs de Bíblia ou de música (tratados nas etapas específicas)
      if (file.ext === '.xml' && /<(xmlbible|song)\b/i.test(content)) continue;

      const parsedThemes = parseHolyricsThemeAppearance(content, path.basename(file.fullPath));
      for (const entry of parsedThemes) {
        let matchedMedia: MediaItem | undefined;
        for (const hint of entry.targetMediaHints) {
          const normalizedFull = normalizeForSearch(path.basename(hint.replace(/\\/g, '/')));
          const normalizedStem = normalizeFileStem(hint.replace(/\\/g, '/'));
          matchedMedia =
            mediaLookup.get(normalizedFull) ??
            mediaLookup.get(normalizedStem) ??
            mediaLookup.get(normalizeForSearch(hint));
          if (matchedMedia) break;
        }

        if (matchedMedia) {
          const merged: MediaAppearanceConfig = {
            ...(matchedMedia.appearance ?? {}),
            ...entry.appearance,
          };
          const updated = this.db.updateMediaAppearance(matchedMedia.id, merged);
          if (updated) {
            mediaLookup.set(normalizeForSearch(updated.name), updated);
            if (!updatedMediaIds.has(updated.id)) {
              updatedMediaIds.add(updated.id);
              result.appearancesApplied++;
            }
          }
        }
      }
    }
  }

  private async importSongs(
    allFiles: ScannedFile[],
    result: HolyricsImportResult
  ): Promise<void> {
    const existingSongs = this.db.listSongs();
    const existingKeys = new Set<string>(
      existingSongs.map((s) => `${normalizeKey(s.title)}::${normalizeKey(s.artist)}`)
    );
    const toImport: SongInput[] = [];

    const collectSongs = (candidates: SongInput[]) => {
      for (const song of candidates) {
        const key = `${normalizeKey(song.title)}::${normalizeKey(song.artist ?? '')}`;
        if (!song.title.trim() || song.slides.length === 0) continue;
        if (existingKeys.has(key)) {
          result.skippedDuplicates++;
          continue;
        }
        existingKeys.add(key);
        toImport.push(song);
      }
    };

    for (const file of allFiles) {
      if (file.size === 0 || file.size > 40 * 1024 * 1024) continue;
      const baseName = path.basename(file.fullPath, file.ext);

      if (file.ext === '.mufl' || file.ext === '.hly') {
        try {
          const buf = await fs.promises.readFile(file.fullPath);
          // Caso seja um pacote ZIP interno (comum em exportações .mufl do Holyrics)
          if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b) {
            const entries = extractZipTextEntries(buf);
            for (const entry of entries) {
              const entryStem = path.basename(entry.name, path.extname(entry.name));
              const trimmed = entry.content.trim();
              if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                try {
                  collectSongs(parseHolyricsSongsFromJson(JSON.parse(trimmed), entryStem));
                } catch {
                  // Ignora entrada JSON que não seja música
                }
              } else if (trimmed.startsWith('<')) {
                const xmlSong = parseOpenLyricsXml(trimmed, entryStem);
                if (xmlSong) collectSongs([xmlSong]);
              } else if (trimmed.length > 10) {
                const txtSong = parseHolyricsSongFromText(trimmed, entryStem);
                if (txtSong) collectSongs([txtSong]);
              }
            }
          } else {
            const text = stripBom(buf.toString('utf8')).trim();
            if (text.startsWith('{') || text.startsWith('[')) {
              collectSongs(parseHolyricsSongsFromJson(JSON.parse(text), baseName));
            } else {
              const txtSong = parseHolyricsSongFromText(text, baseName);
              if (txtSong) collectSongs([txtSong]);
            }
          }
        } catch {
          // Ignora .mufl ilegível
        }
        continue;
      }

      if (file.ext === '.json') {
        try {
          const text = stripBom(await fs.promises.readFile(file.fullPath, 'utf8')).trim();
          if (!text.startsWith('{') && !text.startsWith('[')) continue;
          const parsed = JSON.parse(text) as unknown;
          // Evita confundir JSON de Bíblia com músicas
          if (
            Array.isArray(parsed) &&
            parsed.length > 0 &&
            parsed[0] &&
            typeof parsed[0] === 'object' &&
            'chapters' in (parsed[0] as object)
          ) {
            continue;
          }
          collectSongs(parseHolyricsSongsFromJson(parsed, baseName));
        } catch {
          // Ignora JSON que não seja de músicas
        }
        continue;
      }

      if (file.ext === '.xml') {
        try {
          const text = await fs.promises.readFile(file.fullPath, 'utf8');
          if (!/<song[\s>]/i.test(text)) continue;
          const song = parseOpenLyricsXml(text, baseName);
          if (song) collectSongs([song]);
        } catch {
          // Ignora XML inválido
        }
        continue;
      }

      if (file.ext === '.txt') {
        const inSongFolder = hasAnySegment(file.dirSegments, SONG_HINT_DIRS);
        if (!inSongFolder) continue;
        if (/^(readme|license|changelog|log|error)/i.test(baseName)) continue;
        try {
          const text = await fs.promises.readFile(file.fullPath, 'utf8');
          const song = parseHolyricsSongFromText(text, baseName);
          if (song) collectSongs([song]);
        } catch {
          // Ignora txt inacessível
        }
        continue;
      }

      if (file.ext === '.db' || file.ext === '.sqlite' || file.ext === '.sqlite3') {
        const sqlStatic = this.db.getSqlStatic();
        if (!sqlStatic) continue;
        try {
          const songsFromDb = await this.readSongsFromSqlite(file.fullPath, sqlStatic);
          collectSongs(songsFromDb);
        } catch {
          // Ignora banco não-compatível
        }
      }
    }

    if (toImport.length > 0) {
      result.songsImported = this.db.bulkImportSongs(toImport);
    }
  }

  private async readSongsFromSqlite(filePath: string, SQL: SqlJsStatic): Promise<SongInput[]> {
    const buf = await fs.promises.readFile(filePath);
    if (buf.length < 16 || !buf.subarray(0, 16).equals(SQLITE_HEADER)) {
      return [];
    }

    const extDb = new SQL.Database(buf);
    const out: SongInput[] = [];
    try {
      const tablesRes = extDb.exec(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
      );
      const tableNames = (tablesRes[0]?.values ?? []).map((row) => String(row[0]));

      for (const table of tableNames) {
        const infoRes = extDb.exec(`PRAGMA table_info("${table.replace(/"/g, '""')}")`);
        const cols = (infoRes[0]?.values ?? []).map((row) => String(row[1]));
        const lowerCols = cols.map((c) => c.toLowerCase());

        const titleCol = cols[lowerCols.findIndex((c) => ['title', 'titulo', 'name', 'nome'].includes(c))];
        const lyricsCol =
          cols[
            lowerCols.findIndex((c) =>
              ['lyrics', 'lyric', 'letra', 'letras', 'paragraphs', 'text', 'slides_json'].includes(c)
            )
          ];
        if (!titleCol || !lyricsCol) continue;

        const artistCol = cols[lowerCols.findIndex((c) => ['artist', 'artista', 'author', 'autor'].includes(c))];
        const keyCol = cols[lowerCols.findIndex((c) => ['key', 'tom', 'key_signature'].includes(c))];

        const selectCols = [titleCol, lyricsCol, artistCol, keyCol].filter(Boolean) as string[];
        const q = `SELECT ${selectCols.map((c) => `"${c.replace(/"/g, '""')}"`).join(', ')} FROM "${table.replace(/"/g, '""')}" LIMIT 5000`;
        const rowsRes = extDb.exec(q);
        const rows = rowsRes[0]?.values ?? [];

        for (const row of rows) {
          const title = String(row[0] ?? '').trim();
          const rawLyrics = String(row[1] ?? '').trim();
          const artist = artistCol ? String(row[selectCols.indexOf(artistCol)] ?? '').trim() : '';
          const keySignature = keyCol ? String(row[selectCols.indexOf(keyCol)] ?? '').trim() : '';
          if (!title || !rawLyrics) continue;

          if (rawLyrics.startsWith('[') || rawLyrics.startsWith('{')) {
            try {
              const parsed = JSON.parse(rawLyrics);
              const mapped = mapRawSongObject(
                {
                  title,
                  artist,
                  key: keySignature,
                  paragraphs: Array.isArray(parsed) ? parsed : undefined,
                  ...(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}),
                },
                title
              );
              if (mapped) {
                out.push(mapped);
                continue;
              }
            } catch {
              // Cai para parse de texto puro
            }
          }

          const fromText = parseHolyricsSongFromText(rawLyrics, title, artist);
          if (fromText) {
            out.push({ ...fromText, key_signature: keySignature });
          }
        }
      }
    } finally {
      extDb.close();
    }
    return out;
  }

  private async importBibles(
    allFiles: ScannedFile[],
    result: HolyricsImportResult
  ): Promise<void> {
    const existingVersions = new Map(
      this.db.listBibleVersions().map((v) => [v.code.toLowerCase(), v])
    );
    const proprietaryBiblesFound: string[] = [];

    const saveParsedBible = (parsed: ParsedBibleResult) => {
      const codeKey = parsed.code.toLowerCase();
      const existing = existingVersions.get(codeKey);
      const incomingCount = parsed.books.reduce(
        (acc, b) => acc + b.chapters.reduce((cAcc, ch) => cAcc + ch.filter(Boolean).length, 0),
        0
      );
      if (incomingCount === 0) return;
      if (existing && existing.verse_count >= incomingCount) {
        result.skippedDuplicates++;
        return;
      }

      this.db.importBibleData(
        {
          code: parsed.code,
          name: parsed.name,
          language: parsed.language,
          sourceUrl: null,
        },
        parsed.books,
        true
      );
      existingVersions.set(codeKey, {
        code: parsed.code,
        name: parsed.name,
        language: parsed.language,
        installed: true,
        source_url: null,
        verse_count: incomingCount,
      });
      result.biblesImported++;
      result.bibleNames.push(parsed.name);
    };

    for (const file of allFiles) {
      if (file.size === 0 || file.size > 40 * 1024 * 1024) continue;
      const fileName = path.basename(file.fullPath);
      const inBibleFolder = hasAnySegment(file.dirSegments, BIBLE_HINT_DIRS);

      if (file.ext === '.xml') {
        try {
          const text = await fs.promises.readFile(file.fullPath, 'utf8');
          if (!/<xmlbible\b/i.test(text)) continue;
          const parsed = parseZefaniaBibleXml(text, fileName);
          if (parsed) saveParsedBible(parsed);
        } catch {
          // Ignora XML inválido
        }
        continue;
      }

      if (file.ext === '.json') {
        try {
          const text = stripBom(await fs.promises.readFile(file.fullPath, 'utf8')).trim();
          if (!text.startsWith('[') && !text.startsWith('{')) continue;
          if (!text.includes('"chapters"')) continue;
          const parsed = parseBibleJsonContent(JSON.parse(text), fileName);
          if (parsed) saveParsedBible(parsed);
        } catch {
          // Ignora JSON inválido
        }
        continue;
      }

      if (file.ext === '.sqlite' || file.ext === '.db' || file.ext === '.bbl' || file.ext === '.hb') {
        const sqlStatic = this.db.getSqlStatic();
        if (sqlStatic) {
          try {
            const parsed = await this.readBibleFromSqlite(file.fullPath, sqlStatic);
            if (parsed) {
              saveParsedBible(parsed);
              continue;
            }
          } catch {
            // Cai na checagem de binário proprietário
          }
        }
        if (inBibleFolder && (file.ext === '.hb' || file.ext === '.bbl')) {
          proprietaryBiblesFound.push(path.basename(fileName, file.ext));
        }
      }
    }

    if (proprietaryBiblesFound.length > 0) {
      result.warnings.push(
        `Bíblias em formato binário fechado do Holyrics (${proprietaryBiblesFound.slice(0, 5).join(', ')}): exporte em XML Zefania ou instale em 1 clique no menu Catálogo.`
      );
    }
  }

  private async readBibleFromSqlite(
    filePath: string,
    SQL: SqlJsStatic
  ): Promise<ParsedBibleResult | null> {
    const buf = await fs.promises.readFile(filePath);
    if (buf.length < 16 || !buf.subarray(0, 16).equals(SQLITE_HEADER)) {
      return null;
    }

    const extDb = new SQL.Database(buf);
    try {
      const tablesRes = extDb.exec(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
      );
      const tableNames = (tablesRes[0]?.values ?? []).map((row) => String(row[0]));

      for (const table of tableNames) {
        const infoRes = extDb.exec(`PRAGMA table_info("${table.replace(/"/g, '""')}")`);
        const cols = (infoRes[0]?.values ?? []).map((row) => String(row[1]));
        const lowerCols = cols.map((c) => c.toLowerCase());

        const bookCol =
          cols[lowerCols.findIndex((c) => ['book', 'book_id', 'book_number', 'book_index', 'livro'].includes(c))];
        const chapterCol = cols[lowerCols.findIndex((c) => ['chapter', 'capitulo', 'cap'].includes(c))];
        const verseCol = cols[lowerCols.findIndex((c) => ['verse', 'versiculo', 'ver'].includes(c))];
        const textCol = cols[lowerCols.findIndex((c) => ['text', 'texto', 'scripture'].includes(c))];

        if (!bookCol || !chapterCol || !verseCol || !textCol) continue;

        const q = `SELECT "${bookCol}", "${chapterCol}", "${verseCol}", "${textCol}" FROM "${table.replace(/"/g, '""')}" ORDER BY "${bookCol}" ASC, "${chapterCol}" ASC, "${verseCol}" ASC`;
        const rowsRes = extDb.exec(q);
        const rows = rowsRes[0]?.values ?? [];
        if (rows.length === 0) continue;

        const minBook = Math.min(...rows.map((r) => Number(r[0] ?? 1)));
        const bookOffset = minBook === 0 ? 0 : 1;

        const booksMap = new Map<number, string[][]>();
        for (const row of rows) {
          const bIdx = Math.max(0, Number(row[0]) - bookOffset);
          const cNum = Math.max(1, Number(row[1]));
          const vNum = Math.max(1, Number(row[2]));
          const text = String(row[3] ?? '').trim();
          if (!text) continue;

          let chapters = booksMap.get(bIdx);
          if (!chapters) {
            chapters = [];
            booksMap.set(bIdx, chapters);
          }
          while (chapters.length < cNum) chapters.push([]);
          const verses = chapters[cNum - 1];
          while (verses.length < vNum) verses.push('');
          verses[vNum - 1] = text;
        }

        if (booksMap.size === 0) continue;

        const maxIdx = Math.max(...booksMap.keys());
        const books: RawBibleBookJson[] = [];
        for (let i = 0; i <= maxIdx; i++) {
          const canonical = CANONICAL_PT_BOOKS[i];
          books.push({
            abbrev: canonical?.abbrev || `b${i + 1}`,
            name: canonical?.name || `Livro ${i + 1}`,
            chapters: booksMap.get(i) ?? [],
          });
        }

        const baseName = path.basename(filePath, path.extname(filePath));
        const code = baseName
          .toLowerCase()
          .replace(/[^a-z0-9_]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 32);

        return {
          code: code || `bible_${Date.now()}`,
          name: baseName.toUpperCase(),
          language: 'pt-BR',
          books,
        };
      }
      return null;
    } finally {
      extDb.close();
    }
  }
}
