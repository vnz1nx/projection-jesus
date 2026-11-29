import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FileJson,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  LayoutDashboard,
  Loader2,
  Lock,
  Monitor,
  MonitorPlay,
  Music2,
  Package,
  Radio,
  Save,
  Tv2,
  Unlock,
} from 'lucide-react';
import appLogoUrl from '../../assets/logo.png';
import type {
  HolyricsImportProgress,
  HolyricsImportResult,
  IdleScreenMode,
} from '@shared/types';

export type TopMenuId = 'arquivo' | 'telas' | 'layout' | 'catalogo' | 'configuracoes';

export interface TopMenuBarProps {
  mainOpen: boolean;
  stageOpen: boolean;
  outputsLocked: boolean;
  overlayEnabled: boolean;
  overlayRunning?: boolean;
  overlayUrl: string;
  previewEnabled: boolean;
  idleScreenMode: IdleScreenMode;
  churchName: string;
  logoSubtitle: string;
  onImportBackground: () => void;
  onImportSongsJson?: () => void;
  onToggleMainOutput: () => void;
  onToggleStageOutput: () => void;
  onToggleOutputsLocked: (locked: boolean) => void;
  onToggleOverlayEnabled: (enabled: boolean) => void;
  onOpenOutputsPanel: () => void;
  onOpenLayoutModal: () => void;
  onTogglePreviewEnabled: (enabled: boolean) => void;
  onOpenCatalog: (section?: 'bible' | 'hymnal' | 'songs') => void;
  onChangeIdleScreenMode: (mode: IdleScreenMode) => void;
  onSaveChurchIdentity: (churchName: string, logoSubtitle: string) => void;
  holyricsDetectedPath?: string | null;
  holyricsImporting?: boolean;
  holyricsProgress?: HolyricsImportProgress | null;
  holyricsResult?: HolyricsImportResult | null;
  onImportFromHolyrics?: (mode: 'auto' | 'folder') => void;
  onMenuOpenChange?: (open: boolean) => void;
}

const MENU_ORDER: Array<{ id: TopMenuId; label: string }> = [
  { id: 'arquivo', label: 'Arquivo' },
  { id: 'telas', label: 'Telas & OBS' },
  { id: 'layout', label: 'Layout' },
  { id: 'catalogo', label: 'Catálogo' },
  { id: 'configuracoes', label: 'Configurações' },
];

const IDLE_MODE_OPTIONS: Array<{ id: IdleScreenMode; label: string }> = [
  { id: 'background', label: 'Só Fundo' },
  { id: 'black', label: 'Tela Preta' },
  { id: 'logo', label: 'Logo' },
];

