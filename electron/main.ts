import { app, BrowserWindow, ipcMain, protocol } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { IPC_CHANNELS } from '../src/shared/ipc';
import type {
  AppSettings,
  BackgroundEffects,
  BackgroundVideoTelemetry,
  GoLiveOptions,
  LiveCardOverlay,
  LiveStatePatch,
  MediaAppearanceConfig,
  MediaImportKind,
  OnlineLyricResult,
  OutputKind,
  OutputProfilesMap,
  ProjectionContent,
  ScheduleItemInput,
  SongInput,
  StageAlert,
  StageTimer,
} from '../src/shared/types';
import { DatabaseService } from './db';
import { BibleService } from './bibleService';
import { MediaService } from './mediaService';
import { LiveStateManager } from './liveStateManager';
import { CatalogService } from './catalogService';
import { LyricsSearchService } from './lyricsSearchService';
import { DisplayManager, resolveDistIndexPath } from './displayManager';
import { OverlayServer } from './overlayServer';
import { HolyricsImportService } from './holyricsImportService';

// Otimizações de RAM/VRAM do Chromium/V8 sem interferir na fluidez ou qualidade de projeção do Telão
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=320');
app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess,ScreenAIOCREnabled');
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
  app.commandLine.appendSwitch('enable-features', 'VaapiVideoDecodeLinuxGL');
}

// Registra protocolo customizado como privilegiado antes do app.whenReady() (obrigatório para streaming de vídeo HTML5)
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'pj-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

let dbService: DatabaseService;
let bibleService: BibleService;
let mediaService: MediaService;
let liveStateManager: LiveStateManager;
let catalogService: CatalogService;
let lyricsSearchService: LyricsSearchService;
let holyricsImportService: HolyricsImportService;
let overlayServer: OverlayServer;
let displayManager: DisplayManager;
let controlWindow: BrowserWindow | null = null;
let lastTelemetryForwardAt = 0;
let lastForwardedTelemetry: BackgroundVideoTelemetry | null = null;

/** Encaminha telemetria de tempo do vídeo de fundo SOMENTE ao Console (nunca ao Telão/Palco/OBS). */
function sendBackgroundTelemetryToControl(
  telemetry: BackgroundVideoTelemetry,
  force = false
): void {
  if (!controlWindow || controlWindow.isDestroyed() || controlWindow.webContents.isDestroyed()) {
    return;
  }
  const now = Date.now();
  const prev = lastForwardedTelemetry;
  const significantChange =
    force ||
    !prev ||
    prev.mediaId !== telemetry.mediaId ||
    prev.paused !== telemetry.paused ||
    prev.ready !== telemetry.ready ||
    Math.abs(prev.duration - telemetry.duration) >= 0.5 ||
    Math.abs(prev.currentTime - telemetry.currentTime) >= 0.8;

  // Limita a ~4-5Hz em reprodução contínua, permitindo envio imediato em pause/seek/loadedmetadata
  if (!significantChange && now - lastTelemetryForwardAt < 200) {
    return;
  }

  lastTelemetryForwardAt = now;
  lastForwardedTelemetry = telemetry;
  controlWindow.webContents.send(IPC_CHANNELS.EVENT_BACKGROUND_TIME, telemetry);
}

function getPreloadPath(): string {
  return path.join(__dirname, 'preload.js');
}

function getDevServerUrl(): string | undefined {
  return process.env.VITE_DEV_SERVER_URL?.trim() || undefined;
}

function getDistDir(): string {
  return path.join(app.getAppPath(), 'dist');
}

function resolveAppIconPath(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath || '', 'icon.png'),
    path.join(app.getAppPath(), 'resources', 'icon.png'),
    path.join(process.cwd(), 'resources', 'icon.png'),
    path.join(__dirname, '..', '..', 'resources', 'icon.png'),
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

