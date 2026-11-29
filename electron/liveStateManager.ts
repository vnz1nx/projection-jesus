import {
  createInitialLiveState,
  DEFAULT_BACKGROUND_PLAYBACK,
  DEFAULT_BACKGROUND_VIDEO_TELEMETRY,
  EMPTY_PROJECTION_CONTENT,
} from '../src/shared/defaults';
import type {
  AppSettings,
  BackgroundEffects,
  BackgroundPlaybackState,
  BackgroundVideoTelemetry,
  GoLiveOptions,
  LiveCardOverlay,
  LiveState,
  LiveStatePatch,
  MediaItem,
  OutputProfilesMap,
  ProjectionContent,
  StageAlert,
  StageTimer,
} from '../src/shared/types';

type LiveStateListener = (state: LiveState) => void;

export class LiveStateManager {
  private state: LiveState;
  private listeners = new Set<LiveStateListener>();
  private lastBackgroundTelemetry: BackgroundVideoTelemetry = {
    ...DEFAULT_BACKGROUND_VIDEO_TELEMETRY,
  };

  constructor(outputs: OutputProfilesMap, settings: AppSettings) {
    this.state = createInitialLiveState(outputs, settings);
  }

  public getState(): LiveState {
    return this.state;
  }

  public getBackgroundTelemetry(): BackgroundVideoTelemetry {
    return { ...this.lastBackgroundTelemetry };
  }

  /**
   * Atualiza telemetria de tempo/duração do vídeo de fundo em memória SEM emitir LiveState.
   * Retorna o objeto normalizado se pertencer à mídia de fundo ativa (ou null se obsoleto).
   */
  public updateBackgroundTelemetry(
    telemetry: BackgroundVideoTelemetry
  ): BackgroundVideoTelemetry | null {
    const activeMedia = this.state.backgroundMedia;
    const activeMediaId = activeMedia?.kind === 'video' ? activeMedia.id : null;

    if (telemetry.mediaId !== null && telemetry.mediaId !== activeMediaId) {
      return null;
    }

    const duration =
      Number.isFinite(telemetry.duration) && telemetry.duration >= 0 ? telemetry.duration : 0;
    const rawTime =
      Number.isFinite(telemetry.currentTime) && telemetry.currentTime >= 0
        ? telemetry.currentTime
        : 0;
    const currentTime = duration > 0 ? Math.min(rawTime, duration) : rawTime;

    const normalized: BackgroundVideoTelemetry = {
      mediaId: telemetry.mediaId ?? activeMediaId,
      currentTime: Math.round(currentTime * 1000) / 1000,
      duration: Math.round(duration * 1000) / 1000,
      paused: Boolean(telemetry.paused),
      ready: Boolean(telemetry.ready),
    };

    this.lastBackgroundTelemetry = normalized;
    return normalized;
  }

