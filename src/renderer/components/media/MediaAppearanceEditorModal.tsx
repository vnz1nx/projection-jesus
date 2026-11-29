import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Film,
  Globe,
  Image as ImageIcon,
  Lock,
  Repeat,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Type,
  X,
} from 'lucide-react';
import { DEFAULT_LIVE_CARD, DEFAULT_OUTPUT_PROFILES, sanitizeMediaAppearance } from '@shared/defaults';
import type {
  BackgroundEffects,
  BackgroundPlaybackState,
  MainOutputProfile,
  MediaAppearanceConfig,
  MediaItem,
  OutputProfile,
  ProjectionContent,
} from '@shared/types';
import { ProjectionStageCanvas } from '@/components/projection/ProjectionStageCanvas';

export interface MediaAppearanceEditorModalProps {
  open: boolean;
  media: MediaItem | null;
  mainProfile: OutputProfile;
  globalEffects: BackgroundEffects;
  httpBase: string;
  onSaveMediaAppearance: (
    mediaId: string,
    appearance: MediaAppearanceConfig | null
  ) => Promise<void> | void;
  onSaveMainProfile: (patch: Partial<MainOutputProfile>) => Promise<void> | void;
  onClose: () => void;
}

type EditorTab = 'visual' | 'text';

const TYPEFACE_CHOICES: Array<{ label: string; value: string }> = [
  { label: 'Plus Jakarta Sans', value: '"Plus Jakarta Sans", sans-serif' },
  { label: 'Merriweather (Serifa)', value: '"Merriweather", Georgia, serif' },
  { label: 'Inter', value: '"Inter", system-ui, sans-serif' },
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'Arial', value: 'Arial, Helvetica, sans-serif' },
  { label: 'JetBrains Mono', value: '"JetBrains Mono", monospace' },
];

const WEIGHT_CHOICES: Array<{ label: string; value: number }> = [
  { label: 'Normal', value: 400 },
  { label: 'Semi', value: 600 },
  { label: 'Bold', value: 700 },
  { label: 'Extra', value: 800 },
];

const TEXT_COLOR_SWATCHES = ['#ffffff', '#f3d28b', '#fde047', '#e2e8f0', '#93c5fd', '#fca5a5'];
const TINT_COLOR_SWATCHES = ['#090d16', '#1e3a8a', '#451a03', '#064e3b', '#4c0519', '#000000'];
const BOX_COLOR_SWATCHES = ['#000000', '#0d0f12', '#171923', '#1c1917', '#0c1929'];
const PLAYBACK_RATE_PRESETS = [0.5, 0.75, 1, 1.25, 1.5] as const;

const DEFAULT_SAMPLE_TEXT =
  'Porque Deus amou o mundo de tal maneira\nque deu o Seu Filho unigênito.';

function buildInitialDraft(
  media: MediaItem | null,
  mainProfile: OutputProfile,
  globalEffects: BackgroundEffects
): Required<MediaAppearanceConfig> {
  const saved = media?.appearance ?? null;
  return {
    brightness: saved?.brightness ?? 1,
    contrast: saved?.contrast ?? 1,
    saturation: saved?.saturation ?? globalEffects.saturation ?? 1,
    dim: saved?.dim ?? globalEffects.dim ?? 0.35,
    blur: saved?.blur ?? globalEffects.blur ?? 0,
    vignette: saved?.vignette ?? globalEffects.vignette ?? 0.45,
    tintColor: saved?.tintColor ?? globalEffects.tintColor ?? '#090d16',
    tintOpacity: saved?.tintOpacity ?? 0,
    objectFit: saved?.objectFit ?? 'cover',
    playbackRate: saved?.playbackRate ?? globalEffects.playbackRate ?? 1,
    startTime: saved?.startTime ?? 0,
    freezeFrame: saved?.freezeFrame ?? false,
    loop: saved?.loop ?? true,
    overrideTextStyle: saved?.overrideTextStyle ?? false,
    fontFamily: saved?.fontFamily ?? mainProfile.fontFamily,
    fontSize: saved?.fontSize ?? mainProfile.fontSize,
    fontWeight: saved?.fontWeight ?? mainProfile.fontWeight,
    textColor: saved?.textColor ?? mainProfile.textColor,
    textAlign: saved?.textAlign ?? mainProfile.textAlign,
    verticalAlign: saved?.verticalAlign ?? mainProfile.verticalAlign,
    textShadow: saved?.textShadow ?? mainProfile.textShadow,
    textOutline: saved?.textOutline ?? mainProfile.textOutline,
    textOutlineColor: saved?.textOutlineColor ?? '#000000',
    textBgColor: saved?.textBgColor ?? '#000000',
    textBgOpacity: saved?.textBgOpacity ?? 0,
  };
}

