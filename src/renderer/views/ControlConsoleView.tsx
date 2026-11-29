import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  Film,
  Layers,
  ListMusic,
  ListPlus,
  MessageSquare,
  MonitorPlay,
  Music2,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Send,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import {
  BUILTIN_GENERATOR_MEDIA,
  DEFAULT_APP_SETTINGS,
  DEFAULT_BACKGROUND_EFFECTS,
  DEFAULT_MONITOR_HEIGHT_PX,
  DEFAULT_WORKSPACE_LAYOUT,
  MAX_MONITOR_HEIGHT_PX,
  MIN_MONITOR_HEIGHT_PX,
  mergeWorkspaceLayout,
} from '@shared/defaults';
import type {
  AppSettings,
  BackgroundEffects,
  BackgroundPlaybackState,
  BackgroundVideoTelemetry,
  DeckPanelId,
  DisplayInfo,
  GoLiveOptions,
  HolyricsImportProgress,
  HolyricsImportResult,
  IdleScreenMode,
  LibraryTabId,
  LiveCardOverlay,
  LiveCardPosition,
  LiveCardStyle,
  LiveState,
  MainOutputProfile,
  MediaAppearanceConfig,
  MediaItem,
  OutputRuntimeStatus,
  ProjectionContent,
  ScheduleItem,
  ScheduleItemInput,
  StageAlert,
  StageTimer,
  WorkspaceLayout,
} from '@shared/types';
import { useLiveStateSync } from '../hooks/useLiveStateSync';
import { ProjectionStageCanvas } from '../components/projection/ProjectionStageCanvas';
import {
  BackgroundVideoControls,
  emitLocalVideoTelemetry,
} from '../components/projection/BackgroundVideoControls';
import { OutputsManagerPanel } from '../components/outputs/OutputsManagerPanel';
import { BibleTab } from '../components/tabs/BibleTab';
import { SongsTab } from '../components/tabs/SongsTab';
import { MediaTab } from '../components/tabs/MediaTab';
import { CatalogModal } from '../components/onboarding/CatalogModal';
import { LayoutCustomizerPopover } from '../components/layout/LayoutCustomizerPopover';
import { TopMenuBar } from '../components/layout/TopMenuBar';
import { MediaAppearanceEditorModal } from '../components/media/MediaAppearanceEditorModal';
import {
  ContextMenu,
  type ContextMenuItem,
  type ContextMenuPosition,
} from '../components/ui/ContextMenu';

type PreviewToolTab = 'slides' | 'effects' | 'card';

const LAYOUT_STORAGE_KEY = 'pj_workspace_layout_v2';
const LEGACY_LAYOUT_STORAGE_KEY = 'pj_workspace_layout_v1';

const TINT_PRESETS = [
  { label: 'Noite', color: '#090d16' },
  { label: 'Âmbar', color: '#1b1208' },
  { label: 'Santuário', color: '#081816' },
  { label: 'Vinho', color: '#1a0c10' },
  { label: 'Neutro', color: '#000000' },
];

const CARD_PRESETS: Array<{
  id: string;
  label: string;
  patch: Partial<LiveCardOverlay>;
}> = [
  {
    id: 'preacher',
    label: 'Pregador',
    patch: {
      title: 'Palavra',
      name: 'Pr. Titular',
      description: 'Mensagem da Noite',
      position: 'bottom-left',
      style: 'editorial',
    },
  },
  {
    id: 'notice',
    label: 'Aviso',
    patch: {
      title: 'Aviso Importante',
      name: 'Programação da Semana',
      description: 'Procure a secretaria ao final do culto',
      position: 'bottom-center',
      style: 'solid',
    },
  },
  {
    id: 'worship',
    label: 'Louvor',
    patch: {
      title: 'Momento de Adoração',
      name: 'Ministério de Louvor',
      description: 'Cante conosco ao Senhor',
      position: 'bottom-left',
      style: 'glass',
    },
  },
];

const DEFAULT_RUNTIME_STATUS: OutputRuntimeStatus = {
  mainOpen: false,
  stageOpen: false,
  mainDisplayId: null,
  stageDisplayId: null,
  overlayEnabled: false,
  overlayRunning: false,
  overlayPort: 4310,
  overlayUrl: 'http://127.0.0.1:4310/overlay',
  overlayWsUrl: 'ws://127.0.0.1:4310/ws',
  overlayClients: 0,
};

const LIBRARY_TAB_META: Record<
  LibraryTabId,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  bible: { label: 'Bíblia', icon: BookOpen },
  songs: { label: 'Músicas', icon: Music2 },
  media: { label: 'Vídeos & Fundos', icon: Film },
  outputs: { label: 'Telas & Saídas', icon: MonitorPlay },
};

function formatTimerClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function computeDisplayTimerSeconds(timer: StageTimer, nowMs: number): number {
  if (!timer.running || !timer.startedAt) {
    return Math.max(0, timer.seconds);
  }
  const elapsed = Math.max(0, Math.floor((nowMs - timer.startedAt) / 1000));
  if (timer.mode === 'countdown') {
    return Math.max(0, timer.seconds - elapsed);
  }
  return timer.seconds + elapsed;
}

function scheduleIcon(kind: ScheduleItem['kind']) {
  switch (kind) {
    case 'song':
      return <Music2 className="h-3.5 w-3.5 shrink-0 text-gold" />;
    case 'bible':
      return <BookOpen className="h-3.5 w-3.5 shrink-0 text-tally-preview" />;
    case 'media':
      return <Film className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />;
    case 'card':
      return <Type className="h-3.5 w-3.5 shrink-0 text-gold" />;
  }
}

function readLocalLayoutFallback(): WorkspaceLayout {
  try {
    const rawV2 = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (rawV2) {
      return mergeWorkspaceLayout(JSON.parse(rawV2) as Partial<WorkspaceLayout>);
    }
    const rawV1 = window.localStorage.getItem(LEGACY_LAYOUT_STORAGE_KEY);
    if (rawV1) {
      const migrated = mergeWorkspaceLayout(JSON.parse(rawV1) as Partial<WorkspaceLayout>);
      window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(migrated));
      window.localStorage.removeItem(LEGACY_LAYOUT_STORAGE_KEY);
      return migrated;
    }
  } catch {
    // ignora fallback indisponível
  }
  return DEFAULT_WORKSPACE_LAYOUT;
}

interface StageTimerBarProps {
  stageTimer: StageTimer;
  stageAlert: StageAlert;
  onUpdateTimer: (patch: Partial<StageTimer>) => Promise<void> | void;
  onUpdateAlert: (patch: Partial<StageAlert>) => Promise<void> | void;
}

/**
 * Barra de cronômetro e recado do palco isolada em folha React.memo:
 * o tique de 1s acontece somente aqui — ControlConsoleView NUNCA re-renderiza a cada segundo.
 */
