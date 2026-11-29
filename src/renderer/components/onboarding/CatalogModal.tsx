import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  Download,
  FolderOpen,
  Loader2,
  Music2,
  PackageCheck,
  X,
} from 'lucide-react';
import type { CatalogDownloadProgress, OnboardingCatalogItem } from '@shared/types';

export interface CatalogModalProps {
  open: boolean;
  isFirstRun: boolean;
  initialSection?: 'bibles' | 'hymnals' | 'local';
  onClose: () => void;
  onCompleteOnboarding: () => Promise<void> | void;
  onCatalogChanged: () => Promise<void> | void;
}

// Catálogo de referência usado apenas quando rodando fora do Electron (preview browser)
const FALLBACK_CATALOG: OnboardingCatalogItem[] = [
  {
    id: 'bible:pt_acf',
    category: 'bible',
    code: 'pt_acf',
    name: 'Almeida Corrigida Fiel (ACF)',
    description: 'Tradução clássica e fiel em português — já embutida no Projection Jesus.',
    language: 'pt-BR',
    sizeLabel: '3,9 MB',
    sourceUrl: '',
    installed: true,
    itemCount: 31106,
    bundled: true,
  },
  {
    id: 'bible:pt_nvi',
    category: 'bible',
    code: 'pt_nvi',
    name: 'Nova Versão Internacional (NVI)',
    description: 'Linguagem contemporânea e fluida para cultos e estudos.',
    language: 'pt-BR',
    sizeLabel: '3,9 MB',
    sourceUrl: '',
    installed: false,
    itemCount: 0,
  },
  {
    id: 'bible:pt_ara',
    category: 'bible',
    code: 'pt_ara',
    name: 'Almeida Revista e Atualizada (ARA)',
    description: 'Tradução tradicional atualizada amplamente usada nas igrejas brasileiras.',
    language: 'pt-BR',
    sizeLabel: '3,8 MB',
    sourceUrl: '',
    installed: false,
    itemCount: 0,
  },
  {
    id: 'bible:pt_arc',
    category: 'bible',
    code: 'pt_arc',
    name: 'Almeida Revista e Corrigida (ARC)',
    description: 'Texto clássico de João Ferreira de Almeida em linguagem reverente.',
    language: 'pt-BR',
    sizeLabel: '3,8 MB',
    sourceUrl: '',
    installed: false,
    itemCount: 0,
  },
  {
    id: 'bible:pt_aa',
    category: 'bible',
    code: 'pt_aa',
    name: 'Almeida Revisada Imprensa Bíblica (AA)',
    description: 'Edição Almeida Revisada amplamente difundida em bases abertas.',
    language: 'pt-BR',
    sizeLabel: '3,8 MB',
    sourceUrl: '',
    installed: false,
    itemCount: 0,
  },
  {
    id: 'bible:pt_ntlh',
    category: 'bible',
    code: 'pt_ntlh',
    name: 'Nova Tradução na Linguagem de Hoje (NTLH)',
    description: 'Tradução de fácil leitura para jovens e evangelismo.',
    language: 'pt-BR',
    sizeLabel: '4,1 MB',
    sourceUrl: '',
    installed: false,
    itemCount: 0,
  },
  {
    id: 'bible:pt_naa',
    category: 'bible',
    code: 'pt_naa',
    name: 'Nova Almeida Atualizada (NAA)',
    description: 'Revisão moderna da tradição Almeida com vocabulário atual.',
    language: 'pt-BR',
    sizeLabel: '4,0 MB',
    sourceUrl: '',
    installed: false,
    itemCount: 0,
  },
  {
    id: 'bible:pt_nvt',
    category: 'bible',
    code: 'pt_nvt',
    name: 'Nova Versão Transformadora (NVT)',
    description: 'Clareza textual e fidelidade aos originais em português atual.',
    language: 'pt-BR',
    sizeLabel: '3,9 MB',
    sourceUrl: '',
    installed: false,
    itemCount: 0,
  },
  {
    id: 'bible:pt_tb',
    category: 'bible',
    code: 'pt_tb',
    name: 'Tradução Brasileira (TB)',
    description: 'Primeira tradução da Bíblia feita integralmente no Brasil.',
    language: 'pt-BR',
    sizeLabel: '3,8 MB',
    sourceUrl: '',
    installed: false,
    itemCount: 0,
  },
  {
    id: 'bible:pt_blivre',
    category: 'bible',
    code: 'pt_blivre',
    name: 'Bíblia Livre (Domínio Público)',
    description: 'Tradução aberta em domínio público (CC-BY), 100% livre para igrejas.',
    language: 'pt-BR',
    sizeLabel: '3,8 MB',
    sourceUrl: '',
    installed: false,
    itemCount: 0,
  },
  {
    id: 'bible:en_kjv',
    category: 'bible',
    code: 'en_kjv',
    name: 'King James Version (KJV)',
    description: 'Clássica tradução em inglês para cultos bilíngues e estudos.',
    language: 'en-US',
    sizeLabel: '4,1 MB',
    sourceUrl: '',
    installed: false,
    itemCount: 0,
  },
  {
    id: 'hymnal:harpa_crista',
    category: 'hymnal',
    code: 'harpa_crista',
    name: 'Harpa Cristã Completa (640 Hinos)',
    description: 'Todos os 640 hinos com estrofes e coros prontos para projeção offline.',
    language: 'pt-BR',
    sizeLabel: '516 KB',
    sourceUrl: '',
    installed: false,
    itemCount: 0,
  },
];

