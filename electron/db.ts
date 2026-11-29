import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import {
  BUILTIN_GENERATOR_MEDIA,
  CURRENT_LAYOUT_SCHEMA_VERSION,
  DEFAULT_APP_SETTINGS,
  DEFAULT_OUTPUT_PROFILES,
  SEED_SONGS,
  mergeWorkspaceLayout,
  sanitizeMediaAppearance,
} from '../src/shared/defaults';
import type {
  AppSettings,
  BibleBookInfo,
  BibleVerse,
  BibleVersion,
  MediaAppearanceConfig,
  MediaItem,
  OutputKind,
  OutputProfile,
  OutputProfilesMap,
  ScheduleItem,
  ScheduleItemInput,
  Song,
  SongInput,
  SongSlide,
} from '../src/shared/types';

export interface RawBibleBookJson {
  abbrev: string;
  name?: string;
  chapters: string[][];
}

// Mapa canônico dos 66 livros em português (fallback caso o JSON não tenha campo `name`)
export const CANONICAL_PT_BOOKS: Array<{ abbrev: string; name: string }> = [
  { abbrev: 'gn', name: 'Gênesis' },
  { abbrev: 'ex', name: 'Êxodo' },
  { abbrev: 'lv', name: 'Levítico' },
  { abbrev: 'nm', name: 'Números' },
  { abbrev: 'dt', name: 'Deuteronômio' },
  { abbrev: 'js', name: 'Josué' },
  { abbrev: 'jz', name: 'Juízes' },
  { abbrev: 'rt', name: 'Rute' },
  { abbrev: '1sm', name: '1 Samuel' },
  { abbrev: '2sm', name: '2 Samuel' },
  { abbrev: '1rs', name: '1 Reis' },
  { abbrev: '2rs', name: '2 Reis' },
  { abbrev: '1cr', name: '1 Crônicas' },
  { abbrev: '2cr', name: '2 Crônicas' },
  { abbrev: 'ed', name: 'Esdras' },
  { abbrev: 'ne', name: 'Neemias' },
  { abbrev: 'et', name: 'Ester' },
  { abbrev: 'job', name: 'Jó' },
  { abbrev: 'sl', name: 'Salmos' },
  { abbrev: 'pv', name: 'Provérbios' },
  { abbrev: 'ec', name: 'Eclesiastes' },
  { abbrev: 'ct', name: 'Cânticos' },
  { abbrev: 'is', name: 'Isaías' },
  { abbrev: 'jr', name: 'Jeremias' },
  { abbrev: 'lm', name: 'Lamentações' },
  { abbrev: 'ez', name: 'Ezequiel' },
  { abbrev: 'dn', name: 'Daniel' },
  { abbrev: 'os', name: 'Oséias' },
  { abbrev: 'jl', name: 'Joel' },
  { abbrev: 'am', name: 'Amós' },
  { abbrev: 'ob', name: 'Obadias' },
  { abbrev: 'jn', name: 'Jonas' },
  { abbrev: 'mq', name: 'Miquéias' },
  { abbrev: 'na', name: 'Naum' },
  { abbrev: 'hc', name: 'Habacuque' },
  { abbrev: 'sf', name: 'Sofonias' },
  { abbrev: 'ag', name: 'Ageu' },
  { abbrev: 'zc', name: 'Zacarias' },
  { abbrev: 'ml', name: 'Malaquias' },
  { abbrev: 'mt', name: 'Mateus' },
  { abbrev: 'mc', name: 'Marcos' },
  { abbrev: 'lc', name: 'Lucas' },
  { abbrev: 'jo', name: 'João' },
  { abbrev: 'at', name: 'Atos' },
  { abbrev: 'rm', name: 'Romanos' },
  { abbrev: '1co', name: '1 Coríntios' },
  { abbrev: '2co', name: '2 Coríntios' },
  { abbrev: 'gl', name: 'Gálatas' },
  { abbrev: 'ef', name: 'Efésios' },
  { abbrev: 'fp', name: 'Filipenses' },
  { abbrev: 'cl', name: 'Colossenses' },
  { abbrev: '1ts', name: '1 Tessalonicenses' },
  { abbrev: '2ts', name: '2 Tessalonicenses' },
  { abbrev: '1tm', name: '1 Timóteo' },
  { abbrev: '2tm', name: '2 Timóteo' },
  { abbrev: 'tt', name: 'Tito' },
  { abbrev: 'fm', name: 'Filemom' },
  { abbrev: 'hb', name: 'Hebreus' },
  { abbrev: 'tg', name: 'Tiago' },
  { abbrev: '1pe', name: '1 Pedro' },
  { abbrev: '2pe', name: '2 Pedro' },
  { abbrev: '1jo', name: '1 João' },
  { abbrev: '2jo', name: '2 João' },
  { abbrev: '3jo', name: '3 João' },
  { abbrev: 'jd', name: 'Judas' },
  { abbrev: 'ap', name: 'Apocalipse' },
];

export function stripBom(raw: string): string {
  return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
}