function buildNeutralDraft(
  mainProfile: OutputProfile,
  globalEffects: BackgroundEffects
): Required<MediaAppearanceConfig> {
  return {
    brightness: 1,
    contrast: 1,
    saturation: globalEffects.saturation ?? 1,
    dim: globalEffects.dim ?? 0.35,
    blur: globalEffects.blur ?? 0,
    vignette: globalEffects.vignette ?? 0.45,
    tintColor: globalEffects.tintColor ?? '#090d16',
    tintOpacity: 0,
    objectFit: 'cover',
    playbackRate: 1,
    startTime: 0,
    freezeFrame: false,
    loop: true,
    overrideTextStyle: false,
    fontFamily: mainProfile.fontFamily,
    fontSize: mainProfile.fontSize,
    fontWeight: mainProfile.fontWeight,
    textColor: mainProfile.textColor,
    textAlign: mainProfile.textAlign,
    verticalAlign: mainProfile.verticalAlign,
    textShadow: mainProfile.textShadow,
    textOutline: mainProfile.textOutline,
    textOutlineColor: '#000000',
    textBgColor: '#000000',
    textBgOpacity: 0,
  };
}

export const MediaAppearanceEditorModal = React.memo<MediaAppearanceEditorModalProps>(
  ({
    open,
    media,
    mainProfile,
    globalEffects,
    httpBase,
    onSaveMediaAppearance,
    onSaveMainProfile,
    onClose,
  }) => {
    const modalRef = useRef<HTMLDivElement | null>(null);
    const globalSavedTimerRef = useRef<number | null>(null);

    const [activeTab, setActiveTab] = useState<EditorTab>('visual');
    const [draft, setDraft] = useState<Required<MediaAppearanceConfig>>(() =>
      buildInitialDraft(media, mainProfile, globalEffects)
    );
    const [clearedToDefault, setClearedToDefault] = useState(false);
    const [startMinInput, setStartMinInput] = useState('0');
    const [startSecInput, setStartSecInput] = useState('00');
    const [previewSeekSeq, setPreviewSeekSeq] = useState(0);
    const [sampleText, setSampleText] = useState(DEFAULT_SAMPLE_TEXT);
    const [showSampleText, setShowSampleText] = useState(true);
    const [saving, setSaving] = useState(false);
    const [globalSaved, setGlobalSaved] = useState(false);

    // Reinicializa estado quando abre ou muda a mídia selecionada
    useEffect(() => {
      if (!open || !media) return;
      const initial = buildInitialDraft(media, mainProfile, globalEffects);
      setDraft(initial);
      setClearedToDefault(false);
      setActiveTab('visual');
      const totalSec = Math.max(0, Math.floor(initial.startTime));
      setStartMinInput(String(Math.floor(totalSec / 60)));
      setStartSecInput(String(totalSec % 60).padStart(2, '0'));
      setPreviewSeekSeq(initial.startTime > 0 ? 1 : 0);
      setGlobalSaved(false);
    }, [open, media, mainProfile, globalEffects]);

    useEffect(() => {
      return () => {
        if (globalSavedTimerRef.current) window.clearTimeout(globalSavedTimerRef.current);
      };
    }, []);

    // Fecha com Esc (capture phase para não acionar ClearAll do Console)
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
      return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [open, onClose]);

    const updateDraft = useCallback((patch: Partial<Required<MediaAppearanceConfig>>) => {
      setClearedToDefault(false);
      setDraft((prev) => ({ ...prev, ...patch }));
    }, []);

    const updateTextDraft = useCallback((patch: Partial<Required<MediaAppearanceConfig>>) => {
      setClearedToDefault(false);
      setDraft((prev) => ({
        ...prev,
        overrideTextStyle: true,
        ...patch,
      }));
    }, []);

    const applyStartTimeInputs = useCallback(
      (minStr: string, secStr: string, triggerPreviewSeek: boolean) => {
        const mins = Math.max(0, Number.parseInt(minStr, 10) || 0);
        const secs = Math.max(0, Math.min(59, Number.parseInt(secStr, 10) || 0));
        const total = mins * 60 + secs;
        updateDraft({ startTime: total });
        if (triggerPreviewSeek) {
          setPreviewSeekSeq((n) => n + 1);
        }
      },
      [updateDraft]
    );

    const resolvedMainProfile = useMemo<MainOutputProfile>(
      () => ({
        ...DEFAULT_OUTPUT_PROFILES.main,
        ...mainProfile,
        kind: 'main',
      }),
      [mainProfile]
    );

    const previewMedia = useMemo<MediaItem | null>(() => {
      if (!media) return null;
      return {
        ...media,
        appearance: draft,
      };
    }, [media, draft]);

    const previewPlayback = useMemo<BackgroundPlaybackState>(
      () => ({
        paused: Boolean(draft.freezeFrame),
        seekTime: draft.startTime > 0 ? draft.startTime : previewSeekSeq > 0 ? 0 : null,
        seekSeq: previewSeekSeq,
        loop: draft.loop,
      }),
      [draft.freezeFrame, draft.startTime, draft.loop, previewSeekSeq]
    );

    const previewContent = useMemo<ProjectionContent>(
      () =>
        showSampleText && sampleText.trim()
          ? {
              kind: 'song',
              itemId: 'editor-sample',
              title: 'Prévia de Letra',
              subtitle: '',
              slides: [{ index: 0, label: 'Teste', text: sampleText }],
              activeSlideIndex: 0,
            }
          : {
              kind: 'empty',
              itemId: null,
              title: '',
              subtitle: '',
              slides: [],
              activeSlideIndex: 0,
            },
      [showSampleText, sampleText]
    );

    const handleReset = useCallback(() => {
      const neutral = buildNeutralDraft(mainProfile, globalEffects);
      setDraft(neutral);
      setClearedToDefault(true);
      setStartMinInput('0');
      setStartSecInput('00');
      setPreviewSeekSeq((n) => n + 1);
    }, [mainProfile, globalEffects]);

    const handleApplyGlobalTextStyle = useCallback(async () => {
      await onSaveMainProfile({
        fontFamily: draft.fontFamily,
        fontSize: draft.fontSize,
        fontWeight: draft.fontWeight,
        textColor: draft.textColor,
        textAlign: draft.textAlign,
        verticalAlign: draft.verticalAlign,
        textShadow: draft.textShadow,
        textOutline: draft.textOutline,
      });
      setGlobalSaved(true);
      if (globalSavedTimerRef.current) window.clearTimeout(globalSavedTimerRef.current);
      globalSavedTimerRef.current = window.setTimeout(() => setGlobalSaved(false), 2200);
    }, [draft, onSaveMainProfile]);

    const handleSave = useCallback(async () => {
      if (!media || saving) return;
      setSaving(true);
      try {
        const payload = clearedToDefault ? null : sanitizeMediaAppearance(draft);
        await onSaveMediaAppearance(media.id, payload);
        onClose();
      } finally {
        setSaving(false);
      }
    }, [media, saving, clearedToDefault, draft, onSaveMediaAppearance, onClose]);

    if (!open || !media) return null;

    const isVideo = media.kind === 'video';
    const isImage = media.kind === 'image';
    const kindLabel = isVideo ? 'Vídeo' : isImage ? 'Imagem' : 'Fundo Animado';

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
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
          aria-label={`Editor de aparência: ${media.name}`}
          className="flex max-h-[92vh] w-full max-w-[1100px] flex-col overflow-hidden rounded-xl border border-white/15 bg-surface shadow-2xl"
        >
          {/* Cabeçalho */}
          <div className="flex items-center justify-between border-b border-white/10 bg-chassis px-5 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              {isVideo ? (
                <Film className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
              ) : isImage ? (
                <ImageIcon className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
              ) : (
                <Sparkles className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="truncate text-sm font-semibold text-ink">
                    Editor de {kindLabel} &amp; Letra
                  </h2>
                  <span className="shrink-0 rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] font-semibold text-gold">
                    {kindLabel}
                  </span>
                </div>
                <p className="truncate text-[11px] text-ink-muted" title={media.name}>
                  {media.name}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded p-1.5 text-ink-muted transition-colors hover:bg-elevated hover:text-ink"
              aria-label="Fechar editor de mídia"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Corpo 2 colunas: Esquerda (Prévia 16:9 ao vivo + texto teste) | Direita (Abas Cor & Letra) */}
          <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-white/10 overflow-hidden lg:grid-cols-[1.25fr_1fr] lg:divide-x lg:divide-y-0">
            {/* Coluna Esquerda: Prévia 16:9 */}
            <div className="flex flex-col gap-3 overflow-y-auto bg-well/70 p-5">
              <div className="flex items-center justify-between">
                <span className="tally-label text-ink-secondary">PRÉVIA EM TEMPO REAL (16:9)</span>
                <button
                  type="button"
                  aria-pressed={showSampleText}
                  onClick={() => setShowSampleText((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    showSampleText
                      ? 'border-gold/50 bg-gold/15 text-gold'
                      : 'border-white/12 bg-elevated text-ink-secondary hover:text-ink'
                  }`}
                >
                  <Type className="h-3 w-3" aria-hidden="true" />
                  <span>{showSampleText ? 'Texto visível' : 'Só fundo'}</span>
                </button>
              </div>

              {/* Monitor 16:9 fiel */}
              <div className="overflow-hidden rounded-lg border border-white/15 bg-black p-1 shadow-xl">
                <div className="aspect-video w-full overflow-hidden rounded-sm">
                  <ProjectionStageCanvas
                    content={previewContent}
                    backgroundMedia={previewMedia}
                    backgroundPlayback={previewPlayback}
                    effects={globalEffects}
                    liveCard={DEFAULT_LIVE_CARD}
                    profile={resolvedMainProfile}
                    mediaBaseUrl={httpBase}
                  />
                </div>
              </div>

              {/* Texto editável de teste */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <label htmlFor="pj-editor-sample-text" className="font-medium text-ink-secondary">
                    Texto de teste na prévia (editável)
                  </label>
                  <span className="text-[10px] text-ink-muted">
                    {draft.overrideTextStyle
                      ? 'Usando estilo personalizado desta mídia'
                      : 'Usando estilo global do Telão'}
                  </span>
                </div>
                <textarea
                  id="pj-editor-sample-text"
                  rows={2}
                  value={sampleText}
                  onChange={(e) => setSampleText(e.target.value)}
                  className="w-full resize-none rounded-md border border-white/12 bg-chassis px-3 py-2 text-xs text-ink placeholder:text-ink-muted"
                  placeholder="Digite uma estrofe ou versículo para testar legibilidade..."
                />
              </div>

              {/* Indicadores rápidos */}
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-ink-muted">
                <span className="rounded bg-surface px-2 py-0.5 border border-white/8">
                  Brilho {Math.round(draft.brightness * 100)}%
                </span>
                <span className="rounded bg-surface px-2 py-0.5 border border-white/8">
                  Contraste {Math.round(draft.contrast * 100)}%
                </span>
                <span className="rounded bg-surface px-2 py-0.5 border border-white/8">
                  Dim {Math.round(draft.dim * 100)}%
                </span>
                <span className="rounded bg-surface px-2 py-0.5 border border-white/8">
                  {draft.objectFit === 'contain' ? 'Ajustar (Contain)' : 'Preencher (Cover)'}
                </span>
                {draft.freezeFrame && (
                  <span className="rounded bg-gold/20 px-2 py-0.5 font-semibold text-gold">
                    INICIAR TRAVADO
                  </span>
                )}
              </div>
            </div>

            {/* Coluna Direita: Abas (Imagem/Vídeo vs Letra & Estilo) */}
            <div className="flex min-h-0 flex-col overflow-hidden bg-surface">
              {/* Barra de abas */}
              <div
                role="tablist"
                aria-label="Seções do editor de mídia"
                className="grid shrink-0 grid-cols-2 border-b border-white/10 bg-chassis/85"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'visual'}
                  onClick={() => setActiveTab('visual')}
                  className={`flex items-center justify-center gap-1.5 border-b-2 py-2.5 text-xs font-semibold transition-colors ${
                    activeTab === 'visual'
                      ? 'border-gold bg-surface text-gold'
                      : 'border-transparent text-ink-secondary hover:text-ink'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Imagem / Vídeo</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'text'}
                  onClick={() => setActiveTab('text')}
                  className={`flex items-center justify-center gap-1.5 border-b-2 py-2.5 text-xs font-semibold transition-colors ${
                    activeTab === 'text'
                      ? 'border-gold bg-surface text-gold'
                      : 'border-transparent text-ink-secondary hover:text-ink'
                  }`}
                >
                  <Type className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Letra &amp; Estilo</span>
                  {draft.overrideTextStyle && (
                    <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" />
                  )}
                </button>
              </div>

              {/* Conteúdo rolável da aba ativa */}
              <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
                {activeTab === 'visual' ? (
                  <>
                    {/* Sliders de Cor & Filtros */}
                    <section className="space-y-3">
                      <div className="text-[11px] font-semibold text-ink-secondary">
                        Cor &amp; Ajustes Visuais
                      </div>

                      <div className="space-y-2.5">
                        {/* Brilho */}
                        <label className="block space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-ink-secondary">Brilho</span>
                            <span className="font-mono tabular-nums text-ink">
                              {Math.round(draft.brightness * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.3}
                            max={1.8}
                            step={0.05}
                            value={draft.brightness}
                            onChange={(e) => updateDraft({ brightness: Number(e.target.value) })}
                            className="studio-slider"
                          />
                        </label>

                        {/* Contraste */}
                        <label className="block space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-ink-secondary">Contraste</span>
                            <span className="font-mono tabular-nums text-ink">
                              {Math.round(draft.contrast * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.5}
                            max={1.8}
                            step={0.05}
                            value={draft.contrast}
                            onChange={(e) => updateDraft({ contrast: Number(e.target.value) })}
                            className="studio-slider"
                          />
                        </label>

                        {/* Saturação */}
                        <label className="block space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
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
                            onChange={(e) => updateDraft({ saturation: Number(e.target.value) })}
                            className="studio-slider"
                          />
                        </label>

                        {/* Escurecimento (Dim) */}
                        <label className="block space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-ink-secondary">Escurecimento (Dim)</span>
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
                            onChange={(e) => updateDraft({ dim: Number(e.target.value) })}
                            className="studio-slider"
                          />
                        </label>

                        {/* Desfoque (Blur) */}
                        <label className="block space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-ink-secondary">Desfoque (Blur)</span>
                            <span className="font-mono tabular-nums text-ink">
                              {draft.blur.toFixed(1)} px
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={24}
                            step={0.5}
                            value={draft.blur}
                            onChange={(e) => updateDraft({ blur: Number(e.target.value) })}
                            className="studio-slider"
                          />
                        </label>

                        {/* Vinheta */}
                        <label className="block space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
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
                            onChange={(e) => updateDraft({ vignette: Number(e.target.value) })}
                            className="studio-slider"
                          />
                        </label>
                      </div>
                    </section>

                    <div className="h-px bg-white/8" />

                    {/* Cor / Filtro (Tingimento) */}
                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-ink-secondary">Cor / Filtro</span>
                        <span className="font-mono tabular-nums text-ink">
                          Intensidade {Math.round(draft.tintOpacity * 100)}%
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1.5">
                          {TINT_COLOR_SWATCHES.map((swatch) => (
                            <button
                              key={swatch}
                              type="button"
                              aria-label={`Cor de filtro ${swatch}`}
                              onClick={() =>
                                updateDraft({
                                  tintColor: swatch,
                                  tintOpacity: draft.tintOpacity === 0 ? 0.25 : draft.tintOpacity,
                                })
                              }
                              style={{ backgroundColor: swatch }}
                              className={`h-6 w-6 rounded border transition-transform hover:scale-105 ${
                                draft.tintColor.toLowerCase() === swatch
                                  ? 'border-gold ring-1 ring-gold'
                                  : 'border-white/20'
                              }`}
                            />
                          ))}
                        </div>
                        <input
                          type="color"
                          aria-label="Selecionar cor personalizada do filtro"
                          value={draft.tintColor}
                          onChange={(e) =>
                            updateDraft({
                              tintColor: e.target.value,
                              tintOpacity: draft.tintOpacity === 0 ? 0.25 : draft.tintOpacity,
                            })
                          }
                          className="h-6 w-8 cursor-pointer rounded border border-white/15 bg-chassis p-0.5"
                        />
                      </div>

                      <input
                        type="range"
                        aria-label="Intensidade da cor do filtro"
                        min={0}
                        max={0.85}
                        step={0.05}
                        value={draft.tintOpacity}
                        onChange={(e) => updateDraft({ tintOpacity: Number(e.target.value) })}
                        className="studio-slider"
                      />
                    </section>

                    <div className="h-px bg-white/8" />

                    {/* Enquadramento */}
                    <section className="space-y-1.5">
                      <span className="block text-[11px] font-semibold text-ink-secondary">
                        Enquadramento
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { id: 'cover', label: 'Preencher (Cover)' },
                            { id: 'contain', label: 'Ajustar (Contain)' },
                          ] as const
                        ).map((fit) => (
                          <button
                            key={fit.id}
                            type="button"
                            onClick={() => updateDraft({ objectFit: fit.id })}
                            className={`rounded-md border py-1.5 text-[11px] font-semibold transition-colors ${
                              draft.objectFit === fit.id
                                ? 'border-gold bg-gold/15 text-gold'
                                : 'border-white/10 bg-chassis text-ink-secondary hover:text-ink'
                            }`}
                          >
                            {fit.label}
                          </button>
                        ))}
                      </div>
                    </section>

                    {/* Controles exclusivos de Vídeo (e velocidade/freeze para Gerador) */}
                    {(isVideo || media.kind === 'generator') && (
                      <>
                        <div className="h-px bg-white/8" />

                        <section className="space-y-3">
                          <div className="text-[11px] font-semibold text-ink-secondary">
                            {isVideo ? 'Reprodução do Vídeo' : 'Movimento do Fundo Animado'}
                          </div>

                          {/* Velocidade */}
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-ink-secondary">Velocidade</span>
                              <span className="font-mono tabular-nums text-ink">
                                {draft.playbackRate.toFixed(2)}x
                              </span>
                            </div>
                            <input
                              type="range"
                              aria-label="Velocidade de reprodução"
                              min={0.25}
                              max={2}
                              step={0.05}
                              value={draft.playbackRate}
                              onChange={(e) => updateDraft({ playbackRate: Number(e.target.value) })}
                              className="studio-slider"
                            />
                            <div className="flex items-center gap-1">
                              {PLAYBACK_RATE_PRESETS.map((rate) => (
                                <button
                                  key={rate}
                                  type="button"
                                  onClick={() => updateDraft({ playbackRate: rate })}
                                  className={`flex-1 rounded border py-0.5 font-mono text-[10px] font-semibold transition-colors ${
                                    Math.abs(draft.playbackRate - rate) < 0.01
                                      ? 'border-gold bg-gold/15 text-gold'
                                      : 'border-white/10 bg-chassis text-ink-muted hover:text-ink'
                                  }`}
                                >
                                  {rate}x
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Ponto inicial (Min:Seg) — apenas Vídeo */}
                          {isVideo && (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-white/10 bg-chassis/80 px-2.5 py-2">
                              <span className="text-[11px] font-medium text-ink-secondary">
                                Ponto inicial
                              </span>
                              <div className="flex items-center gap-1.5">
                                <label className="inline-flex items-center gap-1 text-[10px] text-ink-muted">
                                  <span>Min</span>
                                  <input
                                    type="number"
                                    min={0}
                                    max={999}
                                    value={startMinInput}
                                    onChange={(e) => {
                                      setStartMinInput(e.target.value);
                                      applyStartTimeInputs(e.target.value, startSecInput, false);
                                    }}
                                    className="w-12 rounded border border-white/12 bg-well px-1.5 py-0.5 text-center font-mono text-xs tabular-nums text-ink"
                                  />
                                </label>
                                <span className="font-mono text-ink-muted">:</span>
                                <label className="inline-flex items-center gap-1 text-[10px] text-ink-muted">
                                  <span>Seg</span>
                                  <input
                                    type="number"
                                    min={0}
                                    max={59}
                                    value={startSecInput}
                                    onChange={(e) => {
                                      setStartSecInput(e.target.value);
                                      applyStartTimeInputs(startMinInput, e.target.value, false);
                                    }}
                                    className="w-12 rounded border border-white/12 bg-well px-1.5 py-0.5 text-center font-mono text-xs tabular-nums text-ink"
                                  />
                                </label>
                                <button
                                  type="button"
                                  onClick={() =>
                                    applyStartTimeInputs(startMinInput, startSecInput, true)
                                  }
                                  className="rounded border border-gold/50 bg-gold/15 px-2 py-0.5 text-[10px] font-semibold text-gold hover:bg-gold/25"
                                >
                                  Ir na prévia
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Toggles Loop + Iniciar Travado */}
                          <div className="space-y-1.5">
                            {isVideo && (
                              <button
                                type="button"
                                aria-pressed={draft.loop}
                                onClick={() => updateDraft({ loop: !draft.loop })}
                                className={`flex w-full items-center justify-between rounded-md border px-2.5 py-2 text-left transition-colors ${
                                  draft.loop
                                    ? 'border-tally-preview/45 bg-tally-preview/10 text-ink'
                                    : 'border-white/10 bg-chassis text-ink-secondary'
                                }`}
                              >
                                <span className="inline-flex items-center gap-2 text-[11px] font-medium">
                                  <Repeat className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                                  Loop contínuo
                                </span>
                                <span
                                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                    draft.loop
                                      ? 'bg-tally-preview/25 text-tally-preview'
                                      : 'bg-elevated text-ink-muted'
                                  }`}
                                >
                                  {draft.loop ? 'ON' : 'OFF'}
                                </span>
                              </button>
                            )}

                            <button
                              type="button"
                              aria-pressed={draft.freezeFrame}
                              onClick={() => updateDraft({ freezeFrame: !draft.freezeFrame })}
                              className={`flex w-full items-center justify-between rounded-md border px-2.5 py-2 text-left transition-colors ${
                                draft.freezeFrame
                                  ? 'border-gold bg-gold/15 text-ink'
                                  : 'border-white/10 bg-chassis text-ink-secondary hover:text-ink'
                              }`}
                            >
                              <span className="inline-flex items-center gap-2 text-[11px] font-medium">
                                <Lock className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                                Iniciar Travado (Imagem Estática)
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                  draft.freezeFrame
                                    ? 'bg-gold text-[#0D0F12]'
                                    : 'bg-elevated text-ink-muted'
                                }`}
                              >
                                {draft.freezeFrame ? 'ESTÁTICO' : 'MOVIMENTO'}
                              </span>
                            </button>
                          </div>
                        </section>
                      </>
                    )}
                  </>
                ) : (
                  /* Aba 2: Letra & Estilo (Holyrics) */
                  <>
                    {/* Toggle principal de sobrescrita por mídia */}
                    <button
                      type="button"
                      aria-pressed={draft.overrideTextStyle}
                      onClick={() =>
                        updateDraft({ overrideTextStyle: !draft.overrideTextStyle })
                      }
                      className={`flex w-full items-center justify-between rounded-md border px-3 py-2.5 text-left transition-colors ${
                        draft.overrideTextStyle
                          ? 'border-gold bg-gold/15 text-ink'
                          : 'border-white/12 bg-chassis text-ink-secondary hover:border-white/25 hover:text-ink'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-semibold">
                          Personalizar letra para esta mídia
                        </div>
                        <div className="text-[10px] text-ink-muted">
                          Quando ativo, aplica este estilo automaticamente ao usar este fundo
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                          draft.overrideTextStyle
                            ? 'bg-gold text-[#0D0F12]'
                            : 'bg-elevated text-ink-muted'
                        }`}
                      >
                        {draft.overrideTextStyle ? 'ATIVO' : 'GLOBAL'}
                      </span>
                    </button>

                    {/* Tipografia */}
                    <section className="space-y-3">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-ink-secondary">
                          Tipografia
                        </span>
                        <select
                          value={draft.fontFamily}
                          onChange={(e) => updateTextDraft({ fontFamily: e.target.value })}
                          className="w-full rounded-md border border-white/12 bg-well px-2.5 py-1.5 text-xs text-ink"
                        >
                          {TYPEFACE_CHOICES.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      {/* Tamanho (28-96px) */}
                      <label className="block space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-ink-secondary">Tamanho da Letra</span>
                          <span className="font-mono tabular-nums text-ink">
                            {draft.fontSize} px
                          </span>
                        </div>
                        <input
                          type="range"
                          min={28}
                          max={96}
                          step={2}
                          value={Math.max(28, Math.min(96, draft.fontSize))}
                          onChange={(e) => updateTextDraft({ fontSize: Number(e.target.value) })}
                          className="studio-slider"
                        />
                      </label>

                      {/* Peso */}
                      <div>
                        <span className="mb-1.5 block text-[11px] font-semibold text-ink-secondary">
                          Peso da Letra
                        </span>
                        <div className="grid grid-cols-4 gap-1.5">
                          {WEIGHT_CHOICES.map((w) => (
                            <button
                              key={w.value}
                              type="button"
                              onClick={() => updateTextDraft({ fontWeight: w.value })}
                              className={`rounded border py-1.5 text-[11px] font-semibold transition-colors ${
                                draft.fontWeight === w.value
                                  ? 'border-gold bg-gold/15 text-gold'
                                  : 'border-white/10 bg-chassis text-ink-secondary hover:text-ink'
                              }`}
                            >
                              {w.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </section>

                    <div className="h-px bg-white/8" />

                    {/* Cor da Letra */}
                    <section className="space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-ink-secondary">Cor da Letra</span>
                        <span className="font-mono text-ink-muted">{draft.textColor}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1.5">
                          {TEXT_COLOR_SWATCHES.map((swatch) => (
                            <button
                              key={swatch}
                              type="button"
                              aria-label={`Cor da letra ${swatch}`}
                              onClick={() => updateTextDraft({ textColor: swatch })}
                              style={{ backgroundColor: swatch }}
                              className={`h-6 w-6 rounded border transition-transform hover:scale-105 ${
                                draft.textColor.toLowerCase() === swatch
                                  ? 'border-gold ring-1 ring-gold'
                                  : 'border-white/25'
                              }`}
                            />
                          ))}
                        </div>
                        <input
                          type="color"
                          aria-label="Selecionar cor personalizada da letra"
                          value={draft.textColor}
                          onChange={(e) => updateTextDraft({ textColor: e.target.value })}
                          className="h-6 w-8 cursor-pointer rounded border border-white/15 bg-chassis p-0.5"
                        />
                      </div>
                    </section>

                    <div className="h-px bg-white/8" />

                    {/* Alinhamento Horizontal & Vertical */}
                    <section className="grid grid-cols-2 gap-3">
                      <div>
                        <span className="mb-1.5 block text-[11px] font-semibold text-ink-secondary">
                          Alinhamento Horizontal
                        </span>
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              { id: 'left', label: 'Esq', Icon: AlignLeft },
                              { id: 'center', label: 'Centro', Icon: AlignCenter },
                              { id: 'right', label: 'Dir', Icon: AlignRight },
                            ] as const
                          ).map(({ id, label, Icon }) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => updateTextDraft({ textAlign: id })}
                              className={`flex flex-col items-center gap-0.5 rounded border py-1.5 text-[10px] font-semibold transition-colors ${
                                draft.textAlign === id
                                  ? 'border-gold bg-gold/15 text-gold'
                                  : 'border-white/10 bg-chassis text-ink-secondary hover:text-ink'
                              }`}
                            >
                              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{label}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <span className="mb-1.5 block text-[11px] font-semibold text-ink-secondary">
                          Alinhamento Vertical
                        </span>
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              { id: 'top', label: 'Topo' },
                              { id: 'center', label: 'Centro' },
                              { id: 'bottom', label: 'Base' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => updateTextDraft({ verticalAlign: opt.id })}
                              className={`rounded border py-2.5 text-[10px] font-semibold transition-colors ${
                                draft.verticalAlign === opt.id
                                  ? 'border-gold bg-gold/15 text-gold'
                                  : 'border-white/10 bg-chassis text-ink-secondary hover:text-ink'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </section>

                    <div className="h-px bg-white/8" />

                    {/* Sombra e Contorno (Outline) */}
                    <section className="space-y-2">
                      <span className="block text-[11px] font-semibold text-ink-secondary">
                        Legibilidade (Sombra &amp; Contorno)
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          aria-pressed={draft.textShadow}
                          onClick={() => updateTextDraft({ textShadow: !draft.textShadow })}
                          className={`flex items-center justify-between rounded-md border px-2.5 py-2 text-[11px] font-semibold transition-colors ${
                            draft.textShadow
                              ? 'border-tally-preview/45 bg-tally-preview/12 text-ink'
                              : 'border-white/10 bg-chassis text-ink-muted'
                          }`}
                        >
                          <span>Sombra</span>
                          <span className="font-mono text-[10px]">
                            {draft.textShadow ? 'ON' : 'OFF'}
                          </span>
                        </button>

                        <button
                          type="button"
                          aria-pressed={draft.textOutline}
                          onClick={() => updateTextDraft({ textOutline: !draft.textOutline })}
                          className={`flex items-center justify-between rounded-md border px-2.5 py-2 text-[11px] font-semibold transition-colors ${
                            draft.textOutline
                              ? 'border-tally-preview/45 bg-tally-preview/12 text-ink'
                              : 'border-white/10 bg-chassis text-ink-muted'
                          }`}
                        >
                          <span>Contorno</span>
                          <span className="font-mono text-[10px]">
                            {draft.textOutline ? 'ON' : 'OFF'}
                          </span>
                        </button>
                      </div>

                      {draft.textOutline && (
                        <div className="flex items-center justify-between rounded-md border border-white/10 bg-chassis px-2.5 py-1.5">
                          <span className="text-[11px] text-ink-secondary">Cor do Contorno</span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10px] text-ink-muted">
                              {draft.textOutlineColor}
                            </span>
                            <input
                              type="color"
                              aria-label="Cor do contorno da letra"
                              value={draft.textOutlineColor}
                              onChange={(e) =>
                                updateTextDraft({ textOutlineColor: e.target.value })
                              }
                              className="h-6 w-8 cursor-pointer rounded border border-white/15 bg-well p-0.5"
                            />
                          </div>
                        </div>
                      )}
                    </section>

                    <div className="h-px bg-white/8" />

                    {/* Caixa de fundo atrás da letra */}
                    <section className="space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-ink-secondary">
                          Caixa de Fundo atrás da Letra
                        </span>
                        <span className="font-mono tabular-nums text-ink">
                          {Math.round(draft.textBgOpacity * 100)}%
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1.5">
                          {BOX_COLOR_SWATCHES.map((swatch) => (
                            <button
                              key={swatch}
                              type="button"
                              aria-label={`Cor da caixa ${swatch}`}
                              onClick={() =>
                                updateTextDraft({
                                  textBgColor: swatch,
                                  textBgOpacity:
                                    draft.textBgOpacity === 0 ? 0.55 : draft.textBgOpacity,
                                })
                              }
                              style={{ backgroundColor: swatch }}
                              className={`h-6 w-6 rounded border transition-transform hover:scale-105 ${
                                draft.textBgColor.toLowerCase() === swatch
                                  ? 'border-gold ring-1 ring-gold'
                                  : 'border-white/20'
                              }`}
                            />
                          ))}
                        </div>
                        <input
                          type="color"
                          aria-label="Cor personalizada da caixa atrás da letra"
                          value={draft.textBgColor}
                          onChange={(e) =>
                            updateTextDraft({
                              textBgColor: e.target.value,
                              textBgOpacity: draft.textBgOpacity === 0 ? 0.55 : draft.textBgOpacity,
                            })
                          }
                          className="h-6 w-8 cursor-pointer rounded border border-white/15 bg-chassis p-0.5"
                        />
                      </div>

                      <input
                        type="range"
                        aria-label="Opacidade da caixa atrás da letra"
                        min={0}
                        max={1}
                        step={0.05}
                        value={draft.textBgOpacity}
                        onChange={(e) => updateTextDraft({ textBgOpacity: Number(e.target.value) })}
                        className="studio-slider"
                      />
                    </section>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Rodapé com todas as ações */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-chassis px-5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-elevated px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-gold/45 hover:text-gold"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Resetar Ajustes</span>
              </button>

              <button
                type="button"
                onClick={() => void handleApplyGlobalTextStyle()}
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                  globalSaved
                    ? 'border-tally-preview/60 bg-tally-preview/18 text-tally-preview'
                    : 'border-white/12 bg-elevated text-ink-secondary hover:border-gold/45 hover:text-gold'
                }`}
              >
                {globalSaved ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Aplicado no Telão!</span>
                  </>
                ) : (
                  <>
                    <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Aplicar Estilo de Letra no Telão (Global)</span>
                  </>
                )}
              </button>
            </div>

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
                disabled={saving}
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1.5 rounded-md bg-gold px-4 py-1.5 text-xs font-semibold text-[#0D0F12] transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{saving ? 'Salvando...' : 'Salvar na Mídia'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
);
