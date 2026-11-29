import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronRight, FileText, Search, X } from 'lucide-react';
import type { BibleBookInfo, BibleVerse } from '@shared/types';
import {
  confirmBookSelection,
  confirmChapterStage,
  createInitialQuickSearchState,
  getChapterVerseCount,
  matchBooksForQuickSearch,
  moveHighlightedBook,
  parseVerseInput,
  stepBackStage,
  switchToReferenceSearch,
  switchToTextSearch,
  updateBookInput,
  updateChapterInput,
  updateVerseInput,
  type QuickSearchCommitPayload,
  type QuickSearchState,
} from '../tabs/bibleAutocomplete';

export interface QuickSearchSeed {
  id: number;
  mode: 'reference' | 'text';
  text: string;
}

export interface HolyricsBibleQuickSearchProps {
  open: boolean;
  seed: QuickSearchSeed | null;
  books: BibleBookInfo[];
  versionBadge: string;
  previewEnabled: boolean;
  isLarge?: boolean;
  getCachedChapterVerses: (bookIndex: number, chapter: number) => BibleVerse[] | null;
  loadChapterVerses: (bookIndex: number, chapter: number) => Promise<BibleVerse[]>;
  onCommitReference: (payload: QuickSearchCommitPayload) => void;
  onTextQueryChange: (query: string) => void;
  onTextNavigate?: (delta: -1 | 1) => void;
  onTextSearchSubmit: (query: string, sendLive: boolean) => void;
  onClose: () => void;
}

const POPULAR_BOOK_ABBREVS = ['gn', 'sl', 'is', 'mt', 'jo', 'rm', '1co', 'ap'];

