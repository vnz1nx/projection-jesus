import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Copy,
  Layers,
  Lock,
  Monitor,
  MonitorPlay,
  Power,
  Radio,
  Tv,
  Unlink,
  Unlock,
} from 'lucide-react';
import { ProjectionStageCanvas } from '@/components/projection/ProjectionStageCanvas';
import { OverlayDisplaySurface } from '@/views/OverlayOutputView';
import { StageDisplaySurface } from '@/views/StageOutputView';
import type {
  DisplayInfo,
  LiveState,
  MainOutputProfile,
  OutputKind,
  OutputProfilesMap,
  OutputRuntimeStatus,
  OverlayOutputProfile,
  ProjectionContent,
  StageOutputProfile,
} from '@shared/types';

export interface OutputsManagerPanelProps {
  liveState: LiveState;
  displays: DisplayInfo[];
  outputStatus: OutputRuntimeStatus;
  outputsLocked?: boolean;
  overlayEnabled?: boolean;
  onToggleOutputsLocked?: (locked: boolean) => void;
  onToggleOverlayEnabled?: (enabled: boolean) => void;
  onProfilesUpdated?: () => void;
}

const FONT_OPTIONS = [
  { label: 'Plus Jakarta Sans', value: '"Plus Jakarta Sans", sans-serif' },
  { label: 'Merriweather (Editorial)', value: '"Merriweather", Georgia, serif' },
  { label: 'JetBrains Mono', value: '"JetBrains Mono", monospace' },
  { label: 'Georgia (Clássica)', value: 'Georgia, "Times New Roman", serif' },
  { label: 'Sistema (Sans)', value: 'system-ui, -apple-system, sans-serif' },
] as const;

const FONT_WEIGHTS = [
  { label: 'Normal', value: 400 },
  { label: 'Semi', value: 600 },
  { label: 'Bold', value: 700 },
  { label: 'Extra', value: 800 },
] as const;

const TEXT_COLOR_SWATCHES = ['#ffffff', '#f8fafc', '#fde68a', '#fbbf24', '#93c5fd'];

const SAMPLE_PREVIEW_CONTENT: ProjectionContent = {
  kind: 'bible',
  itemId: 'sample-preview',
  title: 'Salmos 23',
  subtitle: 'ACF',
  activeSlideIndex: 0,
  slides: [
    {
      index: 0,
      label: 'Versículo 1',
      text: 'O Senhor é o meu pastor;\nnada me faltará.',
      reference: 'Salmos 23:1 (ACF)',
    },
    {
      index: 1,
      label: 'Versículo 2',
      text: 'Deitar-me faz em verdes pastos,\nguia-me mansamente a águas tranquilas.',
      reference: 'Salmos 23:2 (ACF)',
    },
  ],
};

const CHECKERBOARD_STYLE: React.CSSProperties = {
  backgroundColor: '#161920',
  backgroundImage:
    'linear-gradient(45deg, #222733 25%, transparent 25%), linear-gradient(-45deg, #222733 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #222733 75%), linear-gradient(-45deg, transparent 75%, #222733 75%)',
  backgroundSize: '18px 18px',
  backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0',
};

const FOCUS_RING =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93B]';