export const TopMenuBar = React.memo<TopMenuBarProps>(
  ({
    mainOpen,
    stageOpen,
    outputsLocked,
    overlayEnabled,
    overlayRunning = false,
    overlayUrl,
    previewEnabled,
    idleScreenMode,
    churchName,
    logoSubtitle,
    onImportBackground,
    onImportSongsJson,
    onToggleMainOutput,
    onToggleStageOutput,
    onToggleOutputsLocked,
    onToggleOverlayEnabled,
    onOpenOutputsPanel,
    onOpenLayoutModal,
    onTogglePreviewEnabled,
    onOpenCatalog,
    onChangeIdleScreenMode,
    onSaveChurchIdentity,
    holyricsDetectedPath = null,
    holyricsImporting = false,
    holyricsProgress = null,
    holyricsResult = null,
    onImportFromHolyrics,
    onMenuOpenChange,
  }) => {
    const [openMenu, setOpenMenu] = useState<TopMenuId | null>(null);
    const [copiedUrl, setCopiedUrl] = useState(false);
    const [draftChurchName, setDraftChurchName] = useState(churchName);
    const [draftLogoSubtitle, setDraftLogoSubtitle] = useState(logoSubtitle);
    const [identitySaved, setIdentitySaved] = useState(false);

    const barRef = useRef<HTMLDivElement | null>(null);
    const copyTimerRef = useRef<number | null>(null);
    const saveTimerRef = useRef<number | null>(null);

    const closeMenu = useCallback(() => {
      setOpenMenu(null);
    }, []);

    useEffect(() => {
      onMenuOpenChange?.(openMenu !== null);
    }, [openMenu, onMenuOpenChange]);

    // Sincroniza rascunho de identidade ao abrir Configurações
    useEffect(() => {
      if (openMenu === 'configuracoes') {
        setDraftChurchName(churchName);
        setDraftLogoSubtitle(logoSubtitle);
        setIdentitySaved(false);
      }
    }, [openMenu, churchName, logoSubtitle]);

    useEffect(() => {
      return () => {
        if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
        if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      };
    }, []);

    // Fecha com Esc (sem vazar para atalhos globais) ou clique fora; navega menus com setas
    useEffect(() => {
      if (!openMenu) return;

      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeMenu();
          return;
        }

        const activeTag = (document.activeElement?.tagName ?? '').toLowerCase();
        if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') {
          return;
        }

        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          e.stopPropagation();
          const idx = MENU_ORDER.findIndex((m) => m.id === openMenu);
          const nextIdx =
            e.key === 'ArrowRight'
              ? (idx + 1) % MENU_ORDER.length
              : (idx - 1 + MENU_ORDER.length) % MENU_ORDER.length;
          setOpenMenu(MENU_ORDER[nextIdx].id);
        }
      };

      const handleMouseDown = (e: MouseEvent) => {
        if (barRef.current && !barRef.current.contains(e.target as Node)) {
          closeMenu();
        }
      };

      const handleBlur = () => {
        if (!holyricsImporting) {
          closeMenu();
        }
      };

      window.addEventListener('keydown', handleKeyDown, true);
      window.addEventListener('mousedown', handleMouseDown, true);
      window.addEventListener('blur', handleBlur);
      return () => {
        window.removeEventListener('keydown', handleKeyDown, true);
        window.removeEventListener('mousedown', handleMouseDown, true);
        window.removeEventListener('blur', handleBlur);
      };
    }, [openMenu, closeMenu, holyricsImporting]);

    const resolvedOverlayUrl = overlayUrl || 'http://127.0.0.1:4310/overlay';

    const handleCopyOverlayUrl = useCallback(() => {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(resolvedOverlayUrl).catch(() => {});
      }
      setCopiedUrl(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedUrl(false), 1800);
    }, [resolvedOverlayUrl]);

    const handleIdentitySubmit = useCallback(
      (e: React.FormEvent) => {
        e.preventDefault();
        const trimmedName = draftChurchName.trim() || 'Projection Jesus';
        const trimmedSub = draftLogoSubtitle.trim();
        onSaveChurchIdentity(trimmedName, trimmedSub);
        setIdentitySaved(true);
        if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = window.setTimeout(() => setIdentitySaved(false), 1800);
      },
      [draftChurchName, draftLogoSubtitle, onSaveChurchIdentity]
    );

    const anyOutputLive = mainOpen || stageOpen || overlayEnabled || overlayRunning;

    return (
      <nav
        ref={barRef}
        role="menubar"
        aria-label="Menu principal"
        className="relative flex items-center gap-0.5 select-none"
      >
        <div
          title="Projection Jesus"
          className="mr-1.5 flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-md border border-gold/40 bg-chassis shadow-sm"
        >
          <img
            src={appLogoUrl}
            alt="Projection Jesus"
            draggable={false}
            className="h-full w-full object-cover"
          />
        </div>

        {MENU_ORDER.map((menu) => {
          const isOpen = openMenu === menu.id;
          return (
            <div key={menu.id} className="relative">
              <button
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={isOpen}
                onClick={() => setOpenMenu((prev) => (prev === menu.id ? null : menu.id))}
                onMouseEnter={() => {
                  if (openMenu !== null && openMenu !== menu.id) {
                    setOpenMenu(menu.id);
                  }
                }}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  isOpen
                    ? 'bg-elevated text-ink'
                    : 'text-ink-secondary hover:bg-elevated/70 hover:text-ink'
                }`}
              >
                <span>{menu.label}</span>
                {menu.id === 'telas' && anyOutputLive && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      mainOpen ? 'bg-tally-live' : 'bg-tally-preview'
                    }`}
                    aria-hidden="true"
                  />
                )}
              </button>

              {/* Dropdown: Arquivo */}
              {isOpen && menu.id === 'arquivo' && (
                <div
                  role="menu"
                  aria-label="Menu Arquivo"
                  className="absolute left-0 top-full z-50 mt-1 w-64 rounded-lg border border-white/15 bg-surface py-1 text-xs shadow-2xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      closeMenu();
                      onImportBackground();
                    }}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-ink transition-colors hover:bg-elevated"
                  >
                    <FolderPlus className="h-3.5 w-3.5 shrink-0 text-gold" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="font-medium">Importar Fundo (Imagem ou Vídeo)</div>
                      <div className="text-[10px] text-ink-muted">
                        MP4, WebM, MOV, PNG, JPG, WebP
                      </div>
                    </div>
                  </button>

                  {onImportSongsJson && (
                    <>
                      <div role="separator" className="my-1 h-px bg-white/10" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          closeMenu();
                          onImportSongsJson();
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-ink transition-colors hover:bg-elevated"
                      >
                        <FileJson
                          className="h-3.5 w-3.5 shrink-0 text-ink-secondary"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="font-medium">Importar Música (JSON)</div>
                          <div className="text-[10px] text-ink-muted">
                            Repertório ou backup de letras
                          </div>
                        </div>
                      </button>
                    </>
                  )}
                </div>
              )}

              {/* Dropdown: Telas & OBS */}
              {isOpen && menu.id === 'telas' && (
                <div
                  role="menu"
                  aria-label="Menu Telas e OBS"
                  className="absolute left-0 top-full z-50 mt-1 w-80 rounded-lg border border-white/15 bg-surface py-1.5 text-xs shadow-2xl"
                >
                  {/* Telão */}
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={mainOpen}
                    onClick={onToggleMainOutput}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-elevated"
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className={`tally-led ${mainOpen ? 'tally-led-live' : 'tally-led-off'}`}
                        aria-hidden="true"
                      />
                      <Monitor className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
                      <span className="font-medium text-ink">Telão (Saída Principal)</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      {mainOpen && outputsLocked && (
                        <Lock
                          className="h-3 w-3 text-gold"
                          aria-label="Saída travada pelo cadeado"
                        />
                      )}
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          mainOpen
                            ? 'bg-tally-live/20 text-tally-live'
                            : 'bg-elevated text-ink-muted'
                        }`}
                      >
                        {mainOpen ? 'NO AR' : 'OFF'}
                      </span>
                    </span>
                  </button>

                  {/* Retorno de Palco */}
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={stageOpen}
                    onClick={onToggleStageOutput}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-elevated"
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className={`tally-led ${
                          stageOpen ? 'tally-led-preview' : 'tally-led-off'
                        }`}
                        aria-hidden="true"
                      />
                      <Tv2 className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
                      <span className="font-medium text-ink">Retorno de Palco</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      {stageOpen && outputsLocked && (
                        <Lock
                          className="h-3 w-3 text-gold"
                          aria-label="Saída travada pelo cadeado"
                        />
                      )}
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          stageOpen
                            ? 'bg-tally-preview/20 text-tally-preview'
                            : 'bg-elevated text-ink-muted'
                        }`}
                      >
                        {stageOpen ? 'ATIVO' : 'OFF'}
                      </span>
                    </span>
                  </button>

                  <div role="separator" className="my-1.5 h-px bg-white/10" />

                  {/* Cadeado (Travar Telas) */}
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={outputsLocked}
                    onClick={() => onToggleOutputsLocked(!outputsLocked)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-elevated"
                  >
                    <span className="flex items-center gap-2">
                      {outputsLocked ? (
                        <Lock className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                      ) : (
                        <Unlock className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
                      )}
                      <div>
                        <div className="font-medium text-ink">Cadeado (Travar Telas)</div>
                        <div className="text-[10px] text-ink-muted">
                          Evita fechar Telão ou Retorno por acidente
                        </div>
                      </div>
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        outputsLocked ? 'bg-gold/20 text-gold' : 'bg-elevated text-ink-muted'
                      }`}
                    >
                      {outputsLocked ? 'TRAVADO' : 'LIVRE'}
                    </span>
                  </button>

                  <div role="separator" className="my-1.5 h-px bg-white/10" />

                  {/* Overlay OBS */}
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={overlayEnabled}
                    onClick={() => onToggleOverlayEnabled(!overlayEnabled)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-elevated"
                  >
                    <span className="flex items-center gap-2">
                      <Radio
                        className={`h-3.5 w-3.5 ${
                          overlayEnabled || overlayRunning ? 'text-tally-preview' : 'text-ink-muted'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="font-medium text-ink">Overlay OBS (Browser Source)</span>
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        overlayEnabled || overlayRunning
                          ? 'bg-tally-preview/20 text-tally-preview'
                          : 'bg-elevated text-ink-muted'
                      }`}
                    >
                      {overlayEnabled || overlayRunning ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  {/* Copiar URL OBS */}
                  <div className="mx-3 my-1 flex items-center justify-between gap-2 rounded border border-white/10 bg-chassis px-2 py-1.5">
                    <span
                      className="truncate font-mono text-[10px] text-ink-secondary"
                      title={resolvedOverlayUrl}
                    >
                      {resolvedOverlayUrl}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyOverlayUrl}
                      className={`inline-flex shrink-0 items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                        copiedUrl
                          ? 'bg-tally-preview/20 text-tally-preview'
                          : 'bg-elevated text-ink hover:text-gold'
                      }`}
                    >
                      {copiedUrl ? (
                        <>
                          <Check className="h-3 w-3" aria-hidden="true" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          <span>Copiar</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div role="separator" className="my-1.5 h-px bg-white/10" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      closeMenu();
                      onOpenOutputsPanel();
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left font-medium text-gold transition-colors hover:bg-elevated"
                  >
                    <MonitorPlay className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Abrir Painel Telas &amp; Saídas</span>
                  </button>
                </div>
              )}

              {/* Dropdown: Layout */}
              {isOpen && menu.id === 'layout' && (
                <div
                  role="menu"
                  aria-label="Menu Layout"
                  className="absolute left-0 top-full z-50 mt-1 w-72 rounded-lg border border-white/15 bg-surface py-1.5 text-xs shadow-2xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      closeMenu();
                      onOpenLayoutModal();
                    }}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-ink transition-colors hover:bg-elevated"
                  >
                    <LayoutDashboard className="h-3.5 w-3.5 shrink-0 text-gold" aria-hidden="true" />
                    <div>
                      <div className="font-medium">Personalizar Layout (Pré-visualização)...</div>
                      <div className="text-[10px] text-ink-muted">
                        Visualize antes de aplicar no console
                      </div>
                    </div>
                  </button>

                  <div role="separator" className="my-1.5 h-px bg-white/10" />

                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={previewEnabled}
                    onClick={() => onTogglePreviewEnabled(!previewEnabled)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-elevated"
                  >
                    <span className="flex items-center gap-2">
                      {previewEnabled ? (
                        <Eye className="h-3.5 w-3.5 text-tally-preview" aria-hidden="true" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                      )}
                      <div>
                        <div className="font-medium text-ink">Painel Prévia</div>
                        <div className="text-[10px] text-ink-muted">
                          {previewEnabled
                            ? 'Duplo clique prepara na Prévia'
                            : 'Duplo clique envia Direto Ao Vivo'}
                        </div>
                      </div>
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        previewEnabled
                          ? 'bg-tally-preview/20 text-tally-preview'
                          : 'bg-gold/20 text-gold'
                      }`}
                    >
                      {previewEnabled ? 'PRÉVIA' : 'DIRETO'}
                    </span>
                  </button>
                </div>
              )}

              {/* Dropdown: Catálogo */}
              {isOpen && menu.id === 'catalogo' && (
                <div
                  role="menu"
                  aria-label="Menu Catálogo"
                  className="absolute left-0 top-full z-50 mt-1 w-64 rounded-lg border border-white/15 bg-surface py-1 text-xs shadow-2xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      closeMenu();
                      onOpenCatalog();
                    }}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-ink transition-colors hover:bg-elevated"
                  >
                    <Package className="h-3.5 w-3.5 shrink-0 text-gold" aria-hidden="true" />
                    <div>
                      <div className="font-medium">Abrir Catálogo (Bíblias &amp; Harpa)...</div>
                      <div className="text-[10px] text-ink-muted">
                        Instalar traduções e hinários offline
                      </div>
                    </div>
                  </button>

                  <div role="separator" className="my-1 h-px bg-white/10" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      closeMenu();
                      onOpenCatalog('bible');
                    }}
                    className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-ink-secondary transition-colors hover:bg-elevated hover:text-ink"
                  >
                    <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Bíblias disponíveis</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      closeMenu();
                      onOpenCatalog('hymnal');
                    }}
                    className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-ink-secondary transition-colors hover:bg-elevated hover:text-ink"
                  >
                    <Music2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Harpa Cristã &amp; Hinários</span>
                  </button>
                </div>
              )}

              {/* Dropdown: Configurações */}
              {isOpen && menu.id === 'configuracoes' && (
                <div
                  role="menu"
                  aria-label="Menu Configurações"
                  className="absolute left-0 top-full z-50 mt-1 w-80 rounded-lg border border-white/15 bg-surface p-3 text-xs shadow-2xl"
                >
                  {/* Modo Ocioso */}
                  <div>
                    <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-ink-secondary">
                      <ImageIcon className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                      <span>Modo Ocioso (sem letra projetada)</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {IDLE_MODE_OPTIONS.map((opt) => {
                        const active = idleScreenMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onChangeIdleScreenMode(opt.id)}
                            className={`rounded border py-1.5 text-[11px] font-semibold transition-colors ${
                              active
                                ? 'border-gold bg-gold/18 text-gold'
                                : 'border-white/10 bg-chassis text-ink-secondary hover:border-white/25 hover:text-ink'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div role="separator" className="my-3 h-px bg-white/10" />

                  {/* Nome da Igreja / Subtítulo do Logo */}
                  <form onSubmit={handleIdentitySubmit} className="space-y-2">
                    <div className="text-[11px] font-semibold text-ink-secondary">
                      Identidade da Igreja (Tela de Logo)
                    </div>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-ink-muted">Nome da Igreja</span>
                      <input
                        type="text"
                        value={draftChurchName}
                        onChange={(e) => setDraftChurchName(e.target.value)}
                        placeholder="Ex.: Igreja Batista Central"
                        className="w-full rounded border border-white/12 bg-well px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-ink-muted">Subtítulo do Logo</span>
                      <input
                        type="text"
                        value={draftLogoSubtitle}
                        onChange={(e) => setDraftLogoSubtitle(e.target.value)}
                        placeholder="Ex.: Adoração e Palavra"
                        className="w-full rounded border border-white/12 bg-well px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted"
                      />
                    </label>
                    <div className="flex items-center justify-between pt-0.5">
                      <span className="text-[10px] text-tally-preview">
                        {identitySaved ? 'Identidade atualizada.' : ''}
                      </span>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 rounded bg-gold px-3 py-1.5 text-[11px] font-semibold text-[#0D0F12] transition-opacity hover:opacity-90"
                      >
                        <Save className="h-3 w-3" aria-hidden="true" />
                        <span>Salvar</span>
                      </button>
                    </div>
                  </form>

                  {onImportFromHolyrics && (
                    <>
                      <div role="separator" className="my-3 h-px bg-white/10" />

                      {/* Migração 1 clique do Holyrics */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-secondary">
                            <FolderInput className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                            <span>Migrar do Holyrics (1 clique)</span>
                          </div>
                          {holyricsDetectedPath && (
                            <span
                              title={holyricsDetectedPath}
                              className="rounded bg-tally-preview/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-tally-preview"
                            >
                              DETECTADO
                            </span>
                          )}
                        </div>

                        <p className="text-[10px] leading-relaxed text-ink-muted">
                          Importa automaticamente imagens, vídeos, fundos, edições/temas, letras e
                          traduções da Bíblia direto para o Projection Jesus.
                        </p>

                        <button
                          type="button"
                          disabled={holyricsImporting}
                          onClick={() => onImportFromHolyrics('auto')}
                          className="flex w-full items-center justify-center gap-2 rounded border border-gold/45 bg-gold/15 px-2.5 py-2 text-[11px] font-semibold text-gold transition-colors hover:bg-gold/25 disabled:cursor-wait disabled:opacity-65"
                        >
                          {holyricsImporting ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              <span>Importando do Holyrics...</span>
                            </>
                          ) : (
                            <>
                              <FolderInput className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {holyricsDetectedPath
                                  ? 'Importar tudo do Holyrics agora'
                                  : 'Importar tudo do Holyrics'}
                              </span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={holyricsImporting}
                          onClick={() => onImportFromHolyrics('folder')}
                          className="flex w-full items-center justify-center gap-1.5 rounded border border-white/10 bg-chassis px-2.5 py-1.5 text-[10px] font-medium text-ink-secondary transition-colors hover:border-white/25 hover:text-ink disabled:opacity-50"
                        >
                          <FolderOpen className="h-3 w-3" aria-hidden="true" />
                          <span>Escolher pasta do Holyrics / backup...</span>
                        </button>

                        {holyricsImporting && holyricsProgress && (
                          <div className="space-y-1 rounded border border-white/10 bg-well p-2">
                            <div className="flex items-center justify-between gap-2 text-[10px] text-ink-secondary">
                              <span className="truncate">{holyricsProgress.message}</span>
                              <span className="shrink-0 font-mono text-gold">
                                {Math.round(holyricsProgress.percent)}%
                              </span>
                            </div>
                            <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                              <div
                                className="h-full bg-gold transition-all duration-200"
                                style={{
                                  width: `${Math.max(4, Math.min(100, holyricsProgress.percent))}%`,
                                }}
                              />
                            </div>
                          </div>
                        )}

                        {!holyricsImporting && holyricsResult && !holyricsResult.canceled && (
                          <div
                            className={`space-y-1.5 rounded border p-2 text-[10px] ${
                              holyricsResult.ok
                                ? 'border-tally-preview/35 bg-tally-preview/10 text-ink'
                                : 'border-tally-live/35 bg-tally-live/10 text-ink'
                            }`}
                          >
                            <div className="flex items-start gap-1.5 font-medium">
                              {holyricsResult.ok ? (
                                <CheckCircle2
                                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-tally-preview"
                                  aria-hidden="true"
                                />
                              ) : (
                                <AlertCircle
                                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-tally-live"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{holyricsResult.message}</span>
                            </div>

                            {holyricsResult.warnings.length > 0 && (
                              <div className="space-y-1 border-t border-white/10 pt-1 text-[9.5px] text-ink-secondary">
                                {holyricsResult.warnings.map((w, idx) => (
                                  <p key={idx}>{w}</p>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </nav>
    );
  }
);