  public subscribe(listener: LiveStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    this.state = {
      ...this.state,
      activeSlideIndex: this.state.liveState.activeSlideIndex,
      nextSlideText: this.computeNextSlideText(this.state.liveState),
      updatedAt: Date.now(),
    };
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch (err) {
        console.error('[LiveStateManager] Erro em listener:', err);
      }
    }
  }

  private computeNextSlideText(content: ProjectionContent): string {
    if (!content.slides || content.slides.length === 0) return '';
    const nextIdx = content.activeSlideIndex + 1;
    if (nextIdx >= content.slides.length) return '';
    return content.slides[nextIdx]?.text ?? '';
  }

  private clampSlideIndex(content: ProjectionContent, requestedIndex: number): number {
    if (!content.slides || content.slides.length === 0) return 0;
    return Math.max(0, Math.min(requestedIndex, content.slides.length - 1));
  }

  /** Inicializa estado de reprodução ao trocar para uma NOVA mídia de fundo, respeitando appearance salva. */
  private buildPlaybackForMedia(media: MediaItem | null): BackgroundPlaybackState {
    const appearance = media?.appearance;
    if (!appearance) {
      return { ...DEFAULT_BACKGROUND_PLAYBACK };
    }
    const rawStart = appearance.startTime;
    const hasStart = typeof rawStart === 'number' && Number.isFinite(rawStart) && rawStart >= 0;
    const seekTime = hasStart ? Math.round(rawStart * 1000) / 1000 : null;
    return {
      paused: Boolean(appearance.freezeFrame),
      seekTime,
      seekSeq: seekTime && seekTime > 0 ? 1 : 0,
      loop: appearance.loop ?? true,
    };
  }

  public syncOutputs(outputs: OutputProfilesMap): LiveState {
    this.state = {
      ...this.state,
      outputs,
    };
    this.emit();
    return this.state;
  }

  public syncSettings(settings: AppSettings): LiveState {
    const nextChurchName = settings.churchName;
    const nextLogoSubtitle = settings.logoSubtitle;
    const nextIdleScreenMode = settings.workspaceLayout?.idleScreenMode ?? this.state.idleScreenMode;
    const nextPreviewEnabled =
      settings.previewEnabled ??
      settings.workspaceLayout?.showPreview ??
      this.state.previewEnabled;

    if (
      nextChurchName === this.state.churchName &&
      nextLogoSubtitle === this.state.logoSubtitle &&
      nextIdleScreenMode === this.state.idleScreenMode &&
      nextPreviewEnabled === this.state.previewEnabled
    ) {
      return this.state;
    }

    this.state = {
      ...this.state,
      churchName: nextChurchName,
      logoSubtitle: nextLogoSubtitle,
      idleScreenMode: nextIdleScreenMode,
      previewEnabled: nextPreviewEnabled,
    };
    this.emit();
    return this.state;
  }

  public updateState(patch: LiveStatePatch): LiveState {
    const nextLiveContent = patch.liveState
      ? {
          ...patch.liveState,
          activeSlideIndex: this.clampSlideIndex(
            patch.liveState,
            patch.activeSlideIndex ?? patch.liveState.activeSlideIndex
          ),
        }
      : patch.activeSlideIndex !== undefined
        ? {
            ...this.state.liveState,
            activeSlideIndex: this.clampSlideIndex(this.state.liveState, patch.activeSlideIndex),
          }
        : this.state.liveState;

    // Preserva camada de fundo isolada se patch não alterar explicitamente backgroundMedia
    const prevBgId = this.state.backgroundMedia?.id ?? null;
    const nextBackgroundMedia =
      patch.backgroundMedia !== undefined ? patch.backgroundMedia : this.state.backgroundMedia;
    const bgChanged =
      patch.backgroundMedia !== undefined && (nextBackgroundMedia?.id ?? null) !== prevBgId;

    const nextBackgroundPlayback = patch.backgroundPlayback
      ? { ...this.state.backgroundPlayback, ...patch.backgroundPlayback }
      : bgChanged
        ? this.buildPlaybackForMedia(nextBackgroundMedia)
        : this.state.backgroundPlayback;

    this.state = {
      ...this.state,
      ...patch,
      liveState: nextLiveContent,
      backgroundMedia: bgChanged ? nextBackgroundMedia : this.state.backgroundMedia,
      backgroundPlayback: nextBackgroundPlayback,
      effects: patch.effects ? { ...this.state.effects, ...patch.effects } : this.state.effects,
      liveCard: patch.liveCard ? { ...this.state.liveCard, ...patch.liveCard } : this.state.liveCard,
      stageTimer: patch.stageTimer
        ? { ...this.state.stageTimer, ...patch.stageTimer }
        : this.state.stageTimer,
      stageAlert: patch.stageAlert
        ? { ...this.state.stageAlert, ...patch.stageAlert }
        : this.state.stageAlert,
    };
    this.emit();
    return this.state;
  }

  /**
   * Atualiza apenas o conteúdo textual/slide da Prévia.
   * Camada de fundo é 100% isolada: setPreview nunca altera backgroundMedia, previewBackgroundMedia ou backgroundPlayback.
   */
  public setPreview(content: ProjectionContent, _backgroundMedia?: MediaItem | null): LiveState {
    const safeContent: ProjectionContent = {
      ...content,
      activeSlideIndex: this.clampSlideIndex(content, content.activeSlideIndex),
    };
    this.state = {
      ...this.state,
      previewState: safeContent,
    };
    this.emit();
    return this.state;
  }

  /**
   * Envia conteúdo textual/slide para o Telão Ao Vivo.
   * - Quando `content` é passado: envia apenas texto/slides e NUNCA sobrescreve ou reinicia `backgroundMedia`/`backgroundPlayback`.
   * - Quando `content` NÃO é passado e `options?.includePreviewBackground` é true (botão IR AO VIVO da Prévia):
   *   promove `previewBackgroundMedia` para `backgroundMedia` SOMENTE se o `id` diferir (se for o mesmo `id`, nunca reinicia o vídeo),
   *   e promove `previewState` para `liveState` se não estiver vazio, limpando `clearText`/`cleanScreen`/`logoMode`.
   */
  public goLive(
    content?: ProjectionContent,
    slideIndex?: number,
    options?: GoLiveOptions
  ): LiveState {
    if (content !== undefined) {
      const clampedIndex = this.clampSlideIndex(
        content,
        slideIndex !== undefined ? slideIndex : content.activeSlideIndex
      );

      const nextLive: ProjectionContent = {
        ...content,
        activeSlideIndex: clampedIndex,
      };

      this.state = {
        ...this.state,
        liveState: nextLive,
        blackout: false,
        clearText: false,
        cleanScreen: false,
        logoMode: false,
      };
      this.emit();
      return this.state;
    }

    const includePreviewBg = Boolean(options?.includePreviewBackground);
    const prevBgId = this.state.backgroundMedia?.id ?? null;
    const previewBg = this.state.previewBackgroundMedia;
    const previewBgId = previewBg?.id ?? null;
    const bgChanged = includePreviewBg && previewBgId !== prevBgId;

    const hasPreviewContent = this.state.previewState.kind !== 'empty';
    if (!bgChanged && !hasPreviewContent) {
      return this.state;
    }

    let nextBackgroundMedia = this.state.backgroundMedia;
    let nextBackgroundPlayback = this.state.backgroundPlayback;

    if (bgChanged) {
      nextBackgroundMedia = previewBg;
      nextBackgroundPlayback = this.buildPlaybackForMedia(previewBg);
      this.lastBackgroundTelemetry = {
        ...DEFAULT_BACKGROUND_VIDEO_TELEMETRY,
        mediaId: previewBg?.kind === 'video' ? previewBg.id : null,
        currentTime: nextBackgroundPlayback.seekTime ?? 0,
        paused: nextBackgroundPlayback.paused,
      };
    }

    let nextLive = this.state.liveState;
    let nextBlackout = this.state.blackout;
    let nextClearText = this.state.clearText;
    let nextCleanScreen = this.state.cleanScreen;
    let nextLogoMode = this.state.logoMode;
    let nextHideBackground = this.state.hideBackground;

    if (hasPreviewContent) {
      const clampedIndex = this.clampSlideIndex(
        this.state.previewState,
        slideIndex !== undefined ? slideIndex : this.state.previewState.activeSlideIndex
      );
      nextLive = {
        ...this.state.previewState,
        activeSlideIndex: clampedIndex,
      };
      nextBlackout = false;
      nextClearText = false;
      nextCleanScreen = false;
      nextLogoMode = false;
    }

    if (bgChanged) {
      nextBlackout = false;
      nextHideBackground = false;
    }

    this.state = {
      ...this.state,
      liveState: nextLive,
      backgroundMedia: nextBackgroundMedia,
      backgroundPlayback: nextBackgroundPlayback,
      blackout: nextBlackout,
      clearText: nextClearText,
      cleanScreen: nextCleanScreen,
      logoMode: nextLogoMode,
      hideBackground: nextHideBackground,
    };
    this.emit();
    return this.state;
  }

  public setSlide(slideIndex: number): LiveState {
    const clamped = this.clampSlideIndex(this.state.liveState, slideIndex);
    this.state = {
      ...this.state,
      liveState: {
        ...this.state.liveState,
        activeSlideIndex: clamped,
      },
      clearText: false,
      cleanScreen: false,
      blackout: false,
    };
    this.emit();
    return this.state;
  }

  public nextSlide(): LiveState {
    return this.setSlide(this.state.liveState.activeSlideIndex + 1);
  }

  public prevSlide(): LiveState {
    return this.setSlide(this.state.liveState.activeSlideIndex - 1);
  }

  /**
   * Único comando autorizado a trocar a mídia de fundo (Live e/ou Prévia).
   * No-op se o alvo já exibir o mesmo media.id (evita qualquer reinício de vídeo).
   */
  public setBackground(
    media: MediaItem | null,
    target: 'live' | 'preview' | 'both' = 'both'
  ): LiveState {
    const liveTargeted = target === 'live' || target === 'both';
    const previewTargeted = target === 'preview' || target === 'both';
    const prevLiveId = this.state.backgroundMedia?.id ?? null;
    const prevPreviewId = this.state.previewBackgroundMedia?.id ?? null;
    const nextId = media?.id ?? null;

    const liveChanged = liveTargeted && prevLiveId !== nextId;
    const previewChanged = previewTargeted && prevPreviewId !== nextId;
    const shouldRevealLiveBackground =
      liveTargeted && media !== null && (this.state.blackout || this.state.hideBackground);

    if (!liveChanged && !previewChanged && !shouldRevealLiveBackground) {
      return this.state;
    }

    let nextPlayback = this.state.backgroundPlayback;
    if (liveChanged) {
      nextPlayback = this.buildPlaybackForMedia(media);
      this.lastBackgroundTelemetry = {
        ...DEFAULT_BACKGROUND_VIDEO_TELEMETRY,
        mediaId: media?.kind === 'video' ? media.id : null,
        currentTime: nextPlayback.seekTime ?? 0,
        paused: nextPlayback.paused,
      };
    }

    this.state = {
      ...this.state,
      backgroundMedia: liveChanged ? media : this.state.backgroundMedia,
      previewBackgroundMedia: previewChanged ? media : this.state.previewBackgroundMedia,
      backgroundPlayback: liveChanged ? nextPlayback : this.state.backgroundPlayback,
      blackout: shouldRevealLiveBackground ? false : this.state.blackout,
      hideBackground: shouldRevealLiveBackground ? false : this.state.hideBackground,
    };
    this.emit();
    return this.state;
  }

  /**
   * Atualiza metadados/aparência de uma mídia ativa em Live ou Prévia SEM reiniciar o `<video>`.
   * Só altera `backgroundPlayback` se `freezeFrame`, `loop` ou `startTime` tiverem mudado.
   */
  public refreshMediaItem(updated: MediaItem): LiveState {
    const matchesLive = this.state.backgroundMedia?.id === updated.id;
    const matchesPreview = this.state.previewBackgroundMedia?.id === updated.id;

    if (!matchesLive && !matchesPreview) {
      return this.state;
    }

    let nextBackgroundMedia = this.state.backgroundMedia;
    let nextPreviewBackgroundMedia = this.state.previewBackgroundMedia;
    let nextBackgroundPlayback = this.state.backgroundPlayback;

    if (matchesLive && this.state.backgroundMedia) {
      const prevApp = this.state.backgroundMedia.appearance ?? null;
      const nextApp = updated.appearance ?? null;

      const prevFreeze = Boolean(prevApp?.freezeFrame);
      const nextFreeze = Boolean(nextApp?.freezeFrame);
      const freezeChanged = prevFreeze !== nextFreeze;

      const prevLoop = prevApp?.loop ?? true;
      const nextLoop = nextApp?.loop ?? true;
      const loopChanged = prevLoop !== nextLoop;

      const prevStart =
        typeof prevApp?.startTime === 'number' && Number.isFinite(prevApp.startTime)
          ? Math.round(prevApp.startTime * 1000) / 1000
          : null;
      const nextStart =
        typeof nextApp?.startTime === 'number' && Number.isFinite(nextApp.startTime)
          ? Math.round(nextApp.startTime * 1000) / 1000
          : null;
      const startChanged = prevStart !== nextStart;
      const shouldSeek = startChanged && nextStart !== null && nextStart >= 0;

      if (freezeChanged || loopChanged || shouldSeek) {
        nextBackgroundPlayback = {
          ...this.state.backgroundPlayback,
          paused: freezeChanged ? nextFreeze : this.state.backgroundPlayback.paused,
          loop: loopChanged ? nextLoop : this.state.backgroundPlayback.loop,
          seekTime: shouldSeek ? nextStart : this.state.backgroundPlayback.seekTime,
          seekSeq: shouldSeek
            ? this.state.backgroundPlayback.seekSeq + 1
            : this.state.backgroundPlayback.seekSeq,
        };

        if (freezeChanged || shouldSeek) {
          this.lastBackgroundTelemetry = {
            ...this.lastBackgroundTelemetry,
            paused: nextBackgroundPlayback.paused,
            currentTime: shouldSeek
              ? nextStart
              : this.lastBackgroundTelemetry.currentTime,
          };
        }
      }

      nextBackgroundMedia = {
        ...this.state.backgroundMedia,
        ...updated,
        appearance: nextApp,
      };
    }

    if (matchesPreview && this.state.previewBackgroundMedia) {
      nextPreviewBackgroundMedia = {
        ...this.state.previewBackgroundMedia,
        ...updated,
        appearance: updated.appearance ?? null,
      };
    }

    this.state = {
      ...this.state,
      backgroundMedia: nextBackgroundMedia,
      previewBackgroundMedia: nextPreviewBackgroundMedia,
      backgroundPlayback: nextBackgroundPlayback,
    };
    this.emit();
    return this.state;
  }

  /** Alterna ou define o modo congelado (frame estático) para QUALQUER fundo (vídeo, gerador ou imagem). */
  public setBackgroundPaused(paused?: boolean): LiveState {
    const nextPaused = paused !== undefined ? Boolean(paused) : !this.state.backgroundPlayback.paused;
    if (nextPaused === this.state.backgroundPlayback.paused) {
      return this.state;
    }

    this.lastBackgroundTelemetry = {
      ...this.lastBackgroundTelemetry,
      paused: nextPaused,
    };

    this.state = {
      ...this.state,
      backgroundPlayback: {
        ...this.state.backgroundPlayback,
        paused: nextPaused,
      },
    };
    this.emit();
    return this.state;
  }

  /** Define se o vídeo de fundo faz loop contínuo. */
  public setBackgroundLoop(loop: boolean): LiveState {
    const nextLoop = Boolean(loop);
    if (nextLoop === this.state.backgroundPlayback.loop) {
      return this.state;
    }
    this.state = {
      ...this.state,
      backgroundPlayback: {
        ...this.state.backgroundPlayback,
        loop: nextLoop,
      },
    };
    this.emit();
    return this.state;
  }

  /**
   * Reposiciona o vídeo de fundo para um timestamp exato em segundos.
   * Preserva `paused` para permitir escolha precisa de um frame congelado (estático).
   */
  public seekBackground(seconds: number): LiveState {
    if (!Number.isFinite(seconds)) {
      return this.state;
    }

    const activeMediaId =
      this.state.backgroundMedia?.kind === 'video' ? this.state.backgroundMedia.id : null;
    const knownDuration =
      this.lastBackgroundTelemetry.mediaId === activeMediaId &&
      this.lastBackgroundTelemetry.duration > 0
        ? this.lastBackgroundTelemetry.duration
        : 0;

    let target = Math.max(0, seconds);
    if (knownDuration > 0) {
      target = Math.min(target, knownDuration);
    }
    target = Math.round(target * 1000) / 1000;

    // Atualiza telemetria de forma otimista para que cliques rápidos (-5s/+5s) acumulem corretamente
    this.lastBackgroundTelemetry = {
      ...this.lastBackgroundTelemetry,
      mediaId: activeMediaId,
      currentTime: target,
    };

    this.state = {
      ...this.state,
      backgroundPlayback: {
        ...this.state.backgroundPlayback,
        seekTime: target,
        seekSeq: this.state.backgroundPlayback.seekSeq + 1,
      },
    };
    this.emit();
    return this.state;
  }

  /** Avança ou retrocede o vídeo de fundo em `deltaSeconds` segundos relativos ao tempo atual. */
  public stepBackground(deltaSeconds: number): LiveState {
    if (!Number.isFinite(deltaSeconds)) {
      return this.state;
    }
    const activeMediaId =
      this.state.backgroundMedia?.kind === 'video' ? this.state.backgroundMedia.id : null;
    const baseTime =
      this.lastBackgroundTelemetry.mediaId === activeMediaId
        ? this.lastBackgroundTelemetry.currentTime
        : this.state.backgroundPlayback.seekTime ?? 0;

    return this.seekBackground(baseTime + deltaSeconds);
  }

  public updateEffects(patch: Partial<BackgroundEffects>): LiveState {
    const merged: BackgroundEffects = {
      ...this.state.effects,
      ...patch,
    };
    // Garante faixas seguras dos efeitos
    merged.dim = Math.max(0, Math.min(0.9, Number(merged.dim) || 0));
    merged.blur = Math.max(0, Math.min(24, Number(merged.blur) || 0));
    merged.saturation = Math.max(0, Math.min(2, Number(merged.saturation) ?? 1));
    merged.playbackRate = Math.max(0.25, Math.min(2, Number(merged.playbackRate) || 1));
    merged.vignette = Math.max(0, Math.min(1, Number(merged.vignette) || 0));

    this.state = {
      ...this.state,
      effects: merged,
    };
    this.emit();
    return this.state;
  }

  public updateCard(patch: Partial<LiveCardOverlay>): LiveState {
    this.state = {
      ...this.state,
      liveCard: {
        ...this.state.liveCard,
        ...patch,
      },
    };
    this.emit();
    return this.state;
  }

  public updateTimer(patch: Partial<StageTimer>): LiveState {
    const prev = this.state.stageTimer;
    const next: StageTimer = {
      ...prev,
      ...patch,
    };
    // Se acabou de iniciar e não veio startedAt explícito, marca agora
    if (patch.running === true && !prev.running && patch.startedAt === undefined) {
      next.startedAt = Date.now();
    } else if (patch.running === false && prev.running && patch.startedAt === undefined) {
      // Ao pausar, congela os segundos decorridos/restantes
      if (prev.startedAt) {
        const elapsed = Math.floor((Date.now() - prev.startedAt) / 1000);
        if (prev.mode === 'countdown') {
          next.seconds = Math.max(0, prev.seconds - elapsed);
        } else {
          next.seconds = prev.seconds + elapsed;
        }
      }
      next.startedAt = null;
    }

    this.state = {
      ...this.state,
      stageTimer: next,
    };
    this.emit();
    return this.state;
  }

  public updateAlert(patch: Partial<StageAlert>): LiveState {
    this.state = {
      ...this.state,
      stageAlert: {
        ...this.state.stageAlert,
        ...patch,
      },
    };
    this.emit();
    return this.state;
  }

  public toggleBlackout(value?: boolean): LiveState {
    this.state = {
      ...this.state,
      blackout: value !== undefined ? value : !this.state.blackout,
    };
    this.emit();
    return this.state;
  }

  public toggleClearText(value?: boolean): LiveState {
    this.state = {
      ...this.state,
      clearText: value !== undefined ? value : !this.state.clearText,
    };
    this.emit();
    return this.state;
  }

  public toggleCleanScreen(value?: boolean): LiveState {
    this.state = {
      ...this.state,
      cleanScreen: value !== undefined ? value : !this.state.cleanScreen,
    };
    this.emit();
    return this.state;
  }

  public toggleHideBackground(value?: boolean): LiveState {
    this.state = {
      ...this.state,
      hideBackground: value !== undefined ? value : !this.state.hideBackground,
    };
    this.emit();
    return this.state;
  }

  public clearAll(): LiveState {
    this.state = {
      ...this.state,
      liveState: { ...EMPTY_PROJECTION_CONTENT },
      blackout: false,
      clearText: false,
      cleanScreen: false,
      hideBackground: false,
      logoMode: false,
    };
    this.emit();
    return this.state;
  }

  public setPreviewEnabled(enabled: boolean): LiveState {
    const nextEnabled = Boolean(enabled);
    if (this.state.previewEnabled === nextEnabled) {
      return this.state;
    }
    this.state = {
      ...this.state,
      previewEnabled: nextEnabled,
    };
    this.emit();
    return this.state;
  }

  /**
   * Envia item (música, versículo, slide) para Prévia ou direto Ao Vivo conforme `previewEnabled`.
   * Nunca toca em `backgroundMedia`, `previewBackgroundMedia` ou `backgroundPlayback`.
   */
  public sendItem(
    content: ProjectionContent,
    _backgroundMedia?: MediaItem | null,
    slideIndex?: number
  ): LiveState {
    const targetSlide =
      slideIndex !== undefined
        ? this.clampSlideIndex(content, slideIndex)
        : this.clampSlideIndex(content, content.activeSlideIndex);
    const prepared: ProjectionContent = {
      ...content,
      activeSlideIndex: targetSlide,
    };

    if (this.state.previewEnabled) {
      return this.setPreview(prepared);
    }

    return this.goLive(prepared, targetSlide);
  }

  public toggleLogo(value?: boolean): LiveState {
    const nextLogo = value !== undefined ? value : !this.state.logoMode;
    this.state = {
      ...this.state,
      logoMode: nextLogo,
      blackout: nextLogo ? false : this.state.blackout,
    };
    this.emit();
    return this.state;
  }
}
