import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Columns3,
  Eye,
  EyeOff,
  Keyboard,
  LayoutDashboard,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PanelTop,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { DEFAULT_WORKSPACE_LAYOUT, WORKSPACE_PRESETS } from '@shared/defaults';
import type {
  BibleViewStyle,
  BibleWorkspaceMode,
  DeckPanelId,
  LibraryDockPosition,
  UiDensity,
  WorkspaceLayout,
} from '@shared/types';

export interface LayoutCustomizerPopoverProps {
  open: boolean;
  layout: WorkspaceLayout;
  overlayEnabled?: boolean;
  onToggleOverlayEnabled?: (enabled: boolean) => void;
  onChange: (next: WorkspaceLayout) => void;
  onClose: () => void;
}

const DOCK_OPTIONS: Array<{
  id: LibraryDockPosition;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'left', label: 'Esquerda', icon: PanelLeft },
  { id: 'bottom', label: 'Embaixo', icon: PanelBottom },
  { id: 'right', label: 'Direita', icon: PanelRight },
  { id: 'top', label: 'Topo', icon: PanelTop },
];

const DENSITY_LABELS: Record<UiDensity, string> = {
  clean: 'Limpa',
  balanced: 'Padrão',
  studio: 'Completa',
};

const DOCK_LABELS: Record<LibraryDockPosition, string> = {
  left: 'Esquerda',
  bottom: 'Embaixo',
  right: 'Direita',
  top: 'Topo',
};

function isSamePreset(draft: WorkspaceLayout, presetLayout: WorkspaceLayout): boolean {
  return (
    draft.libraryDock === presetLayout.libraryDock &&
    draft.showSchedule === presetLayout.showSchedule &&
    draft.showPreview === presetLayout.showPreview &&
    draft.showLive === presetLayout.showLive &&
    draft.showLibrary === presetLayout.showLibrary &&
    draft.bibleWorkspaceMode === presetLayout.bibleWorkspaceMode &&
    draft.density === presetLayout.density
  );
}

/**
 * Miniatura interativa em tempo real da janela completa do console.
 * Mostra exatamente onde Biblioteca, Programação, Prévia (tally verde), No Ar (tally vermelho),
 * barra superior e barra de palco ficarão ao aplicar o rascunho.
 */