// Inicia o servidor HTTP/WS do OBS Overlay com fallback automático para próxima porta livre caso ocupada
async function startOverlayServerWithFallback(
  preferredPort: number,
  options?: { forceRestart?: boolean }
): Promise<void> {
  const safePort = Math.max(1024, Math.min(65535, Math.floor(preferredPort)));
  const currentStatus = overlayServer.getStatus();
  if (!options?.forceRestart && currentStatus.running && currentStatus.port === safePort) {
    return;
  }

  const maxAttempts = 5;
  for (let offset = 0; offset < maxAttempts; offset++) {
    const candidatePort = safePort + offset <= 65535 ? safePort + offset : 4310 + offset;
    try {
      await overlayServer.start(candidatePort);
      if (candidatePort !== safePort) {
        dbService.updateAppSettings({ overlayPort: candidatePort });
      }
      return;
    } catch (err) {
      const isAddrInUse = (err as NodeJS.ErrnoException)?.code === 'EADDRINUSE';
      if (isAddrInUse && offset + 1 < maxAttempts) {
        const nextPort = candidatePort + 1 <= 65535 ? candidatePort + 1 : 4310 + offset + 1;
        console.warn(
          `[OverlayServer] Porta ${candidatePort} indisponível, tentando ${nextPort}:`,
          err
        );
        continue;
      }
      console.error('[OverlayServer] Não foi possível iniciar servidor HTTP/WS:', err);
      return;
    }
  }
}

