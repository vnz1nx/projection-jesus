import type {
  AppSettings,
  BackgroundEffects,
  BackgroundVideoTelemetry,
  BibleBookInfo,
  BibleBookSuggestion,
  BibleSearchResult,
  BibleVerse,
  BibleVersion,
  CatalogDownloadProgress,
  DisplayInfo,
  GoLiveOptions,
  HolyricsImportProgress,
  HolyricsImportResult,
  LiveCardOverlay,
  LiveState,
  LiveStatePatch,
  MediaAppearanceConfig,
  MediaImportKind,
  MediaItem,
  OnboardingCatalogItem,
  OnlineLyricResult,
  OutputKind,
  OutputProfile,
  OutputProfilesMap,
  OutputRuntimeStatus,
  ParsedBibleReference,
  ProjectionContent,
  ScheduleItem,
  ScheduleItemInput,
  Song,
  SongInput,
  StageAlert,
  StageTimer,
} from './types';

// Canais IPC padronizados entre Preload e Main Process
export const IPC_CHANNELS = {
  // App & Settings
  APP_GET_SETTINGS: 'app:get-settings',
  APP_UPDATE_SETTINGS: 'app:update-settings',
  APP_GET_INFO: 'app:get-info',

  // Songs
  SONGS_LIST: 'songs:list',
  SONGS_GET: 'songs:get',
  SONGS_SAVE: 'songs:save',
  SONGS_DELETE: 'songs:delete',
  SONGS_IMPORT_JSON: 'songs:import-json',

  // Bible
  BIBLE_LIST_VERSIONS: 'bible:list-versions',
  BIBLE_LIST_BOOKS: 'bible:list-books',
  BIBLE_GET_BOOK_CHAPTER_COUNTS: 'bible:get-book-chapter-counts',
  BIBLE_GET_CHAPTER: 'bible:get-chapter',
  BIBLE_SEARCH: 'bible:search',
  BIBLE_SUGGEST_BOOKS: 'bible:suggest-books',
  BIBLE_PARSE_REFERENCE: 'bible:parse-reference',
  BIBLE_DELETE_VERSION: 'bible:delete-version',

  // Media
  MEDIA_LIST: 'media:list',
  MEDIA_IMPORT_DIALOG: 'media:import-dialog',
  MEDIA_UPDATE_APPEARANCE: 'media:update-appearance',
  MEDIA_DELETE: 'media:delete',

  // Schedule (Ordem do Culto)
  SCHEDULE_LIST: 'schedule:list',
  SCHEDULE_ADD: 'schedule:add',
  SCHEDULE_UPDATE: 'schedule:update',
  SCHEDULE_REMOVE: 'schedule:remove',
  SCHEDULE_REORDER: 'schedule:reorder',
  SCHEDULE_CLEAR: 'schedule:clear',

  // Outputs & Displays
  OUTPUTS_LIST_DISPLAYS: 'outputs:list-displays',
  OUTPUTS_GET_PROFILES: 'outputs:get-profiles',
  OUTPUTS_UPDATE_PROFILE: 'outputs:update-profile',
  OUTPUTS_OPEN: 'outputs:open',
  OUTPUTS_CLOSE: 'outputs:close',
  OUTPUTS_GET_STATUS: 'outputs:get-status',
  OUTPUTS_SET_OVERLAY_PORT: 'outputs:set-overlay-port',
  OUTPUTS_SET_OVERLAY_ENABLED: 'outputs:set-overlay-enabled',

  // Live State & Projection Control
  LIVE_GET_STATE: 'live:get-state',
  LIVE_UPDATE_STATE: 'live:update-state',
  LIVE_SET_PREVIEW: 'live:set-preview',
  LIVE_GO_LIVE: 'live:go-live',
  LIVE_SET_SLIDE: 'live:set-slide',
  LIVE_NEXT_SLIDE: 'live:next-slide',
  LIVE_PREV_SLIDE: 'live:prev-slide',
  LIVE_SET_BACKGROUND: 'live:set-background',
  LIVE_SET_BACKGROUND_PAUSED: 'live:set-background-paused',
  LIVE_SEEK_BACKGROUND: 'live:seek-background',
  LIVE_STEP_BACKGROUND: 'live:step-background',
  LIVE_SET_BACKGROUND_LOOP: 'live:set-background-loop',
  LIVE_GET_BACKGROUND_TIME: 'live:get-background-time',
  LIVE_REPORT_BACKGROUND_TIME: 'live:report-background-time',
  LIVE_UPDATE_EFFECTS: 'live:update-effects',
  LIVE_UPDATE_CARD: 'live:update-card',
  LIVE_UPDATE_TIMER: 'live:update-timer',
  LIVE_UPDATE_ALERT: 'live:update-alert',
  LIVE_TOGGLE_BLACKOUT: 'live:toggle-blackout',
  LIVE_TOGGLE_CLEAR_TEXT: 'live:toggle-clear-text',
  LIVE_TOGGLE_CLEAN_SCREEN: 'live:toggle-clean-screen',
  LIVE_TOGGLE_HIDE_BACKGROUND: 'live:toggle-hide-background',
  LIVE_CLEAR_ALL: 'live:clear-all',
  LIVE_TOGGLE_LOGO: 'live:toggle-logo',
  LIVE_SET_PREVIEW_ENABLED: 'live:set-preview-enabled',
  LIVE_SEND_ITEM: 'live:send-item',

  // Catalog & Onboarding
  CATALOG_LIST: 'catalog:list',
  CATALOG_INSTALL: 'catalog:install',
  CATALOG_IMPORT_LOCAL_BIBLE: 'catalog:import-local-bible',
  CATALOG_IMPORT_LOCAL_HYMNAL: 'catalog:import-local-hymnal',

  // Online Lyrics Search
  LYRICS_SEARCH_ONLINE: 'lyrics:search-online',
  LYRICS_IMPORT_RESULT: 'lyrics:import-result',

  // Holyrics 1-Click Migration
  HOLYRICS_DETECT: 'holyrics:detect',
  HOLYRICS_IMPORT_ONE_CLICK: 'holyrics:import-one-click',

  // Events (Main -> Renderer)
  EVENT_LIVE_STATE: 'event:live-state',
  EVENT_BACKGROUND_TIME: 'event:background-time',
  EVENT_DISPLAYS_CHANGED: 'event:displays-changed',
  EVENT_OUTPUT_STATUS: 'event:output-status',
  EVENT_CATALOG_PROGRESS: 'event:catalog-progress',
  EVENT_HOLYRICS_IMPORT_PROGRESS: 'event:holyrics-import-progress',
} as const;