const LayoutLiveWireframe = React.memo<{ draft: WorkspaceLayout }>(({ draft }) => {
  const visibleDeckPanels = useMemo<DeckPanelId[]>(
    () =>
      draft.deckOrder.filter((id) => {
        if (id === 'schedule') return draft.showSchedule;
        if (id === 'preview') return draft.showPreview;
        return draft.showLive;
      }),
    [draft.deckOrder, draft.showSchedule, draft.showPreview, draft.showLive]
  );

  const isHorizontal = draft.libraryDock === 'left' || draft.libraryDock === 'right';
  const libraryFirst = draft.libraryDock === 'left' || draft.libraryDock === 'top';
  const showDeck = visibleDeckPanels.length > 0;
  const showLibrary = draft.showLibrary;

  const deckPct = Math.max(28, Math.min(76, draft.deckRatio || 52));
  const libraryPct = 100 - deckPct;

  const isClean = draft.density === 'clean';
  const isStudio = draft.density === 'studio';
  const gapClass = isClean ? 'gap-2 p-2' : isStudio ? 'gap-1 p-1' : 'gap-1.5 p-1.5';

  const libraryNode = showLibrary ? (
    <div
      style={
        showDeck
          ? isHorizontal
            ? { width: `${libraryPct}%` }
            : { height: `${libraryPct}%` }
          : { flex: 1 }
      }
      className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded border border-gold/35 bg-[#131720]"
    >
      {/* Abas da biblioteca */}
      <div className="flex items-center gap-1 border-b border-white/10 bg-chassis/90 px-1.5 py-1">
        {draft.bibleWorkspaceMode === 'tab' && (
          <span className="rounded bg-elevated px-1.5 py-0.5 text-[8px] font-semibold text-ink-secondary">
            Bíblia
          </span>
        )}
        <span className="rounded bg-gold/20 px-1.5 py-0.5 text-[8px] font-semibold text-gold">
          Músicas
        </span>
        <span className="rounded bg-elevated px-1.5 py-0.5 text-[8px] text-ink-muted">Mídia</span>
        <span className="rounded bg-elevated px-1.5 py-0.5 text-[8px] text-ink-muted">Saídas</span>
      </div>

      {/* Conteúdo simulado da biblioteca */}
      <div className="flex flex-1 flex-col gap-1 overflow-hidden p-1.5">
        <div className="h-3 w-full rounded bg-well border border-white/8" />
        <div className="flex-1 space-y-1 overflow-hidden">
          <div className="flex items-center justify-between rounded bg-gold/12 px-1.5 py-1">
            <span className="h-1.5 w-2/3 rounded bg-gold/60" />
            <span className="h-1.5 w-4 rounded bg-gold/30" />
          </div>
          <div className="flex items-center justify-between rounded bg-elevated/70 px-1.5 py-1">
            <span className="h-1.5 w-1/2 rounded bg-white/20" />
            <span className="h-1.5 w-3 rounded bg-white/10" />
          </div>
          <div className="flex items-center justify-between rounded bg-elevated/45 px-1.5 py-1">
            <span className="h-1.5 w-3/5 rounded bg-white/15" />
            <span className="h-1.5 w-3 rounded bg-white/10" />
          </div>
          {!isHorizontal && (
            <div className="flex items-center justify-between rounded bg-elevated/35 px-1.5 py-1">
              <span className="h-1.5 w-2/5 rounded bg-white/12" />
            </div>
          )}
        </div>
      </div>
    </div>
  ) : null;

  const deckNode = showDeck ? (
    <div
      style={
        showLibrary
          ? isHorizontal
            ? { width: `${deckPct}%` }
            : { height: `${deckPct}%` }
          : { flex: 1 }
      }
      className="flex min-h-0 min-w-0 flex-1 gap-1.5"
    >
      {visibleDeckPanels.map((panelId) => {
        const weight = Math.max(15, draft.deckWeights[panelId] || 33);

        if (panelId === 'schedule') {
          return (
            <div
              key="schedule"
              style={{ flexGrow: weight, flexBasis: 0 }}
              className="flex min-w-0 flex-col overflow-hidden rounded border border-white/12 bg-surface"
            >
              <div className="flex items-center gap-1 border-b border-white/10 bg-chassis px-1.5 py-1">
                <span className="h-1.5 w-1.5 rounded-full bg-gold" />
                <span className="truncate text-[8px] font-semibold text-ink-secondary">
                  PROGRAMAÇÃO
                </span>
              </div>
              <div className="flex-1 space-y-1 p-1.5">
                <div className="h-2.5 rounded bg-elevated" />
                <div className="h-2.5 rounded bg-gold/18 border border-gold/30" />
                <div className="h-2.5 rounded bg-elevated/70" />
                <div className="h-2.5 rounded bg-elevated/50" />
              </div>
            </div>
          );
        }

        if (panelId === 'preview') {
          return (
            <div
              key="preview"
              style={{ flexGrow: weight, flexBasis: 0 }}
              className="flex min-w-0 flex-col overflow-hidden rounded border border-tally-preview/40 bg-surface"
            >
              <div className="flex items-center justify-between border-b border-white/10 bg-chassis px-1.5 py-1">
                <span className="inline-flex items-center gap-1 truncate">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-tally-preview" />
                  <span className="truncate font-mono text-[8px] font-bold text-tally-preview">
                    PRÉVIA
                  </span>
                </span>
                <span className="rounded bg-tally-preview px-1 py-0.5 text-[7px] font-bold text-[#07120C]">
                  AO VIVO
                </span>
              </div>
              <div className="flex flex-1 flex-col gap-1.5 p-1.5">
                {/* Monitor 16:9 Prévia */}
                <div className="flex aspect-video w-full flex-col items-center justify-center rounded-sm border border-tally-preview/45 bg-well p-1">
                  <div className="h-1 w-3/5 rounded bg-white/55" />
                  <div className="mt-1 h-1 w-2/5 rounded bg-white/30" />
                </div>
                {/* Slides da prévia */}
                <div className="flex-1 space-y-1 overflow-hidden">
                  <div className="h-2.5 rounded border border-tally-preview/35 bg-tally-preview/10" />
                  <div className="h-2.5 rounded bg-elevated/60" />
                </div>
              </div>
            </div>
          );
        }

        // Live (NO AR)
        return (
          <div
            key="live"
            style={{ flexGrow: weight, flexBasis: 0 }}
            className="flex min-w-0 flex-col overflow-hidden rounded border border-tally-live/45 bg-surface"
          >
            <div className="flex items-center justify-between border-b border-white/10 bg-chassis px-1.5 py-1">
              <span className="inline-flex items-center gap-1 truncate">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-tally-live" />
                <span className="truncate font-mono text-[8px] font-bold text-tally-live">
                  NO AR
                </span>
              </span>
              <span className="flex items-center gap-0.5">
                <span className="h-2 w-3 rounded-sm bg-elevated" />
                <span className="h-2 w-3 rounded-sm bg-tally-live/30" />
              </span>
            </div>
            <div className="flex flex-1 flex-col gap-1.5 p-1.5">
              {/* Monitor 16:9 Live */}
              <div className="flex aspect-video w-full flex-col items-center justify-center rounded-sm border border-tally-live/60 bg-well p-1">
                <div className="h-1 w-3/4 rounded bg-ink/75" />
                <div className="mt-1 h-1 w-1/2 rounded bg-gold/65" />
              </div>
              {/* Controles do fundo */}
              <div className="flex items-center gap-1 rounded bg-chassis/90 px-1 py-0.5">
                <span className="h-1.5 w-5 rounded-sm bg-gold/55" />
                <span className="h-1 flex-1 rounded-full bg-white/15" />
              </div>
              {/* Slides ao vivo */}
              <div className="flex-1 space-y-1 overflow-hidden">
                <div className="h-2.5 rounded border border-tally-live/35 bg-tally-live/12" />
                <div className="h-2.5 rounded bg-elevated/60" />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  ) : null;

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-white/15 bg-chassis shadow-xl">
      {/* Barra superior simulada (Menu à esquerda + apenas Console F1 / Bíblia F2 à direita) */}
      <div className="flex items-center justify-between border-b border-white/10 bg-[#0B0D10] px-2.5 py-1.5">
        <div className="flex items-center gap-1.5 text-[8px] font-medium text-ink-muted">
          <span>Arquivo</span>
          <span>Telas &amp; OBS</span>
          <span>Layout</span>
          <span>Catálogo</span>
          <span>Configurações</span>
        </div>
        <div className="flex items-center gap-1">
          <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[8px] font-semibold text-ink">
            Console F1
          </span>
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-[8px] font-semibold ${
              draft.bibleWorkspaceMode === 'dedicated-page'
                ? 'border border-gold/45 bg-gold/18 text-gold'
                : 'bg-elevated/60 text-ink-muted'
            }`}
          >
            Bíblia F2
          </span>
        </div>
      </div>

      {/* Área principal (Biblioteca + Deck de Monitores) */}
      <div
        className={`flex aspect-[16/10] w-full min-h-[250px] overflow-hidden bg-well ${gapClass} ${
          isHorizontal ? 'flex-row' : 'flex-col'
        }`}
      >
        {libraryFirst ? (
          <>
            {libraryNode}
            {deckNode}
          </>
        ) : (
          <>
            {deckNode}
            {libraryNode}
          </>
        )}
      </div>

      {/* Barra de Palco (Timer & Recado) */}
      {draft.showStageBar && (
        <div className="flex items-center justify-between border-t border-white/10 bg-[#0B0D10] px-2.5 py-1 text-[8px] text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-gold" />
            <span className="font-mono font-semibold text-ink-secondary">30:00</span>
            <span>Barra de Palco (Timer &amp; Recado)</span>
          </span>
          <span className="rounded bg-elevated px-1.5 py-0.5 text-[7px] text-ink-secondary">
            Retorno
          </span>
        </div>
      )}
    </div>
  );
});

export const LayoutCustomizerPopover = React.memo(function LayoutCustomizerPopover({
  open,
  layout,
  onChange,
  onClose,
}: LayoutCustomizerPopoverProps) {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const [draftLayout, setDraftLayout] = useState<WorkspaceLayout>(layout);

  // Sempre reinicia o rascunho a partir do layout real ao abrir o modal
  useEffect(() => {
    if (open) {
      setDraftLayout(layout);
    }
  }, [open, layout]);

  // Fecha com Esc sem aplicar alterações e sem vazar para atalhos do Console
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, onClose]);

  const hasChanges = useMemo(
    () => JSON.stringify(draftLayout) !== JSON.stringify(layout),
    [draftLayout, layout]
  );

  if (!open) return null;

  const updateDraft = (patch: Partial<WorkspaceLayout>) => {
    setDraftLayout((prev) => ({ ...prev, ...patch }));
  };

  const toggleDeckPanel = (key: 'showSchedule' | 'showPreview' | 'showLive') => {
    setDraftLayout((prev) => {
      const nextLayout = { ...prev, [key]: !prev[key] };
      const hasAnyPanel =
        nextLayout.showSchedule ||
        nextLayout.showPreview ||
        nextLayout.showLive ||
        nextLayout.showLibrary;
      return hasAnyPanel ? nextLayout : prev;
    });
  };

  const toggleLibrary = () => {
    setDraftLayout((prev) => {
      const nextVal = !prev.showLibrary;
      const hasDeck = prev.showSchedule || prev.showPreview || prev.showLive;
      if (!nextVal && !hasDeck) return prev;
      return { ...prev, showLibrary: nextVal };
    });
  };

  const handleApply = () => {
    onChange(draftLayout);
    onClose();
  };

  const dockDisabled = !draftLayout.showLibrary;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onMouseDown={(e) => {
        if (modalRef.current && !modalRef.current.contains(e.target as Node)) {
          onClose();
        }
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-label="Personalizar layout da área de trabalho"
        className="flex max-h-[90vh] w-full max-w-[920px] flex-col overflow-hidden rounded-xl border border-white/15 bg-surface shadow-2xl"
      >
        {/* Cabeçalho */}
        <div className="flex items-center justify-between border-b border-white/10 bg-chassis px-5 py-3">
          <div className="flex items-center gap-2.5">
            <LayoutDashboard className="h-4 w-4 text-gold" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-ink">
                Personalizar Layout (Pré-visualização)
              </h2>
              <p className="text-[11px] text-ink-muted">
                Escolha um modelo ou ajuste os painéis e veja o resultado antes de aplicar.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-ink-muted transition-colors hover:bg-elevated hover:text-ink"
            aria-label="Fechar configurações de layout"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Corpo em 2 colunas: Esquerda (Controles) | Direita (Pré-visualização ao vivo) */}
        <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-white/10 overflow-hidden lg:grid-cols-[1fr_1.05fr] lg:divide-x lg:divide-y-0">
          {/* Coluna Esquerda: Controles */}
          <div className="space-y-4 overflow-y-auto px-5 py-4 text-xs">
            {/* 1. Modelos / Presets */}
            <section>
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-ink-secondary">
                <Sparkles className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                <span>Modelos Prontos</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {WORKSPACE_PRESETS.map((preset) => {
                  const selected = isSamePreset(draftLayout, preset.layout);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setDraftLayout({ ...preset.layout })}
                      className={`flex flex-col rounded-md border p-2 text-left transition-colors ${
                        selected
                          ? 'border-gold bg-gold/14 text-ink'
                          : 'border-white/10 bg-chassis/80 text-ink hover:border-gold/50 hover:bg-elevated'
                      }`}
                    >
                      <span className="text-xs font-semibold">{preset.name}</span>
                      <span className="mt-0.5 text-[10px] leading-snug text-ink-muted">
                        {preset.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            <div className="h-px bg-white/8" />

            {/* 2. Módulos Visíveis */}
            <section>
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-ink-secondary">
                <Columns3 className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                <span>Módulos Visíveis</span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    {
                      label: 'Programação',
                      active: draftLayout.showSchedule,
                      onClick: () => toggleDeckPanel('showSchedule'),
                    },
                    {
                      label: 'Prévia',
                      active: draftLayout.showPreview,
                      onClick: () => toggleDeckPanel('showPreview'),
                    },
                    {
                      label: 'No Ar (Live)',
                      active: draftLayout.showLive,
                      onClick: () => toggleDeckPanel('showLive'),
                    },
                    {
                      label: 'Biblioteca',
                      active: draftLayout.showLibrary,
                      onClick: toggleLibrary,
                    },
                    {
                      label: 'Barra de Palco',
                      active: draftLayout.showStageBar,
                      onClick: () => updateDraft({ showStageBar: !draftLayout.showStageBar }),
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    aria-pressed={item.active}
                    onClick={item.onClick}
                    className={`flex items-center justify-between rounded-md border px-2.5 py-1.5 text-left transition-colors ${
                      item.active
                        ? 'border-tally-preview/45 bg-tally-preview/12 text-ink'
                        : 'border-white/10 bg-chassis/55 text-ink-muted hover:border-white/20 hover:text-ink'
                    }`}
                  >
                    <span className="truncate font-medium">{item.label}</span>
                    {item.active ? (
                      <Eye className="h-3.5 w-3.5 shrink-0 text-tally-preview" aria-hidden="true" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 shrink-0 opacity-50" aria-hidden="true" />
                    )}
                  </button>
                ))}
              </div>
            </section>

            <div className="h-px bg-white/8" />

            {/* 3. Posição da Biblioteca */}
            <section>
              <span className="mb-1.5 block text-[11px] font-semibold text-ink-secondary">
                Posição da Biblioteca
              </span>
              <div className="grid grid-cols-4 gap-1.5">
                {DOCK_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = draftLayout.libraryDock === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={dockDisabled}
                      onClick={() => updateDraft({ libraryDock: opt.id })}
                      className={`flex flex-col items-center gap-1 rounded-md border py-2 text-[11px] font-medium transition-colors disabled:opacity-35 ${
                        active
                          ? 'border-gold bg-gold/15 text-gold'
                          : 'border-white/10 bg-chassis/60 text-ink-secondary hover:text-ink'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <div className="h-px bg-white/8" />

            {/* 4. Modo da Bíblia */}
            <section className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-secondary">
                <BookOpen className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                <span>Modo da Bíblia</span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    {
                      id: 'dedicated-page',
                      label: 'Aba Dedicada (F2)',
                      hint: 'Tela limpa exclusiva estilo Holyrics',
                    },
                    {
                      id: 'tab',
                      label: 'Aba na Biblioteca',
                      hint: 'Integrada junto com Músicas e Mídia',
                    },
                  ] as Array<{ id: BibleWorkspaceMode; label: string; hint: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateDraft({ bibleWorkspaceMode: opt.id })}
                    className={`rounded-md border p-2 text-left transition-colors ${
                      draftLayout.bibleWorkspaceMode === opt.id
                        ? 'border-gold bg-gold/15 text-ink'
                        : 'border-white/10 bg-chassis/60 text-ink-secondary hover:border-white/20'
                    }`}
                  >
                    <div className="text-[11px] font-semibold">{opt.label}</div>
                    <div className="mt-0.5 text-[10px] text-ink-muted">{opt.hint}</div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'clean-search', label: 'Busca Direta (Limpo)' },
                    { id: 'classic', label: 'Clássico (3 Colunas)' },
                  ] as Array<{ id: BibleViewStyle; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateDraft({ bibleViewStyle: opt.id })}
                    className={`rounded border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                      draftLayout.bibleViewStyle === opt.id
                        ? 'border-gold/60 bg-gold/12 text-gold'
                        : 'border-white/10 bg-chassis/55 text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                aria-pressed={draftLayout.bibleQuickType}
                onClick={() => updateDraft({ bibleQuickType: !draftLayout.bibleQuickType })}
                className={`flex w-full items-center justify-between rounded-md border px-2.5 py-1.5 text-left transition-colors ${
                  draftLayout.bibleQuickType
                    ? 'border-tally-preview/45 bg-tally-preview/12 text-ink'
                    : 'border-white/10 bg-chassis/60 text-ink-secondary'
                }`}
              >
                <span className="inline-flex items-center gap-2 text-[11px] font-medium">
                  <Keyboard className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                  Digitação instantânea (ex.: jo 3 16)
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                    draftLayout.bibleQuickType
                      ? 'bg-tally-preview/25 text-tally-preview'
                      : 'bg-elevated text-ink-muted'
                  }`}
                >
                  {draftLayout.bibleQuickType ? 'ON' : 'OFF'}
                </span>
              </button>
            </section>

            <div className="h-px bg-white/8" />

            {/* 5. Densidade */}
            <section>
              <span className="mb-1.5 block text-[11px] font-semibold text-ink-secondary">
                Densidade da Interface
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'clean', label: 'Limpa' },
                    { id: 'balanced', label: 'Padrão' },
                    { id: 'studio', label: 'Completa' },
                  ] as Array<{ id: UiDensity; label: string }>
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() =>
                      updateDraft({
                        density: d.id,
                        showHeaderShortcuts: false,
                      })
                    }
                    className={`rounded border py-1.5 text-[11px] font-semibold transition-colors ${
                      draftLayout.density === d.id
                        ? 'border-gold bg-gold/15 text-gold'
                        : 'border-white/10 bg-chassis/60 text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </section>
          </div>

          {/* Coluna Direita: Pré-visualização Visual Interativa */}
          <div className="flex flex-col justify-between gap-4 bg-well/65 p-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="tally-label text-ink-secondary">PRÉ-VISUALIZAÇÃO DO CONSOLE</span>
                {hasChanges ? (
                  <span className="rounded bg-gold/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-gold">
                    RASCUNHO NÃO APLICADO
                  </span>
                ) : (
                  <span className="rounded bg-elevated px-2 py-0.5 font-mono text-[10px] text-ink-muted">
                    LAYOUT ATUAL
                  </span>
                )}
              </div>

              <LayoutLiveWireframe draft={draftLayout} />

              {/* Resumo rápido da configuração selecionada */}
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-md border border-white/10 bg-surface px-2.5 py-2">
                  <div className="text-[10px] text-ink-muted">Biblioteca</div>
                  <div className="font-semibold text-ink">
                    {draftLayout.showLibrary ? DOCK_LABELS[draftLayout.libraryDock] : 'Oculta'}
                  </div>
                </div>
                <div className="rounded-md border border-white/10 bg-surface px-2.5 py-2">
                  <div className="text-[10px] text-ink-muted">Fluxo de Envio</div>
                  <div
                    className={`font-semibold ${
                      draftLayout.showPreview ? 'text-tally-preview' : 'text-gold'
                    }`}
                  >
                    {draftLayout.showPreview ? 'Com Prévia (Duplo clique)' : 'Direto Ao Vivo'}
                  </div>
                </div>
                <div className="rounded-md border border-white/10 bg-surface px-2.5 py-2">
                  <div className="text-[10px] text-ink-muted">Bíblia</div>
                  <div className="font-semibold text-ink">
                    {draftLayout.bibleWorkspaceMode === 'dedicated-page'
                      ? 'Aba Dedicada (F2)'
                      : 'Aba na Biblioteca'}
                  </div>
                </div>
                <div className="rounded-md border border-white/10 bg-surface px-2.5 py-2">
                  <div className="text-[10px] text-ink-muted">Densidade</div>
                  <div className="font-semibold text-ink">{DENSITY_LABELS[draftLayout.density]}</div>
                </div>
              </div>
            </div>

            <p className="text-[11px] leading-relaxed text-ink-muted">
              O console atrás desta janela só muda quando você clicar em{' '}
              <span className="font-semibold text-ink">Aplicar Layout</span>. As divisórias de
              largura e a altura dos monitores podem ser ajustadas arrastando diretamente no console.
            </p>
          </div>
        </div>

        {/* Rodapé com Restaurar Padrão, Cancelar e Aplicar Layout */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-chassis px-5 py-3">
          <button
            type="button"
            onClick={() => setDraftLayout({ ...DEFAULT_WORKSPACE_LAYOUT })}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-elevated px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-gold/45 hover:text-gold"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Restaurar Padrão</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-white/12 bg-elevated px-3.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-white/25 hover:text-ink"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleApply}
              className="inline-flex items-center gap-1.5 rounded-md bg-gold px-4 py-1.5 text-xs font-semibold text-[#0D0F12] transition-opacity hover:opacity-90"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Aplicar Layout</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
