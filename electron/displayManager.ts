import { BrowserWindow, screen, type Display } from 'electron';
import path from 'node:path';
import { IPC_CHANNELS } from '../src/shared/ipc';
import type { DisplayInfo, LiveState, OutputRuntimeStatus } from '../src/shared/types';

export interface DisplayManagerOptions {
  preloadPath: string;
  rendererDistIndexPath: string;
  devServerUrl?: string;
  appIconPath?: string;
  getLiveState: () => LiveState;
  isOverlayEnabled: () => boolean;
  getOverlayStatus: () => {
    running: boolean;
    port: number;
    url: string;
    wsUrl: string;
    clients: number;
  };
  onDisplaysChanged?: (displays: DisplayInfo[]) => void;
  onStatusChanged?: (status: OutputRuntimeStatus) => void;
}

export class DisplayManager {
  private controlWindow: BrowserWindow | null = null;
  private mainWindow: BrowserWindow | null = null;
  private stageWindow: BrowserWindow | null = null;
  private mainDisplayId: number | null = null;
  private stageDisplayId: number | null = null;
  private screenListenersBound = false;

  constructor(private readonly options: DisplayManagerOptions) {}

  public setControlWindow(win: BrowserWindow | null): void {
    this.controlWindow = win;
  }

  public initScreenListeners(): void {
    if (this.screenListenersBound) return;
    this.screenListenersBound = true;

    const handleDisplayChange = () => {
      const displays = this.listDisplays();
      this.broadcastToAll(IPC_CHANNELS.EVENT_DISPLAYS_CHANGED, displays);
      this.options.onDisplaysChanged?.(displays);
      this.emitStatus();
    };

    screen.on('display-added', handleDisplayChange);
    screen.on('display-removed', handleDisplayChange);
    screen.on('display-metrics-changed', handleDisplayChange);
  }

  public listDisplays(): DisplayInfo[] {
    const primaryId = screen.getPrimaryDisplay().id;
    const displays = screen.getAllDisplays();

    return displays.map((d: Display, index: number) => {
      const isPrimary = d.id === primaryId;
      const defaultLabel = isPrimary
        ? `Monitor ${index + 1} (Principal — ${d.bounds.width}x${d.bounds.height})`
        : `Monitor ${index + 1} (Externo — ${d.bounds.width}x${d.bounds.height})`;

      return {
        id: d.id,
        label: d.label ? `${d.label} (${d.bounds.width}x${d.bounds.height})` : defaultLabel,
        bounds: { ...d.bounds },
        workArea: { ...d.workArea },
        scaleFactor: d.scaleFactor,
        isPrimary,
        internal: d.internal,
      };
    });
  }

  private pickTargetDisplay(
    kind: 'main' | 'stage',
    requestedDisplayId?: number | null
  ): { display: Display; useWindowedFallback: boolean } {
    const all = screen.getAllDisplays();
    const primary = screen.getPrimaryDisplay();

    if (requestedDisplayId !== undefined && requestedDisplayId !== null) {
      const matched = all.find((d) => d.id === requestedDisplayId);
      if (matched) {
        return {
          display: matched,
          useWindowedFallback: all.length === 1 && matched.id === primary.id,
        };
      }
    }

    const external = all.filter((d) => d.id !== primary.id);
    if (external.length > 0) {
      if (kind === 'main') {
        return { display: external[0], useWindowedFallback: false };
      }
      // Para retorno de palco, prefere o 2º monitor externo se existir, senão usa o 1º externo
      return {
        display: external[1] ?? external[0],
        useWindowedFallback: false,
      };
    }

    // Apenas 1 monitor disponível: abre em janela 16:9 flutuante (F11 coloca em tela cheia) para não travar o operador
    return { display: primary, useWindowedFallback: true };
  }