export interface AppRuntimeInfo {
  version: string;
  platform: string;
  userDataPath: string;
  dbPath: string;
  isPackaged: boolean;
}

export interface ProjectionJesusApi {
  app: {
    getSettings: () => Promise<AppSettings>;
    updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
    getInfo: () => Promise<AppRuntimeInfo>;
  };

  songs: {
    list: (query?: string) => Promise<Song[]>;
    get: (id: string) => Promise<Song | null>;
    save: (song: SongInput) => Promise<Song>;
    delete: (id: string) => Promise<{ ok: boolean }>;
    importJsonDialog: () => Promise<{ imported: number; canceled?: boolean }>;
  };

  bible: {
    listVersions: () => Promise<BibleVersion[]>;
    listBooks: (versionCode: string) => Promise<BibleBookInfo[]>;
    getBookChapterCounts: (versionCode: string, bookIndex: number) => Promise<number[]>;
    getChapter: (versionCode: string, bookIndex: number, chapter: number) => Promise<BibleVerse[]>;
    search: (versionCode: string, query: string, limit?: number) => Promise<BibleSearchResult>;
    suggestBooks: (versionCode: string, query: string, limit?: number) => Promise<BibleBookSuggestion[]>;
    parseReference: (query: string) => Promise<ParsedBibleReference | null>;
    deleteVersion: (versionCode: string) => Promise<{ ok: boolean }>;
  };

  media: {
    list: () => Promise<MediaItem[]>;
    importDialog: (kind?: MediaImportKind) => Promise<MediaItem[]>;
    updateAppearance: (
      id: string,
      appearance: MediaAppearanceConfig | null
    ) => Promise<MediaItem | null>;
    delete: (id: string) => Promise<{ ok: boolean }>;
  };

  schedule: {
    list: () => Promise<ScheduleItem[]>;
    add: (item: ScheduleItemInput) => Promise<ScheduleItem>;
    update: (id: string, patch: Partial<ScheduleItemInput>) => Promise<ScheduleItem | null>;
    remove: (id: string) => Promise<{ ok: boolean }>;
    reorder: (orderedIds: string[]) => Promise<ScheduleItem[]>;
    clear: () => Promise<{ ok: boolean }>;
  };