export const HolyricsBibleQuickSearch = React.memo(function HolyricsBibleQuickSearch({
  open,
  seed,
  books,
  versionBadge,
  previewEnabled,
  isLarge = false,
  getCachedChapterVerses,
  loadChapterVerses,
  onCommitReference,
  onTextQueryChange,
  onTextNavigate,
  onTextSearchSubmit,
  onClose,
}: HolyricsBibleQuickSearchProps) {
  const [state, setState] = useState<QuickSearchState>(createInitialQuickSearchState);
  const [previewVerses, setPreviewVerses] = useState<BibleVerse[]>([]);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const bookInputRef = useRef<HTMLInputElement | null>(null);
  const chapterInputRef = useRef<HTMLInputElement | null>(null);
  const verseInputRef = useRef<HTMLInputElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const lastSeedIdRef = useRef<number>(-1);

  // Hidrata estado inicial de forma síncrona antes da pintura ao abrir com nova semente
  useLayoutEffect(() => {
    if (!open) return;
    if (seed && seed.id !== lastSeedIdRef.current) {
      lastSeedIdRef.current = seed.id;
      if (seed.mode === 'text') {
        const next = switchToTextSearch(createInitialQuickSearchState(), seed.text);
        setState(next);
        onTextQueryChange(seed.text);
      } else if (seed.text) {
        const next = updateBookInput(createInitialQuickSearchState(), seed.text, books);
        setState(next);
        onTextQueryChange(next.stage === 'text' ? next.textInput : '');
      } else {
        setState(createInitialQuickSearchState());
        onTextQueryChange('');
      }
    }
  }, [open, seed, books, onTextQueryChange]);

  // Foco automático instantâneo ao trocar de estágio (Livro > Capítulo > Versículo > Texto)
  useLayoutEffect(() => {
    if (!open) return;
    if (state.stage === 'book') {
      bookInputRef.current?.focus();
    } else if (state.stage === 'chapter') {
      chapterInputRef.current?.focus();
    } else if (state.stage === 'verse') {
      verseInputRef.current?.focus();
    } else if (state.stage === 'text') {
      textInputRef.current?.focus();
    }
  }, [open, state.stage, seed?.id]);

  // Captura Escape em fase de captura enquanto aberto para jamais vazar para ControlConsoleView (clearAll)
  useEffect(() => {
    if (!open) return;
    const handleCaptureKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleCaptureKey, { capture: true });
    return () => window.removeEventListener('keydown', handleCaptureKey, { capture: true });
  }, [open, onClose]);

  // Fecha ao clicar fora do popover
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      const node = containerRef.current;
      if (node && !node.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    return () => window.removeEventListener('mousedown', handlePointerDown);
  }, [open, onClose]);

  // Pré-carrega capítulo em cache assim que livro + capítulo são definidos (prévia 0ms no estágio Versículo)
  useEffect(() => {
    if (!open || !state.selectedBook || !state.selectedChapter) {
      setPreviewVerses([]);
      setLoadingPreview(false);
      return;
    }

    const cached = getCachedChapterVerses(state.selectedBook.book_index, state.selectedChapter);
    if (cached) {
      setPreviewVerses(cached);
      setLoadingPreview(false);
      return;
    }

    let active = true;
    setLoadingPreview(true);
    void loadChapterVerses(state.selectedBook.book_index, state.selectedChapter)
      .then((list) => {
        if (active) setPreviewVerses(list);
      })
      .finally(() => {
        if (active) setLoadingPreview(false);
      });

    return () => {
      active = false;
    };
  }, [open, state.selectedBook, state.selectedChapter, getCachedChapterVerses, loadChapterVerses]);

  // Sincroniza busca por texto com BibleTab somente no estágio 'text'
  useEffect(() => {
    if (!open) return;
    if (state.stage === 'text') {
      onTextQueryChange(state.textInput);
    }
  }, [open, state.stage, state.textInput, onTextQueryChange]);

  const bookMatch = useMemo(() => {
    if (state.stage !== 'book') return null;
    return matchBooksForQuickSearch(books, state.bookInput, 8);
  }, [books, state.stage, state.bookInput]);

  const popularBooks = useMemo(() => {
    const map = new Map<string, BibleBookInfo>();
    for (const b of books) map.set(b.book_abbrev.toLowerCase(), b);
    const out: BibleBookInfo[] = [];
    for (const abbr of POPULAR_BOOK_ABBREVS) {
      const found = map.get(abbr);
      if (found) out.push(found);
    }
    return out.length > 0 ? out : books.slice(0, 8);
  }, [books]);

  const maxVerses = useMemo(
    () =>
      getChapterVerseCount(
        state.selectedBook,
        state.selectedChapter,
        previewVerses.length > 0 ? previewVerses.length : null
      ),
    [state.selectedBook, state.selectedChapter, previewVerses.length]
  );

  const parsedVerse = useMemo(
    () => parseVerseInput(state.verseInput, maxVerses),
    [state.verseInput, maxVerses]
  );

  const chapterPreviewChips = useMemo(() => {
    if (state.stage !== 'chapter' || !state.selectedBook) return [];
    const total = state.selectedBook.chapters_count;
    const typed = state.chapterInput.trim();
    const out: number[] = [];
    for (let c = 1; c <= total; c++) {
      if (!typed || String(c).startsWith(typed)) {
        out.push(c);
        if (out.length >= 18) break;
      }
    }
    return out;
  }, [state.stage, state.selectedBook, state.chapterInput]);

  const versePreviewChips = useMemo(() => {
    if (state.stage !== 'verse') return [];
    const total = maxVerses ?? previewVerses.length;
    if (!total) return [];
    const typed = state.verseInput.trim();
    const numericPrefix = /^\d+$/.test(typed) ? typed : '';
    const out: number[] = [];
    for (let v = 1; v <= total; v++) {
      if (!numericPrefix || String(v).startsWith(numericPrefix)) {
        out.push(v);
        if (out.length >= 16) break;
      }
    }
    return out;
  }, [state.stage, state.verseInput, maxVerses, previewVerses.length]);

  const livePreviewTargets = useMemo(() => {
    if (previewVerses.length === 0) return [];
    const spec = parsedVerse.spec;
    if (!spec) return previewVerses.slice(0, 1);
    if (spec.verses && spec.verses.length > 0) {
      const allowed = new Set(spec.verses);
      return previewVerses.filter((v) => allowed.has(v.verse));
    }
    return previewVerses.filter((v) => v.verse >= spec.verseStart && v.verse <= spec.verseEnd);
  }, [previewVerses, parsedVerse.spec]);

  const resolveDestinationLive = useCallback(
    (e: { shiftKey?: boolean; ctrlKey?: boolean }): boolean => {
      const alternate = Boolean(e.shiftKey || e.ctrlKey);
      return previewEnabled ? alternate : !alternate;
    },
    [previewEnabled]
  );

  const commitCurrentReference = useCallback(
    (sendLive: boolean, overrideVerseNum?: number) => {
      if (!state.selectedBook) return;
      const chapter = state.selectedChapter ?? (state.chapterInput ? parseInt(state.chapterInput, 10) : 1);
      if (!Number.isFinite(chapter) || chapter < 1 || chapter > state.selectedBook.chapters_count) {
        return;
      }

      if (overrideVerseNum != null) {
        onCommitReference({
          book: state.selectedBook,
          chapter,
          verseStart: overrideVerseNum,
          verseEnd: overrideVerseNum,
          verses: null,
          isExplicitRange: false,
          sendLive,
        });
        return;
      }

      if (state.stage === 'verse') {
        const parsed = parseVerseInput(state.verseInput, maxVerses);
        if (parsed.error) {
          setState((prev) => ({
            ...prev,
            feedback: { kind: 'warn', text: parsed.error! },
          }));
          return;
        }
        const spec = parsed.spec;
        onCommitReference({
          book: state.selectedBook,
          chapter,
          verseStart: spec?.verseStart ?? 1,
          verseEnd: spec?.verseEnd ?? 1,
          verses: spec?.verses ?? null,
          isExplicitRange: spec?.isExplicitRange ?? false,
          sendLive,
        });
        return;
      }

      onCommitReference({
        book: state.selectedBook,
        chapter,
        verseStart: 1,
        verseEnd: 1,
        verses: null,
        isExplicitRange: false,
        sendLive,
      });
    },
    [state.selectedBook, state.selectedChapter, state.chapterInput, state.stage, state.verseInput, maxVerses, onCommitReference]
  );

  const handleBookKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey && (e.key === 'f' || e.key === 'F')) {
      e.preventDefault();
      setState((prev) => switchToTextSearch(prev, prev.bookInput));
      return;
    }

    const suggestions = bookMatch?.suggestions ?? [];
    if (e.key === 'ArrowDown' && suggestions.length > 0) {
      e.preventDefault();
      setState((prev) => moveHighlightedBook(prev, 1, suggestions.length));
      return;
    }
    if (e.key === 'ArrowUp' && suggestions.length > 0) {
      e.preventDefault();
      setState((prev) => moveHighlightedBook(prev, -1, suggestions.length));
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const chosen = suggestions[state.highlightedBookIdx]?.book ?? suggestions[0]?.book;
      if (chosen) {
        setState((prev) => confirmBookSelection(prev, chosen));
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = suggestions[state.highlightedBookIdx]?.book ?? suggestions[0]?.book;
      if (chosen) {
        setState((prev) => confirmBookSelection(prev, chosen));
      } else if (state.bookInput.trim()) {
        setState((prev) => switchToTextSearch(prev, prev.bookInput.trim()));
      }
    }
  };

  const handleChapterKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey && (e.key === 'f' || e.key === 'F')) {
      e.preventDefault();
      setState((prev) => switchToTextSearch(prev, ''));
      return;
    }

    if (e.key === 'Backspace' && state.chapterInput === '') {
      e.preventDefault();
      setState((prev) => stepBackStage(prev));
      return;
    }

    if (e.key === 'Tab' || e.key === ':' || e.key === '.' || e.key === ',') {
      e.preventDefault();
      if (state.chapterInput) {
        setState((prev) => confirmChapterStage(prev));
      }
      return;
    }

    if (e.key === ' ') {
      e.preventDefault();
      if (state.chapterInput) {
        setState((prev) => confirmChapterStage(prev));
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      commitCurrentReference(resolveDestinationLive(e));
    }
  };

  const handleVerseKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey && (e.key === 'f' || e.key === 'F')) {
      e.preventDefault();
      setState((prev) => switchToTextSearch(prev, ''));
      return;
    }

    if (e.key === 'Backspace' && state.verseInput === '') {
      e.preventDefault();
      setState((prev) => stepBackStage(prev));
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      commitCurrentReference(resolveDestinationLive(e));
    }
  };

  const handleTextKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && state.textInput === '') {
      e.preventDefault();
      setState(switchToReferenceSearch());
      onTextQueryChange('');
      return;
    }

    if (e.key === 'ArrowDown' && onTextNavigate) {
      e.preventDefault();
      onTextNavigate(1);
      return;
    }
    if (e.key === 'ArrowUp' && onTextNavigate) {
      e.preventDefault();
      onTextNavigate(-1);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (state.textInput.trim()) {
        onTextSearchSubmit(state.textInput.trim(), resolveDestinationLive(e));
      }
    }
  };

  if (!open) return null;

  const displayedSuggestions =
    state.stage === 'book'
      ? state.bookInput.trim()
        ? bookMatch?.suggestions ?? []
        : popularBooks.map((book, idx) => ({ book, score: idx }))
      : [];

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-label="Busca rápida guiada da Bíblia"
      className="relative z-40 w-full"
    >
      {/* Barra de 3 estágios conectados (ou Busca por Trecho) */}
      <div
        className={`flex flex-wrap items-center gap-1.5 rounded-md border border-gold/55 bg-well px-2.5 shadow-lg ${
          isLarge ? 'py-1.5' : 'py-1'
        }`}
      >
        <Search className="h-3.5 w-3.5 shrink-0 text-gold" />

        {state.stage === 'text' ? (
          <>
            <span className="inline-flex items-center gap-1 rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] font-semibold text-gold">
              <FileText className="h-3 w-3" />
              Trecho
            </span>
            <input
              ref={textInputRef}
              type="text"
              value={state.textInput}
              onChange={(e) => setState((prev) => ({ ...prev, textInput: e.target.value }))}
              onKeyDown={handleTextKeyDown}
              placeholder="Buscar palavra ou trecho na Bíblia..."
              className={`min-w-[180px] flex-1 bg-transparent text-ink placeholder:text-ink-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-gold rounded px-1 ${
                isLarge ? 'text-sm' : 'text-xs'
              }`}
              aria-label="Buscar palavra ou trecho na Bíblia"
            />
            <button
              type="button"
              onClick={() => {
                setState(switchToReferenceSearch());
                onTextQueryChange('');
              }}
              className="rounded border border-white/12 bg-elevated px-2 py-0.5 text-[11px] font-medium text-ink-secondary hover:border-gold/50 hover:text-gold"
            >
              Referência
            </button>
          </>
        ) : (
          <>
            {/* Estágio 1: Livro */}
            {state.stage === 'book' ? (
              <div className="flex min-w-[160px] flex-1 items-center gap-1.5">
                <span className="shrink-0 rounded bg-gold/18 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-gold">
                  Livro
                </span>
                <input
                  ref={bookInputRef}
                  type="text"
                  value={state.bookInput}
                  onChange={(e) => {
                    const value = e.target.value;
                    setState((prev) => updateBookInput(prev, value, books));
                  }}
                  onKeyDown={handleBookKeyDown}
                  placeholder="Digite o livro (1 corin, jo, sl, gn, ap)..."
                  className={`min-w-0 flex-1 bg-transparent font-medium text-ink placeholder:text-ink-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-gold rounded px-1 ${
                    isLarge ? 'text-sm' : 'text-xs'
                  }`}
                  aria-label="Estágio 1: Livro da Bíblia"
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setState((prev) => ({
                    ...prev,
                    stage: 'book',
                    bookInput: prev.selectedBook?.book_name ?? prev.bookInput,
                    selectedBook: null,
                    selectedChapter: null,
                    chapterInput: '',
                    verseInput: '',
                    suppressAutoAdvance: true,
                    chapterAutoFilled: false,
                    autoBookRaw: null,
                    remainingBookSuffixes: [],
                    feedback: null,
                  }))
                }
                title="Clique ou pressione Backspace para trocar o livro"
                className="inline-flex items-center gap-1.5 rounded border border-gold/45 bg-gold/15 px-2 py-0.5 text-xs font-semibold text-gold hover:bg-gold/25"
              >
                <span>{state.selectedBook?.book_name}</span>
                <span className="font-mono text-[10px] text-gold/80">
                  {state.selectedBook?.book_abbrev}
                </span>
              </button>
            )}

            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-muted" />

            {/* Estágio 2: Capítulo */}
            {state.stage === 'chapter' ? (
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 rounded bg-gold/18 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-gold">
                  Cap. 1–{state.selectedBook?.chapters_count ?? 1}
                </span>
                <input
                  ref={chapterInputRef}
                  type="text"
                  inputMode="numeric"
                  value={state.chapterInput}
                  onChange={(e) => setState((prev) => updateChapterInput(prev, e.target.value))}
                  onKeyDown={handleChapterKeyDown}
                  placeholder="Nº"
                  className={`w-16 rounded border border-gold/45 bg-surface px-2 py-0.5 font-mono font-semibold tabular-nums text-ink placeholder:text-ink-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-gold ${
                    isLarge ? 'text-sm' : 'text-xs'
                  }`}
                  aria-label="Estágio 2: Capítulo"
                />
              </div>
            ) : state.stage === 'verse' ? (
              <button
                type="button"
                onClick={() =>
                  setState((prev) => ({
                    ...prev,
                    stage: 'chapter',
                    verseInput: '',
                    suppressAutoAdvance: true,
                    feedback: null,
                  }))
                }
                title="Clique ou pressione Backspace para editar o capítulo"
                className="inline-flex items-center gap-1 rounded border border-gold/45 bg-gold/15 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-gold hover:bg-gold/25"
              >
                <span>Cap. {state.selectedChapter}</span>
              </button>
            ) : (
              <span className="rounded bg-chassis px-2 py-0.5 font-mono text-[11px] text-ink-muted">
                Cap.
              </span>
            )}

            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-muted" />

            {/* Estágio 3: Versículo */}
            {state.stage === 'verse' ? (
              <div className="flex min-w-[140px] flex-1 items-center gap-1.5">
                <span className="shrink-0 rounded bg-gold/18 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-gold">
                  Vers.{maxVerses ? ` 1–${maxVerses}` : ''}
                </span>
                <input
                  ref={verseInputRef}
                  type="text"
                  value={state.verseInput}
                  onChange={(e) =>
                    setState((prev) => updateVerseInput(prev, e.target.value, maxVerses))
                  }
                  onKeyDown={handleVerseKeyDown}
                  placeholder={maxVerses ? `1–${maxVerses} ou 16-18` : 'ex: 16 ou 16-18'}
                  className={`min-w-[110px] flex-1 rounded border border-gold/45 bg-surface px-2 py-0.5 font-mono font-semibold tabular-nums text-ink placeholder:text-ink-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-gold ${
                    isLarge ? 'text-sm' : 'text-xs'
                  }`}
                  aria-label="Estágio 3: Versículo"
                />
              </div>
            ) : (
              <span className="rounded bg-chassis px-2 py-0.5 font-mono text-[11px] text-ink-muted">
                Vers.
              </span>
            )}

            <button
              type="button"
              onClick={() => setState((prev) => switchToTextSearch(prev, prev.bookInput.trim()))}
              title="Alternar para busca por trecho de texto (Ctrl+F)"
              className="rounded border border-white/10 bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-ink-secondary hover:border-gold/45 hover:text-gold"
            >
              Texto
            </button>
          </>
        )}

        {/* Indicador do destino do Enter (Prévia vs Ao Vivo) */}
        <span className="hidden items-center gap-1.5 rounded bg-chassis px-2 py-0.5 font-mono text-[10px] text-ink-secondary sm:inline-flex">
          <span
            className={`tally-led ${previewEnabled ? 'tally-led-preview' : 'tally-led-live'}`}
          />
          <span>Enter: {previewEnabled ? 'Prévia' : 'Ao Vivo'}</span>
        </span>

        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-ink-muted hover:bg-elevated hover:text-ink"
          aria-label="Fechar busca rápida (Esc)"
          title="Fechar (Esc)"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Painel flutuante de guia visual abaixo da barra */}
      {state.stage !== 'text' && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-md border border-gold/35 bg-elevated shadow-2xl">
          {/* Alerta suave de validação quando aplicável */}
          {state.feedback && (
            <div
              className={`border-b border-white/8 px-3 py-1.5 text-xs font-medium ${
                state.feedback.kind === 'warn'
                  ? 'bg-tally-live/15 text-tally-live'
                  : 'bg-gold/12 text-gold'
              }`}
            >
              {state.feedback.text}
            </div>
          )}

          {/* Guia Estágio 1: Sugestões visuais de livros */}
          {state.stage === 'book' && (
            <div className="p-2.5">
              <div className="mb-2 flex items-center justify-between text-[11px] text-ink-muted">
                <span className="font-medium text-ink-secondary">
                  {state.bookInput.trim()
                    ? `${displayedSuggestions.length} livro(s) compatível(is)`
                    : 'Livros frequentes — basta começar a digitar'}
                </span>
                <span className="font-mono text-[10px]">
                  Auto-avança ao ficar único · Tab/Espaço confirma · ↑↓ escolhe
                </span>
              </div>

              {displayedSuggestions.length > 0 ? (
                <div
                  role="listbox"
                  aria-label="Sugestões visuais de livros"
                  className="flex flex-wrap gap-1.5"
                >
                  {displayedSuggestions.map((item, idx) => {
                    const active = state.bookInput.trim().length > 0 && idx === state.highlightedBookIdx;
                    return (
                      <button
                        key={item.book.book_index}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setState((prev) => confirmBookSelection(prev, item.book));
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors ${
                          active
                            ? 'border-gold/70 bg-gold/20 font-semibold text-gold'
                            : 'border-white/10 bg-surface text-ink hover:border-gold/45 hover:text-gold'
                        }`}
                      >
                        <span>{item.book.book_name}</span>
                        <span className="rounded bg-well px-1 py-0.5 font-mono text-[10px] text-ink-secondary">
                          {item.book.book_abbrev}
                        </span>
                        <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                          {item.book.chapters_count}c
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-ink-muted">
                  Nenhum livro com esse prefixo. Pressione Enter para buscar no texto dos versículos.
                </p>
              )}
            </div>
          )}

          {/* Guia Estágio 2: Faixa e chips de capítulos */}
          {state.stage === 'chapter' && state.selectedBook && (
            <div className="p-2.5">
              <div className="mb-2 flex items-center justify-between text-[11px] text-ink-muted">
                <span className="font-medium text-ink">
                  {state.selectedBook.book_name} — digite o capítulo (1 a{' '}
                  {state.selectedBook.chapters_count})
                </span>
                <span className="font-mono text-[10px]">
                  Avança automático · Espaço/Tab confirma · Backspace volta
                </span>
              </div>

              <div className="flex flex-wrap gap-1">
                {chapterPreviewChips.map((num) => {
                  const isTypedMatch = state.chapterInput === String(num);
                  return (
                    <button
                      key={num}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setState((prev) => ({
                          ...prev,
                          stage: 'verse',
                          chapterInput: String(num),
                          selectedChapter: num,
                          verseInput: '',
                          suppressAutoAdvance: false,
                          autoBookRaw: null,
                          remainingBookSuffixes: [],
                          feedback: null,
                        }));
                      }}
                      className={`min-w-[34px] rounded border px-2 py-1 font-mono text-xs tabular-nums transition-colors ${
                        isTypedMatch
                          ? 'border-gold bg-gold/20 font-semibold text-gold'
                          : 'border-white/10 bg-surface text-ink-secondary hover:border-gold/45 hover:text-ink'
                      }`}
                    >
                      {num}
                    </button>
                  );
                })}
                {state.selectedBook.chapters_count > chapterPreviewChips.length &&
                  !state.chapterInput && (
                    <span className="self-center px-1.5 font-mono text-[11px] text-ink-muted">
                      ... {state.selectedBook.chapters_count}
                    </span>
                  )}
              </div>
            </div>
          )}

          {/* Guia Estágio 3: Prévia ao vivo do versículo + faixa válida */}
          {state.stage === 'verse' && state.selectedBook && state.selectedChapter != null && (
            <div className="p-2.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                  <BookOpen className="h-3.5 w-3.5 text-gold" />
                  <span>
                    {state.selectedBook.book_name} {state.selectedChapter}
                    {parsedVerse.spec
                      ? `:${parsedVerse.spec.verseStart}${
                          parsedVerse.spec.verseEnd !== parsedVerse.spec.verseStart
                            ? `-${parsedVerse.spec.verseEnd}`
                            : ''
                        }`
                      : ''}
                  </span>
                  <span className="rounded bg-well px-1.5 py-0.5 font-mono text-[10px] text-gold">
                    {versionBadge}
                  </span>
                  {maxVerses != null && (
                    <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                      (1–{maxVerses} vers.)
                    </span>
                  )}
                </span>
                <span className="font-mono text-[10px] text-ink-muted">
                  Enter: {previewEnabled ? 'Prévia' : 'Ao Vivo'} · Shift+Enter:{' '}
                  {previewEnabled ? 'Ao Vivo' : 'Prévia'} · Backspace volta
                </span>
              </div>

              {/* Prévia instantânea do versículo digitado */}
              <div className="rounded-md border border-white/10 bg-chassis/85 px-3 py-2">
                {loadingPreview && livePreviewTargets.length === 0 ? (
                  <p className="text-xs text-ink-muted">Carregando prévia do versículo...</p>
                ) : livePreviewTargets.length > 0 ? (
                  <div className="space-y-1">
                    {livePreviewTargets.slice(0, 2).map((v) => (
                      <p key={v.verse} className="text-xs leading-relaxed text-ink">
                        <span className="mr-1.5 font-mono font-semibold tabular-nums text-gold">
                          {v.verse}
                        </span>
                        <span>{v.text}</span>
                      </p>
                    ))}
                    {livePreviewTargets.length > 2 && (
                      <p className="font-mono text-[10px] text-gold">
                        +{livePreviewTargets.length - 2} versículo(s) na faixa selecionada
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-ink-muted">
                    Digite o número do versículo (ou pressione Enter para abrir no versículo 1).
                  </p>
                )}
              </div>

              {/* Chips visuais rápidos de versículos */}
              {versePreviewChips.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1">
                  {versePreviewChips.map((vNum) => {
                    const active = parsedVerse.spec?.verseStart === vNum;
                    return (
                      <button
                        key={vNum}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          commitCurrentReference(resolveDestinationLive(e), vNum);
                        }}
                        className={`min-w-[30px] rounded border px-1.5 py-0.5 font-mono text-[11px] tabular-nums transition-colors ${
                          active
                            ? 'border-gold bg-gold/20 font-semibold text-gold'
                            : 'border-white/10 bg-surface text-ink-secondary hover:border-gold/45 hover:text-ink'
                        }`}
                      >
                        {vNum}
                      </button>
                    );
                  })}
                  {maxVerses != null && maxVerses > versePreviewChips.length && !state.verseInput && (
                    <span className="px-1 font-mono text-[10px] text-ink-muted">... {maxVerses}</span>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