export const OutputsManagerPanel: React.FC<OutputsManagerPanelProps> = React.memo(({
  liveState,
  displays,
  outputStatus,
  outputsLocked = false,
  overlayEnabled,
  onToggleOutputsLocked,
  onToggleOverlayEnabled,
  onProfilesUpdated,
}) => {
  const [activeTab, setActiveTab] = useState<OutputKind>('main');
  const [draftProfiles, setDraftProfiles] = useState<OutputProfilesMap>(liveState.outputs);
  const [portInput, setPortInput] = useState<string>(String(outputStatus.overlayPort || 4310));
  const [portBusy, setPortBusy] = useState(false);
  const [portFeedback, setPortFeedback] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [windowBusy, setWindowBusy] = useState<'main' | 'stage' | null>(null);
  const [overlayBusy, setOverlayBusy] = useState(false);

  const isLocked = Boolean(outputsLocked);
  const isOverlayOn =
    overlayEnabled !== undefined
      ? overlayEnabled
      : Boolean(outputStatus.overlayEnabled ?? outputStatus.overlayRunning);

  const pendingFlushRef = useRef<number | null>(null);

  // Sincroniza perfis vindos do LiveState (sem quebrar arraste de sliders)
  useEffect(() => {
    setDraftProfiles(liveState.outputs);
  }, [liveState.outputs]);

  useEffect(() => {
    setPortInput(String(outputStatus.overlayPort || 4310));
  }, [outputStatus.overlayPort]);

  useEffect(() => {
    return () => {
      if (pendingFlushRef.current !== null) {
        window.clearTimeout(pendingFlushRef.current);
      }
    };
  }, []);

  const updateProfile = useCallback(
    <K extends OutputKind>(kind: K, patch: Partial<OutputProfilesMap[K]>, immediate = true) => {
      setDraftProfiles((prev) => ({
        ...prev,
        [kind]: {
          ...prev[kind],
          ...patch,
        },
      }));

      const persist = () => {
        if (!window.pjApi) return;
        window.pjApi.outputs
          .updateProfile(kind, patch)
          .then(() => {
            onProfilesUpdated?.();
          })
          .catch((err) => {
            console.error('[OutputsManagerPanel] Erro ao salvar perfil de saída:', err);
          });
      };

      if (pendingFlushRef.current !== null) {
        window.clearTimeout(pendingFlushRef.current);
        pendingFlushRef.current = null;
      }

      if (immediate) {
        persist();
      } else {
        pendingFlushRef.current = window.setTimeout(() => {
          pendingFlushRef.current = null;
          persist();
        }, 45);
      }
    },
    [onProfilesUpdated]
  );

  const handleToggleLock = useCallback(() => {
    const nextLocked = !isLocked;
    if (onToggleOutputsLocked) {
      onToggleOutputsLocked(nextLocked);
    } else if (window.pjApi?.app) {
      void window.pjApi.app.updateSettings({ outputsLocked: nextLocked }).then(() => {
        onProfilesUpdated?.();
      });
    }
  }, [isLocked, onProfilesUpdated, onToggleOutputsLocked]);

  const handleToggleOverlay = useCallback(async () => {
    const nextEnabled = !isOverlayOn;
    setOverlayBusy(true);
    try {
      if (onToggleOverlayEnabled) {
        await Promise.resolve(onToggleOverlayEnabled(nextEnabled));
      } else if (window.pjApi?.outputs) {
        await window.pjApi.outputs.setOverlayEnabled(nextEnabled);
        onProfilesUpdated?.();
      }
    } catch (err) {
      console.error('[OutputsManagerPanel] Erro ao alternar Overlay OBS:', err);
    } finally {
      setOverlayBusy(false);
    }
  }, [isOverlayOn, onProfilesUpdated, onToggleOverlayEnabled]);

  const handleToggleWindow = useCallback(
    async (kind: 'main' | 'stage') => {
      if (!window.pjApi) return;
      const isOpen = kind === 'main' ? outputStatus.mainOpen : outputStatus.stageOpen;
      // Bloqueia fechamento acidental durante o culto quando o cadeado está travado
      if (isOpen && isLocked) return;
      setWindowBusy(kind);
      try {
        if (isOpen) {
          await window.pjApi.outputs.close(kind);
        } else {
          const targetDisplay = draftProfiles[kind].displayId;
          await window.pjApi.outputs.open(kind, targetDisplay);
        }
        onProfilesUpdated?.();
      } catch (err) {
        console.error(`[OutputsManagerPanel] Falha ao alternar saída ${kind}:`, err);
      } finally {
        setWindowBusy(null);
      }
    },
    [draftProfiles, isLocked, onProfilesUpdated, outputStatus.mainOpen, outputStatus.stageOpen]
  );

  const handleAssignDisplay = useCallback(
    async (kind: 'main' | 'stage', displayId: number | null) => {
      if (isLocked) return;
      setDraftProfiles((prev) => ({
        ...prev,
        [kind]: {
          ...prev[kind],
          displayId,
        },
      }));
      if (!window.pjApi) return;
      const isOpen = kind === 'main' ? outputStatus.mainOpen : outputStatus.stageOpen;
      setWindowBusy(kind);
      try {
        await window.pjApi.outputs.updateProfile(kind, { displayId });
        if (displayId !== null && isOpen) {
          await window.pjApi.outputs.open(kind, displayId);
        }
        onProfilesUpdated?.();
      } catch (err) {
        console.error(`[OutputsManagerPanel] Erro ao atribuir monitor (${kind}):`, err);
      } finally {
        setWindowBusy(null);
      }
    },
    [isLocked, onProfilesUpdated, outputStatus.mainOpen, outputStatus.stageOpen]
  );

  const handleCopyOverlayUrl = useCallback(async () => {
    const url = outputStatus.overlayUrl || `http://127.0.0.1:${outputStatus.overlayPort || 4310}/overlay`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const helper = document.createElement('textarea');
        helper.value = url;
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.select();
        document.execCommand('copy');
        document.body.removeChild(helper);
      }
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2200);
    } catch (err) {
      console.error('[OutputsManagerPanel] Não foi possível copiar URL OBS:', err);
    }
  }, [outputStatus.overlayPort, outputStatus.overlayUrl]);

  const handleApplyPort = useCallback(async () => {
    const parsed = Number.parseInt(portInput, 10);
    if (Number.isNaN(parsed) || parsed < 1024 || parsed > 65535) {
      setPortFeedback('Use uma porta entre 1024 e 65535.');
      return;
    }
    if (!window.pjApi) {
      setPortFeedback('Disponível no aplicativo desktop.');
      return;
    }
    setPortBusy(true);
    setPortFeedback(null);
    try {
      await window.pjApi.outputs.setOverlayPort(parsed);
      setPortFeedback(`Servidor OBS atualizado para a porta ${parsed}.`);
      onProfilesUpdated?.();
    } catch (err) {
      setPortFeedback(
        err instanceof Error ? err.message : 'Porta indisponível. Escolha outro número.'
      );
    } finally {
      setPortBusy(false);
    }
  }, [onProfilesUpdated, portInput]);

  // Conteúdo usado nas prévias: conteúdo real no ar ou amostra bíblica quando vazio
  const hasRealLiveContent = liveState.liveState.slides.length > 0 && liveState.liveState.kind !== 'empty';
  const previewContent = hasRealLiveContent ? liveState.liveState : SAMPLE_PREVIEW_CONTENT;
  const previewNextText = hasRealLiveContent
    ? liveState.nextSlideText
    : SAMPLE_PREVIEW_CONTENT.slides[1].text;

  const mainProfile: MainOutputProfile = draftProfiles.main;
  const stageProfile: StageOutputProfile = draftProfiles.stage;
  const overlayProfile: OverlayOutputProfile = draftProfiles.overlay;

  const currentBaseProfile = draftProfiles[activeTab];

  const effectiveDisplays = useMemo<DisplayInfo[]>(() => {
    if (displays.length > 0) return displays;
    return [
      {
        id: 1,
        label: 'Monitor 1 (Principal — 1920x1080)',
        bounds: { x: 0, y: 0, width: 1920, height: 1080 },
        workArea: { x: 0, y: 0, width: 1920, height: 1040 },
        scaleFactor: 1,
        isPrimary: true,
        internal: true,
      },
    ];
  }, [displays]);

  const overlayUrl =
    outputStatus.overlayUrl || `http://127.0.0.1:${outputStatus.overlayPort || 4310}/overlay`;

  const currentOutputOpen =
    activeTab === 'main'
      ? outputStatus.mainOpen
      : activeTab === 'stage'
        ? outputStatus.stageOpen
        : false;
  const currentDisplayId =
    activeTab === 'main'
      ? mainProfile.displayId
      : activeTab === 'stage'
        ? stageProfile.displayId
        : null;
  const assignedDisplayIndex =
    currentDisplayId !== null
      ? effectiveDisplays.findIndex((d) => d.id === currentDisplayId)
      : -1;
  const assignedDisplay =
    assignedDisplayIndex >= 0 ? effectiveDisplays[assignedDisplayIndex] : null;
  const assignedDisplayText =
    currentDisplayId === null
      ? 'Sem monitor atribuído'
      : assignedDisplay
        ? assignedDisplay.label.toLowerCase().startsWith('monitor')
          ? `Atribuído ao ${assignedDisplay.label}`
          : `Atribuído ao Monitor ${assignedDisplayIndex + 1} (${assignedDisplay.label})`
        : `Atribuído ao Monitor #${currentDisplayId}`;
  const closeBlockedByLock = isLocked && currentOutputOpen;

  return (
    <div
      className="flex h-full min-h-0 flex-col overflow-y-auto text-[var(--text-primary,#f2f0eb)]"
      style={{ backgroundColor: 'var(--bg-chassis, #0d0f12)' }}
    >
      {/* Seção 1: Mapa Visual de Monitores Detectados (Patchbay de Telas) */}
      <section
        aria-label="Mapa de monitores detectados"
        className="shrink-0 border-b px-4 py-3"
        style={{
          borderColor: 'var(--border-subtle, rgba(242, 240, 235, 0.09))',
          backgroundColor: 'var(--bg-surface, #15181e)',
        }}
      >
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Monitor className="h-4 w-4 text-[#E5A93B]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-white">
              Monitores detectados ({effectiveDisplays.length})
            </h2>
            {effectiveDisplays.length === 1 && (
              <span className="rounded bg-[#1D212A] px-2 py-0.5 text-xs text-slate-300">
                1 tela: saídas abrem em janela 16:9 (F11 tela cheia)
              </span>
            )}
            {isLocked && (
              <span className="inline-flex items-center gap-1 rounded border border-[#E5A93B]/35 bg-[#E5A93B]/12 px-2 py-0.5 text-[11px] font-medium text-[#F3D28B]">
                <Lock className="h-3 w-3" aria-hidden="true" />
                Protegido contra cliques acidentais
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded bg-[#1D212A] px-2.5 py-1 text-slate-200">
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: outputStatus.mainOpen ? '#E5484D' : '#525B6B',
                }}
              />
              Telão: {outputStatus.mainOpen ? 'Ativo' : 'Fechado'}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded bg-[#1D212A] px-2.5 py-1 text-slate-200">
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: outputStatus.stageOpen ? '#2EBF7E' : '#525B6B',
                }}
              />
              Retorno: {outputStatus.stageOpen ? 'Ativo' : 'Fechado'}
            </span>
            {isOverlayOn && outputStatus.overlayRunning ? (
              <span className="inline-flex items-center gap-1.5 rounded border border-[#2EBF7E]/35 bg-[#2EBF7E]/12 px-2.5 py-1 font-mono text-[#6EE7B7]">
                <span className="h-2 w-2 rounded-full bg-[#2EBF7E]" />
                OBS :{outputStatus.overlayPort || 4310}
                {outputStatus.overlayClients > 0 ? ` (${outputStatus.overlayClients})` : ''}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded bg-[#1D212A] px-2.5 py-1 text-slate-400">
                <span className="h-2 w-2 rounded-full bg-[#525B6B]" />
                OBS: Desativado
              </span>
            )}

            <button
              type="button"
              aria-pressed={isLocked}
              onClick={handleToggleLock}
              title={
                isLocked
                  ? 'Clique para destravar a configuração de telas'
                  : 'Trave as telas durante o culto para evitar cliques acidentais'
              }
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${FOCUS_RING} ${
                isLocked
                  ? 'border-[#E5484D]/55 bg-[#E5484D]/18 text-[#FCA5A5] hover:bg-[#E5484D]/28'
                  : 'border-white/14 bg-[#1D212A] text-slate-200 hover:border-[#E5A93B]/60 hover:text-[#E5A93B]'
              }`}
            >
              {isLocked ? (
                <>
                  <Lock className="h-3.5 w-3.5 text-[#E5A93B]" aria-hidden="true" />
                  <span>Telas Travadas — Destravar</span>
                </>
              ) : (
                <>
                  <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Travar telas (Culto)</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Diagrama de monitores físicos lado a lado */}
        <div className="flex flex-wrap items-stretch gap-2.5">
          {effectiveDisplays.map((display, idx) => {
            const hasMainLive = outputStatus.mainOpen && outputStatus.mainDisplayId === display.id;
            const hasStageLive =
              outputStatus.stageOpen && outputStatus.stageDisplayId === display.id;
            const mainAssigned = mainProfile.displayId === display.id;
            const stageAssigned = stageProfile.displayId === display.id;

            const borderColor = hasMainLive
              ? 'rgba(229, 72, 77, 0.72)'
              : hasStageLive
                ? 'rgba(46, 191, 126, 0.72)'
                : mainAssigned || stageAssigned
                  ? 'rgba(229, 169, 59, 0.45)'
                  : 'rgba(255, 255, 255, 0.09)';

            return (
              <div
                key={display.id}
                className="flex min-w-[235px] flex-1 basis-[245px] max-w-[340px] flex-col justify-between rounded-lg border p-2.5"
                style={{
                  backgroundColor: '#11141A',
                  borderColor,
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold text-[#E5A93B]">
                        M{idx + 1}
                      </span>
                      <span className="truncate text-xs font-semibold text-white" title={display.label}>
                        {display.isPrimary ? 'Principal' : 'Externo'}
                      </span>
                    </div>
                    <div
                      className="mt-0.5 font-mono text-[11px] text-slate-400"
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {display.bounds.width}×{display.bounds.height}
                      {display.scaleFactor > 1 ? ` · ${Math.round(display.scaleFactor * 100)}%` : ''}
                    </div>
                  </div>

                  {/* Badges de roteamento neste monitor */}
                  <div className="flex flex-col items-end gap-1">
                    {(hasMainLive || mainAssigned) && (
                      <span
                        className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                        style={{
                          backgroundColor: hasMainLive
                            ? 'rgba(229, 72, 77, 0.2)'
                            : 'rgba(229, 169, 59, 0.16)',
                          color: hasMainLive ? '#FF7D80' : '#F3D28B',
                        }}
                      >
                        {hasMainLive ? 'Telão no ar' : 'Telão'}
                      </span>
                    )}
                    {(hasStageLive || stageAssigned) && (
                      <span
                        className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                        style={{
                          backgroundColor: hasStageLive
                            ? 'rgba(46, 191, 126, 0.2)'
                            : 'rgba(46, 191, 126, 0.12)',
                          color: '#6EE7B7',
                        }}
                      >
                        {hasStageLive ? 'Retorno ativo' : 'Retorno'}
                      </span>
                    )}
                  </div>
                </div>

                {/* Ações rápidas de endereçamento / desatribuição de monitor */}
                <div className="mt-2.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isLocked || windowBusy === 'main'}
                    onClick={() => void handleAssignDisplay('main', mainAssigned ? null : display.id)}
                    title={
                      isLocked
                        ? 'Destrave o cadeado para alterar ou fechar'
                        : mainAssigned
                          ? 'Desvincular este monitor do Telão'
                          : 'Atribuir este monitor ao Telão'
                    }
                    className={`flex-1 rounded px-2 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING} ${
                      mainAssigned
                        ? 'bg-[#E5484D]/22 text-[#FCA5A5] hover:bg-[#E5484D]/32'
                        : 'bg-[#1D212A] text-slate-300 hover:bg-[#272D39] hover:text-white'
                    }`}
                  >
                    {mainAssigned ? 'Desatribuir Telão' : 'Usar p/ Telão'}
                  </button>
                  <button
                    type="button"
                    disabled={isLocked || windowBusy === 'stage'}
                    onClick={() => void handleAssignDisplay('stage', stageAssigned ? null : display.id)}
                    title={
                      isLocked
                        ? 'Destrave o cadeado para alterar ou fechar'
                        : stageAssigned
                          ? 'Desvincular este monitor do Retorno'
                          : 'Atribuir este monitor ao Retorno'
                    }
                    className={`flex-1 rounded px-2 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING} ${
                      stageAssigned
                        ? 'bg-[#2EBF7E]/22 text-[#6EE7B7] hover:bg-[#2EBF7E]/32'
                        : 'bg-[#1D212A] text-slate-300 hover:bg-[#272D39] hover:text-white'
                    }`}
                  >
                    {stageAssigned ? 'Desatribuir Retorno' : 'Usar p/ Retorno'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Seção 2: Navegação das 3 Sub-abas de Perfil Independente */}
      <div
        className="flex shrink-0 items-center justify-between border-b px-4"
        style={{
          borderColor: 'var(--border-subtle, rgba(242, 240, 235, 0.09))',
          backgroundColor: '#11141A',
        }}
      >
        <div role="tablist" aria-label="Perfis de saída" className="flex items-center gap-1">
          {(
            [
              {
                id: 'main' as OutputKind,
                label: 'Telão Principal',
                icon: MonitorPlay,
                activeDot: outputStatus.mainOpen ? '#E5484D' : null,
              },
              {
                id: 'stage' as OutputKind,
                label: 'Tela de Retorno / Palco',
                icon: Tv,
                activeDot: outputStatus.stageOpen ? '#2EBF7E' : null,
              },
              {
                id: 'overlay' as OutputKind,
                label: 'Overlay OBS',
                icon: Layers,
                activeDot: isOverlayOn && outputStatus.overlayRunning ? '#2EBF7E' : null,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors ${FOCUS_RING} ${
                  selected
                    ? 'border-[#E5A93B] text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
                {tab.activeDot && (
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: tab.activeDot }}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        <span className="hidden text-xs text-slate-400 sm:inline">
          Cada saída mantém tipografia, cor e layout próprios
        </span>
      </div>

      {/* Seção 3: Bancada da Saída Selecionada (Controles à esquerda + Prévia 16:9 à direita) */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12">
        {/* Coluna de Controles (7 cols) */}
        <div className="flex flex-col gap-3 lg:col-span-7">
          {/* Bloco de Energia / Roteamento ou Conexão OBS */}
          {activeTab !== 'overlay' ? (
            <div
              className="flex flex-col gap-2.5 rounded-lg border p-3"
              style={{
                backgroundColor: 'var(--bg-surface, #15181e)',
                borderColor: 'var(--border-subtle, rgba(242, 240, 235, 0.09))',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={windowBusy === activeTab || closeBlockedByLock}
                    onClick={() => void handleToggleWindow(activeTab)}
                    title={
                      closeBlockedByLock ? 'Destrave o cadeado para alterar ou fechar' : undefined
                    }
                    className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING} ${
                      currentOutputOpen
                        ? 'bg-[#E5484D] text-white hover:bg-[#cf3c41]'
                        : 'bg-[#2EBF7E] text-[#08150F] hover:bg-[#27aa6f]'
                    }`}
                  >
                    {closeBlockedByLock ? (
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Power className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {activeTab === 'main'
                        ? outputStatus.mainOpen
                          ? 'Fechar Telão'
                          : 'Abrir Telão'
                        : outputStatus.stageOpen
                          ? 'Fechar Retorno'
                          : 'Abrir Retorno'}
                    </span>
                  </button>

                  <div className="text-xs">
                    <div className="font-medium text-white">
                      {activeTab === 'main'
                        ? 'Saída Principal (Congregação)'
                        : 'Saída de Palco (Músicos / Pastor)'}
                    </div>
                    <div className="text-slate-400">
                      <span
                        className={
                          currentDisplayId !== null ? 'font-medium text-[#F3D28B]' : 'text-slate-400'
                        }
                      >
                        {assignedDisplayText}
                      </span>
                      {currentOutputOpen ? ' · Janela ativa em tempo real' : ''}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    <span>Monitor:</span>
                    <select
                      aria-label={activeTab === 'main' ? 'Monitor do Telão' : 'Monitor do Retorno'}
                      disabled={isLocked || windowBusy === activeTab}
                      title={isLocked ? 'Destrave o cadeado para alterar ou fechar' : undefined}
                      value={currentDisplayId ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        void handleAssignDisplay(activeTab, raw === '' ? null : Number(raw));
                      }}
                      className={`rounded-md border border-white/12 bg-[#1D212A] px-2.5 py-1.5 text-xs text-white disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
                    >
                      <option value="">Não atribuído (nenhum monitor)</option>
                      {effectiveDisplays.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  {currentDisplayId !== null && (
                    <button
                      type="button"
                      disabled={isLocked || windowBusy === activeTab}
                      onClick={() => void handleAssignDisplay(activeTab, null)}
                      title={
                        isLocked
                          ? 'Destrave o cadeado para alterar ou fechar'
                          : 'Desvincular monitor desta saída'
                      }
                      className={`inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-[#1D212A] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[#E5484D]/55 hover:bg-[#E5484D]/15 hover:text-[#FCA5A5] disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING}`}
                    >
                      <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Desatribuir</span>
                    </button>
                  )}
                </div>
              </div>

              {isLocked && (
                <div className="flex items-center gap-1.5 border-t border-white/8 pt-2 text-[11px] text-[#F3D28B]">
                  <Lock className="h-3.5 w-3.5 shrink-0 text-[#E5A93B]" aria-hidden="true" />
                  <span>Destrave o cadeado para alterar ou fechar</span>
                </div>
              )}
            </div>
          ) : (
            <div
              className="flex flex-col gap-3 rounded-lg border p-3.5"
              style={{
                backgroundColor: 'var(--bg-surface, #15181e)',
                borderColor: 'var(--border-subtle, rgba(242, 240, 235, 0.09))',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Radio
                    className={`h-4 w-4 ${
                      isOverlayOn && outputStatus.overlayRunning
                        ? 'text-[#2EBF7E]'
                        : 'text-slate-500'
                    }`}
                    aria-hidden="true"
                  />
                  <div>
                    <div className="text-xs font-semibold text-white">
                      Fonte de Navegador para OBS Studio / vMix
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                      {isOverlayOn && outputStatus.overlayRunning
                        ? `Servidor ativo · ${outputStatus.overlayClients} conectado(s)`
                        : isOverlayOn
                          ? 'Iniciando servidor local...'
                          : 'Desativado · servidor local parado'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={overlayBusy}
                  onClick={() => void handleToggleOverlay()}
                  className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-60 ${FOCUS_RING} ${
                    isOverlayOn
                      ? 'border border-[#E5484D]/55 bg-[#E5484D]/18 text-[#FCA5A5] hover:bg-[#E5484D]/28'
                      : 'bg-[#2EBF7E] text-[#08150F] hover:bg-[#27aa6f]'
                  }`}
                >
                  <Power className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isOverlayOn ? 'Desativar OBS' : 'Ativar Overlay OBS'}</span>
                </button>
              </div>

              {!isOverlayOn ? (
                <p className="border-t border-white/8 pt-2.5 text-xs leading-relaxed text-slate-300">
                  Desativado por padrão para economizar recursos. Ative apenas se for usar
                  transmissão ao vivo no OBS Studio ou vMix.
                </p>
              ) : (
                <>
                  {/* URL exata + botão copiar */}
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      aria-label="URL do Overlay OBS"
                      value={overlayUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      className={`min-w-[220px] flex-1 rounded-md border border-white/12 bg-[#0D0F12] px-3 py-2 font-mono text-xs text-[#F3D28B] ${FOCUS_RING}`}
                    />
                    <button
                      type="button"
                      onClick={handleCopyOverlayUrl}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${FOCUS_RING} ${
                        copiedUrl
                          ? 'bg-[#2EBF7E] text-[#08150F]'
                          : 'bg-[#E5A93B] text-[#0D0F12] hover:bg-[#d69b2f]'
                      }`}
                    >
                      {copiedUrl ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>URL Copiada</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copiar URL para OBS</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Passo a passo curto (3 linhas) + ajuste de porta */}
                  <div className="grid grid-cols-1 gap-3 border-t border-white/8 pt-2.5 md:grid-cols-12">
                    <ol className="space-y-1 text-[11px] leading-relaxed text-slate-300 md:col-span-7">
                      <li>1. No OBS, clique em + em Fontes e escolha Fonte de Navegador.</li>
                      <li>2. Cole a URL acima e defina Largura 1920 e Altura 1080.</li>
                      <li>3. Salve — o fundo já chega 100% transparente sem Chroma Key.</li>
                    </ol>

                    <div className="flex flex-col justify-between gap-1.5 md:col-span-5">
                      <label className="text-[11px] font-medium text-slate-300" htmlFor="pj-obs-port">
                        Porta local do servidor OBS
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          id="pj-obs-port"
                          type="number"
                          min={1024}
                          max={65535}
                          value={portInput}
                          onChange={(e) => setPortInput(e.target.value)}
                          className={`w-24 rounded-md border border-white/12 bg-[#1D212A] px-2.5 py-1.5 font-mono text-xs text-white ${FOCUS_RING}`}
                        />
                        <button
                          type="button"
                          disabled={portBusy}
                          onClick={handleApplyPort}
                          className={`rounded-md bg-[#1D212A] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2A303D] disabled:opacity-50 ${FOCUS_RING}`}
                        >
                          {portBusy ? 'Aplicando...' : 'Alterar porta'}
                        </button>
                      </div>
                      {portFeedback && (
                        <span className="text-[11px] text-[#E5A93B]">{portFeedback}</span>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Bloco de Tipografia & Alinhamento (recolhido quando OBS está desativado) */}
          {(activeTab !== 'overlay' || isOverlayOn) && (
            <div
              className="grid grid-cols-1 gap-3 rounded-lg border p-3.5 sm:grid-cols-2"
              style={{
                backgroundColor: 'var(--bg-surface, #15181e)',
                borderColor: 'var(--border-subtle, rgba(242, 240, 235, 0.09))',
              }}
            >
            {/* Fonte */}
            <label className="flex flex-col gap-1 text-xs">
              <span className="text-slate-300">Fonte</span>
              <select
                value={currentBaseProfile.fontFamily}
                onChange={(e) =>
                  updateProfile(activeTab, { fontFamily: e.target.value }, true)
                }
                className={`rounded-md border border-white/12 bg-[#1D212A] px-2.5 py-1.5 text-xs text-white ${FOCUS_RING}`}
              >
                {FONT_OPTIONS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>

            {/* Peso da fonte */}
            <div className="flex flex-col gap-1 text-xs">
              <span className="text-slate-300">Peso tipográfico</span>
              <div className="grid grid-cols-4 gap-1">
                {FONT_WEIGHTS.map((w) => (
                  <button
                    key={w.value}
                    type="button"
                    onClick={() => updateProfile(activeTab, { fontWeight: w.value }, true)}
                    className={`rounded py-1.5 text-[11px] font-medium transition-colors ${FOCUS_RING} ${
                      currentBaseProfile.fontWeight === w.value
                        ? 'bg-[#E5A93B] text-[#0D0F12]'
                        : 'bg-[#1D212A] text-slate-300 hover:bg-[#282E3A]'
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Tamanho da fonte */}
            <label className="flex flex-col gap-1 text-xs">
              <span className="flex items-center justify-between text-slate-300">
                <span>Tamanho da letra</span>
                <span className="font-mono text-[#E5A93B]" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {currentBaseProfile.fontSize} px
                </span>
              </span>
              <input
                type="range"
                min={activeTab === 'overlay' ? 22 : 28}
                max={activeTab === 'overlay' ? 76 : 120}
                value={currentBaseProfile.fontSize}
                onChange={(e) =>
                  updateProfile(activeTab, { fontSize: Number(e.target.value) }, false)
                }
                className={`accent-[#E5A93B] ${FOCUS_RING}`}
              />
            </label>

            {/* Cor do texto */}
            <div className="flex flex-col gap-1 text-xs">
              <span className="text-slate-300">Cor do texto</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  aria-label="Selecionar cor do texto"
                  value={currentBaseProfile.textColor}
                  onChange={(e) =>
                    updateProfile(activeTab, { textColor: e.target.value }, false)
                  }
                  className={`h-7 w-9 cursor-pointer rounded border border-white/15 bg-transparent ${FOCUS_RING}`}
                />
                {TEXT_COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={`Cor ${swatch}`}
                    onClick={() => updateProfile(activeTab, { textColor: swatch }, true)}
                    className={`h-6 w-6 rounded border transition-transform hover:scale-105 ${FOCUS_RING}`}
                    style={{
                      backgroundColor: swatch,
                      borderColor:
                        currentBaseProfile.textColor.toLowerCase() === swatch.toLowerCase()
                          ? '#E5A93B'
                          : 'rgba(255,255,255,0.2)',
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Alinhamento horizontal */}
            <div className="flex flex-col gap-1 text-xs">
              <span className="text-slate-300">Alinhamento horizontal</span>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'left', icon: AlignLeft, label: 'Esquerda' },
                    { id: 'center', icon: AlignCenter, label: 'Centro' },
                    { id: 'right', icon: AlignRight, label: 'Direita' },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = currentBaseProfile.textAlign === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => updateProfile(activeTab, { textAlign: item.id }, true)}
                      className={`inline-flex items-center justify-center gap-1 rounded py-1.5 text-[11px] font-medium transition-colors ${FOCUS_RING} ${
                        active
                          ? 'bg-[#E5A93B] text-[#0D0F12]'
                          : 'bg-[#1D212A] text-slate-300 hover:bg-[#282E3A]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Alinhamento vertical (ou posição da barra no OBS) */}
            {activeTab !== 'overlay' ? (
              <div className="flex flex-col gap-1 text-xs">
                <span className="text-slate-300">Alinhamento vertical</span>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'top', label: 'Topo' },
                      { id: 'center', label: 'Centro' },
                      { id: 'bottom', label: 'Base' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => updateProfile(activeTab, { verticalAlign: item.id }, true)}
                      className={`rounded py-1.5 text-[11px] font-medium transition-colors ${FOCUS_RING} ${
                        currentBaseProfile.verticalAlign === item.id
                          ? 'bg-[#E5A93B] text-[#0D0F12]'
                          : 'bg-[#1D212A] text-slate-300 hover:bg-[#282E3A]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-1 text-xs">
                <span className="text-slate-300">Posição da legenda no OBS</span>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'top', label: 'Topo' },
                      { id: 'center', label: 'Centro' },
                      { id: 'bottom', label: 'Rodapé' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => updateProfile('overlay', { position: item.id }, true)}
                      className={`rounded py-1.5 text-[11px] font-medium transition-colors ${FOCUS_RING} ${
                        overlayProfile.position === item.id
                          ? 'bg-[#E5A93B] text-[#0D0F12]'
                          : 'bg-[#1D212A] text-slate-300 hover:bg-[#282E3A]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Margens X / Y e Transição */}
            <label className="flex flex-col gap-1 text-xs">
              <span className="flex items-center justify-between text-slate-300">
                <span>Margem horizontal</span>
                <span className="font-mono text-slate-400" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {currentBaseProfile.paddingX} px
                </span>
              </span>
              <input
                type="range"
                min={16}
                max={220}
                value={currentBaseProfile.paddingX}
                onChange={(e) =>
                  updateProfile(activeTab, { paddingX: Number(e.target.value) }, false)
                }
                className={`accent-[#E5A93B] ${FOCUS_RING}`}
              />
            </label>

            <label className="flex flex-col gap-1 text-xs">
              <span className="flex items-center justify-between text-slate-300">
                <span>Margem vertical / Transição</span>
                <span className="font-mono text-slate-400" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {currentBaseProfile.paddingY} px · {currentBaseProfile.transitionMs} ms
                </span>
              </span>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="range"
                  aria-label="Margem vertical"
                  min={12}
                  max={180}
                  value={currentBaseProfile.paddingY}
                  onChange={(e) =>
                    updateProfile(activeTab, { paddingY: Number(e.target.value) }, false)
                  }
                  className={`accent-[#E5A93B] ${FOCUS_RING}`}
                />
                <input
                  type="range"
                  aria-label="Duração da transição em milissegundos"
                  min={0}
                  max={800}
                  step={20}
                  value={currentBaseProfile.transitionMs}
                  onChange={(e) =>
                    updateProfile(activeTab, { transitionMs: Number(e.target.value) }, false)
                  }
                  className={`accent-[#E5A93B] ${FOCUS_RING}`}
                />
              </div>
            </label>

            {/* Interruptores de estilo de texto */}
            <div className="flex flex-wrap items-center gap-2 pt-1 sm:col-span-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-[#1D212A] px-2.5 py-1.5 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={currentBaseProfile.textShadow}
                  onChange={(e) =>
                    updateProfile(activeTab, { textShadow: e.target.checked }, true)
                  }
                  className={`accent-[#E5A93B] ${FOCUS_RING}`}
                />
                <span>Sombra projetada</span>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-[#1D212A] px-2.5 py-1.5 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={currentBaseProfile.textOutline}
                  onChange={(e) =>
                    updateProfile(activeTab, { textOutline: e.target.checked }, true)
                  }
                  className={`accent-[#E5A93B] ${FOCUS_RING}`}
                />
                <span>Contorno escuro</span>
              </label>

              {activeTab === 'main' && (
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-[#1D212A] px-2.5 py-1.5 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={mainProfile.showBackground}
                    onChange={(e) =>
                      updateProfile('main', { showBackground: e.target.checked }, true)
                    }
                    className={`accent-[#E5A93B] ${FOCUS_RING}`}
                  />
                  <span>Exibir vídeo/fundo</span>
                </label>
              )}
            </div>
          </div>
          )}

          {/* Controles Específicos da Tela de Retorno (Stage) */}
          {activeTab === 'stage' && (
            <div
              className="grid grid-cols-1 gap-3 rounded-lg border p-3.5 sm:grid-cols-2"
              style={{
                backgroundColor: 'var(--bg-surface, #15181e)',
                borderColor: 'var(--border-subtle, rgba(242, 240, 235, 0.09))',
              }}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-300">Cor de fundo do palco</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Cor de fundo do retorno"
                    value={stageProfile.backgroundColor}
                    onChange={(e) =>
                      updateProfile('stage', { backgroundColor: e.target.value }, false)
                    }
                    className={`h-7 w-9 cursor-pointer rounded border border-white/15 bg-transparent ${FOCUS_RING}`}
                  />
                  <span className="font-mono text-[11px] text-slate-400">
                    {stageProfile.backgroundColor}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-300">Cor do próximo slide</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Cor do próximo slide"
                    value={stageProfile.nextSlideColor}
                    onChange={(e) =>
                      updateProfile('stage', { nextSlideColor: e.target.value }, false)
                    }
                    className={`h-7 w-9 cursor-pointer rounded border border-white/15 bg-transparent ${FOCUS_RING}`}
                  />
                  <span className="font-mono text-[11px] text-slate-400">
                    {stageProfile.nextSlideColor}
                  </span>
                </div>
              </div>

              <label className="flex flex-col gap-1 text-xs sm:col-span-2">
                <span className="flex items-center justify-between text-slate-300">
                  <span>Tamanho do próximo slide</span>
                  <span className="font-mono text-[#E5A93B]" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {stageProfile.nextSlideSize} px
                  </span>
                </span>
                <input
                  type="range"
                  min={20}
                  max={64}
                  value={stageProfile.nextSlideSize}
                  onChange={(e) =>
                    updateProfile('stage', { nextSlideSize: Number(e.target.value) }, false)
                  }
                  className={`accent-[#E5A93B] ${FOCUS_RING}`}
                />
              </label>

              <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                {(
                  [
                    { key: 'showNextSlide', label: 'Mostrar próximo slide' },
                    { key: 'showClock', label: 'Relógio atual' },
                    { key: 'showTimer', label: 'Cronômetro' },
                    { key: 'showAlert', label: 'Banner de alertas' },
                  ] as const
                ).map((opt) => (
                  <label
                    key={opt.key}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-[#1D212A] px-2.5 py-1.5 text-xs text-slate-200"
                  >
                    <input
                      type="checkbox"
                      checked={stageProfile[opt.key]}
                      onChange={(e) =>
                        updateProfile('stage', { [opt.key]: e.target.checked }, true)
                      }
                      className={`accent-[#E5A93B] ${FOCUS_RING}`}
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Controles Específicos do Overlay OBS */}
          {activeTab === 'overlay' && isOverlayOn && (
            <div
              className="grid grid-cols-1 gap-3 rounded-lg border p-3.5 sm:grid-cols-2"
              style={{
                backgroundColor: 'var(--bg-surface, #15181e)',
                borderColor: 'var(--border-subtle, rgba(242, 240, 235, 0.09))',
              }}
            >
              <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-[#1D212A] px-2.5 py-1.5 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={overlayProfile.lowerThirdEnabled}
                    onChange={(e) =>
                      updateProfile('overlay', { lowerThirdEnabled: e.target.checked }, true)
                    }
                    className={`accent-[#E5A93B] ${FOCUS_RING}`}
                  />
                  <span>Faixa Lower-Third</span>
                </label>

                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-[#1D212A] px-2.5 py-1.5 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={overlayProfile.showCardOverlay}
                    onChange={(e) =>
                      updateProfile('overlay', { showCardOverlay: e.target.checked }, true)
                    }
                    className={`accent-[#E5A93B] ${FOCUS_RING}`}
                  />
                  <span>Exibir Placa Título/Nome/Descrição</span>
                </label>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-300">Cor da faixa</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Cor da faixa Lower-Third"
                    value={overlayProfile.barColor}
                    onChange={(e) =>
                      updateProfile('overlay', { barColor: e.target.value }, false)
                    }
                    className={`h-7 w-9 cursor-pointer rounded border border-white/15 bg-transparent ${FOCUS_RING}`}
                  />
                  <span className="font-mono text-[11px] text-slate-400">
                    {overlayProfile.barColor}
                  </span>
                </div>
              </div>

              <label className="flex flex-col gap-1 text-xs">
                <span className="flex items-center justify-between text-slate-300">
                  <span>Máximo de linhas</span>
                  <span className="font-mono text-[#E5A93B]" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {overlayProfile.maxLines}
                  </span>
                </span>
                <input
                  type="range"
                  min={1}
                  max={4}
                  step={1}
                  value={overlayProfile.maxLines}
                  onChange={(e) =>
                    updateProfile('overlay', { maxLines: Number(e.target.value) }, true)
                  }
                  className={`accent-[#E5A93B] ${FOCUS_RING}`}
                />
              </label>

              <label className="flex flex-col gap-1 text-xs">
                <span className="flex items-center justify-between text-slate-300">
                  <span>Opacidade da faixa</span>
                  <span className="font-mono text-slate-400" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {Math.round(overlayProfile.barOpacity * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={overlayProfile.barOpacity}
                  onChange={(e) =>
                    updateProfile('overlay', { barOpacity: Number(e.target.value) }, false)
                  }
                  className={`accent-[#E5A93B] ${FOCUS_RING}`}
                />
              </label>

              <label className="flex flex-col gap-1 text-xs">
                <span className="flex items-center justify-between text-slate-300">
                  <span>Desfoque da faixa</span>
                  <span className="font-mono text-slate-400" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {overlayProfile.barBlur} px
                  </span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={28}
                  step={1}
                  value={overlayProfile.barBlur}
                  onChange={(e) =>
                    updateProfile('overlay', { barBlur: Number(e.target.value) }, false)
                  }
                  className={`accent-[#E5A93B] ${FOCUS_RING}`}
                />
              </label>
            </div>
          )}
        </div>

        {/* Coluna de Mini-Prévia em Tempo Real (5 cols) */}
        <div className="flex flex-col gap-2.5 lg:col-span-5">
          <div
            className="flex flex-col gap-2.5 rounded-lg border p-3"
            style={{
              backgroundColor: 'var(--bg-surface, #15181e)',
              borderColor: 'var(--border-subtle, rgba(242, 240, 235, 0.09))',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor:
                      activeTab === 'main'
                        ? '#E5484D'
                        : activeTab === 'stage'
                          ? '#2EBF7E'
                          : '#E5A93B',
                  }}
                />
                <span>
                  {activeTab === 'main'
                    ? 'Prévia do Telão Principal (16:9)'
                    : activeTab === 'stage'
                      ? 'Prévia do Retorno de Palco (16:9)'
                      : 'Prévia do Overlay OBS (Canal Alpha)'}
                </span>
              </div>

              {!hasRealLiveContent && (
                <span className="rounded bg-[#1D212A] px-2 py-0.5 text-[10px] text-slate-400">
                  Amostra visual
                </span>
              )}
            </div>

            {/* Viewport 16:9 fiel */}
            <div
              className={`overflow-hidden rounded-md border border-white/12 shadow-lg ${
                activeTab === 'overlay' ? 'checkerboard-bg' : 'bg-black'
              }`}
              style={activeTab === 'overlay' ? CHECKERBOARD_STYLE : undefined}
            >
              {activeTab === 'main' && (
                <ProjectionStageCanvas
                  compact
                  staticVideoPoster
                  content={previewContent}
                  backgroundMedia={liveState.backgroundMedia}
                  backgroundPlayback={liveState.backgroundPlayback}
                  effects={liveState.effects}
                  liveCard={liveState.liveCard}
                  profile={mainProfile}
                  blackout={liveState.blackout}
                  clearText={liveState.clearText}
                  hideBackground={liveState.hideBackground}
                  cleanScreen={liveState.cleanScreen}
                  idleScreenMode={liveState.idleScreenMode}
                  logoMode={liveState.logoMode}
                  churchName={liveState.churchName}
                  logoSubtitle={liveState.logoSubtitle}
                />
              )}

              {activeTab === 'stage' && (
                <StageDisplaySurface
                  compact
                  content={previewContent}
                  nextSlideText={previewNextText}
                  profile={stageProfile}
                  stageTimer={liveState.stageTimer}
                  stageAlert={liveState.stageAlert}
                  blackout={liveState.blackout}
                  clearText={liveState.clearText || liveState.cleanScreen}
                  logoMode={liveState.logoMode}
                />
              )}

              {activeTab === 'overlay' && !isOverlayOn && (
                <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 bg-[#0D0F12]/82 px-6 text-center">
                  <Radio className="h-6 w-6 text-slate-500" aria-hidden="true" />
                  <p className="text-xs font-semibold text-slate-200">Overlay OBS desativado</p>
                  <p className="max-w-[280px] text-[11px] leading-relaxed text-slate-400">
                    Ative o Overlay OBS ao lado para ligar o servidor local e configurar a legenda
                    transparente.
                  </p>
                </div>
              )}

              {activeTab === 'overlay' && isOverlayOn && (
                <OverlayDisplaySurface
                  compact
                  content={previewContent}
                  liveCard={liveState.liveCard}
                  profile={overlayProfile}
                  blackout={false}
                  clearText={false}
                  logoMode={false}
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>
                {activeTab === 'overlay'
                  ? isOverlayOn
                    ? 'Fundo quadriculado indica transparência real no OBS.'
                    : 'Nenhuma porta local está em uso enquanto estiver desativado.'
                  : activeTab === 'stage'
                    ? 'Relógio, cronômetro e próximo slide atualizam ao vivo.'
                    : 'Mudanças refletem instantaneamente na tela de projeção.'}
              </span>
              <span className="font-mono text-slate-300" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {currentBaseProfile.fontSize}px · {currentBaseProfile.transitionMs}ms
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