const StageTimerBar = React.memo<StageTimerBarProps>(
  ({ stageTimer, stageAlert, onUpdateTimer, onUpdateAlert }) => {
    const [alertDraft, setAlertDraft] = useState('');
    const [timerMinutesInput, setTimerMinutesInput] = useState(30);
    const [nowTick, setNowTick] = useState(() => Date.now());

    useEffect(() => {
      setNowTick(Date.now());
      if (!stageTimer.running) return;
      const tick = () => {
        if (typeof document !== 'undefined' && document.hidden) return;
        setNowTick(Date.now());
      };
      const id = window.setInterval(tick, 1000);
      const onVis = () => {
        if (!document.hidden) setNowTick(Date.now());
      };
      document.addEventListener('visibilitychange', onVis);
      return () => {
        window.clearInterval(id);
        document.removeEventListener('visibilitychange', onVis);
      };
    }, [stageTimer.running, stageTimer.startedAt, stageTimer.seconds, stageTimer.mode]);

    const displayedTimerSeconds = computeDisplayTimerSeconds(stageTimer, nowTick);

    const handleSendStageAlert = (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = alertDraft.trim();
      if (!trimmed) return;
      void onUpdateAlert({ text: trimmed, active: true });
    };

    return (
      <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-md border border-white/10 bg-chassis px-2.5 py-1.5">
        <div className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-gold" />
          <span
            className={`min-w-[50px] font-mono text-xs font-semibold tabular-nums ${
              stageTimer.running ? 'text-tally-preview' : 'text-ink'
            }`}
          >
            {formatTimerClock(displayedTimerSeconds)}
          </span>

          <button
            type="button"
            onClick={() => void onUpdateTimer({ running: !stageTimer.running })}
            title={stageTimer.running ? 'Pausar cronômetro' : 'Iniciar cronômetro'}
            className={`rounded p-1 transition-colors ${
              stageTimer.running
                ? 'bg-tally-preview/20 text-tally-preview'
                : 'bg-elevated text-ink hover:text-gold'
            }`}
          >
            {stageTimer.running ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          </button>

          <button
            type="button"
            onClick={() =>
              void onUpdateTimer({
                running: false,
                startedAt: null,
                seconds: stageTimer.mode === 'countdown' ? timerMinutesInput * 60 : 0,
              })
            }
            title="Resetar cronômetro"
            className="rounded bg-elevated p-1 text-ink-secondary hover:text-ink"
          >
            <RotateCcw className="h-3 w-3" />
          </button>

          <select
            value={stageTimer.mode}
            onChange={(e) => {
              const mode = e.target.value as 'countdown' | 'countup';
              void onUpdateTimer({
                mode,
                running: false,
                startedAt: null,
                seconds: mode === 'countdown' ? timerMinutesInput * 60 : 0,
              });
            }}
            className="rounded border border-white/10 bg-well px-1.5 py-0.5 text-[10px] text-ink-secondary"
            aria-label="Modo do cronômetro de palco"
          >
            <option value="countdown">Regress.</option>
            <option value="countup">Progr.</option>
          </select>

          {stageTimer.mode === 'countdown' && (
            <input
              type="number"
              min={1}
              max={180}
              value={timerMinutesInput}
              onChange={(e) => {
                const mins = Math.max(1, Math.min(180, Number(e.target.value) || 1));
                setTimerMinutesInput(mins);
                if (!stageTimer.running) {
                  void onUpdateTimer({ seconds: mins * 60, startedAt: null });
                }
              }}
              className="w-11 rounded border border-white/10 bg-well px-1 py-0.5 text-center font-mono text-[10px] tabular-nums text-ink"
              title="Duração em minutos"
              aria-label="Minutos do cronômetro regressivo"
            />
          )}
        </div>

        <div className="h-4 w-px bg-white/10" />

        <form
          onSubmit={handleSendStageAlert}
          className="flex min-w-[150px] flex-1 items-center gap-1"
        >
          <MessageSquare
            className={`h-3.5 w-3.5 shrink-0 ${
              stageAlert.active ? 'text-tally-live' : 'text-ink-muted'
            }`}
          />
          <input
            type="text"
            value={alertDraft}
            onChange={(e) => setAlertDraft(e.target.value)}
            placeholder="Recado ao palco (Enter envia)..."
            className="min-w-0 flex-1 rounded border border-white/10 bg-well px-2 py-0.5 text-[11px] text-ink placeholder:text-ink-muted"
            aria-label="Enviar recado rápido para a tela de retorno"
          />
          <button
            type="submit"
            disabled={!alertDraft.trim()}
            className="inline-flex items-center gap-1 rounded bg-gold px-2 py-0.5 text-[11px] font-semibold text-[#0D0F12] disabled:opacity-35"
          >
            <Send className="h-2.5 w-2.5" />
            Enviar
          </button>
          {stageAlert.active && (
            <button
              type="button"
              onClick={() => {
                setAlertDraft('');
                void onUpdateAlert({ text: '', active: false });
              }}
              title="Remover recado da tela de palco"
              className="rounded bg-tally-live/20 p-1 text-tally-live hover:bg-tally-live/30"
              aria-label="Ocultar recado do palco"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </form>
      </div>
    );
  }
);

interface PreviewEffectsPanelProps {
  effects: BackgroundEffects;
  onUpdateEffects: (patch: Partial<BackgroundEffects>) => Promise<void> | void;
}

/** Painel de Efeitos do Fundo com throttle (~40ms) para arraste fluido sem flood de IPC. */
const PreviewEffectsPanel = React.memo<PreviewEffectsPanelProps>(({ effects, onUpdateEffects }) => {
  const [draft, setDraft] = useState<BackgroundEffects>(effects);
  const pendingPatchRef = useRef<Partial<BackgroundEffects> | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setDraft(effects);
  }, [effects]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const scheduleUpdate = useCallback(
    (patch: Partial<BackgroundEffects>, immediate = false) => {
      setDraft((prev) => ({ ...prev, ...patch }));
      if (immediate) {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        pendingPatchRef.current = null;
        void onUpdateEffects(patch);
        return;
      }
      pendingPatchRef.current = { ...(pendingPatchRef.current ?? {}), ...patch };
      if (timerRef.current === null) {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          const next = pendingPatchRef.current;
          pendingPatchRef.current = null;
          if (next) void onUpdateEffects(next);
        }, 40);
      }
    },
    [onUpdateEffects]
  );

  return (
    <div className="space-y-2.5 rounded-md border border-white/8 bg-chassis/60 p-2.5">
      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
        <label className="block">
          <div className="mb-1 flex justify-between text-[11px]">
            <span className="text-ink-secondary">Escurecimento</span>
            <span className="font-mono tabular-nums text-ink">
              {Math.round(draft.dim * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={0.9}
            step={0.05}
            value={draft.dim}
            onChange={(e) => scheduleUpdate({ dim: Number(e.target.value) })}
            className="studio-slider"
          />
        </label>

        <label className="block">
          <div className="mb-1 flex justify-between text-[11px]">
            <span className="text-ink-secondary">Desfoque (Blur)</span>
            <span className="font-mono tabular-nums text-ink">{draft.blur}px</span>
          </div>
          <input
            type="range"
            min={0}
            max={24}
            step={1}
            value={draft.blur}
            onChange={(e) => scheduleUpdate({ blur: Number(e.target.value) })}
            className="studio-slider"
          />
        </label>

        <label className="block">
          <div className="mb-1 flex justify-between text-[11px]">
            <span className="text-ink-secondary">Saturação</span>
            <span className="font-mono tabular-nums text-ink">
              {Math.round(draft.saturation * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={2}
            step={0.05}
            value={draft.saturation}
            onChange={(e) => scheduleUpdate({ saturation: Number(e.target.value) })}
            className="studio-slider"
          />
        </label>

        <label className="block">
          <div className="mb-1 flex justify-between text-[11px]">
            <span className="text-ink-secondary">Vinheta</span>
            <span className="font-mono tabular-nums text-ink">
              {Math.round(draft.vignette * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={draft.vignette}
            onChange={(e) => scheduleUpdate({ vignette: Number(e.target.value) })}
            className="studio-slider"
          />
        </label>

        <label className="block">
          <div className="mb-1 flex justify-between text-[11px]">
            <span className="text-ink-secondary">Velocidade Vídeo</span>
            <span className="font-mono tabular-nums text-ink">
              {draft.playbackRate.toFixed(2)}x
            </span>
          </div>
          <input
            type="range"
            min={0.25}
            max={2}
            step={0.05}
            value={draft.playbackRate}
            onChange={(e) => scheduleUpdate({ playbackRate: Number(e.target.value) })}
            className="studio-slider"
          />
        </label>

        <div className="flex flex-col justify-between">
          <span className="text-[11px] text-ink-secondary">Cor de filtro (Tint)</span>
          <div className="mt-1 flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              {TINT_PRESETS.map((preset) => (
                <button
                  key={preset.color}
                  type="button"
                  title={preset.label}
                  onClick={() => scheduleUpdate({ tintColor: preset.color }, true)}
                  className={`h-5 w-5 rounded border ${
                    draft.tintColor.toLowerCase() === preset.color
                      ? 'border-gold ring-1 ring-gold'
                      : 'border-white/20'
                  }`}
                  style={{ backgroundColor: preset.color }}
                  aria-label={`Cor de filtro ${preset.label}`}
                />
              ))}
              <input
                type="color"
                value={draft.tintColor}
                onChange={(e) => scheduleUpdate({ tintColor: e.target.value })}
                className="h-5 w-6 cursor-pointer rounded border border-white/15 bg-transparent p-0"
                aria-label="Escolher cor personalizada de filtro"
              />
            </div>
            <button
              type="button"
              onClick={() => scheduleUpdate({ ...DEFAULT_BACKGROUND_EFFECTS }, true)}
              className="inline-flex items-center gap-1 rounded border border-white/10 bg-elevated px-2 py-0.5 text-[10px] font-medium text-ink-secondary hover:text-ink"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              Resetar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});

interface PreviewLiveCardPanelProps {
  liveCard: LiveCardOverlay;
  showSchedule: boolean;
  onUpdateCard: (patch: Partial<LiveCardOverlay>) => Promise<void> | void;
  onAddToSchedule: (item: ScheduleItemInput) => Promise<void> | void;
}

/** Painel da Placa Ao Vivo com debounce (~80ms) para digitação sem travamentos. */
const PreviewLiveCardPanel = React.memo<PreviewLiveCardPanelProps>(
  ({ liveCard, showSchedule, onUpdateCard, onAddToSchedule }) => {
    const [textDraft, setTextDraft] = useState({
      title: liveCard.title,
      name: liveCard.name,
      description: liveCard.description,
    });
    const timerRef = useRef<number | null>(null);

    useEffect(() => {
      setTextDraft({
        title: liveCard.title,
        name: liveCard.name,
        description: liveCard.description,
      });
    }, [liveCard.title, liveCard.name, liveCard.description]);

    useEffect(() => {
      return () => {
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      };
    }, []);

    const handleTextField = (field: 'title' | 'name' | 'description', value: string) => {
      setTextDraft((prev) => {
        const next = { ...prev, [field]: value };
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          void onUpdateCard({ [field]: value });
        }, 80);
        return next;
      });
    };

    return (
      <div className="space-y-2 rounded-md border border-white/8 bg-chassis/60 p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void onUpdateCard({ enabled: !liveCard.enabled })}
            className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
              liveCard.enabled
                ? 'border-tally-live bg-tally-live/20 text-ink'
                : 'border-white/12 bg-elevated text-ink-secondary hover:text-ink'
            }`}
          >
            <span
              className={`tally-led ${liveCard.enabled ? 'tally-led-live' : 'tally-led-off'}`}
            />
            {liveCard.enabled ? 'Placa NO AR (Desligar)' : 'Ligar Placa Ao Vivo'}
          </button>

          <div className="flex items-center gap-1">
            {CARD_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => void onUpdateCard(preset.patch)}
                className="rounded border border-white/10 bg-elevated px-2 py-0.5 text-[10px] font-medium text-ink-secondary hover:border-gold/50 hover:text-gold"
              >
                {preset.label}
              </button>
            ))}
            {showSchedule && (
              <button
                type="button"
                onClick={() =>
                  void onAddToSchedule({
                    kind: 'card',
                    ref_id: null,
                    title: textDraft.name || textDraft.title || 'Placa Ao Vivo',
                    subtitle: textDraft.title,
                    payload_json: JSON.stringify({
                      liveCard: { ...liveCard, ...textDraft },
                    }),
                  })
                }
                title="Salvar placa na Programação"
                className="rounded border border-white/10 bg-elevated px-1.5 py-0.5 text-[10px] text-ink-secondary hover:text-gold"
              >
                + Culto
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <input
            type="text"
            value={textDraft.title}
            onChange={(e) => handleTextField('title', e.target.value)}
            placeholder="Título (ex.: Mensagem)"
            className="rounded border border-white/12 bg-well px-2 py-1 text-xs text-ink placeholder:text-ink-muted"
            aria-label="Título da placa ao vivo"
          />
          <input
            type="text"
            value={textDraft.name}
            onChange={(e) => handleTextField('name', e.target.value)}
            placeholder="Nome (ex.: Pr. João)"
            className="rounded border border-white/12 bg-well px-2 py-1 text-xs text-ink placeholder:text-ink-muted"
            aria-label="Nome da placa ao vivo"
          />
          <input
            type="text"
            value={textDraft.description}
            onChange={(e) => handleTextField('description', e.target.value)}
            placeholder="Descrição curta"
            className="rounded border border-white/12 bg-well px-2 py-1 text-xs text-ink placeholder:text-ink-muted"
            aria-label="Descrição da placa ao vivo"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1">
            <span className="text-ink-muted">Posição:</span>
            {(
              [
                { id: 'bottom-left', label: 'Inf. Esq.' },
                { id: 'bottom-center', label: 'Inf. Centro' },
                { id: 'center', label: 'Centro' },
                { id: 'top-left', label: 'Sup. Esq.' },
              ] as Array<{ id: LiveCardPosition; label: string }>
            ).map((pos) => (
              <button
                key={pos.id}
                type="button"
                onClick={() => void onUpdateCard({ position: pos.id })}
                className={`rounded px-1.5 py-0.5 font-medium ${
                  liveCard.position === pos.id
                    ? 'bg-gold/20 text-gold'
                    : 'bg-elevated text-ink-secondary hover:text-ink'
                }`}
              >
                {pos.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <span className="text-ink-muted">Estilo:</span>
            {(
              [
                { id: 'glass', label: 'Translúcido' },
                { id: 'solid', label: 'Sólido' },
                { id: 'editorial', label: 'Editorial' },
              ] as Array<{ id: LiveCardStyle; label: string }>
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => void onUpdateCard({ style: st.id })}
                className={`rounded px-1.5 py-0.5 font-medium ${
                  liveCard.style === st.id
                    ? 'bg-gold/20 text-gold'
                    : 'bg-elevated text-ink-secondary hover:text-ink'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }
);

export function ControlConsoleView() {
  const { liveState: syncedState, httpBase, isElectron } = useLiveStateSync();
  const [browserState, setBrowserState] = useState<LiveState>(syncedState);
  const liveState = isElectron ? syncedState : browserState;

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [layout, setLayout] = useState<WorkspaceLayout>(() => readLocalLayoutFallback());
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const [topMenuOpen, setTopMenuOpen] = useState(false);
  const [editingMedia, setEditingMedia] = useState<MediaItem | null>(null);
  const [activeWorkspacePage, setActiveWorkspacePage] = useState<'console' | 'bible'>('console');
  const [bibleSideLiveOpen, setBibleSideLiveOpen] = useState(true);

  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [outputStatus, setOutputStatus] = useState<OutputRuntimeStatus>(DEFAULT_RUNTIME_STATUS);
  const [mediaList, setMediaList] = useState<MediaItem[]>(BUILTIN_GENERATOR_MEDIA);
  const [schedule, setSchedule] = useState<ScheduleItem[]>([]);
  const [activeScheduleId, setActiveScheduleId] = useState<string | null>(null);
  const [confirmClearSchedule, setConfirmClearSchedule] = useState(false);
  const [scheduleContextMenu, setScheduleContextMenu] = useState<{
    position: ContextMenuPosition;
    item: ScheduleItem;
    index: number;
  } | null>(null);

  const [bottomTab, setBottomTab] = useState<LibraryTabId>('songs');
  const [previewToolTab, setPreviewToolTab] = useState<PreviewToolTab>('slides');
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogSection, setCatalogSection] = useState<'bibles' | 'hymnals' | 'local'>('bibles');
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [childModalOpen, setChildModalOpen] = useState(false);

  const [holyricsDetectedPath, setHolyricsDetectedPath] = useState<string | null>(null);
  const [holyricsImporting, setHolyricsImporting] = useState(false);
  const [holyricsProgress, setHolyricsProgress] = useState<HolyricsImportProgress | null>(null);
  const [holyricsResult, setHolyricsResult] = useState<HolyricsImportResult | null>(null);

  useEffect(() => {
    if (!window.pjApi?.holyrics) return;
    let cancelled = false;
    void window.pjApi.holyrics
      .detect()
      .then((res) => {
        if (!cancelled && res.found && res.path) {
          setHolyricsDetectedPath(res.path);
        }
      })
      .catch(() => {});

    const unsub = window.pjApi.events?.onHolyricsImportProgress?.((progress) => {
      if (!cancelled) {
        setHolyricsProgress(progress);
      }
    });

    return () => {
      cancelled = true;
      unsub?.();
    };
  }, []);

  // Visibilidade da janela do console para pausar mini-monitores quando oculto/minimizado
  const [docHidden, setDocHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );

  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const deckContainerRef = useRef<HTMLDivElement | null>(null);
  const layoutPersistTimerRef = useRef<number | null>(null);
  const lastBrowserTelemetryRef = useRef<{ currentTime: number; duration: number }>({
    currentTime: 0,
    duration: 0,
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => setDocHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Persistência suave do layout (SQLite via Electron + localStorage fallback)
  const persistLayout = useCallback((next: WorkspaceLayout) => {
    try {
      window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignora
    }
    if (!window.pjApi?.app) return;
    if (layoutPersistTimerRef.current) {
      window.clearTimeout(layoutPersistTimerRef.current);
    }
    layoutPersistTimerRef.current = window.setTimeout(() => {
      void window.pjApi?.app.updateSettings({ workspaceLayout: next });
    }, 220);
  }, []);

  const applyLayout = useCallback(
    (updater: WorkspaceLayout | ((prev: WorkspaceLayout) => WorkspaceLayout)) => {
      setLayout((prev) => {
        const next = mergeWorkspaceLayout(
          typeof updater === 'function' ? updater(prev) : updater
        );
        persistLayout(next);
        return next;
      });
    },
    [persistLayout]
  );

  // Quando muda para modo Bíblia integrada, volta da página exclusiva se estava nela
  useEffect(() => {
    if (layout.bibleWorkspaceMode === 'tab' && activeWorkspacePage === 'bible') {
      setActiveWorkspacePage('console');
      setBottomTab('bible');
    }
  }, [layout.bibleWorkspaceMode, activeWorkspacePage]);

  // Abas efetivamente visíveis na Biblioteca
  const visibleLibraryTabList = useMemo(() => {
    return layout.libraryTabOrder.filter((id) => {
      if (!layout.visibleLibraryTabs[id]) return false;
      // Quando a Bíblia está na página exclusiva do topo, evita duplicá-la na barra inferior
      if (id === 'bible' && layout.bibleWorkspaceMode === 'dedicated-page') return false;
      return true;
    });
  }, [layout.libraryTabOrder, layout.visibleLibraryTabs, layout.bibleWorkspaceMode]);

  // Garante que bottomTab aponte sempre para uma aba visível
  useEffect(() => {
    if (visibleLibraryTabList.length > 0 && !visibleLibraryTabList.includes(bottomTab)) {
      setBottomTab(visibleLibraryTabList[0]);
    }
  }, [visibleLibraryTabList, bottomTab]);

  // Painéis visíveis do deck na ordem personalizada
  const visibleDeckPanels = useMemo(() => {
    return layout.deckOrder.filter((id) => {
      if (id === 'schedule') return layout.showSchedule;
      if (id === 'preview') return layout.showPreview;
      return layout.showLive;
    });
  }, [layout.deckOrder, layout.showSchedule, layout.showPreview, layout.showLive]);

  const refreshMedia = useCallback(async () => {
    if (window.pjApi?.media) {
      const list = await window.pjApi.media.list();
      setMediaList(list);
    } else {
      setMediaList(BUILTIN_GENERATOR_MEDIA);
    }
  }, []);

  const refreshSchedule = useCallback(async () => {
    if (window.pjApi?.schedule) {
      const items = await window.pjApi.schedule.list();
      setSchedule(items);
    }
  }, []);

  const refreshOutputsInfo = useCallback(async () => {
    if (!window.pjApi?.outputs) return;
    const [dispList, status] = await Promise.all([
      window.pjApi.outputs.listDisplays(),
      window.pjApi.outputs.getStatus(),
    ]);
    setDisplays(dispList);
    setOutputStatus(status);
    setSettings((prev) =>
      prev.overlayEnabled === status.overlayEnabled
        ? prev
        : { ...prev, overlayEnabled: status.overlayEnabled }
    );
  }, []);

  // Carga inicial do console
  useEffect(() => {
    let mounted = true;
    const bootstrap = async () => {
      await Promise.all([refreshMedia(), refreshSchedule(), refreshOutputsInfo()]);
      if (window.pjApi?.app) {
        const appSettings = await window.pjApi.app.getSettings();
        if (!mounted) return;
        setSettings(appSettings);
        if (appSettings.workspaceLayout) {
          const merged = mergeWorkspaceLayout(appSettings.workspaceLayout);
          setLayout(merged);
          try {
            window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(merged));
            window.localStorage.removeItem(LEGACY_LAYOUT_STORAGE_KEY);
          } catch {
            // ignora fallback indisponível
          }
        }
        if (!appSettings.onboardingCompleted) {
          setCatalogSection('bibles');
          setCatalogOpen(true);
        }
      }
    };
    void bootstrap();

    const unsubDisplays = window.pjApi?.events?.onDisplaysChanged((next) => setDisplays(next));
    const unsubStatus = window.pjApi?.events?.onOutputStatus((next) => {
      setOutputStatus(next);
      setSettings((prev) =>
        prev.overlayEnabled === next.overlayEnabled
          ? prev
          : { ...prev, overlayEnabled: next.overlayEnabled }
      );
    });

    return () => {
      mounted = false;
      unsubDisplays?.();
      unsubStatus?.();
      if (layoutPersistTimerRef.current) {
        window.clearTimeout(layoutPersistTimerRef.current);
      }
    };
  }, [refreshMedia, refreshSchedule, refreshOutputsInfo]);

  // Helpers de controle ao vivo (Electron IPC primário + fallback browser preview)
  const mutateBrowserState = useCallback((updater: (prev: LiveState) => LiveState) => {
    setBrowserState((prev) => {
      const next = updater(prev);
      const nextSlideIdx = next.liveState.activeSlideIndex + 1;
      return {
        ...next,
        activeSlideIndex: next.liveState.activeSlideIndex,
        nextSlideText: next.liveState.slides[nextSlideIdx]?.text ?? '',
        updatedAt: Date.now(),
      };
    });
  }, []);

  // Isolamento total do fundo: selecionar/enviar músicas, Bíblia ou slides NUNCA troca ou reinicia o fundo!
  const handleSetPreview = useCallback(
    async (content: ProjectionContent) => {
      if (window.pjApi?.live) {
        await window.pjApi.live.setPreview(content);
      } else {
        mutateBrowserState((prev) => ({
          ...prev,
          previewState: content,
        }));
      }
    },
    [mutateBrowserState]
  );

  const handleGoLive = useCallback(
    async (content?: ProjectionContent, slideIndex?: number, options?: GoLiveOptions) => {
      if (window.pjApi?.live) {
        await window.pjApi.live.goLive(content, slideIndex, options);
      } else {
        mutateBrowserState((prev) => {
          if (content !== undefined) {
            const idx = slideIndex !== undefined ? slideIndex : content.activeSlideIndex;
            const clamped = Math.max(0, Math.min(idx, Math.max(0, content.slides.length - 1)));
            return {
              ...prev,
              liveState: { ...content, activeSlideIndex: clamped },
              blackout: false,
              clearText: false,
              cleanScreen: false,
              logoMode: false,
            };
          }

          const includePreviewBg = Boolean(options?.includePreviewBackground);
          const prevBgId = prev.backgroundMedia?.id ?? null;
          const previewBg = prev.previewBackgroundMedia;
          const previewBgId = previewBg?.id ?? null;
          const bgChanged = includePreviewBg && previewBgId !== prevBgId;
          const hasPreviewContent = prev.previewState.kind !== 'empty';

          if (!bgChanged && !hasPreviewContent) {
            return prev;
          }

          let nextBackgroundMedia = prev.backgroundMedia;
          let nextBackgroundPlayback = prev.backgroundPlayback;
          if (bgChanged) {
            nextBackgroundMedia = previewBg;
            const app = previewBg?.appearance;
            const startTime = app?.startTime && app.startTime > 0 ? app.startTime : null;
            nextBackgroundPlayback = {
              paused: Boolean(app?.freezeFrame),
              seekTime: startTime,
              seekSeq: startTime !== null ? 1 : 0,
              loop: app?.loop ?? true,
            };
          }

          let nextLive = prev.liveState;
          let nextBlackout = prev.blackout;
          let nextClearText = prev.clearText;
          let nextCleanScreen = prev.cleanScreen;
          let nextLogoMode = prev.logoMode;

          if (hasPreviewContent) {
            const idx = slideIndex !== undefined ? slideIndex : prev.previewState.activeSlideIndex;
            const clamped = Math.max(
              0,
              Math.min(idx, Math.max(0, prev.previewState.slides.length - 1))
            );
            nextLive = { ...prev.previewState, activeSlideIndex: clamped };
            nextBlackout = false;
            nextClearText = false;
            nextCleanScreen = false;
            nextLogoMode = false;
          } else if (bgChanged) {
            nextBlackout = false;
          }

          return {
            ...prev,
            backgroundMedia: nextBackgroundMedia,
            backgroundPlayback: nextBackgroundPlayback,
            liveState: nextLive,
            blackout: nextBlackout,
            clearText: nextClearText,
            cleanScreen: nextCleanScreen,
            logoMode: nextLogoMode,
            hideBackground: bgChanged ? false : prev.hideBackground,
          };
        });
      }
    },
    [mutateBrowserState]
  );

  const handleSetSlide = useCallback(
    async (slideIndex: number) => {
      if (window.pjApi?.live) {
        await window.pjApi.live.setSlide(slideIndex);
      } else {
        mutateBrowserState((prev) => ({
          ...prev,
          liveState: {
            ...prev.liveState,
            activeSlideIndex: Math.max(
              0,
              Math.min(slideIndex, Math.max(0, prev.liveState.slides.length - 1))
            ),
          },
          blackout: false,
          clearText: false,
        }));
      }
    },
    [mutateBrowserState]
  );

  const handleNextSlide = useCallback(async () => {
    if (window.pjApi?.live) {
      await window.pjApi.live.nextSlide();
    } else {
      await handleSetSlide(liveState.liveState.activeSlideIndex + 1);
    }
  }, [handleSetSlide, liveState.liveState.activeSlideIndex]);

  const handlePrevSlide = useCallback(async () => {
    if (window.pjApi?.live) {
      await window.pjApi.live.prevSlide();
    } else {
      await handleSetSlide(liveState.liveState.activeSlideIndex - 1);
    }
  }, [handleSetSlide, liveState.liveState.activeSlideIndex]);

  const handleToggleBlackout = useCallback(async () => {
    if (window.pjApi?.live) {
      await window.pjApi.live.toggleBlackout();
    } else {
      mutateBrowserState((prev) => ({ ...prev, blackout: !prev.blackout }));
    }
  }, [mutateBrowserState]);

  const handleToggleClearText = useCallback(async () => {
    if (window.pjApi?.live) {
      await window.pjApi.live.toggleClearText();
    } else {
      mutateBrowserState((prev) => ({ ...prev, clearText: !prev.clearText }));
    }
  }, [mutateBrowserState]);

  const handleToggleLogo = useCallback(async () => {
    if (window.pjApi?.live) {
      await window.pjApi.live.toggleLogo();
    } else {
      mutateBrowserState((prev) => ({
        ...prev,
        logoMode: !prev.logoMode,
        blackout: !prev.logoMode ? false : prev.blackout,
      }));
    }
  }, [mutateBrowserState]);

  const handleToggleCleanScreen = useCallback(async () => {
    if (window.pjApi?.live?.toggleCleanScreen) {
      await window.pjApi.live.toggleCleanScreen();
    } else {
      mutateBrowserState((prev) => ({
        ...prev,
        cleanScreen: !prev.cleanScreen,
      }));
    }
  }, [mutateBrowserState]);

  const handleToggleHideBackground = useCallback(async () => {
    if (window.pjApi?.live?.toggleHideBackground) {
      await window.pjApi.live.toggleHideBackground();
    } else {
      mutateBrowserState((prev) => ({
        ...prev,
        hideBackground: !prev.hideBackground,
      }));
    }
  }, [mutateBrowserState]);

  const handleClearAll = useCallback(async () => {
    if (window.pjApi?.live?.clearAll) {
      await window.pjApi.live.clearAll();
    } else {
      mutateBrowserState((prev) => ({
        ...prev,
        liveState: {
          kind: 'empty',
          itemId: null,
          title: '',
          subtitle: '',
          slides: [],
          activeSlideIndex: 0,
        },
        blackout: false,
        clearText: false,
        cleanScreen: false,
        hideBackground: false,
        logoMode: false,
      }));
    }
  }, [mutateBrowserState]);

  const syncPreviewEnabledState = useCallback(
    async (enabled: boolean) => {
      if (window.pjApi?.live?.setPreviewEnabled) {
        await window.pjApi.live.setPreviewEnabled(enabled);
      } else {
        mutateBrowserState((prev) => ({
          ...prev,
          previewEnabled: enabled,
        }));
      }
    },
    [mutateBrowserState]
  );

  const handleSetPreviewEnabled = useCallback(
    async (enabled: boolean) => {
      applyLayout((prev) => ({ ...prev, showPreview: enabled }));
      await syncPreviewEnabledState(enabled);
    },
    [applyLayout, syncPreviewEnabledState]
  );

  const handleApplyBackground = useCallback(
    async (mediaId: string | null, target: 'preview' | 'live' | 'both') => {
      if (window.pjApi?.live) {
        await window.pjApi.live.setBackground(mediaId, target);
      } else {
        const media = mediaId ? mediaList.find((m) => m.id === mediaId) ?? null : null;
        mutateBrowserState((prev) => {
          const liveTargeted = target === 'live' || target === 'both';
          const changingLive =
            liveTargeted && (prev.backgroundMedia?.id ?? null) !== (media?.id ?? null);
          const shouldRevealLive =
            liveTargeted && media !== null && (prev.blackout || prev.hideBackground);
          const app = media?.appearance;
          const startTime = app?.startTime && app.startTime > 0 ? app.startTime : null;
          return {
            ...prev,
            backgroundMedia: liveTargeted ? media : prev.backgroundMedia,
            previewBackgroundMedia:
              target === 'preview' || target === 'both' ? media : prev.previewBackgroundMedia,
            backgroundPlayback: changingLive
              ? {
                  paused: Boolean(app?.freezeFrame),
                  seekTime: startTime,
                  seekSeq: startTime !== null ? 1 : 0,
                  loop: app?.loop ?? true,
                }
              : prev.backgroundPlayback,
            blackout: shouldRevealLive ? false : prev.blackout,
            hideBackground: shouldRevealLive ? false : prev.hideBackground,
          };
        });
      }
    },
    [mediaList, mutateBrowserState]
  );

  // Controles de Freeze (Modo Estático) e Tempo Preciso do Vídeo de Fundo
  const handleToggleBackgroundPaused = useCallback(
    async (paused?: boolean) => {
      if (window.pjApi?.live?.setBackgroundPaused) {
        await window.pjApi.live.setBackgroundPaused(paused);
      } else {
        mutateBrowserState((prev) => ({
          ...prev,
          backgroundPlayback: {
            ...prev.backgroundPlayback,
            paused: paused !== undefined ? paused : !prev.backgroundPlayback.paused,
          },
        }));
      }
    },
    [mutateBrowserState]
  );

  const handleSeekBackground = useCallback(
    async (seconds: number) => {
      const safeSec = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
      if (window.pjApi?.live?.seekBackground) {
        await window.pjApi.live.seekBackground(safeSec);
      } else {
        lastBrowserTelemetryRef.current.currentTime = safeSec;
        mutateBrowserState((prev) => ({
          ...prev,
          backgroundPlayback: {
            ...prev.backgroundPlayback,
            seekTime: safeSec,
            seekSeq: prev.backgroundPlayback.seekSeq + 1,
          },
        }));
      }
    },
    [mutateBrowserState]
  );

  const handleStepBackground = useCallback(
    async (deltaSeconds: number) => {
      if (window.pjApi?.live?.stepBackground) {
        await window.pjApi.live.stepBackground(deltaSeconds);
      } else {
        const { currentTime, duration } = lastBrowserTelemetryRef.current;
        const raw = currentTime + deltaSeconds;
        const clamped = duration > 0 ? Math.max(0, Math.min(duration, raw)) : Math.max(0, raw);
        lastBrowserTelemetryRef.current.currentTime = clamped;
        mutateBrowserState((prev) => ({
          ...prev,
          backgroundPlayback: {
            ...prev.backgroundPlayback,
            seekTime: clamped,
            seekSeq: prev.backgroundPlayback.seekSeq + 1,
          },
        }));
      }
    },
    [mutateBrowserState]
  );

  const handleToggleBackgroundLoop = useCallback(
    async (loop: boolean) => {
      if (window.pjApi?.live?.setBackgroundLoop) {
        await window.pjApi.live.setBackgroundLoop(loop);
      } else {
        mutateBrowserState((prev) => ({
          ...prev,
          backgroundPlayback: {
            ...prev.backgroundPlayback,
            loop,
          },
        }));
      }
    },
    [mutateBrowserState]
  );

  const handleConsoleVideoTelemetry = useCallback((telemetry: BackgroundVideoTelemetry) => {
    lastBrowserTelemetryRef.current = {
      currentTime: telemetry.currentTime,
      duration: telemetry.duration,
    };
    if (window.pjApi?.live?.reportBackgroundTime) {
      window.pjApi.live.reportBackgroundTime(telemetry);
    } else {
      emitLocalVideoTelemetry(telemetry);
    }
  }, []);

  const handleUpdateEffects = useCallback(
    async (patch: Partial<BackgroundEffects>) => {
      if (window.pjApi?.live) {
        await window.pjApi.live.updateEffects(patch);
      } else {
        mutateBrowserState((prev) => ({
          ...prev,
          effects: { ...prev.effects, ...patch },
        }));
      }
    },
    [mutateBrowserState]
  );

  const handleUpdateCard = useCallback(
    async (patch: Partial<LiveCardOverlay>) => {
      if (window.pjApi?.live) {
        await window.pjApi.live.updateCard(patch);
      } else {
        mutateBrowserState((prev) => ({
          ...prev,
          liveCard: { ...prev.liveCard, ...patch },
        }));
      }
    },
    [mutateBrowserState]
  );

  const handleUpdateTimer = useCallback(
    async (patch: Partial<StageTimer>) => {
      if (window.pjApi?.live) {
        await window.pjApi.live.updateTimer(patch);
      } else {
        mutateBrowserState((prev) => {
          const nextTimer: StageTimer = { ...prev.stageTimer, ...patch };
          if (patch.running === true && !prev.stageTimer.running && patch.startedAt === undefined) {
            nextTimer.startedAt = Date.now();
          } else if (
            patch.running === false &&
            prev.stageTimer.running &&
            patch.startedAt === undefined
          ) {
            nextTimer.seconds = computeDisplayTimerSeconds(prev.stageTimer, Date.now());
            nextTimer.startedAt = null;
          }
          return { ...prev, stageTimer: nextTimer };
        });
      }
    },
    [mutateBrowserState]
  );

  const handleUpdateAlert = useCallback(
    async (patch: Partial<StageAlert>) => {
      if (window.pjApi?.live) {
        await window.pjApi.live.updateAlert(patch);
      } else {
        mutateBrowserState((prev) => ({
          ...prev,
          stageAlert: { ...prev.stageAlert, ...patch },
        }));
      }
    },
    [mutateBrowserState]
  );

  const mediaEditorOpen = editingMedia !== null;
  const anyModalBlocking = catalogOpen || childModalOpen || layoutMenuOpen || mediaEditorOpen;
  const blockGlobalShortcuts = anyModalBlocking || topMenuOpen;

  // Atalhos globais de operação de culto (F1 Console / F2 Bíblia, F8/F9/F10/Esc saídas, Ctrl+B busca bíblica)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (blockGlobalShortcuts) return;

      if (e.key === 'F1') {
        e.preventDefault();
        setActiveWorkspacePage('console');
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        if (layout.bibleWorkspaceMode === 'dedicated-page') {
          setActiveWorkspacePage('bible');
        } else {
          setActiveWorkspacePage('console');
          if (!layout.showLibrary || !layout.visibleLibraryTabs.bible) {
            applyLayout((prev) => ({
              ...prev,
              showLibrary: true,
              visibleLibraryTabs: { ...prev.visibleLibraryTabs, bible: true },
            }));
          }
          setBottomTab('bible');
        }
        return;
      }

      // F8 (Fundo Padrão / Limpar), F9 (Só Fundo / Sem Texto), F10 (Tela Preta)
      if (e.key === 'F8') {
        e.preventDefault();
        void handleClearAll();
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        void handleToggleClearText();
        return;
      }
      if (e.key === 'F10') {
        e.preventDefault();
        void handleToggleBlackout();
        return;
      }

      // Ctrl+B foca busca da Bíblia (estilo Holyrics); Ctrl+L alterna Logo
      if (e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === 'b' || e.key === 'B') {
          e.preventDefault();
          if (layout.bibleWorkspaceMode === 'dedicated-page') {
            setActiveWorkspacePage('bible');
          } else {
            setActiveWorkspacePage('console');
            if (!layout.showLibrary || !layout.visibleLibraryTabs.bible) {
              applyLayout((prev) => ({
                ...prev,
                showLibrary: true,
                visibleLibraryTabs: { ...prev.visibleLibraryTabs, bible: true },
              }));
            }
            setBottomTab('bible');
          }
          window.dispatchEvent(new CustomEvent('pj:focus-bible-search'));
          return;
        }
        if (e.key === 'l' || e.key === 'L') {
          e.preventDefault();
          void handleToggleLogo();
          return;
        }
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }

      const inDedicatedBible =
        layout.bibleWorkspaceMode === 'dedicated-page' && activeWorkspacePage === 'bible';

      if (e.key === 'Escape') {
        e.preventDefault();
        void handleClearAll();
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        void handleNextSlide();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        void handlePrevSlide();
      } else if (!inDedicatedBible && (e.key === 'b' || e.key === 'B')) {
        e.preventDefault();
        void handleToggleBlackout();
      } else if (!inDedicatedBible && (e.key === 'c' || e.key === 'C')) {
        e.preventDefault();
        void handleToggleClearText();
      } else if (!inDedicatedBible && (e.key === 'l' || e.key === 'L')) {
        e.preventDefault();
        void handleToggleLogo();
      } else if (!inDedicatedBible && e.key === 'Enter') {
        if (target?.tagName === 'BUTTON') return;
        e.preventDefault();
        void handleGoLive(undefined, undefined, { includePreviewBackground: true });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    blockGlobalShortcuts,
    layout.bibleWorkspaceMode,
    layout.showLibrary,
    layout.visibleLibraryTabs.bible,
    activeWorkspacePage,
    applyLayout,
    handleClearAll,
    handleGoLive,
    handleNextSlide,
    handlePrevSlide,
    handleToggleBlackout,
    handleToggleClearText,
    handleToggleLogo,
  ]);

  // Gerenciamento da Programação (Schedule)
  const handleAddToSchedule = useCallback(
    async (input: ScheduleItemInput) => {
      if (window.pjApi?.schedule) {
        await window.pjApi.schedule.add(input);
        await refreshSchedule();
      } else {
        setSchedule((prev) => [
          ...prev,
          {
            id: `sch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            position: prev.length,
            kind: input.kind,
            ref_id: input.ref_id ?? null,
            title: input.title,
            subtitle: input.subtitle ?? '',
            payload_json: input.payload_json ?? '{}',
          },
        ]);
      }
    },
    [refreshSchedule]
  );

  const handleMoveScheduleItem = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= schedule.length) return;
    const reordered = [...schedule];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    setSchedule(reordered);
    if (window.pjApi?.schedule) {
      await window.pjApi.schedule.reorder(reordered.map((item) => item.id));
    }
  };

  const handleRemoveScheduleItem = async (id: string) => {
    if (window.pjApi?.schedule) {
      await window.pjApi.schedule.remove(id);
      await refreshSchedule();
    } else {
      setSchedule((prev) => prev.filter((item) => item.id !== id));
    }
    if (activeScheduleId === id) setActiveScheduleId(null);
  };

  const handleClearSchedule = async () => {
    if (!confirmClearSchedule) {
      setConfirmClearSchedule(true);
      window.setTimeout(() => setConfirmClearSchedule(false), 3500);
      return;
    }
    if (window.pjApi?.schedule) {
      await window.pjApi.schedule.clear();
      await refreshSchedule();
    } else {
      setSchedule([]);
    }
    setActiveScheduleId(null);
    setConfirmClearSchedule(false);
  };

  const activateScheduleItem = async (item: ScheduleItem, sendToLive: boolean) => {
    setActiveScheduleId(item.id);
    let parsed: Record<string, unknown> = {};
    try {
      parsed = item.payload_json ? (JSON.parse(item.payload_json) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }

    if (item.kind === 'media') {
      const mediaId = (parsed.mediaId as string) || item.ref_id;
      if (mediaId) {
        await handleApplyBackground(mediaId, sendToLive ? 'both' : 'preview');
      }
      return;
    }

    if (item.kind === 'card' && parsed.liveCard) {
      const cardData = parsed.liveCard as Partial<LiveCardOverlay>;
      await handleUpdateCard({ ...cardData, enabled: sendToLive ? true : cardData.enabled });
      setPreviewToolTab('card');
      return;
    }

    if (Array.isArray(parsed.slides) && parsed.slides.length > 0) {
      const content: ProjectionContent = {
        kind: (parsed.kind as ProjectionContent['kind']) || item.kind,
        itemId: (parsed.itemId as string | null) ?? item.ref_id,
        title: (parsed.title as string) || item.title,
        subtitle: (parsed.subtitle as string) || item.subtitle,
        slides: parsed.slides as ProjectionContent['slides'],
        activeSlideIndex: Number(parsed.activeSlideIndex) || 0,
      };
      if (sendToLive) {
        await handleGoLive(content, content.activeSlideIndex);
      } else {
        await handleSetPreview(content);
      }
      return;
    }

    if (item.kind === 'song' && item.ref_id && window.pjApi?.songs) {
      const song = await window.pjApi.songs.get(item.ref_id);
      if (song) {
        const content: ProjectionContent = {
          kind: 'song',
          itemId: song.id,
          title: song.title,
          subtitle: song.artist,
          slides: song.slides.map((s, idx) => ({ index: idx, label: s.label, text: s.text })),
          activeSlideIndex: 0,
        };
        if (sendToLive) {
          await handleGoLive(content, 0);
        } else {
          await handleSetPreview(content);
        }
      }
    }
  };

  const isOverlayEnabled = Boolean(
    settings.overlayEnabled || outputStatus.overlayEnabled || outputStatus.overlayRunning
  );

  const handleToggleOutputsLocked = useCallback(async (locked: boolean) => {
    setSettings((prev) => ({ ...prev, outputsLocked: locked }));
    if (window.pjApi?.app) {
      try {
        const updated = await window.pjApi.app.updateSettings({ outputsLocked: locked });
        setSettings(updated);
      } catch (err) {
        console.error('[ControlConsoleView] Erro ao atualizar trava de telas:', err);
      }
    }
  }, []);

  const handleToggleOverlayEnabled = useCallback(
    async (enabled: boolean) => {
      setSettings((prev) => ({ ...prev, overlayEnabled: enabled }));
      if (window.pjApi?.outputs) {
        try {
          const nextStatus = await window.pjApi.outputs.setOverlayEnabled(enabled);
          setOutputStatus(nextStatus);
          setSettings((prev) => ({ ...prev, overlayEnabled: nextStatus.overlayEnabled }));
        } catch (err) {
          console.error('[ControlConsoleView] Erro ao alternar Overlay OBS:', err);
          await refreshOutputsInfo();
        }
      } else {
        setOutputStatus((prev) => ({
          ...prev,
          overlayEnabled: enabled,
          overlayRunning: enabled,
        }));
      }
    },
    [refreshOutputsInfo]
  );

  const handleToggleOutputWindow = useCallback(
    async (kind: 'main' | 'stage') => {
      if (!window.pjApi?.outputs) {
        setActiveWorkspacePage('console');
        applyLayout((prev) => ({
          ...prev,
          showLibrary: true,
          visibleLibraryTabs: { ...prev.visibleLibraryTabs, outputs: true },
        }));
        setBottomTab('outputs');
        return;
      }
      const isOpen = kind === 'main' ? outputStatus.mainOpen : outputStatus.stageOpen;
      // Impede fechamento acidental de saída aberta quando o cadeado está travado
      if (isOpen && settings.outputsLocked) {
        return;
      }
      const nextStatus = isOpen
        ? await window.pjApi.outputs.close(kind)
        : await window.pjApi.outputs.open(kind);
      setOutputStatus(nextStatus);
    },
    [applyLayout, outputStatus.mainOpen, outputStatus.stageOpen, settings.outputsLocked]
  );

  const handleToggleMainOutput = useCallback(() => {
    void handleToggleOutputWindow('main');
  }, [handleToggleOutputWindow]);

  const handleToggleStageOutput = useCallback(() => {
    void handleToggleOutputWindow('stage');
  }, [handleToggleOutputWindow]);

  const handleOpenOutputsPanel = useCallback(() => {
    setActiveWorkspacePage('console');
    applyLayout((prev) => ({
      ...prev,
      showLibrary: true,
      visibleLibraryTabs: { ...prev.visibleLibraryTabs, outputs: true },
    }));
    setBottomTab('outputs');
  }, [applyLayout]);

  const handleImportBackground = useCallback(async () => {
    if (!window.pjApi?.media) {
      setActiveWorkspacePage('console');
      applyLayout((prev) => ({
        ...prev,
        showLibrary: true,
        visibleLibraryTabs: { ...prev.visibleLibraryTabs, media: true },
      }));
      setBottomTab('media');
      return;
    }
    const imported = await window.pjApi.media.importDialog('any');
    if (imported.length > 0) {
      await refreshMedia();
    }
  }, [applyLayout, refreshMedia]);

  const handleImportSongsJson = useCallback(async () => {
    if (!window.pjApi?.songs) {
      setActiveWorkspacePage('console');
      applyLayout((prev) => ({
        ...prev,
        showLibrary: true,
        visibleLibraryTabs: { ...prev.visibleLibraryTabs, songs: true },
      }));
      setBottomTab('songs');
      return;
    }
    const res = await window.pjApi.songs.importJsonDialog();
    if (res && res.imported > 0) {
      setCatalogRevision((prev) => prev + 1);
    }
  }, [applyLayout]);

  const handleChangeIdleScreenMode = useCallback(
    async (mode: IdleScreenMode) => {
      applyLayout((prev) => ({ ...prev, idleScreenMode: mode }));
      if (window.pjApi?.live) {
        await window.pjApi.live.updateState({ idleScreenMode: mode });
      } else {
        mutateBrowserState((prev) => ({ ...prev, idleScreenMode: mode }));
      }
    },
    [applyLayout, mutateBrowserState]
  );

  const handleSaveChurchIdentity = useCallback(
    async (churchName: string, logoSubtitle: string) => {
      setSettings((prev) => ({ ...prev, churchName, logoSubtitle }));
      if (window.pjApi?.app) {
        try {
          const updated = await window.pjApi.app.updateSettings({ churchName, logoSubtitle });
          setSettings(updated);
        } catch (err) {
          console.error('[ControlConsoleView] Erro ao salvar identidade da igreja:', err);
        }
      } else {
        mutateBrowserState((prev) => ({ ...prev, churchName, logoSubtitle }));
      }
    },
    [mutateBrowserState]
  );

  const handleImportFromHolyrics = useCallback(
    async (mode: 'auto' | 'folder' = 'auto') => {
      if (!window.pjApi?.holyrics || holyricsImporting) return;
      setHolyricsImporting(true);
      setHolyricsResult(null);
      setHolyricsProgress({
        stage: 'detecting',
        message: 'Iniciando importação do Holyrics...',
        percent: 5,
      });

      try {
        const res = await window.pjApi.holyrics.importOneClick(mode);
        setHolyricsResult(res);
        if (res.sourcePath && res.detectedAutomatically) {
          setHolyricsDetectedPath(res.sourcePath);
        }
        const importedAnything =
          res.imagesImported > 0 ||
          res.videosImported > 0 ||
          res.appearancesApplied > 0 ||
          res.songsImported > 0 ||
          res.biblesImported > 0;
        if (importedAnything) {
          await refreshMedia();
          setCatalogRevision((prev) => prev + 1);
        }
      } catch (err) {
        setHolyricsResult({
          ok: false,
          imagesImported: 0,
          videosImported: 0,
          appearancesApplied: 0,
          songsImported: 0,
          biblesImported: 0,
          bibleNames: [],
          skippedDuplicates: 0,
          warnings: [],
          message: err instanceof Error ? err.message : 'Falha ao importar do Holyrics.',
        });
      } finally {
        setHolyricsImporting(false);
      }
    },
    [holyricsImporting, refreshMedia]
  );

  const handleOpenMediaEditor = useCallback((media: MediaItem) => {
    setEditingMedia(media);
  }, []);

  const handleCloseMediaEditor = useCallback(() => {
    setEditingMedia(null);
  }, []);

  const handleSaveMediaAppearance = useCallback(
    async (mediaId: string, appearance: MediaAppearanceConfig | null) => {
      if (window.pjApi?.media?.updateAppearance) {
        await window.pjApi.media.updateAppearance(mediaId, appearance);
        await refreshMedia();
      } else {
        setMediaList((prev) =>
          prev.map((item) => (item.id === mediaId ? { ...item, appearance } : item))
        );
        mutateBrowserState((prev) => {
          const nextBg =
            prev.backgroundMedia?.id === mediaId
              ? { ...prev.backgroundMedia, appearance }
              : prev.backgroundMedia;
          const nextPreviewBg =
            prev.previewBackgroundMedia?.id === mediaId
              ? { ...prev.previewBackgroundMedia, appearance }
              : prev.previewBackgroundMedia;
          let nextPlayback = prev.backgroundPlayback;
          if (prev.backgroundMedia?.id === mediaId) {
            const prevApp = prev.backgroundMedia.appearance;
            const nextPaused =
              appearance?.freezeFrame !== undefined &&
              appearance.freezeFrame !== prevApp?.freezeFrame
                ? appearance.freezeFrame
                : prev.backgroundPlayback.paused;
            const nextLoop =
              appearance?.loop !== undefined && appearance.loop !== prevApp?.loop
                ? appearance.loop
                : prev.backgroundPlayback.loop;
            const startChanged =
              appearance?.startTime !== undefined && appearance.startTime !== prevApp?.startTime;
            nextPlayback = {
              paused: nextPaused,
              loop: nextLoop,
              seekTime: startChanged
                ? appearance.startTime ?? null
                : prev.backgroundPlayback.seekTime,
              seekSeq: startChanged
                ? prev.backgroundPlayback.seekSeq + 1
                : prev.backgroundPlayback.seekSeq,
            };
          }
          return {
            ...prev,
            backgroundMedia: nextBg,
            previewBackgroundMedia: nextPreviewBg,
            backgroundPlayback: nextPlayback,
          };
        });
      }
    },
    [mutateBrowserState, refreshMedia]
  );

  const handleSaveMainProfile = useCallback(
    async (patch: Partial<MainOutputProfile>) => {
      if (window.pjApi?.outputs?.updateProfile) {
        await window.pjApi.outputs.updateProfile('main', patch);
      } else {
        mutateBrowserState((prev) => ({
          ...prev,
          outputs: {
            ...prev.outputs,
            main: { ...prev.outputs.main, ...patch },
          },
        }));
      }
    },
    [mutateBrowserState]
  );

  const handleCompleteOnboarding = useCallback(async () => {
    if (window.pjApi?.app) {
      const updated = await window.pjApi.app.updateSettings({ onboardingCompleted: true });
      setSettings(updated);
    } else {
      setSettings((prev) => ({ ...prev, onboardingCompleted: true }));
    }
  }, []);

  // Splitter principal (entre Deck de Monitores e Biblioteca — vertical ou horizontal)
  const handleStartMainResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = splitContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const isHorizontal = layout.libraryDock === 'left' || layout.libraryDock === 'right';

    const onMove = (ev: MouseEvent) => {
      let deckPct: number;
      if (isHorizontal) {
        const ratio = ((ev.clientX - rect.left) / rect.width) * 100;
        deckPct = layout.libraryDock === 'left' ? 100 - ratio : ratio;
      } else {
        const ratio = ((ev.clientY - rect.top) / rect.height) * 100;
        deckPct = layout.libraryDock === 'top' ? 100 - ratio : ratio;
      }
      const clamped = Math.max(15, Math.min(85, Math.round(deckPct * 10) / 10));
      applyLayout((prev) => ({ ...prev, deckRatio: clamped }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Splitter entre colunas adjacentes do deck (Programação / Prévia / No Ar)
  const handleStartColumnResize = (
    leftId: DeckPanelId,
    rightId: DeckPanelId,
    e: React.MouseEvent
  ) => {
    e.preventDefault();
    const deck = deckContainerRef.current;
    if (!deck) return;
    const rect = deck.getBoundingClientRect();
    const startX = e.clientX;
    const totalVisibleWeight = visibleDeckPanels.reduce(
      (sum, id) => sum + Math.max(10, layout.deckWeights[id] || 30),
      0
    );
    const startLeft = Math.max(10, layout.deckWeights[leftId] || 30);
    const startRight = Math.max(10, layout.deckWeights[rightId] || 30);
    const pairSum = startLeft + startRight;
    const minWeight = Math.max(10, totalVisibleWeight * 0.12);

    const onMove = (ev: MouseEvent) => {
      const deltaPx = ev.clientX - startX;
      const deltaWeight = (deltaPx / Math.max(1, rect.width)) * totalVisibleWeight;
      const nextLeft = Math.max(minWeight, Math.min(pairSum - minWeight, startLeft + deltaWeight));
      const nextRight = pairSum - nextLeft;
      applyLayout((prev) => ({
        ...prev,
        deckWeights: {
          ...prev.deckWeights,
          [leftId]: Math.round(nextLeft * 10) / 10,
          [rightId]: Math.round(nextRight * 10) / 10,
        },
      }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Splitter vertical abaixo de cada monitor 16:9 (Prévia e No Ar) para redimensionar altura de forma independente
  const handleStartMonitorResize = useCallback(
    (target: 'preview' | 'live', e: React.MouseEvent) => {
      e.preventDefault();
      const startY = e.clientY;
      const fallbackHeight = layout.monitorHeightPx ?? DEFAULT_MONITOR_HEIGHT_PX;
      const startHeight =
        target === 'preview'
          ? (layout.previewMonitorHeightPx ?? fallbackHeight)
          : (layout.liveMonitorHeightPx ?? fallbackHeight);

      const onMove = (ev: MouseEvent) => {
        const deltaY = ev.clientY - startY;
        const nextHeight = Math.round(
          Math.max(MIN_MONITOR_HEIGHT_PX, Math.min(MAX_MONITOR_HEIGHT_PX, startHeight + deltaY))
        );
        applyLayout((prev) => {
          const key = target === 'preview' ? 'previewMonitorHeightPx' : 'liveMonitorHeightPx';
          return prev[key] === nextHeight ? prev : { ...prev, [key]: nextHeight };
        });
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [
      applyLayout,
      layout.monitorHeightPx,
      layout.previewMonitorHeightPx,
      layout.liveMonitorHeightPx,
    ]
  );

  const liveSlides = liveState.liveState.slides;
  const liveSlideTotal = liveSlides.length;
  const liveSlideCurrent = liveSlideTotal > 0 ? liveState.liveState.activeSlideIndex + 1 : 0;

  const previewSlides = liveState.previewState.slides;
  const fallbackMonitorHeightPx = layout.monitorHeightPx ?? DEFAULT_MONITOR_HEIGHT_PX;
  const previewMonitorHeightPx = layout.previewMonitorHeightPx ?? fallbackMonitorHeightPx;
  const liveMonitorHeightPx = layout.liveMonitorHeightPx ?? fallbackMonitorHeightPx;
  const previewMonitorWidthLimitPx = Math.round((previewMonitorHeightPx * 16) / 9);
  const liveMonitorWidthLimitPx = Math.round((liveMonitorHeightPx * 16) / 9);

  // Economia agressiva de RAM/GPU em mini-monitores do Console
  const previewBgMedia = liveState.previewBackgroundMedia ?? liveState.backgroundMedia;
  const previewSharesLiveVideo =
    previewBgMedia?.kind === 'video' && previewBgMedia.id === liveState.backgroundMedia?.id;
  const hasPendingPreviewBg =
    (liveState.previewBackgroundMedia?.id ?? null) !== (liveState.backgroundMedia?.id ?? null);
  const hasAnythingInPreview = liveState.previewState.kind !== 'empty' || hasPendingPreviewBg;
  // Quando a Prévia exibe um fundo diferente do Ao Vivo, usa o playback natural desse fundo
  // para que travar o vídeo NO AR não congele a prévia de um novo fundo selecionado.
  const previewBackgroundPlayback = useMemo<BackgroundPlaybackState>(() => {
    if (!hasPendingPreviewBg) {
      return liveState.backgroundPlayback;
    }
    const app = previewBgMedia?.appearance;
    const startTime =
      typeof app?.startTime === 'number' && Number.isFinite(app.startTime) && app.startTime > 0
        ? app.startTime
        : null;
    return {
      paused: Boolean(app?.freezeFrame),
      seekTime: startTime,
      seekSeq: startTime !== null ? 1 : 0,
      loop: app?.loop ?? true,
    };
  }, [hasPendingPreviewBg, liveState.backgroundPlayback, previewBgMedia]);
  const previewMonitorSuspended = docHidden || anyModalBlocking;
  const liveMonitorSuspended = outputStatus.mainOpen
    ? docHidden || anyModalBlocking
    : docHidden;
  const consoleReportsTelemetry = !isElectron || !outputStatus.mainOpen;

  // Callbacks estáveis para preservar React.memo das abas, menu e modais
  const handleOpenCatalogSection = useCallback((section: 'bibles' | 'hymnals' | 'local') => {
    setCatalogSection(section);
    setCatalogOpen(true);
  }, []);

  const handleOpenCatalogFromMenu = useCallback((section?: 'bible' | 'hymnal' | 'songs') => {
    const mapped = section === 'hymnal' ? 'hymnals' : section === 'songs' ? 'local' : 'bibles';
    setCatalogSection(mapped);
    setCatalogOpen(true);
  }, []);

  const handleCloseCatalog = useCallback(() => setCatalogOpen(false), []);
  const handleOpenLayoutModal = useCallback(() => setLayoutMenuOpen(true), []);
  const handleCloseLayoutMenu = useCallback(() => setLayoutMenuOpen(false), []);
  const handleCatalogChanged = useCallback(() => {
    setCatalogRevision((prev) => prev + 1);
  }, []);

  const handleSelectConsolePage = useCallback(() => {
    setActiveWorkspacePage('console');
  }, []);

  const handleSelectBiblePage = useCallback(() => {
    if (layout.bibleWorkspaceMode === 'dedicated-page') {
      setActiveWorkspacePage('bible');
    } else {
      setActiveWorkspacePage('console');
      if (!layout.showLibrary || !layout.visibleLibraryTabs.bible) {
        applyLayout((prev) => ({
          ...prev,
          showLibrary: true,
          visibleLibraryTabs: { ...prev.visibleLibraryTabs, bible: true },
        }));
      }
      setBottomTab('bible');
    }
  }, [applyLayout, layout.bibleWorkspaceMode, layout.showLibrary, layout.visibleLibraryTabs.bible]);

  const handleBibleChangeViewStyle = useCallback(
    (style: WorkspaceLayout['bibleViewStyle']) =>
      applyLayout((prev) => ({ ...prev, bibleViewStyle: style })),
    [applyLayout]
  );

  const handleBibleToggleQuickType = useCallback(
    () => applyLayout((prev) => ({ ...prev, bibleQuickType: !prev.bibleQuickType })),
    [applyLayout]
  );

  const handleBibleChangeWorkspaceFromTab = useCallback(
    (mode: WorkspaceLayout['bibleWorkspaceMode']) => {
      applyLayout((prev) => ({ ...prev, bibleWorkspaceMode: mode }));
      if (mode === 'dedicated-page') setActiveWorkspacePage('bible');
    },
    [applyLayout]
  );

  const handleBibleChangeWorkspaceFromPage = useCallback(
    (mode: WorkspaceLayout['bibleWorkspaceMode']) => {
      applyLayout((prev) => ({ ...prev, bibleWorkspaceMode: mode }));
      if (mode === 'tab') {
        setActiveWorkspacePage('console');
        setBottomTab('bible');
      }
    },
    [applyLayout]
  );

  const handleMediaApplyBackground = useCallback(
    (mediaId: string | null, target: 'preview' | 'live' | 'both') => {
      void handleApplyBackground(mediaId, target);
    },
    [handleApplyBackground]
  );

  const handlePreviewContentCallback = useCallback(
    (content: ProjectionContent) => {
      void handleSetPreview(content);
    },
    [handleSetPreview]
  );

  const handleGoLiveCallback = useCallback(
    (content: ProjectionContent, idx?: number) => {
      void handleGoLive(content, idx);
    },
    [handleGoLive]
  );

  const handleAddToScheduleCallback = useCallback(
    (item: ScheduleItemInput) => {
      void handleAddToSchedule(item);
    },
    [handleAddToSchedule]
  );

  const handleLayoutChange = useCallback(
    (next: WorkspaceLayout) => {
      applyLayout(next);
      if (next.showPreview !== layout.showPreview) {
        void syncPreviewEnabledState(next.showPreview);
      }
      if (next.bibleWorkspaceMode === 'tab' && activeWorkspacePage === 'bible') {
        setActiveWorkspacePage('console');
        setBottomTab('bible');
      }
    },
    [applyLayout, syncPreviewEnabledState, layout.showPreview, activeWorkspacePage]
  );

  const isHorizontalDock = layout.libraryDock === 'left' || layout.libraryDock === 'right';
  const showDeck = visibleDeckPanels.length > 0;
  const showLibraryArea = layout.showLibrary && visibleLibraryTabList.length > 0;
  const isBiblePageActive =
    layout.bibleWorkspaceMode === 'dedicated-page'
      ? activeWorkspacePage === 'bible'
      : activeWorkspacePage === 'console' && layout.showLibrary && bottomTab === 'bible';

  // Renderizadores modulares de cada painel do deck (sem botões de fechar/maximizar ou arrastar-para-reordenar)
  const renderSchedulePanel = () => (
    <section className="flex h-full min-h-0 min-w-0 flex-col bg-surface">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-chassis/80 px-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <ListMusic className="h-3.5 w-3.5 shrink-0 text-gold" />
          <h2 className="truncate text-xs font-semibold text-ink">Programação</h2>
          <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-ink-secondary">
            {schedule.length}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {schedule.length > 0 && (
            <button
              type="button"
              onClick={() => void handleClearSchedule()}
              className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                confirmClearSchedule
                  ? 'bg-tally-live text-white'
                  : 'text-ink-muted hover:text-tally-live'
              }`}
            >
              {confirmClearSchedule ? 'Limpar tudo?' : 'Limpar'}
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-white/6">
        {schedule.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-4 text-center text-xs text-ink-muted">
            <ListMusic className="mb-2 h-5 w-5 opacity-40" />
            <p className="font-medium text-ink-secondary">Ordem do culto vazia</p>
            {layout.density !== 'clean' && (
              <p className="mt-1 text-[11px] leading-relaxed">
                Clique em <strong className="text-ink">+ Culto</strong> nas abas para montar a
                sequência, ou personalize os painéis pelo menu <strong className="text-ink">Layout</strong>.
              </p>
            )}
          </div>
        ) : (
          schedule.map((item, idx) => {
            const isActive = activeScheduleId === item.id;
            return (
              <div
                key={item.id}
                onClick={() => setActiveScheduleId(item.id)}
                onDoubleClick={() => void activateScheduleItem(item, !layout.showPreview)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setActiveScheduleId(item.id);
                  setScheduleContextMenu({
                    position: { x: e.clientX, y: e.clientY },
                    item,
                    index: idx,
                  });
                }}
                className={`group flex cursor-pointer items-center gap-2 px-2.5 py-2 transition-colors ${
                  isActive ? 'bg-elevated' : 'hover:bg-elevated/55'
                }`}
              >
                <span className="w-4 shrink-0 font-mono text-[10px] tabular-nums text-ink-muted">
                  {idx + 1}
                </span>
                {scheduleIcon(item.kind)}
                <div className="min-w-0 flex-1">
                  <div
                    className={`truncate text-xs font-medium ${
                      isActive ? 'text-gold' : 'text-ink'
                    }`}
                  >
                    {item.title}
                  </div>
                  {item.subtitle && (
                    <div className="truncate text-[10px] text-ink-muted">{item.subtitle}</div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleMoveScheduleItem(idx, -1);
                    }}
                    disabled={idx === 0}
                    className="rounded p-0.5 text-ink-muted hover:bg-chassis hover:text-ink disabled:opacity-25"
                    aria-label="Mover item para cima"
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleMoveScheduleItem(idx, 1);
                    }}
                    disabled={idx === schedule.length - 1}
                    className="rounded p-0.5 text-ink-muted hover:bg-chassis hover:text-ink disabled:opacity-25"
                    aria-label="Mover item para baixo"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleRemoveScheduleItem(item.id);
                    }}
                    className="rounded p-0.5 text-ink-muted hover:bg-chassis hover:text-tally-live"
                    aria-label="Remover item da programação"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );

  const renderPreviewPanel = () => (
    <section className="flex h-full min-h-0 min-w-0 flex-col border-t-2 border-tally-preview bg-surface">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-chassis/80 px-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="tally-led tally-led-preview" />
          <span className="tally-label text-tally-preview">PRÉVIA</span>
          <span className="truncate text-xs text-ink-secondary">
            {liveState.previewState.title ||
              (hasPendingPreviewBg && previewBgMedia ? previewBgMedia.name : 'Nenhum conteúdo')}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {layout.showSchedule && liveState.previewState.kind !== 'empty' && (
            <button
              type="button"
              onClick={() =>
                void handleAddToSchedule({
                  kind:
                    liveState.previewState.kind === 'empty'
                      ? 'song'
                      : liveState.previewState.kind,
                  ref_id: liveState.previewState.itemId,
                  title: liveState.previewState.title || 'Item da Prévia',
                  subtitle: liveState.previewState.subtitle,
                  payload_json: JSON.stringify(liveState.previewState),
                })
              }
              title="Adicionar item em prévia à Programação"
              className="inline-flex items-center gap-1 rounded border border-white/12 bg-elevated px-2 py-1 text-[11px] font-medium text-ink-secondary hover:border-gold/50 hover:text-gold"
            >
              <ListPlus className="h-3 w-3" />
              {layout.density !== 'clean' && '+ Culto'}
            </button>
          )}

          <button
            type="button"
            disabled={!hasAnythingInPreview}
            title={
              hasAnythingInPreview
                ? 'Enviar o conteúdo e/ou fundo da Prévia para o Ao Vivo (Atalho: Enter)'
                : 'Dê duplo clique em uma música, versículo ou fundo para carregar na Prévia primeiro'
            }
            onClick={() =>
              void handleGoLive(undefined, undefined, { includePreviewBackground: true })
            }
            className="inline-flex items-center gap-1.5 rounded bg-tally-preview px-2.5 py-1 text-xs font-bold text-[#07120C] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Radio className="h-3.5 w-3.5" />
            IR AO VIVO
          </button>
        </div>
      </div>

      <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden p-2.5">
        {/* Monitor 16:9 elástico controlado pelo divisor vertical abaixo */}
        <div className="flex shrink-0 items-center justify-center rounded-md border border-tally-preview/35 bg-well p-1">
          <div
            style={{ width: `min(100%, ${previewMonitorWidthLimitPx}px)` }}
            className="aspect-video overflow-hidden rounded-sm"
          >
            <ProjectionStageCanvas
              content={liveState.previewState}
              backgroundMedia={previewBgMedia}
              backgroundPlayback={previewBackgroundPlayback}
              effects={liveState.effects}
              liveCard={liveState.liveCard}
              profile={liveState.outputs.main}
              mediaBaseUrl={httpBase}
              churchName={liveState.churchName}
              logoSubtitle={liveState.logoSubtitle}
              staticVideoPoster={previewSharesLiveVideo}
              suspendPlayback={previewMonitorSuspended}
              compact
            />
          </div>
        </div>

        {/* Divisor vertical para redimensionar altura do monitor da Prévia */}
        <div
          onMouseDown={(e) => handleStartMonitorResize('preview', e)}
          role="separator"
          aria-orientation="horizontal"
          aria-label="Redimensionar altura do monitor de Prévia"
          title="Arraste para cima ou para baixo para aumentar ou diminuir a tela da Prévia"
          className="group flex h-2 shrink-0 cursor-row-resize items-center justify-center rounded transition-colors hover:bg-gold/20"
        >
          <span className="h-0.5 w-10 rounded-full bg-white/15 transition-colors group-hover:bg-gold/80" />
        </div>

        {/* Sub-abas da Prévia */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 pb-1.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPreviewToolTab('slides')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                previewToolTab === 'slides'
                  ? 'bg-elevated text-tally-preview'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Layers className="h-3 w-3" />
              Slides ({previewSlides.length})
            </button>
            <button
              type="button"
              onClick={() => setPreviewToolTab('effects')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                previewToolTab === 'effects'
                  ? 'bg-elevated text-gold'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Sliders className="h-3 w-3" />
              Efeitos
            </button>
            <button
              type="button"
              onClick={() => setPreviewToolTab('card')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                previewToolTab === 'card'
                  ? 'bg-elevated text-gold'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Type className="h-3 w-3" />
              Placa Ao Vivo
              {liveState.liveCard.enabled && (
                <span className="tally-led tally-led-live ml-0.5" />
              )}
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
          {previewToolTab === 'slides' &&
            (previewSlides.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded border border-dashed border-white/10 px-4 py-4 text-center text-xs text-ink-muted">
                Clique em uma música, versículo ou item para preparar a prévia aqui.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5 xl:grid-cols-3">
                {previewSlides.map((slide, idx) => {
                  const isSelected = idx === liveState.previewState.activeSlideIndex;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() =>
                        void handleSetPreview({
                          ...liveState.previewState,
                          activeSlideIndex: idx,
                        })
                      }
                      onDoubleClick={() =>
                        void handleGoLive(undefined, idx, { includePreviewBackground: true })
                      }
                      className={`flex flex-col rounded border p-2 text-left transition-colors ${
                        isSelected
                          ? 'border-tally-preview bg-tally-preview/12'
                          : 'border-white/8 bg-chassis/70 hover:border-white/20 hover:bg-elevated/70'
                      }`}
                    >
                      <span
                        className={`mb-0.5 font-mono text-[10px] font-semibold ${
                          isSelected ? 'text-tally-preview' : 'text-ink-muted'
                        }`}
                      >
                        {slide.label || `Slide ${idx + 1}`}
                      </span>
                      <span className="line-clamp-2 whitespace-pre-line text-[11px] leading-snug text-ink">
                        {slide.text}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}

          {previewToolTab === 'effects' && (
            <PreviewEffectsPanel
              effects={liveState.effects}
              onUpdateEffects={handleUpdateEffects}
            />
          )}

          {previewToolTab === 'card' && (
            <PreviewLiveCardPanel
              liveCard={liveState.liveCard}
              showSchedule={layout.showSchedule}
              onUpdateCard={handleUpdateCard}
              onAddToSchedule={handleAddToSchedule}
            />
          )}
        </div>
      </div>
    </section>
  );

  const renderLivePanel = () => (
    <section className="flex h-full min-h-0 min-w-0 flex-col border-t-2 border-tally-live bg-surface">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-chassis/80 px-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="tally-led tally-led-live" />
          <span className="tally-label text-tally-live">NO AR</span>
          {!layout.showPreview && (
            <span className="rounded bg-tally-live/20 px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wider text-tally-live">
              DIRETO AO VIVO
            </span>
          )}
          <span className="truncate text-xs text-ink-secondary">
            {liveState.liveState.title || 'Aguardando projeção'}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {liveState.blackout && (
            <span className="rounded bg-tally-live px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
              TELA PRETA
            </span>
          )}
          {(liveState.clearText || liveState.cleanScreen) && !liveState.blackout && (
            <span className="rounded bg-gold/25 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-gold">
              SÓ FUNDO
            </span>
          )}
          {liveState.hideBackground && !liveState.blackout && (
            <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink-secondary">
              SEM FUNDO
            </span>
          )}
          {liveState.logoMode && !liveState.blackout && (
            <span className="rounded bg-gold px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0D0F12]">
              LOGO
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden p-2.5">
        {/* Monitor 16:9 fiel do que está NO AR (redimensionável de forma independente pelo divisor abaixo) */}
        <div className="flex shrink-0 items-center justify-center rounded-md border border-tally-live/45 bg-well p-1">
          <div
            style={{ width: `min(100%, ${liveMonitorWidthLimitPx}px)` }}
            className="aspect-video overflow-hidden rounded-sm"
          >
            <ProjectionStageCanvas
              content={liveState.liveState}
              backgroundMedia={liveState.backgroundMedia}
              backgroundPlayback={liveState.backgroundPlayback}
              effects={liveState.effects}
              liveCard={liveState.liveCard}
              profile={liveState.outputs.main}
              blackout={liveState.blackout}
              clearText={liveState.clearText}
              cleanScreen={liveState.cleanScreen}
              hideBackground={liveState.hideBackground}
              idleScreenMode={liveState.idleScreenMode}
              logoMode={liveState.logoMode}
              mediaBaseUrl={httpBase}
              suspendPlayback={liveMonitorSuspended}
              reportTelemetry={consoleReportsTelemetry}
              onVideoTelemetry={handleConsoleVideoTelemetry}
              churchName={liveState.churchName}
              logoSubtitle={liveState.logoSubtitle}
              compact
            />
          </div>
        </div>

        {/* Divisor vertical para redimensionar altura do monitor No Ar */}
        <div
          onMouseDown={(e) => handleStartMonitorResize('live', e)}
          role="separator"
          aria-orientation="horizontal"
          aria-label="Redimensionar altura do monitor No Ar"
          title="Arraste para cima ou para baixo para aumentar ou diminuir a tela do No Ar"
          className="group flex h-2 shrink-0 cursor-row-resize items-center justify-center rounded transition-colors hover:bg-gold/20"
        >
          <span className="h-0.5 w-10 rounded-full bg-white/15 transition-colors group-hover:bg-gold/80" />
        </div>

        {/* Barra de Transporte & Corte */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 rounded-md border border-white/10 bg-chassis/80 px-2 py-1.5">
          {liveSlideTotal > 0 ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handlePrevSlide()}
                disabled={liveState.liveState.activeSlideIndex <= 0}
                className="inline-flex items-center gap-1 rounded border border-white/12 bg-elevated px-2 py-1 text-xs font-medium text-ink transition-colors hover:border-gold/50 disabled:opacity-35"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                {layout.density !== 'clean' && 'Anterior'}
              </button>

              <span className="min-w-[64px] text-center font-mono text-[11px] font-semibold tabular-nums text-ink-secondary">
                {liveSlideCurrent} / {liveSlideTotal}
              </span>

              <button
                type="button"
                onClick={() => void handleNextSlide()}
                disabled={liveState.liveState.activeSlideIndex >= liveSlideTotal - 1}
                className="inline-flex items-center gap-1 rounded border border-white/12 bg-elevated px-2 py-1 text-xs font-medium text-ink transition-colors hover:border-gold/50 disabled:opacity-35"
              >
                {layout.density !== 'clean' && 'Próximo'}
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <span className="px-1 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              {liveState.idleScreenMode === 'logo'
                ? 'Ocioso · Logo'
                : liveState.idleScreenMode === 'black'
                  ? 'Ocioso · Tela Preta'
                  : 'Ocioso · Só Fundo'}
            </span>
          )}

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => void handleToggleClearText()}
              title="Oculta letra/texto mantendo imagem ou vídeo de fundo (Atalho: F9 ou C)"
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition-colors ${
                liveState.clearText || liveState.cleanScreen
                  ? 'border-gold bg-gold/25 text-gold'
                  : 'border-white/12 bg-elevated text-ink-secondary hover:text-ink'
              }`}
            >
              <EyeOff className="h-3 w-3" />
              <span className="font-mono text-[10px] opacity-80">F9</span> Só Fundo
            </button>

            <button
              type="button"
              onClick={() => void handleToggleBlackout()}
              title="Tela preta (Atalho: F10 ou B)"
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition-colors ${
                liveState.blackout
                  ? 'border-tally-live bg-tally-live text-white'
                  : 'border-white/12 bg-elevated text-ink-secondary hover:text-ink'
              }`}
            >
              <Square className="h-3 w-3" />
              <span className="font-mono text-[10px] opacity-80">F10</span> Tela Preta
            </button>

            <button
              type="button"
              onClick={() => void handleClearAll()}
              title="Volta ao fundo padrão limpando a projeção (Atalho: F8 ou Esc)"
              className="inline-flex items-center gap-1 rounded border border-white/12 bg-elevated px-2 py-1 text-[11px] font-semibold text-ink-secondary transition-colors hover:border-gold/50 hover:text-ink"
            >
              <RotateCcw className="h-3 w-3" />
              <span className="font-mono text-[10px] opacity-80">F8</span> Fundo
            </button>

            <button
              type="button"
              onClick={() => void handleToggleLogo()}
              title="Exibe tela de logo sobre o fundo (Atalho: L ou Ctrl+L)"
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition-colors ${
                liveState.logoMode
                  ? 'border-gold bg-gold text-[#0D0F12]'
                  : 'border-white/12 bg-elevated text-ink-secondary hover:text-ink'
              }`}
            >
              <Sparkles className="h-3 w-3" />
              <span className="font-mono text-[10px] opacity-80">L</span> Logo
            </button>
          </div>
        </div>

        {/* Controles do Fundo Ativo (Travar Estático + Tempo Preciso + Editar Mídia — folha isolada) */}
        <BackgroundVideoControls
          backgroundMedia={liveState.backgroundMedia}
          playback={liveState.backgroundPlayback}
          onTogglePaused={handleToggleBackgroundPaused}
          onSeek={handleSeekBackground}
          onStep={handleStepBackground}
          onToggleLoop={handleToggleBackgroundLoop}
          onEditMedia={handleOpenMediaEditor}
        />

        {/* Grade rápida de slides do item NO AR */}
        <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
          {liveSlides.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center rounded border border-dashed border-white/8 px-4 py-4 text-center text-xs text-ink-muted">
              <p className="font-medium text-ink-secondary">
                {layout.showPreview ? 'Nenhum conteúdo no ar' : 'Modo Direto Ao Vivo ativo'}
              </p>
              {layout.density !== 'clean' && (
                <p className="mt-1 text-[11px]">
                  {layout.showPreview
                    ? 'Selecione um item e clique em IR AO VIVO, ou dê duplo clique.'
                    : 'Clique em qualquer música, versículo ou fundo para projetar na hora.'}
                </p>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1.5 xl:grid-cols-3">
              {liveSlides.map((slide, idx) => {
                const isCurrent = idx === liveState.liveState.activeSlideIndex;
                const isNext = idx === liveState.liveState.activeSlideIndex + 1;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => void handleSetSlide(idx)}
                    className={`flex flex-col rounded border p-2 text-left transition-colors ${
                      isCurrent
                        ? 'border-tally-live bg-tally-live/15'
                        : isNext
                          ? 'border-gold/40 bg-gold/8 hover:bg-gold/14'
                          : 'border-white/8 bg-chassis/70 hover:border-white/20 hover:bg-elevated/70'
                    }`}
                  >
                    <div className="mb-0.5 flex items-center justify-between gap-1">
                      <span
                        className={`truncate font-mono text-[10px] font-semibold ${
                          isCurrent
                            ? 'text-tally-live'
                            : isNext
                              ? 'text-gold'
                              : 'text-ink-muted'
                        }`}
                      >
                        {slide.label || `Slide ${idx + 1}`}
                      </span>
                      {isNext && (
                        <span className="shrink-0 rounded bg-gold/20 px-1 font-mono text-[9px] text-gold">
                          Próx
                        </span>
                      )}
                    </div>
                    <span className="line-clamp-2 whitespace-pre-line text-[11px] leading-snug text-ink">
                      {slide.text}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Mini-barra do Retorno (Palco) isolada em folha React.memo */}
        {layout.showStageBar && (
          <StageTimerBar
            stageTimer={liveState.stageTimer}
            stageAlert={liveState.stageAlert}
            onUpdateTimer={handleUpdateTimer}
            onUpdateAlert={handleUpdateAlert}
          />
        )}
      </div>
    </section>
  );

  const renderDeckPanelById = (id: DeckPanelId) => {
    if (id === 'schedule') return renderSchedulePanel();
    if (id === 'preview') return renderPreviewPanel();
    return renderLivePanel();
  };

  // Seção do Deck de Monitores (com splitters suaves entre colunas)
  const deckSectionNode = (
    <div
      ref={deckContainerRef}
      style={
        showLibraryArea
          ? isHorizontalDock
            ? { width: `${layout.deckRatio}%` }
            : { height: `${layout.deckRatio}%` }
          : undefined
      }
      className={`flex min-h-0 min-w-0 overflow-hidden bg-chassis ${
        showLibraryArea ? 'shrink-0' : 'flex-1'
      }`}
    >
      {visibleDeckPanels.map((panelId, idx) => {
        const weight = Math.max(10, layout.deckWeights[panelId] || 33);
        const nextPanelId = visibleDeckPanels[idx + 1];
        return (
          <React.Fragment key={panelId}>
            <div
              style={{ flexGrow: weight, flexBasis: 0 }}
              className="min-h-0 min-w-[180px] overflow-hidden"
            >
              {renderDeckPanelById(panelId)}
            </div>
            {nextPanelId && (
              <div
                onMouseDown={(e) => handleStartColumnResize(panelId, nextPanelId, e)}
                role="separator"
                aria-orientation="vertical"
                title="Arraste para redimensionar as colunas"
                className="w-1.5 shrink-0 cursor-col-resize border-x border-white/8 bg-chassis transition-colors hover:bg-gold/40"
              />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );

  // Seção da Biblioteca (sem botões de fechar/maximizar ou arraste de abas)
  const librarySectionNode = (
    <div
      style={
        showDeck
          ? isHorizontalDock
            ? { width: `${100 - layout.deckRatio}%` }
            : { height: `${100 - layout.deckRatio}%` }
          : undefined
      }
      className={`flex min-h-0 min-w-0 flex-col overflow-hidden bg-surface ${
        showDeck ? 'shrink-0' : 'flex-1'
      }`}
    >
      {/* Barra de abas da biblioteca */}
      <div
        role="tablist"
        aria-label="Biblioteca e saídas de projeção"
        className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-chassis px-2.5"
      >
        <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto">
          {visibleLibraryTabList.map((tabId) => {
            const meta = LIBRARY_TAB_META[tabId];
            const Icon = meta.icon;
            const active = bottomTab === tabId;
            return (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setBottomTab(tabId)}
                className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-gold text-gold'
                    : 'border-transparent text-ink-secondary hover:text-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>

        {!isElectron && layout.density === 'studio' && (
          <span className="hidden shrink-0 font-mono text-[10px] text-ink-muted xl:inline">
            Prévia web
          </span>
        )}
      </div>

      {/* Conteúdo da aba selecionada */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {bottomTab === 'bible' && (
          <BibleTab
            catalogRevision={catalogRevision}
            defaultVersionCode={settings.defaultBibleVersion}
            viewStyle={layout.bibleViewStyle}
            workspaceMode={layout.bibleWorkspaceMode}
            quickTypeEnabled={layout.bibleQuickType}
            previewEnabled={layout.showPreview}
            density={layout.density}
            blockGlobalType={blockGlobalShortcuts}
            onChangeViewStyle={handleBibleChangeViewStyle}
            onChangeWorkspaceMode={handleBibleChangeWorkspaceFromTab}
            onToggleQuickType={handleBibleToggleQuickType}
            onPreviewContent={handlePreviewContentCallback}
            onGoLiveContent={handleGoLiveCallback}
            onAddToSchedule={handleAddToScheduleCallback}
            onOpenCatalog={handleOpenCatalogSection}
          />
        )}

        {bottomTab === 'songs' && (
          <SongsTab
            catalogRevision={catalogRevision}
            mediaList={mediaList}
            previewEnabled={layout.showPreview}
            onPreviewContent={handlePreviewContentCallback}
            onGoLiveContent={handleGoLiveCallback}
            onAddToSchedule={handleAddToScheduleCallback}
            onOpenCatalog={handleOpenCatalogSection}
            onModalVisibilityChange={setChildModalOpen}
          />
        )}

        {bottomTab === 'media' && (
          <MediaTab
            mediaList={mediaList}
            previewBackgroundMedia={liveState.previewBackgroundMedia}
            liveBackgroundMedia={liveState.backgroundMedia}
            httpBase={httpBase}
            previewEnabled={layout.showPreview}
            onRefreshMedia={refreshMedia}
            onApplyBackground={handleMediaApplyBackground}
            onAddToSchedule={handleAddToScheduleCallback}
            onEditMedia={handleOpenMediaEditor}
          />
        )}

        {bottomTab === 'outputs' && (
          <div className="h-full overflow-y-auto">
            <OutputsManagerPanel
              liveState={liveState}
              displays={displays}
              outputStatus={outputStatus}
              outputsLocked={settings.outputsLocked}
              overlayEnabled={isOverlayEnabled}
              onToggleOutputsLocked={handleToggleOutputsLocked}
              onToggleOverlayEnabled={handleToggleOverlayEnabled}
              onProfilesUpdated={refreshOutputsInfo}
            />
          </div>
        )}
      </div>
    </div>
  );

  const mainSplitterNode =
    showDeck && showLibraryArea ? (
      <div
        onMouseDown={handleStartMainResize}
        role="separator"
        aria-orientation={isHorizontalDock ? 'vertical' : 'horizontal'}
        title="Arraste para ajustar livremente a proporção entre Monitores e Biblioteca"
        className={
          isHorizontalDock
            ? 'w-1.5 shrink-0 cursor-col-resize border-x border-white/10 bg-chassis transition-colors hover:bg-gold/40'
            : 'h-1.5 shrink-0 cursor-row-resize border-y border-white/10 bg-chassis transition-colors hover:bg-gold/40'
        }
      />
    ) : null;

  const libraryComesFirst = layout.libraryDock === 'top' || layout.libraryDock === 'left';

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-chassis text-ink select-none">
      {/* BARRA SUPERIOR LIMPA: Menu Bar à esquerda + apenas botões Console F1 / Bíblia F2 à direita */}
      <header className="flex h-10 shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-chassis px-3">
        <div className="flex min-w-0 items-center">
          <TopMenuBar
            mainOpen={outputStatus.mainOpen}
            stageOpen={outputStatus.stageOpen}
            outputsLocked={settings.outputsLocked}
            overlayEnabled={isOverlayEnabled}
            overlayRunning={outputStatus.overlayRunning}
            overlayUrl={outputStatus.overlayUrl}
            previewEnabled={layout.showPreview}
            idleScreenMode={liveState.idleScreenMode}
            churchName={settings.churchName || liveState.churchName}
            logoSubtitle={settings.logoSubtitle ?? liveState.logoSubtitle}
            onImportBackground={handleImportBackground}
            onImportSongsJson={handleImportSongsJson}
            onToggleMainOutput={handleToggleMainOutput}
            onToggleStageOutput={handleToggleStageOutput}
            onToggleOutputsLocked={handleToggleOutputsLocked}
            onToggleOverlayEnabled={handleToggleOverlayEnabled}
            onOpenOutputsPanel={handleOpenOutputsPanel}
            onOpenLayoutModal={handleOpenLayoutModal}
            onTogglePreviewEnabled={handleSetPreviewEnabled}
            onOpenCatalog={handleOpenCatalogFromMenu}
            onChangeIdleScreenMode={handleChangeIdleScreenMode}
            onSaveChurchIdentity={handleSaveChurchIdentity}
            holyricsDetectedPath={holyricsDetectedPath}
            holyricsImporting={holyricsImporting}
            holyricsProgress={holyricsProgress}
            holyricsResult={holyricsResult}
            onImportFromHolyrics={handleImportFromHolyrics}
            onMenuOpenChange={setTopMenuOpen}
          />
        </div>

        <nav
          aria-label="Alternar entre Console e Bíblia"
          className="inline-flex shrink-0 items-center rounded-md border border-white/12 bg-surface p-0.5"
        >
          <button
            type="button"
            onClick={handleSelectConsolePage}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-semibold transition-colors ${
              !isBiblePageActive
                ? 'bg-elevated text-ink'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <MonitorPlay className="h-3.5 w-3.5 text-gold" />
            Console
            <span className="font-mono text-[9px] text-ink-muted">F1</span>
          </button>
          <button
            type="button"
            onClick={handleSelectBiblePage}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-semibold transition-colors ${
              isBiblePageActive
                ? 'bg-gold text-[#0D0F12]'
                : 'text-ink-secondary hover:text-ink'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Bíblia
            <span
              className={`font-mono text-[9px] ${
                isBiblePageActive ? 'text-[#0D0F12]/70' : 'text-ink-muted'
              }`}
            >
              F2
            </span>
          </button>
        </nav>
      </header>

      {/* CORPO PRINCIPAL: PÁGINA EXCLUSIVA DA BÍBLIA (ESTILO HOLYRICS) OU CONSOLE MODULAR */}
      {layout.bibleWorkspaceMode === 'dedicated-page' && activeWorkspacePage === 'bible' ? (
        <div className="flex flex-1 min-h-0 overflow-hidden bg-surface">
          <div className="flex flex-1 min-h-0 min-w-0 flex-col overflow-hidden">
            <BibleTab
              catalogRevision={catalogRevision}
              defaultVersionCode={settings.defaultBibleVersion}
              viewStyle={layout.bibleViewStyle}
              workspaceMode={layout.bibleWorkspaceMode}
              quickTypeEnabled={layout.bibleQuickType}
              previewEnabled={layout.showPreview}
              isDedicatedView
              density={layout.density}
              blockGlobalType={blockGlobalShortcuts}
              onChangeViewStyle={handleBibleChangeViewStyle}
              onChangeWorkspaceMode={handleBibleChangeWorkspaceFromPage}
              onToggleQuickType={handleBibleToggleQuickType}
              onPreviewContent={handlePreviewContentCallback}
              onGoLiveContent={handleGoLiveCallback}
              onAddToSchedule={handleAddToScheduleCallback}
              onOpenCatalog={handleOpenCatalogSection}
            />
          </div>

          {/* Mini-dock lateral NO AR recolhível para projetar e controlar sem sair da Bíblia */}
          {bibleSideLiveOpen ? (
            <aside className="flex w-[320px] shrink-0 flex-col border-l border-white/10 bg-chassis/85">
              <div className="flex h-9 items-center justify-between border-b border-white/10 px-3">
                <div className="flex items-center gap-2">
                  <span className="tally-led tally-led-live" />
                  <span className="tally-label text-tally-live">NO AR</span>
                </div>
                <button
                  type="button"
                  onClick={() => setBibleSideLiveOpen(false)}
                  title="Recolher monitor lateral para tela 100% limpa"
                  className="rounded p-1 text-ink-muted hover:bg-elevated hover:text-ink"
                  aria-label="Recolher monitor lateral"
                >
                  <PanelRightClose className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
                <div className="overflow-hidden rounded-md border border-tally-live/45 bg-well p-1">
                  <div className="aspect-video w-full overflow-hidden rounded-sm">
                    <ProjectionStageCanvas
                      content={liveState.liveState}
                      backgroundMedia={liveState.backgroundMedia}
                      backgroundPlayback={liveState.backgroundPlayback}
                      effects={liveState.effects}
                      liveCard={liveState.liveCard}
                      profile={liveState.outputs.main}
                      blackout={liveState.blackout}
                      clearText={liveState.clearText}
                      cleanScreen={liveState.cleanScreen}
                      hideBackground={liveState.hideBackground}
                      idleScreenMode={liveState.idleScreenMode}
                      logoMode={liveState.logoMode}
                      mediaBaseUrl={httpBase}
                      suspendPlayback={liveMonitorSuspended}
                      reportTelemetry={consoleReportsTelemetry}
                      onVideoTelemetry={handleConsoleVideoTelemetry}
                      churchName={liveState.churchName}
                      logoSubtitle={liveState.logoSubtitle}
                      compact
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-1 rounded border border-white/10 bg-surface px-2 py-1.5">
                  <button
                    type="button"
                    onClick={() => void handlePrevSlide()}
                    disabled={liveSlideTotal === 0 || liveState.liveState.activeSlideIndex <= 0}
                    className="rounded border border-white/10 bg-elevated p-1 text-ink disabled:opacity-35"
                    aria-label="Slide anterior"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-ink-secondary">
                    {liveSlideCurrent} / {liveSlideTotal}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleNextSlide()}
                    disabled={
                      liveSlideTotal === 0 ||
                      liveState.liveState.activeSlideIndex >= liveSlideTotal - 1
                    }
                    className="rounded border border-white/10 bg-elevated p-1 text-ink disabled:opacity-35"
                    aria-label="Próximo slide"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => void handleToggleClearText()}
                    className={`rounded border py-1.5 text-[11px] font-semibold ${
                      liveState.clearText || liveState.cleanScreen
                        ? 'border-gold bg-gold/25 text-gold'
                        : 'border-white/12 bg-elevated text-ink-secondary hover:text-ink'
                    }`}
                  >
                    F9 Só Fundo
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleBlackout()}
                    className={`rounded border py-1.5 text-[11px] font-semibold ${
                      liveState.blackout
                        ? 'border-tally-live bg-tally-live text-white'
                        : 'border-white/12 bg-elevated text-ink-secondary hover:text-ink'
                    }`}
                  >
                    F10 Tela Preta
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleClearAll()}
                    className="rounded border border-white/12 bg-elevated py-1.5 text-[11px] font-semibold text-ink-secondary hover:text-ink"
                  >
                    F8 Fundo
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleLogo()}
                    className={`rounded border py-1.5 text-[11px] font-semibold ${
                      liveState.logoMode
                        ? 'border-gold bg-gold text-[#0D0F12]'
                        : 'border-white/12 bg-elevated text-ink-secondary hover:text-ink'
                    }`}
                  >
                    L Logo
                  </button>
                </div>

                <BackgroundVideoControls
                  backgroundMedia={liveState.backgroundMedia}
                  playback={liveState.backgroundPlayback}
                  compact
                  onTogglePaused={handleToggleBackgroundPaused}
                  onSeek={handleSeekBackground}
                  onStep={handleStepBackground}
                  onToggleLoop={handleToggleBackgroundLoop}
                  onEditMedia={handleOpenMediaEditor}
                />

                {(liveState.previewState.kind !== 'empty' || hasPendingPreviewBg) && (
                  <div className="space-y-1.5 rounded-md border border-tally-preview/30 bg-surface p-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-tally-preview">PRÉVIA</span>
                      <span className="truncate text-ink-muted">
                        {liveState.previewState.title || previewBgMedia?.name || 'Fundo em prévia'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleGoLive(undefined, undefined, { includePreviewBackground: true })
                      }
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded bg-tally-preview py-1.5 text-xs font-bold text-[#07120C] hover:opacity-90"
                    >
                      <Radio className="h-3.5 w-3.5" />
                      IR AO VIVO
                    </button>
                  </div>
                )}

                <p className="mt-auto text-[11px] leading-relaxed text-ink-muted">
                  Dica: comece a digitar (ex.: <span className="font-mono text-gold">jo 3 16</span>)
                  para buscar direto. <span className="font-mono text-ink">Shift+Enter</span> projeta
                  na hora; <span className="font-mono text-ink">F1</span> volta ao Console.
                </p>
              </div>
            </aside>
          ) : (
            <div className="flex flex-col items-center border-l border-white/10 bg-chassis px-1.5 py-2">
              <button
                type="button"
                onClick={() => setBibleSideLiveOpen(true)}
                title="Mostrar monitor lateral No Ar"
                className="rounded p-1.5 text-ink-muted hover:bg-elevated hover:text-gold"
                aria-label="Mostrar monitor lateral No Ar"
              >
                <PanelRightOpen className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      ) : (
        <div
          ref={splitContainerRef}
          className={`flex flex-1 min-h-0 overflow-hidden ${
            isHorizontalDock ? 'flex-row' : 'flex-col'
          }`}
        >
          {libraryComesFirst ? (
            <>
              {showLibraryArea && librarySectionNode}
              {mainSplitterNode}
              {showDeck && deckSectionNode}
            </>
          ) : (
            <>
              {showDeck && deckSectionNode}
              {mainSplitterNode}
              {showLibraryArea && librarySectionNode}
            </>
          )}
        </div>
      )}

      {/* Modal de Personalização de Layout (com Pré-visualização ao vivo) */}
      <LayoutCustomizerPopover
        open={layoutMenuOpen}
        layout={layout}
        overlayEnabled={isOverlayEnabled}
        onToggleOverlayEnabled={handleToggleOverlayEnabled}
        onChange={handleLayoutChange}
        onClose={handleCloseLayoutMenu}
      />

      {/* Modal Editor de Aparência de Mídia & Letra (estilo Holyrics) */}
      <MediaAppearanceEditorModal
        open={editingMedia !== null}
        media={editingMedia}
        mainProfile={liveState.outputs.main}
        globalEffects={liveState.effects}
        httpBase={httpBase}
        onSaveMediaAppearance={handleSaveMediaAppearance}
        onSaveMainProfile={handleSaveMainProfile}
        onClose={handleCloseMediaEditor}
      />

      {/* Menu de Contexto da Programação (Culto) */}
      <ContextMenu
        position={scheduleContextMenu?.position ?? null}
        header={scheduleContextMenu?.item.title}
        items={
          scheduleContextMenu
            ? ([
                {
                  id: 'schedule-live',
                  label: 'Apresentar Ao Vivo',
                  icon: <Radio className="h-3.5 w-3.5" />,
                  variant: 'live',
                  onSelect: () => void activateScheduleItem(scheduleContextMenu.item, true),
                },
                {
                  id: 'schedule-preview',
                  label: 'Apresentar na Prévia',
                  icon: <Eye className="h-3.5 w-3.5" />,
                  variant: 'preview',
                  onSelect: () => void activateScheduleItem(scheduleContextMenu.item, false),
                },
                { id: 'div-1', type: 'divider' },
                {
                  id: 'schedule-up',
                  label: 'Mover para cima',
                  icon: <ChevronUp className="h-3.5 w-3.5" />,
                  disabled: scheduleContextMenu.index <= 0,
                  onSelect: () => void handleMoveScheduleItem(scheduleContextMenu.index, -1),
                },
                {
                  id: 'schedule-down',
                  label: 'Mover para baixo',
                  icon: <ChevronDown className="h-3.5 w-3.5" />,
                  disabled: scheduleContextMenu.index >= schedule.length - 1,
                  onSelect: () => void handleMoveScheduleItem(scheduleContextMenu.index, 1),
                },
                { id: 'div-2', type: 'divider' },
                {
                  id: 'schedule-remove',
                  label: 'Remover da Programação',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  variant: 'danger',
                  onSelect: () => void handleRemoveScheduleItem(scheduleContextMenu.item.id),
                },
              ] satisfies ContextMenuItem[])
            : []
        }
        onClose={() => setScheduleContextMenu(null)}
      />

      {/* Modal de Boas-Vindas & Catálogo */}
      <CatalogModal
        open={catalogOpen}
        isFirstRun={!settings.onboardingCompleted}
        initialSection={catalogSection}
        onClose={handleCloseCatalog}
        onCompleteOnboarding={handleCompleteOnboarding}
        onCatalogChanged={handleCatalogChanged}
      />
    </div>
  );
}