function CatalogModalContent({
  isFirstRun,
  initialSection = 'bibles',
  onClose,
  onCompleteOnboarding,
  onCatalogChanged,
}: Omit<CatalogModalProps, 'open'>) {
  const [items, setItems] = useState<OnboardingCatalogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [installing, setInstalling] = useState(false);
  const [progressMap, setProgressMap] = useState<Record<string, CatalogDownloadProgress>>({});
  const [summary, setSummary] = useState<{ succeeded: number; failed: number; details: string[] } | null>(null);
  const [localFeedback, setLocalFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [activeFilter, setActiveFilter] = useState<'all' | 'bibles' | 'hymnals' | 'local'>(
    initialSection === 'hymnals' ? 'hymnals' : initialSection === 'local' ? 'local' : 'all'
  );

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      if (window.pjApi?.catalog) {
        const list = await window.pjApi.catalog.list();
        setItems(list);
      } else {
        setItems(FALLBACK_CATALOG);
      }
    } catch (err) {
      setLocalFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível carregar o catálogo.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setSummary(null);
    setLocalFeedback(null);
    setActiveFilter(
      initialSection === 'hymnals' ? 'hymnals' : initialSection === 'local' ? 'local' : 'all'
    );
    void loadCatalog();
  }, [initialSection, loadCatalog]);

  useEffect(() => {
    if (!window.pjApi?.events?.onCatalogProgress) return;
    return window.pjApi.events.onCatalogProgress((prog) => {
      setProgressMap((prev) => ({
        ...prev,
        [prog.itemId]: prog,
      }));
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !installing) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [installing, onClose]);

  const bundledBible = useMemo(
    () => items.find((item) => item.category === 'bible' && (item.bundled || item.code === 'pt_acf')),
    [items]
  );

  const downloadableBibles = useMemo(
    () => items.filter((item) => item.category === 'bible' && !(item.bundled || item.code === 'pt_acf')),
    [items]
  );

  const hymnals = useMemo(
    () => items.filter((item) => item.category === 'hymnal' || item.category === 'songs'),
    [items]
  );

  const toggleSelection = (id: string) => {
    if (installing) return;
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const selectRecommendedPack = () => {
    if (installing) return;
    const recommended = ['bible:pt_nvi', 'bible:pt_ara', 'hymnal:harpa_crista'].filter((id) =>
      items.some((it) => it.id === id && !it.installed)
    );
    setSelectedIds(recommended);
  };

  const handleInstallSelected = async () => {
    if (selectedIds.length === 0 || installing) return;
    setInstalling(true);
    setSummary(null);
    setLocalFeedback(null);

    const queue = [...selectedIds];
    let succeeded = 0;
    let failed = 0;
    const details: string[] = [];

    for (const itemId of queue) {
      const target = items.find((i) => i.id === itemId);
      try {
        if (window.pjApi?.catalog) {
          const res = await window.pjApi.catalog.install(itemId);
          if (res.ok) {
            succeeded++;
            details.push(res.message);
          } else {
            failed++;
            details.push(`Falha ao instalar ${target?.name ?? itemId}`);
          }
        } else {
          // Simulação visual somente no modo browser (fora do Electron)
          setProgressMap((prev) => ({
            ...prev,
            [itemId]: {
              itemId,
              status: 'done',
              progress: 100,
              message: `${target?.name ?? itemId} pronta no modo de prévia.`,
            },
          }));
          succeeded++;
          details.push(`${target?.name ?? itemId} marcada como instalada (prévia).`);
        }
      } catch (err) {
        failed++;
        const msg = err instanceof Error ? err.message : String(err);
        details.push(`${target?.name ?? itemId}: ${msg}`);
      }
    }

    await loadCatalog();
    await onCatalogChanged();
    setSelectedIds([]);
    setInstalling(false);
    setSummary({ succeeded, failed, details });

    if (isFirstRun && succeeded > 0) {
      await onCompleteOnboarding();
    }
  };

  const handleImportLocalBible = async () => {
    if (!window.pjApi?.catalog || installing) return;
    setLocalFeedback(null);
    try {
      const res = await window.pjApi.catalog.importLocalBibleDialog();
      if (res.canceled) return;
      if (res.ok) {
        setLocalFeedback({
          kind: 'ok',
          text: `Bíblia ${res.versionCode?.toUpperCase()} importada (${(res.verseCount ?? 0).toLocaleString('pt-BR')} versículos).`,
        });
        await loadCatalog();
        await onCatalogChanged();
      }
    } catch (err) {
      setLocalFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Erro ao importar arquivo JSON da Bíblia.',
      });
    }
  };

  const handleImportLocalHymnal = async () => {
    if (!window.pjApi?.catalog || installing) return;
    setLocalFeedback(null);
    try {
      const res = await window.pjApi.catalog.importLocalHymnalDialog();
      if (res.canceled) return;
      if (res.ok) {
        setLocalFeedback({
          kind: 'ok',
          text: `${(res.importedCount ?? 0).toLocaleString('pt-BR')} músicas/hinos importados para sua biblioteca offline.`,
        });
        await loadCatalog();
        await onCatalogChanged();
      }
    } catch (err) {
      setLocalFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Erro ao importar JSON de hinário/músicas.',
      });
    }
  };

  const handleFinishOrSkip = async () => {
    if (installing) return;
    if (isFirstRun) {
      await onCompleteOnboarding();
    }
    onClose();
  };

  const renderProgress = (itemId: string) => {
    const prog = progressMap[itemId];
    if (!prog || prog.status === 'idle') return null;

    const isError = prog.status === 'error';
    const isDone = prog.status === 'done';

    return (
      <div className="mt-2">
        <div className="flex items-center justify-between text-xs">
          <span className={isError ? 'text-tally-live' : isDone ? 'text-tally-preview' : 'text-ink-secondary'}>
            {prog.error ? `${prog.message}: ${prog.error}` : prog.message}
          </span>
          <span className="font-mono text-[11px] tabular-nums text-ink-secondary">{prog.progress}%</span>
        </div>
        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-well">
          <div
            className={`h-full transition-all duration-200 ${
              isError ? 'bg-tally-live' : isDone ? 'bg-tally-preview' : 'bg-gold'
            }`}
            style={{ width: `${Math.max(4, Math.min(100, prog.progress))}%` }}
          />
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="catalog-modal-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-white/15 bg-surface shadow-2xl">
        {/* Top bar */}
        <div className="flex items-center justify-between border-b border-white/10 bg-chassis px-5 py-3.5">
          <div className="flex items-center gap-3">
            <span className="tally-led tally-led-gold" />
            <div>
              <h2 id="catalog-modal-title" className="text-base font-semibold text-ink">
                {isFirstRun
                  ? 'Bem-vindo ao Projection Jesus — Monte sua Biblioteca'
                  : 'Catálogo de Bíblias, Hinários & Importação Offline'}
              </h2>
              <p className="text-xs text-ink-secondary">
                A Bíblia ACF já vem instalada offline. Escolha abaixo versões extras e a Harpa Cristã para baixar agora ou quando quiser.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleFinishOrSkip}
            disabled={installing}
            className="rounded-md p-1.5 text-ink-secondary transition-colors hover:bg-elevated hover:text-ink disabled:opacity-40"
            aria-label="Fechar janela de catálogo"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Category filter bar + quick preset */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-surface px-5 py-2.5">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'Tudo' },
                { id: 'bibles', label: `Bíblias (${downloadableBibles.length + 1})` },
                { id: 'hymnals', label: `Hinários (${hymnals.length})` },
                { id: 'local', label: 'Importação Local (.json)' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeFilter === tab.id
                    ? 'bg-elevated text-gold ring-1 ring-gold/40'
                    : 'text-ink-secondary hover:bg-elevated/70 hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={selectRecommendedPack}
            disabled={installing}
            className="rounded-md border border-white/10 bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-gold/50 hover:text-gold disabled:opacity-40"
          >
            Selecionar recomendados (NVI + ARA + Harpa)
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-ink-secondary">
              <Loader2 className="h-4 w-4 animate-spin text-gold" />
              Carregando catálogo disponível...
            </div>
          ) : (
            <>
              {localFeedback && (
                <div
                  className={`flex items-center gap-2.5 rounded-md border px-3.5 py-2.5 text-xs ${
                    localFeedback.kind === 'ok'
                      ? 'border-tally-preview/40 bg-tally-preview/10 text-tally-preview'
                      : 'border-tally-live/40 bg-tally-live/10 text-tally-live'
                  }`}
                >
                  {localFeedback.kind === 'ok' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0" />
                  )}
                  <span>{localFeedback.text}</span>
                </div>
              )}

              {summary && (
                <div className="rounded-md border border-tally-preview/35 bg-tally-preview/10 px-4 py-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-tally-preview">
                    <PackageCheck className="h-4 w-4" />
                    Importação concluída: {summary.succeeded} item(ns) instalado(s)
                    {summary.failed > 0 ? ` · ${summary.failed} erro(s)` : ''}
                  </div>
                  <ul className="mt-1.5 space-y-0.5 text-xs text-ink-secondary">
                    {summary.details.map((line, idx) => (
                      <li key={idx}>• {line}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Seção 1: Bíblia Padrão Incluída */}
              {(activeFilter === 'all' || activeFilter === 'bibles') && bundledBible && (
                <section>
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-ink-secondary">
                    <BookOpen className="h-3.5 w-3.5 text-tally-preview" />
                    Bíblia Padrão Incluída (Offline)
                  </div>
                  <div className="flex items-center justify-between gap-4 rounded-md border border-tally-preview/30 bg-tally-preview/8 px-4 py-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-ink">{bundledBible.name}</span>
                        <span className="rounded bg-well px-1.5 py-0.5 font-mono text-[11px] text-ink-secondary">
                          {bundledBible.language}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-ink-secondary">{bundledBible.description}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-right">
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-tally-preview/20 px-2.5 py-1 text-xs font-semibold text-tally-preview">
                        <Check className="h-3.5 w-3.5" />
                        Instalada ({bundledBible.itemCount.toLocaleString('pt-BR')} vers.)
                      </span>
                    </div>
                  </div>
                </section>
              )}

              {/* Seção 2: Hinários */}
              {(activeFilter === 'all' || activeFilter === 'hymnals') && (
                <section>
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-ink-secondary">
                    <Music2 className="h-3.5 w-3.5 text-gold" />
                    Hinários & Pacotes de Letras
                  </div>
                  <div className="divide-y divide-white/8 overflow-hidden rounded-md border border-white/10 bg-chassis/70">
                    {hymnals.map((item) => {
                      const checked = selectedIds.includes(item.id);
                      return (
                        <label
                          key={item.id}
                          className={`block cursor-pointer px-4 py-3 transition-colors ${
                            checked ? 'bg-gold/10' : 'hover:bg-elevated/60'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={installing}
                                onChange={() => toggleSelection(item.id)}
                                className="mt-0.5 h-4 w-4 rounded accent-[#E5A93B]"
                              />
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-medium text-ink">{item.name}</span>
                                  <span className="rounded bg-well px-1.5 py-0.5 font-mono text-[11px] text-ink-secondary">
                                    {item.sizeLabel}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-xs text-ink-secondary">{item.description}</p>
                              </div>
                            </div>
                            {item.installed && (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-tally-preview/15 px-2 py-0.5 text-[11px] font-medium text-tally-preview">
                                <Check className="h-3 w-3" />
                                Instalado ({item.itemCount} hinos)
                              </span>
                            )}
                          </div>
                          {renderProgress(item.id)}
                        </label>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Seção 3: Versões da Bíblia para Baixar */}
              {(activeFilter === 'all' || activeFilter === 'bibles') && (
                <section>
                  <div className="mb-2 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-ink-secondary">
                      <BookOpen className="h-3.5 w-3.5 text-gold" />
                      Versões da Bíblia para Baixar (PT-BR e EN)
                    </div>
                    <span className="font-mono text-[11px] text-ink-muted">
                      Armazenadas localmente para uso 100% offline
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-px overflow-hidden rounded-md border border-white/10 bg-white/8 md:grid-cols-2">
                    {downloadableBibles.map((item) => {
                      const checked = selectedIds.includes(item.id);
                      return (
                        <label
                          key={item.id}
                          className={`block cursor-pointer px-3.5 py-2.5 transition-colors ${
                            checked ? 'bg-[#221F18]' : 'bg-chassis/90 hover:bg-elevated/70'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={installing}
                                onChange={() => toggleSelection(item.id)}
                                className="mt-0.5 h-4 w-4 rounded accent-[#E5A93B]"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-semibold text-ink">{item.name}</span>
                                  <span className="rounded bg-well px-1 py-0.5 font-mono text-[10px] text-ink-secondary">
                                    {item.language}
                                  </span>
                                </div>
                                <p className="mt-0.5 line-clamp-2 text-[11px] text-ink-secondary">
                                  {item.description}
                                </p>
                              </div>
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-1">
                              <span className="font-mono text-[10px] text-ink-muted">{item.sizeLabel}</span>
                              {item.installed && (
                                <span className="inline-flex items-center gap-1 rounded bg-tally-preview/15 px-1.5 py-0.5 text-[10px] font-medium text-tally-preview">
                                  <Check className="h-2.5 w-2.5" />
                                  Instalada
                                </span>
                              )}
                            </div>
                          </div>
                          {renderProgress(item.id)}
                        </label>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Seção 4: Importação Local (Offline) */}
              {(activeFilter === 'all' || activeFilter === 'local') && (
                <section>
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-ink-secondary">
                    <FolderOpen className="h-3.5 w-3.5 text-ink-secondary" />
                    Importação Local (Offline via Arquivo JSON)
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-white/10 bg-chassis/70 px-4 py-3">
                    <p className="max-w-xl text-xs text-ink-secondary">
                      Já possui um arquivo <code className="font-mono text-ink">.json</code> de Bíblia (formato livros/capítulos) ou hinário/músicas no computador? Importe direto sem precisar de internet.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleImportLocalBible}
                        disabled={installing || !window.pjApi}
                        className="inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-elevated px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-gold/50 hover:text-gold disabled:opacity-40"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        Importar Bíblia (.json)
                      </button>
                      <button
                        type="button"
                        onClick={handleImportLocalHymnal}
                        disabled={installing || !window.pjApi}
                        className="inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-elevated px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-gold/50 hover:text-gold disabled:opacity-40"
                      >
                        <Music2 className="h-3.5 w-3.5" />
                        Importar Hinário (.json)
                      </button>
                    </div>
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-chassis px-5 py-3">
          <button
            type="button"
            onClick={handleFinishOrSkip}
            disabled={installing}
            className="rounded-md px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-elevated hover:text-ink disabled:opacity-40"
          >
            {isFirstRun ? 'Começar só com a Bíblia padrão' : 'Fechar'}
          </button>

          <div className="flex items-center gap-2.5">
            {summary && !installing && (
              <button
                type="button"
                onClick={handleFinishOrSkip}
                className="rounded-md border border-tally-preview/40 bg-tally-preview/15 px-3.5 py-2 text-xs font-semibold text-tally-preview transition-colors hover:bg-tally-preview/25"
              >
                Ir para o Console
              </button>
            )}
            <button
              type="button"
              onClick={handleInstallSelected}
              disabled={selectedIds.length === 0 || installing}
              className="inline-flex items-center gap-2 rounded-md bg-gold px-4 py-2 text-xs font-semibold text-[#0D0F12] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {installing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Importando...
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  Importar Selecionados ({selectedIds.length})
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export const CatalogModal = React.memo(function CatalogModal(props: CatalogModalProps) {
  if (!props.open) return null;
  return (
    <CatalogModalContent
      isFirstRun={props.isFirstRun}
      initialSection={props.initialSection}
      onClose={props.onClose}
      onCompleteOnboarding={props.onCompleteOnboarding}
      onCatalogChanged={props.onCatalogChanged}
    />
  );
});