  outputs: {
    listDisplays: () => Promise<DisplayInfo[]>;
    getProfiles: () => Promise<OutputProfilesMap>;
    updateProfile: <K extends OutputKind>(
      kind: K,
      patch: Partial<OutputProfilesMap[K]>
    ) => Promise<OutputProfile>;
    open: (kind: 'main' | 'stage', displayId?: number | null) => Promise<OutputRuntimeStatus>;
    close: (kind: 'main' | 'stage') => Promise<OutputRuntimeStatus>;
    getStatus: () => Promise<OutputRuntimeStatus>;
    setOverlayPort: (port: number) => Promise<OutputRuntimeStatus>;
    setOverlayEnabled: (enabled: boolean) => Promise<OutputRuntimeStatus>;
  };

  live: {
    getState: () => Promise<LiveState>;
    updateState: (patch: LiveStatePatch) => Promise<LiveState>;
    setPreview: (content: ProjectionContent, backgroundMediaId?: string | null) => Promise<LiveState>;
    goLive: (
      content?: ProjectionContent,
      slideIndex?: number,
      options?: GoLiveOptions
    ) => Promise<LiveState>;
    setSlide: (slideIndex: number) => Promise<LiveState>;
    nextSlide: () => Promise<LiveState>;
    prevSlide: () => Promise<LiveState>;
    setBackground: (mediaId: string | null, target?: 'live' | 'preview' | 'both') => Promise<LiveState>;
    setBackgroundPaused: (paused?: boolean) => Promise<LiveState>;
    seekBackground: (seconds: number) => Promise<LiveState>;
    stepBackground: (deltaSeconds: number) => Promise<LiveState>;
    setBackgroundLoop: (loop: boolean) => Promise<LiveState>;
    getBackgroundTime: () => Promise<BackgroundVideoTelemetry>;
    /** Envio unidirecional (sem invoke) de telemetria de tempo do vídeo ao vivo para o Console */
    reportBackgroundTime: (telemetry: BackgroundVideoTelemetry) => void;
    updateEffects: (patch: Partial<BackgroundEffects>) => Promise<LiveState>;
    updateCard: (patch: Partial<LiveCardOverlay>) => Promise<LiveState>;
    updateTimer: (patch: Partial<StageTimer>) => Promise<LiveState>;
    updateAlert: (patch: Partial<StageAlert>) => Promise<LiveState>;
    toggleBlackout: (value?: boolean) => Promise<LiveState>;
    toggleClearText: (value?: boolean) => Promise<LiveState>;
    toggleCleanScreen: (value?: boolean) => Promise<LiveState>;
    toggleHideBackground: (value?: boolean) => Promise<LiveState>;
    clearAll: () => Promise<LiveState>;
    toggleLogo: (value?: boolean) => Promise<LiveState>;
    setPreviewEnabled: (enabled: boolean) => Promise<LiveState>;
    sendItem: (
      content: ProjectionContent,
      backgroundMediaId?: string | null,
      slideIndex?: number
    ) => Promise<LiveState>;
  };

  catalog: {
    list: () => Promise<OnboardingCatalogItem[]>;
    install: (itemId: string) => Promise<{ ok: boolean; importedCount: number; message: string }>;
    importLocalBibleDialog: () => Promise<{ ok: boolean; versionCode?: string; verseCount?: number; canceled?: boolean }>;
    importLocalHymnalDialog: () => Promise<{ ok: boolean; importedCount?: number; canceled?: boolean }>;
  };

  lyrics: {
    searchOnline: (query: string) => Promise<OnlineLyricResult[]>;
    importResult: (result: OnlineLyricResult) => Promise<Song>;
  };

  holyrics: {
    detect: () => Promise<{ found: boolean; path: string | null }>;
    importOneClick: (mode?: 'auto' | 'folder') => Promise<HolyricsImportResult>;
  };

  events: {
    onLiveState: (callback: (state: LiveState) => void) => () => void;
    onBackgroundTime: (callback: (telemetry: BackgroundVideoTelemetry) => void) => () => void;
    onDisplaysChanged: (callback: (displays: DisplayInfo[]) => void) => () => void;
    onOutputStatus: (callback: (status: OutputRuntimeStatus) => void) => () => void;
    onCatalogProgress: (callback: (progress: CatalogDownloadProgress) => void) => () => void;
    onHolyricsImportProgress: (callback: (progress: HolyricsImportProgress) => void) => () => void;
  };
}

export interface OverlayBootstrapConfig {
  view: 'overlay';
  wsUrl: string;
  httpBase: string;
}

declare global {
  interface Window {
    pjApi?: ProjectionJesusApi;
    __PJ_OVERLAY_CONFIG__?: OverlayBootstrapConfig;
  }
}