  public async openOutput(
    kind: 'main' | 'stage',
    requestedDisplayId?: number | null
  ): Promise<OutputRuntimeStatus> {
    const { display, useWindowedFallback } = this.pickTargetDisplay(kind, requestedDisplayId);
    const existing = kind === 'main' ? this.mainWindow : this.stageWindow;

    if (existing && !existing.isDestroyed()) {
      if (useWindowedFallback) {
        existing.setFullScreen(false);
        existing.focus();
      } else {
        existing.setFullScreen(false);
        existing.setBounds(display.bounds);
        existing.setFullScreen(true);
        existing.show();
      }
      if (kind === 'main') this.mainDisplayId = display.id;
      else this.stageDisplayId = display.id;
      this.emitStatus();
      return this.getStatus();
    }

    const windowWidth = useWindowedFallback
      ? Math.min(1120, Math.round(display.workArea.width * 0.78))
      : display.bounds.width;
    const windowHeight = useWindowedFallback
      ? Math.round((windowWidth * 9) / 16)
      : display.bounds.height;

    const x = useWindowedFallback
      ? display.workArea.x + Math.round((display.workArea.width - windowWidth) / 2) + (kind === 'stage' ? 40 : 0)
      : display.bounds.x;
    const y = useWindowedFallback
      ? display.workArea.y + Math.round((display.workArea.height - windowHeight) / 2) + (kind === 'stage' ? 40 : 0)
      : display.bounds.y;

    const win = new BrowserWindow({
      title: kind === 'main' ? 'Projection Jesus — Telão' : 'Projection Jesus — Retorno de Palco',
      icon: this.options.appIconPath,
      x,
      y,
      width: windowWidth,
      height: windowHeight,
      frame: useWindowedFallback,
      autoHideMenuBar: true,
      backgroundColor: '#000000',
      show: false,
      webPreferences: {
        preload: this.options.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
      },
    });

    win.setMenuBarVisibility(false);

    // Atalhos de segurança na janela de projeção: Esc fecha/sai de fullscreen, F11 alterna fullscreen
    win.webContents.on('before-input-event', (_event, input) => {
      if (input.type !== 'keyDown') return;
      if (input.key === 'F11') {
        win.setFullScreen(!win.isFullScreen());
      } else if (input.key === 'Escape') {
        if (win.isFullScreen()) {
          win.setFullScreen(false);
          if (!useWindowedFallback) {
            win.close();
          }
        } else {
          win.close();
        }
      }
    });

    win.once('ready-to-show', () => {
      if (!useWindowedFallback) {
        win.setBounds(display.bounds);
        win.setFullScreen(true);
      }
      win.show();
    });

    win.webContents.on('did-finish-load', () => {
      win.webContents.send(IPC_CHANNELS.EVENT_LIVE_STATE, this.options.getLiveState());
    });

    win.on('closed', () => {
      if (kind === 'main') {
        if (this.mainWindow === win) {
          this.mainWindow = null;
          this.mainDisplayId = null;
        }
      } else if (this.stageWindow === win) {
        this.stageWindow = null;
        this.stageDisplayId = null;
      }
      this.emitStatus();
    });

    if (kind === 'main') {
      this.mainWindow = win;
      this.mainDisplayId = display.id;
    } else {
      this.stageWindow = win;
      this.stageDisplayId = display.id;
    }

    if (this.options.devServerUrl) {
      await win.loadURL(`${this.options.devServerUrl}/?view=${kind}`);
    } else {
      await win.loadFile(this.options.rendererDistIndexPath, {
        query: { view: kind },
      });
    }

    this.emitStatus();
    return this.getStatus();
  }

  public closeOutput(kind: 'main' | 'stage'): OutputRuntimeStatus {
    const win = kind === 'main' ? this.mainWindow : this.stageWindow;
    if (kind === 'main') {
      this.mainWindow = null;
      this.mainDisplayId = null;
    } else {
      this.stageWindow = null;
      this.stageDisplayId = null;
    }
    if (win && !win.isDestroyed()) {
      win.close();
    }
    this.emitStatus();
    return this.getStatus();
  }

  public closeAllOutputs(): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.destroy();
    }
    if (this.stageWindow && !this.stageWindow.isDestroyed()) {
      this.stageWindow.destroy();
    }
    this.mainWindow = null;
    this.stageWindow = null;
    this.mainDisplayId = null;
    this.stageDisplayId = null;
  }

  public getStatus(): OutputRuntimeStatus {
    const overlay = this.options.getOverlayStatus();
    return {
      mainOpen: Boolean(this.mainWindow && !this.mainWindow.isDestroyed()),
      stageOpen: Boolean(this.stageWindow && !this.stageWindow.isDestroyed()),
      mainDisplayId: this.mainDisplayId,
      stageDisplayId: this.stageDisplayId,
      overlayEnabled: this.options.isOverlayEnabled(),
      overlayRunning: overlay.running,
      overlayPort: overlay.port,
      overlayUrl: overlay.url,
      overlayWsUrl: overlay.wsUrl,
      overlayClients: overlay.clients,
    };
  }

  public emitStatus(): void {
    const status = this.getStatus();
    this.broadcastToAll(IPC_CHANNELS.EVENT_OUTPUT_STATUS, status);
    this.options.onStatusChanged?.(status);
  }

  public broadcastLiveState(state: LiveState): void {
    this.broadcastToAll(IPC_CHANNELS.EVENT_LIVE_STATE, state);
  }

  public broadcastToAll(channel: string, payload: unknown): void {
    const windows = [this.controlWindow, this.mainWindow, this.stageWindow];
    for (const win of windows) {
      if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send(channel, payload);
      }
    }
  }
}

export function resolveDistIndexPath(appPath: string): string {
  return path.join(appPath, 'dist', 'index.html');
}