export function normalizeForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function resolveSqlWasmPath(): string {
  // Em produção com asarUnpack, sql-wasm.wasm fica em app.asar.unpacked
  const candidates = [
    path.join(process.resourcesPath || '', 'app.asar.unpacked', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
    path.join(app.getAppPath(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
    path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
    path.join(__dirname, '..', '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
  ];

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  // Último fallback via require.resolve
  return require.resolve('sql.js/dist/sql-wasm.wasm');
}

export function resolveBundledBiblePath(filename = 'pt_acf.json'): string | null {
  const candidates = [
    path.join(process.resourcesPath || '', 'bibles', filename),
    path.join(app.getAppPath(), 'resources', 'bibles', filename),
    path.join(process.cwd(), 'resources', 'bibles', filename),
    path.join(__dirname, '..', '..', 'resources', 'bibles', filename),
  ];

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export class DatabaseService {
  private SQL: SqlJsStatic | null = null;
  private db: Database | null = null;
  private dbPath = '';
  private persistTimer: NodeJS.Timeout | null = null;
  private readonly persistDebounceMs = 1350;
  private persistInFlight = false;
  private persistPending = false;
  private dirty = false;

  // Caches em memória (invalidados em writes) para evitar sobrecarga de CPU/RAM em PCs fracos
  private appSettingsCache: AppSettings | null = null;
  private outputProfilesCache: OutputProfilesMap | null = null;
  private mediaListCache: MediaItem[] | null = null;
  private mediaByIdCache = new Map<string, MediaItem>();
  private songsCache: Array<{ song: Song; searchBlob: string }> | null = null;
  private songsByIdCache = new Map<string, Song>();
  private bibleVersionsCache: BibleVersion[] | null = null;
  private bibleBooksCache = new Map<string, BibleBookInfo[]>();
  private bibleChapterCache = new Map<string, BibleVerse[]>();
  private readonly maxCachedChapters = 64;
  private scheduleCache: ScheduleItem[] | null = null;

  public getDbPath(): string {
    return this.dbPath;
  }

  public getSqlStatic(): SqlJsStatic | null {
    return this.SQL;
  }

  private invalidateAllCaches(): void {
    this.appSettingsCache = null;
    this.outputProfilesCache = null;
    this.mediaListCache = null;
    this.mediaByIdCache.clear();
    this.songsCache = null;
    this.songsByIdCache.clear();
    this.bibleVersionsCache = null;
    this.bibleBooksCache.clear();
    this.bibleChapterCache.clear();
    this.scheduleCache = null;
  }

  private invalidateSongsCache(): void {
    this.songsCache = null;
    this.songsByIdCache.clear();
  }

  private invalidateMediaCache(): void {
    this.mediaListCache = null;
    this.mediaByIdCache.clear();
  }

  private invalidateScheduleCache(): void {
    this.scheduleCache = null;
  }

  private invalidateBibleCache(versionCode?: string): void {
    this.bibleVersionsCache = null;
    if (versionCode) {
      this.bibleBooksCache.delete(versionCode);
      const prefix = `${versionCode}:`;
      for (const key of this.bibleChapterCache.keys()) {
        if (key.startsWith(prefix)) {
          this.bibleChapterCache.delete(key);
        }
      }
    } else {
      this.bibleBooksCache.clear();
      this.bibleChapterCache.clear();
    }
  }

  public async init(): Promise<void> {
    const userData = app.getPath('userData');
    fs.mkdirSync(userData, { recursive: true });
    this.dbPath = path.join(userData, 'projection-jesus.sqlite');

    const wasmPath = resolveSqlWasmPath();
    const wasmBinary = fs.readFileSync(wasmPath);

    this.SQL = await initSqlJs({
      wasmBinary: wasmBinary.buffer.slice(
        wasmBinary.byteOffset,
        wasmBinary.byteOffset + wasmBinary.byteLength
      ),
    });

    const dbFileExisted = fs.existsSync(this.dbPath);
    if (dbFileExisted) {
      const existing = fs.readFileSync(this.dbPath);
      this.db = new this.SQL.Database(existing);
    } else {
      this.db = new this.SQL.Database();
    }

    this.createSchema();
    const seededChanges = this.seedDefaults();
    // Evita exportar/gravar 10–40MB síncronos no boot quando o banco já existia sem alterações
    if (!dbFileExisted || seededChanges || this.dirty) {
      this.persistNow();
    }
  }

  private getDb(): Database {
    if (!this.db) {
      throw new Error('Banco de dados ainda não inicializado.');
    }
    return this.db;
  }

  private createSchema(): void {
    const db = this.getDb();
    db.run(`
      CREATE TABLE IF NOT EXISTS songs (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        artist TEXT NOT NULL DEFAULT '',
        key_signature TEXT NOT NULL DEFAULT '',
        tags_json TEXT NOT NULL DEFAULT '[]',
        slides_json TEXT NOT NULL DEFAULT '[]',
        background_media_id TEXT,
        source TEXT NOT NULL DEFAULT 'manual',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_songs_title ON songs(title);
      CREATE INDEX IF NOT EXISTS idx_songs_title_nocase ON songs(title COLLATE NOCASE);
      CREATE INDEX IF NOT EXISTS idx_songs_source ON songs(source);

      CREATE TABLE IF NOT EXISTS bible_versions (
        code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        language TEXT NOT NULL DEFAULT 'pt-BR',
        installed INTEGER NOT NULL DEFAULT 1,
        source_url TEXT,
        verse_count INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS bible_verses (
        version_code TEXT NOT NULL,
        book_abbrev TEXT NOT NULL,
        book_name TEXT NOT NULL,
        book_index INTEGER NOT NULL,
        chapter INTEGER NOT NULL,
        verse INTEGER NOT NULL,
        text TEXT NOT NULL,
        text_norm TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (version_code, book_index, chapter, verse)
      );

      CREATE INDEX IF NOT EXISTS idx_bible_lookup
        ON bible_verses(version_code, book_index, chapter, verse);
      CREATE INDEX IF NOT EXISTS idx_bible_book_chapter
        ON bible_verses(version_code, book_index, chapter);
      CREATE INDEX IF NOT EXISTS idx_bible_version
        ON bible_verses(version_code);

      CREATE TABLE IF NOT EXISTS media_items (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        file_path TEXT,
        mime_type TEXT,
        generator_id TEXT,
        generator_config_json TEXT,
        appearance_json TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_media_kind_created
        ON media_items(kind, created_at);

      CREATE TABLE IF NOT EXISTS schedule_items (
        id TEXT PRIMARY KEY,
        position INTEGER NOT NULL,
        kind TEXT NOT NULL,
        ref_id TEXT,
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL DEFAULT '',
        payload_json TEXT NOT NULL DEFAULT '{}'
      );

      CREATE INDEX IF NOT EXISTS idx_schedule_pos ON schedule_items(position);

      CREATE TABLE IF NOT EXISTS output_profiles (
        kind TEXT PRIMARY KEY,
        profile_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );
    `);

    // Migração segura para bancos existentes: garante coluna appearance_json em media_items
    const mediaColumns = this.queryAll<{ name: string }>('PRAGMA table_info(media_items)');
    const hasAppearanceColumn = mediaColumns.some((col) => String(col.name) === 'appearance_json');
    if (!hasAppearanceColumn) {
      db.run('ALTER TABLE media_items ADD COLUMN appearance_json TEXT');
      this.dirty = true;
    }
  }

  // Persistência atômica síncrona (reservada para primeira criação no init e flush seguro em close/before-quit)
  public persistNow(): void {
    if (!this.db || !this.dbPath) return;
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    const data = this.db.export();
    const tmpPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(data));
    fs.renameSync(tmpPath, this.dbPath);
    this.dirty = false;
    this.persistPending = false;
  }

  // Persistência assíncrona com trava de concorrência (evita travar a main thread com I/O síncrono)
  public async persistAsync(): Promise<void> {
    if (!this.db || !this.dbPath) return;
    if (!this.dirty && !this.persistPending) return;
    if (this.persistInFlight) {
      this.persistPending = true;
      return;
    }
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }

    this.persistInFlight = true;
    this.dirty = false;
    this.persistPending = false;

    try {
      const data = this.db.export();
      const tmpPath = `${this.dbPath}.tmp`;
      await fs.promises.writeFile(tmpPath, Buffer.from(data));
      await fs.promises.rename(tmpPath, this.dbPath);
    } catch (err) {
      this.dirty = true;
      console.error('[DB] Erro ao persistir banco de forma assíncrona:', err);
    } finally {
      this.persistInFlight = false;
      if ((this.dirty || this.persistPending) && this.db) {
        this.persistPending = false;
        this.schedulePersist();
      }
    }
  }

  // Trailing debounce (1350ms): agrupa rajadas de cliques/edições/sliders antes de exportar o buffer WASM
  public schedulePersist(): void {
    this.dirty = true;
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
    }
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.persistAsync();
    }, this.persistDebounceMs);
  }

  public close(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (this.dirty || this.persistPending) {
      try {
        this.persistNow();
      } catch (err) {
        console.error('[DB] Erro ao persistir banco no encerramento:', err);
      }
    }
    this.invalidateAllCaches();
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  private seedDefaults(): boolean {
    let mutated = false;

    // 1. Configurações iniciais
    const existingSettings = this.getSettingRaw('app_settings');
    if (!existingSettings) {
      this.setSettingRaw('app_settings', DEFAULT_APP_SETTINGS);
      mutated = true;
    }

    // 2. Perfis de saída padrão (main, stage, overlay)
    const db = this.getDb();
    for (const kind of ['main', 'stage', 'overlay'] as OutputKind[]) {
      const existing = this.queryOne<{ kind: string }>(
        'SELECT kind FROM output_profiles WHERE kind = ?',
        [kind]
      );
      if (!existing) {
        db.run('INSERT INTO output_profiles (kind, profile_json) VALUES (?, ?)', [
          kind,
          JSON.stringify(DEFAULT_OUTPUT_PROFILES[kind]),
        ]);
        mutated = true;
      }
    }

    // 3. Fundos procedurais embutidos (4 geradores)
    for (const item of BUILTIN_GENERATOR_MEDIA) {
      const exists = this.queryOne<{ id: string }>(
        'SELECT id FROM media_items WHERE id = ?',
        [item.id]
      );
      if (!exists) {
        db.run(
          `INSERT INTO media_items (id, kind, name, file_path, mime_type, generator_id, generator_config_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.id,
            item.kind,
            item.name,
            null,
            null,
            item.generator_id,
            JSON.stringify(item.generator_config),
            item.created_at,
          ]
        );
        mutated = true;
      }
    }

    // 4. 3 músicas de exemplo (apenas se a biblioteca estiver vazia)
    const songCount = this.queryScalar<number>('SELECT COUNT(*) FROM songs') ?? 0;
    if (songCount === 0) {
      for (const seedSong of SEED_SONGS) {
        this.saveSong(seedSong, false);
      }
      mutated = true;
    }

    // 5. Bíblia base embutida PT-BR (ACF) se ainda não estiver instalada
    const hasAcf = this.queryOne<{ code: string; verse_count: number }>(
      'SELECT code, verse_count FROM bible_versions WHERE code = ?',
      ['pt_acf']
    );
    if (!hasAcf || hasAcf.verse_count === 0) {
      const bundledPath = resolveBundledBiblePath('pt_acf.json');
      if (bundledPath) {
        try {
          const raw = stripBom(fs.readFileSync(bundledPath, 'utf8'));
          const parsed = JSON.parse(raw) as RawBibleBookJson[];
          this.importBibleData(
            {
              code: 'pt_acf',
              name: 'Almeida Corrigida Fiel (ACF)',
              language: 'pt-BR',
              sourceUrl: 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/pt_acf.json',
            },
            parsed,
            false
          );
          mutated = true;
        } catch (err) {
          console.error('[DB] Falha ao importar Bíblia padrão pt_acf.json:', err);
        }
      }
    }

    if (mutated) {
      this.invalidateAllCaches();
    }
    return mutated;
  }

  // Helpers internos de consulta SQL
  private queryAll<T = Record<string, unknown>>(
    sql: string,
    params: Array<string | number | Uint8Array | null> = []
  ): T[] {
    const db = this.getDb();
    const stmt = db.prepare(sql);
    const rows: T[] = [];
    try {
      stmt.bind(params);
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as unknown as T);
      }
    } finally {
      stmt.free();
    }
    return rows;
  }

  private queryOne<T = Record<string, unknown>>(
    sql: string,
    params: Array<string | number | Uint8Array | null> = []
  ): T | null {
    const rows = this.queryAll<T>(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  private queryScalar<T = number>(
    sql: string,
    params: Array<string | number | Uint8Array | null> = []
  ): T | null {
    const db = this.getDb();
    const stmt = db.prepare(sql);
    try {
      stmt.bind(params);
      if (stmt.step()) {
        const vals = stmt.get();
        return (vals[0] as unknown as T) ?? null;
      }
      return null;
    } finally {
      stmt.free();
    }
  }

  // ======================== APP SETTINGS ========================

  private getSettingRaw<T>(key: string): T | null {
    const row = this.queryOne<{ value_json: string }>(
      'SELECT value_json FROM app_settings WHERE key = ?',
      [key]
    );
    if (!row) return null;
    try {
      return JSON.parse(row.value_json) as T;
    } catch {
      return null;
    }
  }

  private setSettingRaw(key: string, value: unknown): void {
    const db = this.getDb();
    db.run(
      'INSERT OR REPLACE INTO app_settings (key, value_json) VALUES (?, ?)',
      [key, JSON.stringify(value)]
    );
    if (key === 'app_settings') {
      this.appSettingsCache = null;
    }
  }

  public getAppSettings(): AppSettings {
    if (!this.appSettingsCache) {
      const stored = this.getSettingRaw<Partial<AppSettings>>('app_settings') ?? {};
      const storedLayout = stored.workspaceLayout;
      const needsLayoutMigration = Boolean(
        storedLayout &&
          (storedLayout.layoutSchemaVersion === undefined ||
            Number(storedLayout.layoutSchemaVersion) < CURRENT_LAYOUT_SCHEMA_VERSION)
      );
      const mergedLayout = mergeWorkspaceLayout(storedLayout);

      const resolved: AppSettings = {
        ...DEFAULT_APP_SETTINGS,
        ...stored,
        overlayEnabled: stored.overlayEnabled ?? false,
        outputsLocked: stored.outputsLocked ?? false,
        workspaceLayout: mergedLayout,
      };

      if (needsLayoutMigration) {
        // Persiste migração única v1 -> v2 para preservar futuras alterações do usuário
        this.setSettingRaw('app_settings', resolved);
        this.schedulePersist();
      }

      this.appSettingsCache = resolved;
    }
    return {
      ...this.appSettingsCache,
      workspaceLayout: this.appSettingsCache.workspaceLayout
        ? { ...this.appSettingsCache.workspaceLayout }
        : undefined,
    };
  }

  public updateAppSettings(patch: Partial<AppSettings>): AppSettings {
    const current = this.getAppSettings();
    const merged: AppSettings = {
      ...current,
      ...patch,
      overlayEnabled: patch.overlayEnabled ?? current.overlayEnabled,
      outputsLocked: patch.outputsLocked ?? current.outputsLocked,
      workspaceLayout: patch.workspaceLayout
        ? mergeWorkspaceLayout({
            ...(current.workspaceLayout ?? {}),
            ...patch.workspaceLayout,
            layoutSchemaVersion: CURRENT_LAYOUT_SCHEMA_VERSION,
          })
        : current.workspaceLayout,
    };
    this.setSettingRaw('app_settings', merged);
    this.appSettingsCache = merged;
    this.schedulePersist();
    return this.getAppSettings();
  }

  // ======================== SONGS ========================

  private mapSongRow(row: Record<string, unknown>): Song {
    let tags: string[] = [];
    let slides: SongSlide[] = [];
    try {
      tags = JSON.parse(String(row.tags_json || '[]')) as string[];
    } catch {
      tags = [];
    }
    try {
      slides = JSON.parse(String(row.slides_json || '[]')) as SongSlide[];
    } catch {
      slides = [];
    }
    return {
      id: String(row.id),
      title: String(row.title),
      artist: String(row.artist || ''),
      key_signature: String(row.key_signature || ''),
      tags,
      slides,
      background_media_id: row.background_media_id ? String(row.background_media_id) : null,
      source: (String(row.source || 'manual') as Song['source']),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  private ensureSongsCache(): Array<{ song: Song; searchBlob: string }> {
    if (this.songsCache) return this.songsCache;
    const rows = this.queryAll<Record<string, unknown>>(
      'SELECT * FROM songs ORDER BY title COLLATE NOCASE ASC'
    );
    const entries: Array<{ song: Song; searchBlob: string }> = [];
    this.songsByIdCache.clear();
    for (const r of rows) {
      const song = this.mapSongRow(r);
      const searchBlob = normalizeForSearch(
        [song.title, song.artist, ...song.tags, ...song.slides.map((sl) => sl.text)].join(' ')
      );
      entries.push({ song, searchBlob });
      this.songsByIdCache.set(song.id, song);
    }
    this.songsCache = entries;
    return entries;
  }

  public listSongs(query?: string): Song[] {
    const entries = this.ensureSongsCache();
    if (!query || !query.trim()) {
      return entries.map((e) => e.song);
    }
    const q = normalizeForSearch(query);
    return entries.filter((e) => e.searchBlob.includes(q)).map((e) => e.song);
  }

  public getSong(id: string): Song | null {
    const cached = this.songsByIdCache.get(id);
    if (cached) return cached;
    if (this.songsCache !== null) return null;
    const row = this.queryOne<Record<string, unknown>>('SELECT * FROM songs WHERE id = ?', [id]);
    return row ? this.mapSongRow(row) : null;
  }

  public saveSong(input: SongInput, persist = true): Song {
    const db = this.getDb();
    const now = new Date().toISOString();
    const id = input.id?.trim() || crypto.randomUUID();
    const existing = this.getSong(id);
    const createdAt = existing?.created_at ?? now;

    const song: Song = {
      id,
      title: input.title.trim() || 'Sem título',
      artist: (input.artist ?? existing?.artist ?? '').trim(),
      key_signature: (input.key_signature ?? existing?.key_signature ?? '').trim(),
      tags: input.tags ?? existing?.tags ?? [],
      slides: input.slides.length > 0 ? input.slides : [{ label: 'Slide 1', text: '' }],
      background_media_id:
        input.background_media_id !== undefined
          ? input.background_media_id
          : existing?.background_media_id ?? null,
      source: input.source ?? existing?.source ?? 'manual',
      created_at: createdAt,
      updated_at: now,
    };

    db.run(
      `INSERT OR REPLACE INTO songs
        (id, title, artist, key_signature, tags_json, slides_json, background_media_id, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        song.id,
        song.title,
        song.artist,
        song.key_signature,
        JSON.stringify(song.tags),
        JSON.stringify(song.slides),
        song.background_media_id,
        song.source,
        song.created_at,
        song.updated_at,
      ]
    );

    this.invalidateSongsCache();

    if (persist) {
      this.schedulePersist();
    }
    return song;
  }

  public bulkImportSongs(inputs: SongInput[]): number {
    const db = this.getDb();
    let count = 0;
    db.run('BEGIN TRANSACTION');
    try {
      for (const input of inputs) {
        this.saveSong(input, false);
        count++;
      }
      db.run('COMMIT');
    } catch (err) {
      db.run('ROLLBACK');
      throw err;
    }
    this.invalidateSongsCache();
    this.dirty = true;
    void this.persistAsync();
    return count;
  }

  public deleteSong(id: string): boolean {
    const db = this.getDb();
    db.run('DELETE FROM songs WHERE id = ?', [id]);
    const removed = db.getRowsModified() > 0;
    if (removed) {
      this.invalidateSongsCache();
      this.schedulePersist();
    }
    return removed;
  }

  public countSongsBySource(source: Song['source']): number {
    return (
      this.queryScalar<number>('SELECT COUNT(*) FROM songs WHERE source = ?', [source]) ?? 0
    );
  }

  // ======================== BIBLE ========================

  public importBibleData(
    meta: { code: string; name: string; language: string; sourceUrl: string | null },
    books: RawBibleBookJson[],
    persist = true
  ): number {
    const db = this.getDb();
    let verseCount = 0;

    db.run('BEGIN TRANSACTION');
    try {
      db.run('DELETE FROM bible_verses WHERE version_code = ?', [meta.code]);

      const stmt = db.prepare(
        `INSERT INTO bible_verses
          (version_code, book_abbrev, book_name, book_index, chapter, verse, text, text_norm)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );

      try {
        for (let bIdx = 0; bIdx < books.length; bIdx++) {
          const book = books[bIdx];
          const canonical = CANONICAL_PT_BOOKS[bIdx];
          const bookAbbrev = (book.abbrev || canonical?.abbrev || `b${bIdx + 1}`).toLowerCase();
          const bookName = (book.name || canonical?.name || bookAbbrev).trim();
          const chapters = Array.isArray(book.chapters) ? book.chapters : [];

          for (let cIdx = 0; cIdx < chapters.length; cIdx++) {
            const verses = Array.isArray(chapters[cIdx]) ? chapters[cIdx] : [];
            for (let vIdx = 0; vIdx < verses.length; vIdx++) {
              const text = String(verses[vIdx] ?? '').trim();
              if (!text) continue;
              stmt.run([
                meta.code,
                bookAbbrev,
                bookName,
                bIdx,
                cIdx + 1,
                vIdx + 1,
                text,
                normalizeForSearch(text),
              ]);
              verseCount++;
            }
          }
        }
      } finally {
        stmt.free();
      }

      db.run(
        `INSERT OR REPLACE INTO bible_versions
          (code, name, language, installed, source_url, verse_count)
         VALUES (?, ?, ?, 1, ?, ?)`,
        [meta.code, meta.name, meta.language, meta.sourceUrl, verseCount]
      );

      db.run('COMMIT');
    } catch (err) {
      db.run('ROLLBACK');
      throw err;
    }

    this.invalidateBibleCache(meta.code);

    if (persist) {
      this.dirty = true;
      void this.persistAsync();
    }
    return verseCount;
  }

  public listBibleVersions(): BibleVersion[] {
    if (this.bibleVersionsCache) {
      return this.bibleVersionsCache;
    }
    const rows = this.queryAll<Record<string, unknown>>(
      'SELECT code, name, language, installed, source_url, verse_count FROM bible_versions ORDER BY code ASC'
    );
    this.bibleVersionsCache = rows.map((r) => ({
      code: String(r.code),
      name: String(r.name),
      language: String(r.language),
      installed: Number(r.installed) === 1,
      source_url: r.source_url ? String(r.source_url) : null,
      verse_count: Number(r.verse_count || 0),
    }));
    return this.bibleVersionsCache;
  }

  public deleteBibleVersion(code: string): boolean {
    // Impede apagar a última versão instalada
    const total = this.queryScalar<number>('SELECT COUNT(*) FROM bible_versions') ?? 0;
    if (total <= 1) return false;
    const db = this.getDb();
    db.run('BEGIN TRANSACTION');
    try {
      db.run('DELETE FROM bible_verses WHERE version_code = ?', [code]);
      db.run('DELETE FROM bible_versions WHERE code = ?', [code]);
      db.run('COMMIT');
    } catch (err) {
      db.run('ROLLBACK');
      throw err;
    }
    this.invalidateBibleCache(code);
    this.dirty = true;
    void this.persistAsync();
    return true;
  }

  public listBibleBooks(versionCode: string): BibleBookInfo[] {
    const cached = this.bibleBooksCache.get(versionCode);
    if (cached) return cached;

    const rows = this.queryAll<Record<string, unknown>>(
      `SELECT book_index, book_abbrev, book_name, chapter, MAX(verse) AS verses_count
       FROM bible_verses
       WHERE version_code = ?
       GROUP BY book_index, book_abbrev, book_name, chapter
       ORDER BY book_index ASC, chapter ASC`,
      [versionCode]
    );

    const byBook = new Map<number, { abbrev: string; name: string; counts: number[] }>();
    for (const r of rows) {
      const bookIndex = Number(r.book_index);
      const chapter = Math.max(1, Number(r.chapter || 1));
      const versesCount = Math.max(0, Number(r.verses_count || 0));
      let entry = byBook.get(bookIndex);
      if (!entry) {
        entry = {
          abbrev: String(r.book_abbrev),
          name: String(r.book_name),
          counts: [],
        };
        byBook.set(bookIndex, entry);
      }
      while (entry.counts.length < chapter) {
        entry.counts.push(0);
      }
      entry.counts[chapter - 1] = versesCount;
    }

    const books: BibleBookInfo[] = Array.from(byBook.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([book_index, info]) => ({
        book_index,
        book_abbrev: info.abbrev,
        book_name: info.name,
        chapters_count: Math.max(1, info.counts.length),
        chapter_verse_counts: info.counts,
      }));

    this.bibleBooksCache.set(versionCode, books);
    return books;
  }

  public getBookChapterCounts(versionCode: string, bookIndex: number): number[] {
    const books = this.listBibleBooks(versionCode);
    const found = books.find((b) => b.book_index === bookIndex);
    return found?.chapter_verse_counts ?? [];
  }

  public getChapterVerseCount(versionCode: string, bookIndex: number, chapter: number): number {
    if (chapter <= 0) return 0;
    const counts = this.getBookChapterCounts(versionCode, bookIndex);
    return counts[chapter - 1] ?? 0;
  }

  public getBibleChapter(versionCode: string, bookIndex: number, chapter: number): BibleVerse[] {
    const cacheKey = `${versionCode}:${bookIndex}:${chapter}`;
    const cached = this.bibleChapterCache.get(cacheKey);
    if (cached) {
      // Atualiza posição LRU
      this.bibleChapterCache.delete(cacheKey);
      this.bibleChapterCache.set(cacheKey, cached);
      return cached;
    }

    const rows = this.queryAll<Record<string, unknown>>(
      `SELECT version_code, book_abbrev, book_name, book_index, chapter, verse, text
       FROM bible_verses
       WHERE version_code = ? AND book_index = ? AND chapter = ?
       ORDER BY verse ASC`,
      [versionCode, bookIndex, chapter]
    );
    const verses = rows.map((r) => this.mapBibleVerse(r));

    if (this.bibleChapterCache.size >= this.maxCachedChapters) {
      const oldestKey = this.bibleChapterCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.bibleChapterCache.delete(oldestKey);
      }
    }
    this.bibleChapterCache.set(cacheKey, verses);
    return verses;
  }

  public getBibleVerseRange(
    versionCode: string,
    bookIndex: number,
    chapter: number,
    verseStart?: number,
    verseEnd?: number
  ): BibleVerse[] {
    const chapterVerses = this.getBibleChapter(versionCode, bookIndex, chapter);
    if (verseStart === undefined) {
      return chapterVerses;
    }
    const end = verseEnd ?? verseStart;
    return chapterVerses.filter((v) => v.verse >= verseStart && v.verse <= end);
  }

  public searchBibleText(versionCode: string, normalizedQuery: string, limit = 60): BibleVerse[] {
    const tokens = normalizedQuery
      .split(/\s+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (tokens.length === 0) return [];

    const whereClauses = tokens.map(() => 'text_norm LIKE ?').join(' AND ');
    const params: Array<string | number> = [
      versionCode,
      ...tokens.map((t) => `%${t}%`),
      limit,
    ];

    const rows = this.queryAll<Record<string, unknown>>(
      `SELECT version_code, book_abbrev, book_name, book_index, chapter, verse, text
       FROM bible_verses
       WHERE version_code = ? AND ${whereClauses}
       ORDER BY book_index ASC, chapter ASC, verse ASC
       LIMIT ?`,
      params
    );
    return rows.map((r) => this.mapBibleVerse(r));
  }

  private mapBibleVerse(r: Record<string, unknown>): BibleVerse {
    return {
      version_code: String(r.version_code),
      book_abbrev: String(r.book_abbrev),
      book_name: String(r.book_name),
      book_index: Number(r.book_index),
      chapter: Number(r.chapter),
      verse: Number(r.verse),
      text: String(r.text),
    };
  }

  // ======================== MEDIA ========================

  private mapMediaRow(row: Record<string, unknown>): MediaItem {
    const id = String(row.id);
    const kind = String(row.kind) as MediaItem['kind'];
    let generatorConfig = null;
    if (row.generator_config_json) {
      try {
        generatorConfig = JSON.parse(String(row.generator_config_json));
      } catch {
        generatorConfig = null;
      }
    }
    let appearance: MediaAppearanceConfig | null = null;
    if (row.appearance_json) {
      try {
        appearance = sanitizeMediaAppearance(
          JSON.parse(String(row.appearance_json)) as MediaAppearanceConfig
        );
      } catch {
        appearance = null;
      }
    }
    return {
      id,
      kind,
      name: String(row.name),
      file_path: row.file_path ? String(row.file_path) : null,
      mime_type: row.mime_type ? String(row.mime_type) : null,
      generator_id: row.generator_id ? (String(row.generator_id) as MediaItem['generator_id']) : null,
      generator_config: generatorConfig,
      appearance,
      media_url: kind === 'generator' ? null : `pj-media://media/${encodeURIComponent(id)}`,
      created_at: String(row.created_at),
    };
  }

  public listMedia(): MediaItem[] {
    if (this.mediaListCache) return this.mediaListCache;
    const rows = this.queryAll<Record<string, unknown>>(
      `SELECT * FROM media_items
       ORDER BY CASE kind WHEN 'generator' THEN 0 ELSE 1 END ASC, created_at DESC`
    );
    const items = rows.map((r) => this.mapMediaRow(r));
    this.mediaListCache = items;
    this.mediaByIdCache.clear();
    for (const item of items) {
      this.mediaByIdCache.set(item.id, item);
    }
    return items;
  }

  public getMedia(id: string): MediaItem | null {
    const cached = this.mediaByIdCache.get(id);
    if (cached) return cached;
    if (this.mediaListCache !== null) return null;
    const row = this.queryOne<Record<string, unknown>>(
      'SELECT * FROM media_items WHERE id = ?',
      [id]
    );
    if (!row) return null;
    const mapped = this.mapMediaRow(row);
    this.mediaByIdCache.set(mapped.id, mapped);
    return mapped;
  }

  public addMedia(item: {
    id?: string;
    kind: 'video' | 'image';
    name: string;
    file_path: string;
    mime_type: string;
    appearance?: MediaAppearanceConfig | null;
  }): MediaItem {
    const db = this.getDb();
    const id = item.id || crypto.randomUUID();
    const now = new Date().toISOString();
    const sanitizedAppearance = sanitizeMediaAppearance(item.appearance);
    const appearanceJson = sanitizedAppearance ? JSON.stringify(sanitizedAppearance) : null;
    db.run(
      `INSERT INTO media_items (id, kind, name, file_path, mime_type, generator_id, generator_config_json, appearance_json, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
      [id, item.kind, item.name, item.file_path, item.mime_type, appearanceJson, now]
    );
    this.invalidateMediaCache();
    this.schedulePersist();
    return this.getMedia(id)!;
  }

  public updateMediaAppearance(
    id: string,
    appearance: MediaAppearanceConfig | null
  ): MediaItem | null {
    const existing = this.getMedia(id);
    if (!existing) {
      return null;
    }
    const sanitized = sanitizeMediaAppearance(appearance);
    const serialized = sanitized ? JSON.stringify(sanitized) : null;
    const db = this.getDb();
    db.run('UPDATE media_items SET appearance_json = ? WHERE id = ?', [serialized, id]);
    this.invalidateMediaCache();
    this.schedulePersist();
    return this.getMedia(id);
  }

  public deleteMedia(id: string): MediaItem | null {
    const existing = this.getMedia(id);
    if (!existing || existing.kind === 'generator') {
      return null;
    }
    const db = this.getDb();
    db.run('DELETE FROM media_items WHERE id = ?', [id]);
    this.invalidateMediaCache();
    this.schedulePersist();
    return existing;
  }

  // ======================== SCHEDULE ========================

  private mapScheduleRow(row: Record<string, unknown>): ScheduleItem {
    return {
      id: String(row.id),
      position: Number(row.position),
      kind: String(row.kind) as ScheduleItem['kind'],
      ref_id: row.ref_id ? String(row.ref_id) : null,
      title: String(row.title),
      subtitle: String(row.subtitle || ''),
      payload_json: String(row.payload_json || '{}'),
    };
  }

  public listSchedule(): ScheduleItem[] {
    if (this.scheduleCache) return this.scheduleCache;
    const rows = this.queryAll<Record<string, unknown>>(
      'SELECT * FROM schedule_items ORDER BY position ASC'
    );
    this.scheduleCache = rows.map((r) => this.mapScheduleRow(r));
    return this.scheduleCache;
  }

  public addScheduleItem(input: ScheduleItemInput): ScheduleItem {
    const db = this.getDb();
    const id = input.id?.trim() || crypto.randomUUID();
    const maxPos = this.queryScalar<number>('SELECT COALESCE(MAX(position), -1) FROM schedule_items') ?? -1;
    const position = maxPos + 1;
    const item: ScheduleItem = {
      id,
      position,
      kind: input.kind,
      ref_id: input.ref_id ?? null,
      title: input.title.trim() || 'Item do Culto',
      subtitle: (input.subtitle ?? '').trim(),
      payload_json: input.payload_json ?? '{}',
    };
    db.run(
      `INSERT INTO schedule_items (id, position, kind, ref_id, title, subtitle, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        item.id,
        item.position,
        item.kind,
        item.ref_id,
        item.title,
        item.subtitle,
        item.payload_json,
      ]
    );
    this.invalidateScheduleCache();
    this.schedulePersist();
    return item;
  }

  public updateScheduleItem(id: string, patch: Partial<ScheduleItemInput>): ScheduleItem | null {
    const row = this.queryOne<Record<string, unknown>>(
      'SELECT * FROM schedule_items WHERE id = ?',
      [id]
    );
    if (!row) return null;
    const current = this.mapScheduleRow(row);
    const updated: ScheduleItem = {
      ...current,
      kind: patch.kind ?? current.kind,
      ref_id: patch.ref_id !== undefined ? patch.ref_id : current.ref_id,
      title: patch.title !== undefined ? patch.title : current.title,
      subtitle: patch.subtitle !== undefined ? patch.subtitle : current.subtitle,
      payload_json: patch.payload_json !== undefined ? patch.payload_json : current.payload_json,
    };
    const db = this.getDb();
    db.run(
      `UPDATE schedule_items SET kind = ?, ref_id = ?, title = ?, subtitle = ?, payload_json = ? WHERE id = ?`,
      [updated.kind, updated.ref_id, updated.title, updated.subtitle, updated.payload_json, id]
    );
    this.invalidateScheduleCache();
    this.schedulePersist();
    return updated;
  }

  public removeScheduleItem(id: string): boolean {
    const db = this.getDb();
    db.run('DELETE FROM schedule_items WHERE id = ?', [id]);
    const ok = db.getRowsModified() > 0;
    if (ok) {
      this.invalidateScheduleCache();
      // Recompacta posições
      const remaining = this.listSchedule();
      remaining.forEach((item, idx) => {
        db.run('UPDATE schedule_items SET position = ? WHERE id = ?', [idx, item.id]);
      });
      this.invalidateScheduleCache();
      this.schedulePersist();
    }
    return ok;
  }

  public reorderSchedule(orderedIds: string[]): ScheduleItem[] {
    const db = this.getDb();
    db.run('BEGIN TRANSACTION');
    try {
      orderedIds.forEach((id, idx) => {
        db.run('UPDATE schedule_items SET position = ? WHERE id = ?', [idx, id]);
      });
      db.run('COMMIT');
    } catch (err) {
      db.run('ROLLBACK');
      throw err;
    }
    this.invalidateScheduleCache();
    this.schedulePersist();
    return this.listSchedule();
  }

  public clearSchedule(): void {
    const db = this.getDb();
    db.run('DELETE FROM schedule_items');
    this.invalidateScheduleCache();
    this.schedulePersist();
  }

  // ======================== OUTPUT PROFILES ========================

  public getOutputProfiles(): OutputProfilesMap {
    if (!this.outputProfilesCache) {
      const result: OutputProfilesMap = {
        main: { ...DEFAULT_OUTPUT_PROFILES.main },
        stage: { ...DEFAULT_OUTPUT_PROFILES.stage },
        overlay: { ...DEFAULT_OUTPUT_PROFILES.overlay },
      };

      const rows = this.queryAll<{ kind: string; profile_json: string }>(
        'SELECT kind, profile_json FROM output_profiles'
      );

      for (const row of rows) {
        try {
          const parsed = JSON.parse(row.profile_json);
          if (row.kind === 'main') {
            result.main = { ...DEFAULT_OUTPUT_PROFILES.main, ...parsed, kind: 'main' };
          } else if (row.kind === 'stage') {
            result.stage = { ...DEFAULT_OUTPUT_PROFILES.stage, ...parsed, kind: 'stage' };
          } else if (row.kind === 'overlay') {
            result.overlay = { ...DEFAULT_OUTPUT_PROFILES.overlay, ...parsed, kind: 'overlay' };
          }
        } catch {
          // Ignora JSON corrompido e mantém default
        }
      }

      this.outputProfilesCache = result;
    }

    return {
      main: { ...this.outputProfilesCache.main },
      stage: { ...this.outputProfilesCache.stage },
      overlay: { ...this.outputProfilesCache.overlay },
    };
  }

  public updateOutputProfile<K extends OutputKind>(
    kind: K,
    patch: Partial<OutputProfilesMap[K]>
  ): OutputProfile {
    const profiles = this.getOutputProfiles();
    const updated = {
      ...profiles[kind],
      ...patch,
      kind,
    } as OutputProfile;

    const db = this.getDb();
    db.run('INSERT OR REPLACE INTO output_profiles (kind, profile_json) VALUES (?, ?)', [
      kind,
      JSON.stringify(updated),
    ]);
    this.outputProfilesCache = null;
    this.schedulePersist();
    return updated;
  }
}
