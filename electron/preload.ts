import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC_CHANNELS, type ProjectionJesusApi } from '../src/shared/ipc';
import type {
  AppSettings,
  BackgroundEffects,
  BackgroundVideoTelemetry,
  CatalogDownloadProgress,
  DisplayInfo,
  GoLiveOptions,
  HolyricsImportProgress,
  LiveCardOverlay,
  LiveState,
  LiveStatePatch,
  MediaAppearanceConfig,
  MediaImportKind,
  OnlineLyricResult,
  OutputKind,
  OutputProfilesMap,
  OutputRuntimeStatus,
  ProjectionContent,
  ScheduleItemInput,
  SongInput,
  StageAlert,
  StageTimer,
} from '../src/shared/types';

function subscribeEvent<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => {
    callback(payload);
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: ProjectionJesusApi = {
  app: {
    getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_SETTINGS),
    updateSettings: (patch: Partial<AppSettings>) =>
      ipcRenderer.invoke(IPC_CHANNELS.APP_UPDATE_SETTINGS, patch),
    getInfo: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_INFO),
  },

  songs: {
    list: (query?: string) => ipcRenderer.invoke(IPC_CHANNELS.SONGS_LIST, query),
    get: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SONGS_GET, id),
    save: (song: SongInput) => ipcRenderer.invoke(IPC_CHANNELS.SONGS_SAVE, song),
    delete: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SONGS_DELETE, id),
    importJsonDialog: () => ipcRenderer.invoke(IPC_CHANNELS.SONGS_IMPORT_JSON),
  },

  bible: {
    listVersions: () => ipcRenderer.invoke(IPC_CHANNELS.BIBLE_LIST_VERSIONS),
    listBooks: (versionCode: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.BIBLE_LIST_BOOKS, versionCode),
    getBookChapterCounts: (versionCode: string, bookIndex: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.BIBLE_GET_BOOK_CHAPTER_COUNTS, versionCode, bookIndex),
    getChapter: (versionCode: string, bookIndex: number, chapter: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.BIBLE_GET_CHAPTER, versionCode, bookIndex, chapter),
    search: (versionCode: string, query: string, limit?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.BIBLE_SEARCH, versionCode, query, limit),
    suggestBooks: (versionCode: string, query: string, limit?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.BIBLE_SUGGEST_BOOKS, versionCode, query, limit),
    parseReference: (query: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.BIBLE_PARSE_REFERENCE, query),
    deleteVersion: (versionCode: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.BIBLE_DELETE_VERSION, versionCode),
  },

  media: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_LIST),
    importDialog: (kind?: MediaImportKind) =>
      ipcRenderer.invoke(IPC_CHANNELS.MEDIA_IMPORT_DIALOG, kind),
    updateAppearance: (id: string, appearance: MediaAppearanceConfig | null) =>
      ipcRenderer.invoke(IPC_CHANNELS.MEDIA_UPDATE_APPEARANCE, id, appearance),
    delete: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_DELETE, id),
  },

  schedule: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.SCHEDULE_LIST),
    add: (item: ScheduleItemInput) => ipcRenderer.invoke(IPC_CHANNELS.SCHEDULE_ADD, item),
    update: (id: string, patch: Partial<ScheduleItemInput>) =>
      ipcRenderer.invoke(IPC_CHANNELS.SCHEDULE_UPDATE, id, patch),
    remove: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SCHEDULE_REMOVE, id),
    reorder: (orderedIds: string[]) => ipcRenderer.invoke(IPC_CHANNELS.SCHEDULE_REORDER, orderedIds),
    clear: () => ipcRenderer.invoke(IPC_CHANNELS.SCHEDULE_CLEAR),
  },

  outputs: {
    listDisplays: () => ipcRenderer.invoke(IPC_CHANNELS.OUTPUTS_LIST_DISPLAYS),
    getProfiles: () => ipcRenderer.invoke(IPC_CHANNELS.OUTPUTS_GET_PROFILES),
    updateProfile: <K extends OutputKind>(kind: K, patch: Partial<OutputProfilesMap[K]>) =>
      ipcRenderer.invoke(IPC_CHANNELS.OUTPUTS_UPDATE_PROFILE, kind, patch),
    open: (kind: 'main' | 'stage', displayId?: number | null) =>
      ipcRenderer.invoke(IPC_CHANNELS.OUTPUTS_OPEN, kind, displayId),
    close: (kind: 'main' | 'stage') => ipcRenderer.invoke(IPC_CHANNELS.OUTPUTS_CLOSE, kind),
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.OUTPUTS_GET_STATUS),
    setOverlayPort: (port: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.OUTPUTS_SET_OVERLAY_PORT, port),
    setOverlayEnabled: (enabled: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.OUTPUTS_SET_OVERLAY_ENABLED, enabled),
  },

  live: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.LIVE_GET_STATE),
    updateState: (patch: LiveStatePatch) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_UPDATE_STATE, patch),
    setPreview: (content: ProjectionContent, backgroundMediaId?: string | null) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_SET_PREVIEW, content, backgroundMediaId),
    goLive: (content?: ProjectionContent, slideIndex?: number, options?: GoLiveOptions) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_GO_LIVE, content, slideIndex, options),
    setSlide: (slideIndex: number) => ipcRenderer.invoke(IPC_CHANNELS.LIVE_SET_SLIDE, slideIndex),
    nextSlide: () => ipcRenderer.invoke(IPC_CHANNELS.LIVE_NEXT_SLIDE),
    prevSlide: () => ipcRenderer.invoke(IPC_CHANNELS.LIVE_PREV_SLIDE),
    setBackground: (mediaId: string | null, target?: 'live' | 'preview' | 'both') =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_SET_BACKGROUND, mediaId, target),
    setBackgroundPaused: (paused?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_SET_BACKGROUND_PAUSED, paused),
    seekBackground: (seconds: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_SEEK_BACKGROUND, seconds),
    stepBackground: (deltaSeconds: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_STEP_BACKGROUND, deltaSeconds),
    setBackgroundLoop: (loop: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_SET_BACKGROUND_LOOP, loop),
    getBackgroundTime: () => ipcRenderer.invoke(IPC_CHANNELS.LIVE_GET_BACKGROUND_TIME),
    reportBackgroundTime: (telemetry: BackgroundVideoTelemetry) => {
      ipcRenderer.send(IPC_CHANNELS.LIVE_REPORT_BACKGROUND_TIME, telemetry);
    },
    updateEffects: (patch: Partial<BackgroundEffects>) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_UPDATE_EFFECTS, patch),
    updateCard: (patch: Partial<LiveCardOverlay>) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_UPDATE_CARD, patch),
    updateTimer: (patch: Partial<StageTimer>) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_UPDATE_TIMER, patch),
    updateAlert: (patch: Partial<StageAlert>) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_UPDATE_ALERT, patch),
    toggleBlackout: (value?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_TOGGLE_BLACKOUT, value),
    toggleClearText: (value?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_TOGGLE_CLEAR_TEXT, value),
    toggleCleanScreen: (value?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_TOGGLE_CLEAN_SCREEN, value),
    toggleHideBackground: (value?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_TOGGLE_HIDE_BACKGROUND, value),
    clearAll: () => ipcRenderer.invoke(IPC_CHANNELS.LIVE_CLEAR_ALL),
    toggleLogo: (value?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.LIVE_TOGGLE_LOGO, value),
    setPreviewEnabled: (enabled: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_SET_PREVIEW_ENABLED, enabled),
    sendItem: (content: ProjectionContent, backgroundMediaId?: string | null, slideIndex?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIVE_SEND_ITEM, content, backgroundMediaId, slideIndex),
  },

  catalog: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.CATALOG_LIST),
    install: (itemId: string) => ipcRenderer.invoke(IPC_CHANNELS.CATALOG_INSTALL, itemId),
    importLocalBibleDialog: () => ipcRenderer.invoke(IPC_CHANNELS.CATALOG_IMPORT_LOCAL_BIBLE),
    importLocalHymnalDialog: () => ipcRenderer.invoke(IPC_CHANNELS.CATALOG_IMPORT_LOCAL_HYMNAL),
  },

  lyrics: {
    searchOnline: (query: string) => ipcRenderer.invoke(IPC_CHANNELS.LYRICS_SEARCH_ONLINE, query),
    importResult: (result: OnlineLyricResult) =>
      ipcRenderer.invoke(IPC_CHANNELS.LYRICS_IMPORT_RESULT, result),
  },

  holyrics: {
    detect: () => ipcRenderer.invoke(IPC_CHANNELS.HOLYRICS_DETECT),
    importOneClick: (mode: 'auto' | 'folder' = 'auto') =>
      ipcRenderer.invoke(IPC_CHANNELS.HOLYRICS_IMPORT_ONE_CLICK, mode),
  },

  events: {
    onLiveState: (callback: (state: LiveState) => void) =>
      subscribeEvent(IPC_CHANNELS.EVENT_LIVE_STATE, callback),
    onBackgroundTime: (callback: (telemetry: BackgroundVideoTelemetry) => void) =>
      subscribeEvent(IPC_CHANNELS.EVENT_BACKGROUND_TIME, callback),
    onDisplaysChanged: (callback: (displays: DisplayInfo[]) => void) =>
      subscribeEvent(IPC_CHANNELS.EVENT_DISPLAYS_CHANGED, callback),
    onOutputStatus: (callback: (status: OutputRuntimeStatus) => void) =>
      subscribeEvent(IPC_CHANNELS.EVENT_OUTPUT_STATUS, callback),
    onCatalogProgress: (callback: (progress: CatalogDownloadProgress) => void) =>
      subscribeEvent(IPC_CHANNELS.EVENT_CATALOG_PROGRESS, callback),
    onHolyricsImportProgress: (callback: (progress: HolyricsImportProgress) => void) =>
      subscribeEvent(IPC_CHANNELS.EVENT_HOLYRICS_IMPORT_PROGRESS, callback),
  },
};

contextBridge.exposeInMainWorld('pjApi', api);