function registerIpcHandlers(): void {
  // ======================== APP & SETTINGS ========================
  ipcMain.handle(IPC_CHANNELS.APP_GET_SETTINGS, () => dbService.getAppSettings());

  ipcMain.handle(IPC_CHANNELS.APP_UPDATE_SETTINGS, async (_e, patch: Partial<AppSettings>) => {
    const prev = dbService.getAppSettings();
    let sanitizedPatch: Partial<AppSettings> =
      patch.overlayPort !== undefined
        ? {
            ...patch,
            overlayPort: Math.max(1024, Math.min(65535, Math.floor(patch.overlayPort))),
          }
        : patch;

    // Mantém previewEnabled e workspaceLayout.showPreview sincronizados
    if (
      sanitizedPatch.previewEnabled !== undefined &&
      sanitizedPatch.workspaceLayout?.showPreview === undefined
    ) {
      sanitizedPatch = {
        ...sanitizedPatch,
        workspaceLayout: {
          ...(prev.workspaceLayout ?? {}),
          ...(sanitizedPatch.workspaceLayout ?? {}),
          showPreview: sanitizedPatch.previewEnabled,
        } as AppSettings['workspaceLayout'],
      };
    } else if (
      sanitizedPatch.workspaceLayout?.showPreview !== undefined &&
      sanitizedPatch.previewEnabled === undefined
    ) {
      sanitizedPatch = {
        ...sanitizedPatch,
        previewEnabled: sanitizedPatch.workspaceLayout.showPreview,
      };
    }

    let updated = dbService.updateAppSettings(sanitizedPatch);

    // Só propaga LiveState se campos refletidos na projeção realmente mudaram (evita broadcast a cada drag de layout)
    const liveSettingsChanged =
      updated.churchName !== prev.churchName ||
      updated.logoSubtitle !== prev.logoSubtitle ||
      updated.workspaceLayout?.idleScreenMode !== prev.workspaceLayout?.idleScreenMode ||
      (updated.previewEnabled ?? updated.workspaceLayout?.showPreview) !==
        (prev.previewEnabled ?? prev.workspaceLayout?.showPreview);

    if (liveSettingsChanged) {
      liveStateManager.syncSettings(updated);
    }

    const overlayEnabledChanged =
      sanitizedPatch.overlayEnabled !== undefined &&
      updated.overlayEnabled !== prev.overlayEnabled;
    const overlayPortChanged =
      sanitizedPatch.overlayPort !== undefined && updated.overlayPort !== prev.overlayPort;

    if (overlayEnabledChanged) {
      dbService.updateOutputProfile('overlay', { enabled: updated.overlayEnabled });
      liveStateManager.syncOutputs(dbService.getOutputProfiles());
      if (updated.overlayEnabled) {
        await startOverlayServerWithFallback(updated.overlayPort);
        updated = dbService.getAppSettings();
      } else {
        await overlayServer.stop();
      }
      displayManager.emitStatus();
    } else if (overlayPortChanged) {
      if (updated.overlayEnabled) {
        await startOverlayServerWithFallback(updated.overlayPort, { forceRestart: true });
        updated = dbService.getAppSettings();
      }
      displayManager.emitStatus();
    }

    return updated;
  });

  ipcMain.handle(IPC_CHANNELS.APP_GET_INFO, () => ({
    version: app.getVersion(),
    platform: process.platform,
    userDataPath: app.getPath('userData'),
    dbPath: dbService.getDbPath(),
    isPackaged: app.isPackaged,
  }));

  // ======================== SONGS ========================
  ipcMain.handle(IPC_CHANNELS.SONGS_LIST, (_e, query?: string) => dbService.listSongs(query));
  ipcMain.handle(IPC_CHANNELS.SONGS_GET, (_e, id: string) => dbService.getSong(id));
  ipcMain.handle(IPC_CHANNELS.SONGS_SAVE, (_e, song: SongInput) => dbService.saveSong(song));
  ipcMain.handle(IPC_CHANNELS.SONGS_DELETE, (_e, id: string) => ({
    ok: dbService.deleteSong(id),
  }));
  ipcMain.handle(IPC_CHANNELS.SONGS_IMPORT_JSON, async () => {
    const res = await catalogService.importLocalHymnalOrSongsDialog();
    return { imported: res.importedCount ?? 0, canceled: res.canceled };
  });

  // ======================== BIBLE ========================
  ipcMain.handle(IPC_CHANNELS.BIBLE_LIST_VERSIONS, () => dbService.listBibleVersions());
  ipcMain.handle(IPC_CHANNELS.BIBLE_LIST_BOOKS, (_e, versionCode: string) =>
    bibleService.listBooks(versionCode)
  );
  ipcMain.handle(
    IPC_CHANNELS.BIBLE_GET_BOOK_CHAPTER_COUNTS,
    (_e, versionCode: string, bookIndex: number) =>
      bibleService.getBookChapterCounts(versionCode, bookIndex)
  );
  ipcMain.handle(
    IPC_CHANNELS.BIBLE_GET_CHAPTER,
    (_e, versionCode: string, bookIndex: number, chapter: number) =>
      bibleService.getChapter(versionCode, bookIndex, chapter)
  );
  ipcMain.handle(
    IPC_CHANNELS.BIBLE_SEARCH,
    (_e, versionCode: string, query: string, limit?: number) =>
      bibleService.search(versionCode, query, limit)
  );
  ipcMain.handle(
    IPC_CHANNELS.BIBLE_SUGGEST_BOOKS,
    (_e, versionCode: string, query: string, limit?: number) =>
      bibleService.suggestBooks(versionCode, query, limit)
  );
  ipcMain.handle(IPC_CHANNELS.BIBLE_PARSE_REFERENCE, (_e, query: string) =>
    bibleService.parseReference(query)
  );
  ipcMain.handle(IPC_CHANNELS.BIBLE_DELETE_VERSION, (_e, versionCode: string) => ({
    ok: dbService.deleteBibleVersion(versionCode),
  }));

  // ======================== MEDIA ========================
  ipcMain.handle(IPC_CHANNELS.MEDIA_LIST, () => dbService.listMedia());
  ipcMain.handle(IPC_CHANNELS.MEDIA_IMPORT_DIALOG, (_e, kind?: MediaImportKind) =>
    mediaService.importWithDialog(kind)
  );
  ipcMain.handle(
    IPC_CHANNELS.MEDIA_UPDATE_APPEARANCE,
    (_e, id: string, appearance: MediaAppearanceConfig | null) => {
      const updated = mediaService.updateAppearance(id, appearance);
      if (updated) {
        const prevPlayback = liveStateManager.getState().backgroundPlayback;
        const nextState = liveStateManager.refreshMediaItem(updated);
        if (
          nextState.backgroundMedia?.id === updated.id &&
          nextState.backgroundPlayback !== prevPlayback
        ) {
          sendBackgroundTelemetryToControl(liveStateManager.getBackgroundTelemetry(), true);
        }
      }
      return updated;
    }
  );
  ipcMain.handle(IPC_CHANNELS.MEDIA_DELETE, (_e, id: string) => {
    const ok = mediaService.deleteMedia(id);
    if (ok) {
      overlayServer.invalidateMediaCache(id);
      const current = liveStateManager.getState();
      if (current.backgroundMedia?.id === id) {
        liveStateManager.setBackground(null, 'live');
        sendBackgroundTelemetryToControl(liveStateManager.getBackgroundTelemetry(), true);
      }
      if (current.previewBackgroundMedia?.id === id) {
        liveStateManager.setBackground(null, 'preview');
      }
    }
    return { ok };
  });

  // ======================== SCHEDULE ========================
  ipcMain.handle(IPC_CHANNELS.SCHEDULE_LIST, () => dbService.listSchedule());
  ipcMain.handle(IPC_CHANNELS.SCHEDULE_ADD, (_e, item: ScheduleItemInput) =>
    dbService.addScheduleItem(item)
  );
  ipcMain.handle(
    IPC_CHANNELS.SCHEDULE_UPDATE,
    (_e, id: string, patch: Partial<ScheduleItemInput>) => dbService.updateScheduleItem(id, patch)
  );
  ipcMain.handle(IPC_CHANNELS.SCHEDULE_REMOVE, (_e, id: string) => ({
    ok: dbService.removeScheduleItem(id),
  }));
  ipcMain.handle(IPC_CHANNELS.SCHEDULE_REORDER, (_e, orderedIds: string[]) =>
    dbService.reorderSchedule(orderedIds)
  );
  ipcMain.handle(IPC_CHANNELS.SCHEDULE_CLEAR, () => {
    dbService.clearSchedule();
    return { ok: true };
  });

  // ======================== OUTPUTS & DISPLAYS ========================
  ipcMain.handle(IPC_CHANNELS.OUTPUTS_LIST_DISPLAYS, () => displayManager.listDisplays());
  ipcMain.handle(IPC_CHANNELS.OUTPUTS_GET_PROFILES, () => dbService.getOutputProfiles());

  ipcMain.handle(
    IPC_CHANNELS.OUTPUTS_UPDATE_PROFILE,
    <K extends OutputKind>(_e: Electron.IpcMainInvokeEvent, kind: K, patch: Partial<OutputProfilesMap[K]>) => {
      const updated = dbService.updateOutputProfile(kind, patch);
      liveStateManager.syncOutputs(dbService.getOutputProfiles());

      // Ao desatribuir monitor (displayId: null), fecha a janela da saída se estiver aberta
      if ((kind === 'main' || kind === 'stage') && patch.displayId === null) {
        const status = displayManager.getStatus();
        const isOpen = kind === 'main' ? status.mainOpen : status.stageOpen;
        if (isOpen) {
          displayManager.closeOutput(kind);
        }
      }

      return updated;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.OUTPUTS_OPEN,
    async (_e, kind: 'main' | 'stage', displayId?: number | null) => {
      const profiles = dbService.getOutputProfiles();
      const targetDisplay = displayId !== undefined ? displayId : profiles[kind].displayId;
      if (displayId !== undefined) {
        dbService.updateOutputProfile(kind, { displayId });
        liveStateManager.syncOutputs(dbService.getOutputProfiles());
      }
      return displayManager.openOutput(kind, targetDisplay);
    }
  );

  ipcMain.handle(IPC_CHANNELS.OUTPUTS_CLOSE, (_e, kind: 'main' | 'stage') =>
    displayManager.closeOutput(kind)
  );

  ipcMain.handle(IPC_CHANNELS.OUTPUTS_GET_STATUS, () => displayManager.getStatus());

  ipcMain.handle(IPC_CHANNELS.OUTPUTS_SET_OVERLAY_PORT, async (_e, port: number) => {
    const safePort = Math.max(1024, Math.min(65535, Math.floor(port)));
    const updated = dbService.updateAppSettings({ overlayPort: safePort });
    if (updated.overlayEnabled) {
      await startOverlayServerWithFallback(safePort, { forceRestart: true });
    }
    displayManager.emitStatus();
    return displayManager.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.OUTPUTS_SET_OVERLAY_ENABLED, async (_e, enabled: boolean) => {
    const nextEnabled = Boolean(enabled);
    const settings = dbService.updateAppSettings({ overlayEnabled: nextEnabled });
    dbService.updateOutputProfile('overlay', { enabled: nextEnabled });
    liveStateManager.syncOutputs(dbService.getOutputProfiles());

    if (nextEnabled) {
      await startOverlayServerWithFallback(settings.overlayPort);
    } else {
      await overlayServer.stop();
    }

    displayManager.emitStatus();
    return displayManager.getStatus();
  });

  // ======================== LIVE STATE ========================
  ipcMain.handle(IPC_CHANNELS.LIVE_GET_STATE, () => liveStateManager.getState());
  ipcMain.handle(IPC_CHANNELS.LIVE_UPDATE_STATE, (_e, patch: LiveStatePatch) =>
    liveStateManager.updateState(patch)
  );
  ipcMain.handle(
    IPC_CHANNELS.LIVE_SET_PREVIEW,
    (_e, content: ProjectionContent, _backgroundMediaId?: string | null) => {
      // Camada de fundo é 100% isolada: trocar item na prévia nunca sobrescreve o fundo
      return liveStateManager.setPreview(content);
    }
  );
  ipcMain.handle(
    IPC_CHANNELS.LIVE_GO_LIVE,
    (_e, content?: ProjectionContent, slideIndex?: number, options?: GoLiveOptions) => {
      const prevLiveBgId = liveStateManager.getState().backgroundMedia?.id ?? null;
      const next = liveStateManager.goLive(content, slideIndex, options);
      if ((next.backgroundMedia?.id ?? null) !== prevLiveBgId) {
        sendBackgroundTelemetryToControl(liveStateManager.getBackgroundTelemetry(), true);
      }
      return next;
    }
  );
  ipcMain.handle(IPC_CHANNELS.LIVE_SET_SLIDE, (_e, slideIndex: number) =>
    liveStateManager.setSlide(slideIndex)
  );
  ipcMain.handle(IPC_CHANNELS.LIVE_NEXT_SLIDE, () => liveStateManager.nextSlide());
  ipcMain.handle(IPC_CHANNELS.LIVE_PREV_SLIDE, () => liveStateManager.prevSlide());
  ipcMain.handle(
    IPC_CHANNELS.LIVE_SET_BACKGROUND,
    (_e, mediaId: string | null, target: 'live' | 'preview' | 'both' = 'both') => {
      const prevLiveId = liveStateManager.getState().backgroundMedia?.id ?? null;
      const media = mediaId ? dbService.getMedia(mediaId) : null;
      const next = liveStateManager.setBackground(media, target);
      if ((target === 'live' || target === 'both') && (next.backgroundMedia?.id ?? null) !== prevLiveId) {
        sendBackgroundTelemetryToControl(liveStateManager.getBackgroundTelemetry(), true);
      }
      return next;
    }
  );
  ipcMain.handle(IPC_CHANNELS.LIVE_SET_BACKGROUND_PAUSED, (_e, paused?: boolean) => {
    const next = liveStateManager.setBackgroundPaused(paused);
    sendBackgroundTelemetryToControl(liveStateManager.getBackgroundTelemetry(), true);
    return next;
  });
  ipcMain.handle(IPC_CHANNELS.LIVE_SEEK_BACKGROUND, (_e, seconds: number) => {
    const next = liveStateManager.seekBackground(seconds);
    sendBackgroundTelemetryToControl(liveStateManager.getBackgroundTelemetry(), true);
    return next;
  });
  ipcMain.handle(IPC_CHANNELS.LIVE_STEP_BACKGROUND, (_e, deltaSeconds: number) => {
    const next = liveStateManager.stepBackground(deltaSeconds);
    sendBackgroundTelemetryToControl(liveStateManager.getBackgroundTelemetry(), true);
    return next;
  });
  ipcMain.handle(IPC_CHANNELS.LIVE_SET_BACKGROUND_LOOP, (_e, loop: boolean) =>
    liveStateManager.setBackgroundLoop(loop)
  );
  ipcMain.handle(IPC_CHANNELS.LIVE_GET_BACKGROUND_TIME, () =>
    liveStateManager.getBackgroundTelemetry()
  );
  // Canal unidirecional leve (sem invoke/broadcast global) para telemetria ~2-4Hz de tempo do vídeo
  ipcMain.on(
    IPC_CHANNELS.LIVE_REPORT_BACKGROUND_TIME,
    (_e, telemetry: BackgroundVideoTelemetry) => {
      if (!telemetry || typeof telemetry !== 'object') return;
      const normalized = liveStateManager.updateBackgroundTelemetry(telemetry);
      if (normalized) {
        sendBackgroundTelemetryToControl(normalized, false);
      }
    }
  );
  ipcMain.handle(IPC_CHANNELS.LIVE_UPDATE_EFFECTS, (_e, patch: Partial<BackgroundEffects>) =>
    liveStateManager.updateEffects(patch)
  );
  ipcMain.handle(IPC_CHANNELS.LIVE_UPDATE_CARD, (_e, patch: Partial<LiveCardOverlay>) =>
    liveStateManager.updateCard(patch)
  );
  ipcMain.handle(IPC_CHANNELS.LIVE_UPDATE_TIMER, (_e, patch: Partial<StageTimer>) =>
    liveStateManager.updateTimer(patch)
  );
  ipcMain.handle(IPC_CHANNELS.LIVE_UPDATE_ALERT, (_e, patch: Partial<StageAlert>) =>
    liveStateManager.updateAlert(patch)
  );
  ipcMain.handle(IPC_CHANNELS.LIVE_TOGGLE_BLACKOUT, (_e, value?: boolean) =>
    liveStateManager.toggleBlackout(value)
  );
  ipcMain.handle(IPC_CHANNELS.LIVE_TOGGLE_CLEAR_TEXT, (_e, value?: boolean) =>
    liveStateManager.toggleClearText(value)
  );
  ipcMain.handle(IPC_CHANNELS.LIVE_TOGGLE_CLEAN_SCREEN, (_e, value?: boolean) =>
    liveStateManager.toggleCleanScreen(value)
  );
  ipcMain.handle(IPC_CHANNELS.LIVE_TOGGLE_HIDE_BACKGROUND, (_e, value?: boolean) =>
    liveStateManager.toggleHideBackground(value)
  );
  ipcMain.handle(IPC_CHANNELS.LIVE_CLEAR_ALL, () => liveStateManager.clearAll());
  ipcMain.handle(IPC_CHANNELS.LIVE_TOGGLE_LOGO, (_e, value?: boolean) =>
    liveStateManager.toggleLogo(value)
  );
  ipcMain.handle(IPC_CHANNELS.LIVE_SET_PREVIEW_ENABLED, (_e, enabled: boolean) => {
    const nextEnabled = Boolean(enabled);
    const current = dbService.getAppSettings();
    dbService.updateAppSettings({
      previewEnabled: nextEnabled,
      workspaceLayout: {
        ...(current.workspaceLayout ?? {}),
        showPreview: nextEnabled,
      } as AppSettings['workspaceLayout'],
    });
    // Emissão única (evita broadcast duplo de syncSettings + setPreviewEnabled)
    return liveStateManager.setPreviewEnabled(nextEnabled);
  });
  ipcMain.handle(
    IPC_CHANNELS.LIVE_SEND_ITEM,
    (_e, content: ProjectionContent, _backgroundMediaId?: string | null, slideIndex?: number) => {
      // Camada de fundo é 100% isolada: enviar música/versículo/slide nunca sobrescreve o fundo
      return liveStateManager.sendItem(content, undefined, slideIndex);
    }
  );

  // ======================== CATALOG & ONBOARDING ========================
  ipcMain.handle(IPC_CHANNELS.CATALOG_LIST, () => catalogService.listCatalog());
  ipcMain.handle(IPC_CHANNELS.CATALOG_INSTALL, (_e, itemId: string) =>
    catalogService.installCatalogItem(itemId)
  );
  ipcMain.handle(IPC_CHANNELS.CATALOG_IMPORT_LOCAL_BIBLE, () =>
    catalogService.importLocalBibleDialog()
  );
  ipcMain.handle(IPC_CHANNELS.CATALOG_IMPORT_LOCAL_HYMNAL, () =>
    catalogService.importLocalHymnalOrSongsDialog()
  );

  // ======================== ONLINE LYRICS ========================
  ipcMain.handle(IPC_CHANNELS.LYRICS_SEARCH_ONLINE, (_e, query: string) =>
    lyricsSearchService.searchOnline(query)
  );
  ipcMain.handle(IPC_CHANNELS.LYRICS_IMPORT_RESULT, (_e, result: OnlineLyricResult) =>
    lyricsSearchService.importOnlineResult(result)
  );

  // ======================== HOLYRICS MIGRATION ========================
  ipcMain.handle(IPC_CHANNELS.HOLYRICS_DETECT, () => holyricsImportService.detectInstallation());
  ipcMain.handle(
    IPC_CHANNELS.HOLYRICS_IMPORT_ONE_CLICK,
    (_e, mode: 'auto' | 'folder' = 'auto') => holyricsImportService.importOneClick(mode)
  );
}

async function createControlWindow(): Promise<void> {
  const devUrl = getDevServerUrl();

  controlWindow = new BrowserWindow({
    title: 'Projection Jesus',
    icon: resolveAppIconPath(),
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 700,
    backgroundColor: '#09090b',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // Economiza CPU/GPU em PCs fracos quando o console está minimizado (Telão/Palco seguem com false)
      backgroundThrottling: true,
    },
  });

  displayManager.setControlWindow(controlWindow);

  controlWindow.once('ready-to-show', () => {
    controlWindow?.show();
  });

  controlWindow.webContents.on('did-finish-load', () => {
    controlWindow?.webContents.send(IPC_CHANNELS.EVENT_LIVE_STATE, liveStateManager.getState());
    controlWindow?.webContents.send(IPC_CHANNELS.EVENT_OUTPUT_STATUS, displayManager.getStatus());
    sendBackgroundTelemetryToControl(liveStateManager.getBackgroundTelemetry(), true);
  });

  controlWindow.on('closed', () => {
    displayManager.setControlWindow(null);
    displayManager.closeAllOutputs();
    controlWindow = null;
  });

  if (devUrl) {
    await controlWindow.loadURL(`${devUrl}/?view=control`);
  } else {
    await controlWindow.loadFile(resolveDistIndexPath(app.getAppPath()), {
      query: { view: 'control' },
    });
  }
}

async function bootstrap(): Promise<void> {
  dbService = new DatabaseService();
  await dbService.init();

  bibleService = new BibleService(dbService);
  mediaService = new MediaService(dbService);
  mediaService.init();
  mediaService.registerProtocol();

  const settings = dbService.getAppSettings();
  let profiles = dbService.getOutputProfiles();
  if (profiles.overlay.enabled !== settings.overlayEnabled) {
    dbService.updateOutputProfile('overlay', { enabled: settings.overlayEnabled });
    profiles = dbService.getOutputProfiles();
  }
  liveStateManager = new LiveStateManager(profiles, settings);
  const initialBgId = liveStateManager.getState().backgroundMedia?.id;
  if (initialBgId) {
    const persistedBg = dbService.getMedia(initialBgId);
    if (persistedBg?.appearance) {
      liveStateManager.refreshMediaItem(persistedBg);
    }
  }

  overlayServer = new OverlayServer({
    port: settings.overlayPort,
    distDir: getDistDir(),
    devServerUrl: getDevServerUrl(),
    db: dbService,
    getLiveState: () => liveStateManager.getState(),
    onClientsChanged: () => {
      displayManager?.emitStatus();
    },
  });

  displayManager = new DisplayManager({
    preloadPath: getPreloadPath(),
    rendererDistIndexPath: resolveDistIndexPath(app.getAppPath()),
    devServerUrl: getDevServerUrl(),
    appIconPath: resolveAppIconPath(),
    getLiveState: () => liveStateManager.getState(),
    isOverlayEnabled: () => dbService.getAppSettings().overlayEnabled,
    getOverlayStatus: () => {
      const status = overlayServer.getStatus();
      if (!status.running) {
        const configuredPort = dbService.getAppSettings().overlayPort;
        return {
          ...status,
          port: configuredPort,
          url: `http://127.0.0.1:${configuredPort}/overlay`,
          wsUrl: `ws://127.0.0.1:${configuredPort}/ws`,
        };
      }
      return status;
    },
  });

  catalogService = new CatalogService(dbService, (progress) => {
    displayManager.broadcastToAll(IPC_CHANNELS.EVENT_CATALOG_PROGRESS, progress);
  });

  lyricsSearchService = new LyricsSearchService(dbService);

  holyricsImportService = new HolyricsImportService(dbService, mediaService, (progress) => {
    displayManager.broadcastToAll(IPC_CHANNELS.EVENT_HOLYRICS_IMPORT_PROGRESS, progress);
  });

  // Sincronização em tempo real: toda mudança de LiveState vai instantaneamente para Telão, Retorno, Controle e OBS
  liveStateManager.subscribe((nextState) => {
    displayManager.broadcastLiveState(nextState);
    if (overlayServer.getStatus().running) {
      overlayServer.broadcastLiveState(nextState);
    }
  });

  // Inicia servidor local de Overlay OBS somente se explicitamente ativado pelo usuário
  if (settings.overlayEnabled) {
    await startOverlayServerWithFallback(settings.overlayPort);
  }

  displayManager.initScreenListeners();
  registerIpcHandlers();
  await createControlWindow();
}

app.whenReady().then(() => {
  bootstrap().catch((err) => {
    console.error('[Main] Falha fatal ao iniciar Projection Jesus:', err);
    app.quit();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  displayManager?.closeAllOutputs();
  overlayServer?.stop().catch(() => {});
  dbService?.close();
});
