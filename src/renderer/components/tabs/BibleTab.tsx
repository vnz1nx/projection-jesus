import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  ExternalLink,
  Eye,
  Keyboard,
  ListPlus,
  Minimize2,
  Radio,
  Search,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type {
  BibleBookInfo,
  BibleSearchResult,
  BibleVerse,
  BibleVersion,
  BibleViewStyle,
  BibleWorkspaceMode,
  ProjectionContent,
  ProjectionSlide,
  ScheduleItemInput,
  UiDensity,
} from '@shared/types';
import {
  CANONICAL_FALLBACK_BOOKS,
  type QuickSearchCommitPayload,
} from './bibleAutocomplete';
import {
  HolyricsBibleQuickSearch,
  type QuickSearchSeed,
} from '../bible/HolyricsBibleQuickSearch';
import {
  ContextMenu,
  type ContextMenuItem,
  type ContextMenuPosition,
} from '../ui/ContextMenu';

export interface BibleTabProps {
  catalogRevision: number;
  defaultVersionCode: string;
  viewStyle?: BibleViewStyle;
  workspaceMode?: BibleWorkspaceMode;
  quickTypeEnabled?: boolean;
  previewEnabled?: boolean;
  isDedicatedView?: boolean;
  density?: UiDensity;
  blockGlobalType?: boolean;
  onChangeViewStyle?: (style: BibleViewStyle) => void;
  onChangeWorkspaceMode?: (mode: BibleWorkspaceMode) => void;
  onToggleQuickType?: () => void;
  onPreviewContent: (content: ProjectionContent) => void;
  onGoLiveContent: (content: ProjectionContent, slideIndex?: number) => void;
  onAddToSchedule: (item: ScheduleItemInput) => void;
  onOpenCatalog: (section: 'bibles' | 'hymnals' | 'local') => void;
}

// Dados mínimos de demonstração apenas quando aberto no navegador fora do Electron
const BROWSER_FALLBACK_VERSIONS: BibleVersion[] = [
  {
    code: 'pt_acf',
    name: 'Almeida Corrigida Fiel (ACF)',
    language: 'pt-BR',
    installed: true,
    source_url: null,
    verse_count: 31106,
  },
];

const BROWSER_FALLBACK_VERSES: BibleVerse[] = [
  {
    version_code: 'pt_acf',
    book_abbrev: 'jo',
    book_name: 'João',
    book_index: 42,
    chapter: 3,
    verse: 16,
    text: 'Porque Deus amou o mundo de tal maneira que deu o seu Filho unigênito, para que todo aquele que nele crê não pereça, mas tenha a vida eterna.',
  },
  {
    version_code: 'pt_acf',
    book_abbrev: 'jo',
    book_name: 'João',
    book_index: 42,
    chapter: 3,
    verse: 17,
    text: 'Porque Deus enviou o seu Filho ao mundo, não para que condenasse o mundo, mas para que o mundo fosse salvo por ele.',
  },
  {
    version_code: 'pt_acf',
    book_abbrev: 'jo',
    book_name: 'João',
    book_index: 42,
    chapter: 3,
    verse: 18,
    text: 'Quem crê nele não é condenado; mas quem não crê já está condenado, porquanto não crê no nome do unigênito Filho de Deus.',
  },
  {
    version_code: 'pt_acf',
    book_abbrev: 'sl',
    book_name: 'Salmos',
    book_index: 18,
    chapter: 23,
    verse: 1,
    text: 'O Senhor é o meu pastor, nada me faltará.',
  },
  {
    version_code: 'pt_acf',
    book_abbrev: 'sl',
    book_name: 'Salmos',
    book_index: 18,
    chapter: 23,
    verse: 2,
    text: 'Deitar-me faz em verdes pastos, guia-me mansamente a águas tranquilas.',
  },
];

const QUICK_BOOK_SHORTCUTS = [
  { label: 'Gênesis 1', bookIndex: 0, chapter: 1, verse: 1 },
  { label: 'Salmos 23', bookIndex: 18, chapter: 23, verse: 1 },
  { label: 'Isaías 53', bookIndex: 22, chapter: 53, verse: 1 },
  { label: 'João 3:16', bookIndex: 42, chapter: 3, verse: 16 },
  { label: 'Romanos 8', bookIndex: 44, chapter: 8, verse: 1 },
  { label: '1Co 13', bookIndex: 45, chapter: 13, verse: 1 },
];

// Caches em nível de módulo para evitar reloads IPC redundantes ao alternar abas
const MAX_CHAPTER_CACHE = 64;
let cachedVersionsEntry: { revision: number; versions: BibleVersion[] } | null = null;
const booksCacheByKey = new Map<string, BibleBookInfo[]>();
const chapterCacheByKey = new Map<string, BibleVerse[]>();
let lastBibleNavigation: {
  version: string;
  bookIndex: number;
  chapter: number;
  activeVerse: number | null;
} | null = null;

function putChapterCache(key: string, verses: BibleVerse[]): void {
  if (chapterCacheByKey.has(key)) {
    chapterCacheByKey.delete(key);
  }
  chapterCacheByKey.set(key, verses);
  if (chapterCacheByKey.size > MAX_CHAPTER_CACHE) {
    const oldestKey = chapterCacheByKey.keys().next().value;
    if (oldestKey !== undefined) {
      chapterCacheByKey.delete(oldestKey);
    }
  }
}

function getChapterCache(key: string): BibleVerse[] | null {
  const hit = chapterCacheByKey.get(key);
  if (!hit) return null;
  // Mantém LRU atualizado
  chapterCacheByKey.delete(key);
  chapterCacheByKey.set(key, hit);
  return hit;
}

function formatVersionBadge(code: string): string {
  const parts = code.split('_');
  return (parts[parts.length - 1] || code).toUpperCase();
}

function buildBibleProjectionContent(
  verses: BibleVerse[],
  activeSlideIndex: number,
  versionBadge: string,
  customTitle?: string
): ProjectionContent {
  const first = verses[0];
  const last = verses[verses.length - 1];
  const title =
    customTitle ||
    (first
      ? verses.length > 1 && first.book_index === last.book_index && first.chapter === last.chapter
        ? `${first.book_name} ${first.chapter}:${first.verse}-${last.verse}`
        : `${first.book_name} ${first.chapter}`
      : 'Bíblia');

  const slides: ProjectionSlide[] = verses.map((v, idx) => ({
    index: idx,
    label: `${v.book_abbrev.toUpperCase()} ${v.chapter}:${v.verse}`,
    text: v.text,
    reference: `${v.book_name} ${v.chapter}:${v.verse} (${versionBadge})`,
  }));

  return {
    kind: 'bible',
    itemId: first ? `bible-${first.version_code}-${first.book_index}-${first.chapter}` : null,
    title,
    subtitle: versionBadge,
    slides,
    activeSlideIndex: Math.max(0, Math.min(activeSlideIndex, Math.max(0, slides.length - 1))),
  };
}

interface VerseRowProps {
  verse: BibleVerse;
  index: number;
  checked: boolean;
  highlighted: boolean;
  compact: boolean;
  isDedicatedView: boolean;
  onToggleSelect: (verseNum: number, e: React.MouseEvent) => void;
  onClickVerse: (index: number, verseNum: number, e: React.MouseEvent) => void;
  onDoubleClickVerse: (index: number, verseNum: number) => void;
  onContextMenuVerse: (index: number, verse: BibleVerse, e: React.MouseEvent) => void;
  onGoLiveClick: (index: number, verseNum: number, e: React.MouseEvent) => void;
  onRegisterRow: (verseNum: number, el: HTMLDivElement | null) => void;
}

const VerseRow = React.memo(function VerseRow({
  verse,
  index,
  checked,
  highlighted,
  compact,
  isDedicatedView,
  onToggleSelect,
  onClickVerse,
  onDoubleClickVerse,
  onContextMenuVerse,
  onGoLiveClick,
  onRegisterRow,
}: VerseRowProps) {
  const setNodeRef = useCallback(
    (el: HTMLDivElement | null) => {
      onRegisterRow(verse.verse, el);
    },
    [verse.verse, onRegisterRow]
  );

  return (
    <div
      ref={setNodeRef}
      data-verse={verse.verse}
      onClick={(e) => onClickVerse(index, verse.verse, e)}
      onDoubleClick={() => onDoubleClickVerse(index, verse.verse)}
      onContextMenu={(e) => onContextMenuVerse(index, verse, e)}
      className={`group flex cursor-pointer select-none items-start transition-colors ${
        compact ? 'gap-2.5 px-3 py-1.5' : 'gap-3 px-4 py-2'
      } ${
        highlighted
          ? 'border-l-2 border-gold bg-gold/14'
          : checked
            ? 'bg-gold/10'
            : 'hover:bg-elevated/75'
      }`}
    >
      <button
        type="button"
        onClick={(e) => onToggleSelect(verse.verse, e)}
        onDoubleClick={(e) => e.stopPropagation()}
        className={`${compact ? 'mt-0.5' : 'mt-1'} shrink-0 text-ink-muted hover:text-gold`}
        aria-label={`Selecionar versículo ${verse.verse}`}
      >
        {checked ? (
          <CheckSquare className="h-3.5 w-3.5 text-gold" />
        ) : (
          <Square className="h-3.5 w-3.5" />
        )}
      </button>

      <span
        className={`mt-0.5 shrink-0 font-mono font-semibold tabular-nums text-gold ${
          compact ? 'w-6 text-[11px]' : 'w-7 text-xs'
        }`}
      >
        {verse.verse}
      </span>

      <p
        className={`min-w-0 flex-1 select-text leading-relaxed text-ink ${
          isDedicatedView ? 'text-sm' : compact ? 'text-xs' : 'text-[13px]'
        }`}
      >
        {verse.text}
      </p>

      <button
        type="button"
        onClick={(e) => onGoLiveClick(index, verse.verse, e)}
        onDoubleClick={(e) => e.stopPropagation()}
        title="Apresentar Ao Vivo"
        className={`shrink-0 rounded bg-tally-live/90 py-0.5 text-[11px] font-semibold text-white opacity-0 transition-opacity hover:bg-tally-live group-hover:opacity-100 focus-visible:opacity-100 ${
          compact ? 'px-2' : 'px-2.5'
        }`}
      >
        Projetar
      </button>
    </div>
  );
});

export const BibleTab = React.memo(function BibleTab({
  catalogRevision,
  defaultVersionCode,
  viewStyle = 'classic',
  workspaceMode = 'tab',
  quickTypeEnabled = true,
  previewEnabled = true,
  isDedicatedView = false,
  density = 'balanced',
  blockGlobalType = false,
  onChangeViewStyle,
  onChangeWorkspaceMode,
  onToggleQuickType,
  onPreviewContent,
  onGoLiveContent,
  onAddToSchedule,
  onOpenCatalog,
}: BibleTabProps) {
  const initialVersion = lastBibleNavigation?.version || defaultVersionCode || 'pt_acf';
  const initialBookIndex = lastBibleNavigation?.bookIndex ?? 42;
  const initialChapter = lastBibleNavigation?.chapter ?? 3;
  const initialBooksKey = `${catalogRevision}:${initialVersion}`;
  const initialChapterKey = `${catalogRevision}:${initialVersion}:${initialBookIndex}:${initialChapter}`;

  const [versions, setVersions] = useState<BibleVersion[]>(() =>
    cachedVersionsEntry?.revision === catalogRevision ? cachedVersionsEntry.versions : []
  );
  const [selectedVersion, setSelectedVersion] = useState<string>(initialVersion);
  const [books, setBooks] = useState<BibleBookInfo[]>(
    () => booksCacheByKey.get(initialBooksKey) ?? []
  );
  const [testamentFilter, setTestamentFilter] = useState<'all' | 'ot' | 'nt'>('all');
  const [selectedBookIndex, setSelectedBookIndex] = useState<number>(initialBookIndex);
  const [selectedChapter, setSelectedChapter] = useState<number>(initialChapter);
  const [chapterVerses, setChapterVerses] = useState<BibleVerse[]>(
    () => getChapterCache(initialChapterKey) ?? []
  );
  const [selectedVerseNums, setSelectedVerseNums] = useState<number[]>([]);
  const [activeVerseNum, setActiveVerseNum] = useState<number | null>(
    lastBibleNavigation?.activeVerse ?? null
  );
  const [loadingChapter, setLoadingChapter] = useState<boolean>(false);
  const [contextMenu, setContextMenu] = useState<{
    position: ContextMenuPosition;
    kind: 'chapter' | 'search';
    verse: BibleVerse;
    index: number;
  } | null>(null);

  // Busca guiada 3 estágios estilo Holyrics + busca por trecho
  const [quickSearchOpen, setQuickSearchOpen] = useState<boolean>(false);
  const [quickSearchSeed, setQuickSearchSeed] = useState<QuickSearchSeed | null>(null);
  const [textSearchQuery, setTextSearchQuery] = useState<string>('');
  const [searchResult, setSearchResult] = useState<BibleSearchResult | null>(null);
  const [highlightedSearchIdx, setHighlightedSearchIdx] = useState<number>(0);
  const [searching, setSearching] = useState<boolean>(false);

  const seedSeqRef = useRef<number>(0);
  const selectedVersionRef = useRef<string>(selectedVersion);
  selectedVersionRef.current = selectedVersion;
  const selectedBookIndexRef = useRef<number>(selectedBookIndex);
  selectedBookIndexRef.current = selectedBookIndex;
  const activeVerseNumRef = useRef<number | null>(activeVerseNum);
  activeVerseNumRef.current = activeVerseNum;
  const selectionAnchorVerseRef = useRef<number | null>(null);
  const pendingScrollVerseRef = useRef<number | null>(null);
  const verseRowNodesRef = useRef<Map<number, HTMLDivElement>>(new Map());

  const registerVerseRow = useCallback((verseNum: number, el: HTMLDivElement | null) => {
    if (el) verseRowNodesRef.current.set(verseNum, el);
    else verseRowNodesRef.current.delete(verseNum);
  }, []);

  const versionBadge = useMemo(() => formatVersionBadge(selectedVersion), [selectedVersion]);

  // Persiste posição atual em memória ao navegar entre abas
  useEffect(() => {
    lastBibleNavigation = {
      version: selectedVersion,
      bookIndex: selectedBookIndex,
      chapter: selectedChapter,
      activeVerse: activeVerseNum,
    };
  }, [selectedVersion, selectedBookIndex, selectedChapter, activeVerseNum]);

  const openQuickSearch = useCallback((mode: 'reference' | 'text', text = '') => {
    seedSeqRef.current += 1;
    setQuickSearchSeed({ id: seedSeqRef.current, mode, text });
    setQuickSearchOpen(true);
  }, []);

  const closeQuickSearch = useCallback(() => {
    setQuickSearchOpen(false);
  }, []);

  // Atalho global Ctrl+B (disparado por ControlConsoleView via pj:focus-bible-search)
  useEffect(() => {
    const onFocusBible = () => {
      openQuickSearch('reference', '');
    };
    window.addEventListener('pj:focus-bible-search', onFocusBible);
    return () => window.removeEventListener('pj:focus-bible-search', onFocusBible);
  }, [openQuickSearch]);

  // Digitação instantânea estilo Holyrics: abre a busca 3 estágios no 1º caractere sem exigir clique
  useEffect(() => {
    if (blockGlobalType) return;

    const onGlobalKeyDown = (e: KeyboardEvent) => {
      // Ctrl+F dentro da Bíblia abre busca direta por trecho
      if (e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        openQuickSearch('text', textSearchQuery);
        return;
      }

      if (!quickTypeEnabled || quickSearchOpen) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }

      // Atalho '/' abre busca rápida
      if (e.key === '/') {
        e.preventDefault();
        openQuickSearch('reference', '');
        return;
      }

      // Aceita letras e números imprimíveis (1 char)
      if (e.key.length === 1 && /[0-9a-zA-ZáàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ]/.test(e.key)) {
        // Quando integrado no Console, preserva B/C/L soltos para corte ao vivo
        if (!isDedicatedView && ['b', 'B', 'c', 'C', 'l', 'L'].includes(e.key)) {
          return;
        }
        e.preventDefault();
        openQuickSearch('reference', e.key);
      }
    };

    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [quickTypeEnabled, blockGlobalType, isDedicatedView, quickSearchOpen, openQuickSearch, textSearchQuery]);

  // Carrega versões instaladas somente quando o catálogo mudar (com cache de módulo)
  useEffect(() => {
    if (cachedVersionsEntry && cachedVersionsEntry.revision === catalogRevision) {
      setVersions(cachedVersionsEntry.versions);
      if (
        cachedVersionsEntry.versions.length > 0 &&
        !cachedVersionsEntry.versions.some((v) => v.code === selectedVersionRef.current)
      ) {
        setSelectedVersion(cachedVersionsEntry.versions[0].code);
      }
      return;
    }

    let active = true;
    const loadVersions = async () => {
      if (window.pjApi?.bible) {
        const list = await window.pjApi.bible.listVersions();
        if (!active) return;
        const installed = list.filter((v) => v.installed && v.verse_count > 0);
        const usable = installed.length > 0 ? installed : list;
        cachedVersionsEntry = { revision: catalogRevision, versions: usable };
        setVersions(usable);
        if (usable.length > 0 && !usable.some((v) => v.code === selectedVersionRef.current)) {
          setSelectedVersion(usable[0].code);
        }
      } else {
        cachedVersionsEntry = { revision: catalogRevision, versions: BROWSER_FALLBACK_VERSIONS };
        setVersions(BROWSER_FALLBACK_VERSIONS);
      }
    };
    void loadVersions();
    return () => {
      active = false;
    };
  }, [catalogRevision]);

  // Carrega livros da versão escolhida (com cache em memória por catalogRevision + versão)
  useEffect(() => {
    const cacheKey = `${catalogRevision}:${selectedVersion}`;
    const cached = booksCacheByKey.get(cacheKey);
    if (cached) {
      setBooks(cached);
      return;
    }

    let active = true;
    const loadBooks = async () => {
      if (window.pjApi?.bible) {
        const list = await window.pjApi.bible.listBooks(selectedVersion);
        if (!active) return;
        booksCacheByKey.set(cacheKey, list);
        setBooks(list);
        if (list.length > 0 && !list.some((b) => b.book_index === selectedBookIndexRef.current)) {
          const john = list.find((b) => b.book_index === 42) ?? list[0];
          setSelectedBookIndex(john.book_index);
          setSelectedChapter(john.book_index === 42 ? 3 : 1);
        }
      } else {
        booksCacheByKey.set(cacheKey, CANONICAL_FALLBACK_BOOKS);
        setBooks(CANONICAL_FALLBACK_BOOKS);
      }
    };
    void loadBooks();
    return () => {
      active = false;
    };
  }, [catalogRevision, selectedVersion]);

  const getCachedChapterVerses = useCallback(
    (bookIndex: number, chapter: number): BibleVerse[] | null => {
      const key = `${catalogRevision}:${selectedVersion}:${bookIndex}:${chapter}`;
      return getChapterCache(key);
    },
    [catalogRevision, selectedVersion]
  );

  const loadChapterVerses = useCallback(
    async (bookIndex: number, chapter: number): Promise<BibleVerse[]> => {
      const key = `${catalogRevision}:${selectedVersion}:${bookIndex}:${chapter}`;
      const cached = getChapterCache(key);
      if (cached) return cached;

      if (window.pjApi?.bible) {
        const verses = await window.pjApi.bible.getChapter(selectedVersion, bookIndex, chapter);
        putChapterCache(key, verses);
        return verses;
      }

      const filtered = BROWSER_FALLBACK_VERSES.filter(
        (v) => v.book_index === bookIndex && v.chapter === chapter
      );
      const fallback = filtered.length > 0 ? filtered : BROWSER_FALLBACK_VERSES.slice(0, 3);
      putChapterCache(key, fallback);
      return fallback;
    },
    [catalogRevision, selectedVersion]
  );

  // Carrega capítulo selecionado usando cache LRU para resposta instantânea
  useEffect(() => {
    const cached = getCachedChapterVerses(selectedBookIndex, selectedChapter);
    if (cached) {
      setChapterVerses(cached);
      setLoadingChapter(false);
      return;
    }

    let active = true;
    setLoadingChapter(true);
    void loadChapterVerses(selectedBookIndex, selectedChapter)
      .then((verses) => {
        if (active) setChapterVerses(verses);
      })
      .finally(() => {
        if (active) setLoadingChapter(false);
      });

    return () => {
      active = false;
    };
  }, [selectedBookIndex, selectedChapter, getCachedChapterVerses, loadChapterVerses]);

  // Rola até o versículo alvo assim que os versículos do capítulo estiverem montados no DOM
  useEffect(() => {
    const targetVerse = pendingScrollVerseRef.current;
    if (targetVerse == null || chapterVerses.length === 0) return;

    const el = verseRowNodesRef.current.get(targetVerse);
    if (el) {
      pendingScrollVerseRef.current = null;
      el.scrollIntoView({ block: 'center', behavior: 'auto' });
    }
  }, [chapterVerses, activeVerseNum, viewStyle, textSearchQuery]);

  // Busca por trecho (texto livre) com debounce 160ms
  const runTextSearch = useCallback(
    async (rawQuery: string): Promise<BibleSearchResult | null> => {
      const trimmed = rawQuery.trim();
      if (!trimmed) {
        setSearchResult(null);
        setHighlightedSearchIdx(0);
        return null;
      }
      setSearching(true);
      try {
        if (window.pjApi?.bible) {
          const res = await window.pjApi.bible.search(selectedVersion, trimmed, 80);
          setSearchResult(res);
          setHighlightedSearchIdx(0);
          return res;
        }
        const lower = trimmed.toLowerCase();
        const matches = BROWSER_FALLBACK_VERSES.filter(
          (v) => v.text.toLowerCase().includes(lower) || v.book_name.toLowerCase().includes(lower)
        );
        const mockRes: BibleSearchResult = {
          mode: 'text',
          query: trimmed,
          versionCode: selectedVersion,
          parsedReference: null,
          verses: matches,
        };
        setSearchResult(mockRes);
        setHighlightedSearchIdx(0);
        return mockRes;
      } finally {
        setSearching(false);
      }
    },
    [selectedVersion]
  );

  useEffect(() => {
    const trimmed = textSearchQuery.trim();
    if (!trimmed) {
      setSearchResult(null);
      setHighlightedSearchIdx(0);
      return;
    }
    const timer = window.setTimeout(() => {
      void runTextSearch(trimmed);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [textSearchQuery, runTextSearch]);

  const filteredBooks = useMemo(() => {
    if (testamentFilter === 'ot') return books.filter((b) => b.book_index < 39);
    if (testamentFilter === 'nt') return books.filter((b) => b.book_index >= 39);
    return books;
  }, [books, testamentFilter]);

  const activeBook = useMemo(
    () => books.find((b) => b.book_index === selectedBookIndex) ?? null,
    [books, selectedBookIndex]
  );

  const chapterNumbers = useMemo(() => {
    const total = activeBook?.chapters_count ?? 1;
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }, [activeBook]);

  const selectedVerseSet = useMemo(() => new Set(selectedVerseNums), [selectedVerseNums]);

  const toggleVerseSelection = useCallback(
    (verseNum: number, e?: React.MouseEvent) => {
      e?.stopPropagation();
      if (e?.shiftKey) {
        const anchor = selectionAnchorVerseRef.current ?? activeVerseNumRef.current ?? verseNum;
        const lo = Math.min(anchor, verseNum);
        const hi = Math.max(anchor, verseNum);
        const range = chapterVerses
          .filter((v) => v.verse >= lo && v.verse <= hi)
          .map((v) => v.verse);
        setSelectedVerseNums(range);
        setActiveVerseNum(verseNum);
        return;
      }
      selectionAnchorVerseRef.current = verseNum;
      setActiveVerseNum(verseNum);
      setSelectedVerseNums((prev) => {
        if (prev.includes(verseNum)) {
          return prev.filter((n) => n !== verseNum);
        }
        return [...prev, verseNum].sort((a, b) => a - b);
      });
    },
    [chapterVerses]
  );

  const getSelectedChapterVerses = useCallback((): BibleVerse[] => {
    if (selectedVerseNums.length === 0) return chapterVerses;
    return chapterVerses.filter((v) => selectedVerseSet.has(v.verse));
  }, [selectedVerseNums.length, chapterVerses, selectedVerseSet]);

  const sendVersesToProjection = useCallback(
    (verses: BibleVerse[], slideIndex: number, goLive: boolean) => {
      if (verses.length === 0) return;
      const content = buildBibleProjectionContent(verses, slideIndex, versionBadge);
      if (goLive) {
        onGoLiveContent(content, slideIndex);
      } else {
        onPreviewContent(content);
      }
    },
    [versionBadge, onGoLiveContent, onPreviewContent]
  );

  // 1 clique apenas seleciona/destaca (com suporte a Shift/Ctrl multi-seleção), sem sobrescrever o Ao Vivo
  const handleClickChapterVerse = useCallback(
    (_idx: number, verseNum: number, e: React.MouseEvent) => {
      if (e.shiftKey) {
        e.preventDefault();
        const anchor = selectionAnchorVerseRef.current ?? activeVerseNumRef.current ?? verseNum;
        const lo = Math.min(anchor, verseNum);
        const hi = Math.max(anchor, verseNum);
        const range = chapterVerses
          .filter((v) => v.verse >= lo && v.verse <= hi)
          .map((v) => v.verse);
        setSelectedVerseNums(range);
        setActiveVerseNum(verseNum);
        return;
      }

      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const prevActive = activeVerseNumRef.current;
        setSelectedVerseNums((prev) => {
          if (prev.length === 0 && prevActive != null && prevActive !== verseNum) {
            return [prevActive, verseNum].sort((a, b) => a - b);
          }
          if (prev.includes(verseNum)) {
            return prev.filter((n) => n !== verseNum);
          }
          return [...prev, verseNum].sort((a, b) => a - b);
        });
        setActiveVerseNum(verseNum);
        selectionAnchorVerseRef.current = verseNum;
        return;
      }

      setActiveVerseNum(verseNum);
      selectionAnchorVerseRef.current = verseNum;
      setSelectedVerseNums((prev) => (prev.length > 0 ? [] : prev));
    },
    [chapterVerses]
  );

  // Duplo clique envia para Prévia (quando habilitada) ou direto Ao Vivo (quando Prévia está desligada)
  const handleDoubleClickChapterVerse = useCallback(
    (idx: number, verseNum: number) => {
      setActiveVerseNum(verseNum);
      selectionAnchorVerseRef.current = verseNum;
      sendVersesToProjection(chapterVerses, idx, !previewEnabled);
    },
    [chapterVerses, previewEnabled, sendVersesToProjection]
  );

  const handleContextMenuChapterVerse = useCallback(
    (idx: number, verse: BibleVerse, e: React.MouseEvent) => {
      e.preventDefault();
      setActiveVerseNum(verse.verse);
      setContextMenu({
        position: { x: e.clientX, y: e.clientY },
        kind: 'chapter',
        verse,
        index: idx,
      });
    },
    []
  );

  const handleGoLiveChapterVerse = useCallback(
    (idx: number, verseNum: number, e: React.MouseEvent) => {
      e.stopPropagation();
      setActiveVerseNum(verseNum);
      selectionAnchorVerseRef.current = verseNum;
      sendVersesToProjection(chapterVerses, idx, true);
    },
    [chapterVerses, sendVersesToProjection]
  );

  const handleGoLiveCurrentChapter = useCallback(() => {
    if (chapterVerses.length === 0) return;
    const currentVerse = activeVerseNumRef.current;
    const targetIdx =
      currentVerse != null
        ? Math.max(
            0,
            chapterVerses.findIndex((v) => v.verse === currentVerse)
          )
        : 0;
    sendVersesToProjection(chapterVerses, targetIdx, true);
  }, [chapterVerses, sendVersesToProjection]);

  const handleProjectSelectedRange = useCallback(
    (goLive: boolean) => {
      const targetVerses = getSelectedChapterVerses();
      if (targetVerses.length === 0) return;
      sendVersesToProjection(targetVerses, 0, goLive);
    },
    [getSelectedChapterVerses, sendVersesToProjection]
  );

  const handleAddVersesToSchedule = useCallback(
    (verses: BibleVerse[]) => {
      if (verses.length === 0) return;
      const content = buildBibleProjectionContent(verses, 0, versionBadge);
      onAddToSchedule({
        kind: 'bible',
        ref_id: content.itemId,
        title: content.title,
        subtitle: `${versionBadge} · ${verses.length} vers.`,
        payload_json: JSON.stringify(content),
      });
    },
    [versionBadge, onAddToSchedule]
  );

  // Commit da busca guiada 3 estágios: salta para o capítulo mantendo TODOS os versículos visíveis e rolados ao alvo
  const handleQuickCommit = useCallback(
    async (payload: QuickSearchCommitPayload) => {
      setQuickSearchOpen(false);
      setTextSearchQuery('');
      setSearchResult(null);

      const fullVerses = await loadChapterVerses(payload.book.book_index, payload.chapter);

      setSelectedBookIndex(payload.book.book_index);
      setSelectedChapter(payload.chapter);
      setChapterVerses(fullVerses);
      setActiveVerseNum(payload.verseStart);
      pendingScrollVerseRef.current = payload.verseStart;

      if (payload.isExplicitRange) {
        const selectedNums =
          payload.verses ??
          Array.from(
            { length: Math.max(1, payload.verseEnd - payload.verseStart + 1) },
            (_, idx) => payload.verseStart + idx
          );
        setSelectedVerseNums(selectedNums);
        const allowed = new Set(selectedNums);
        const rangeVerses = fullVerses.filter((v) => allowed.has(v.verse));
        if (rangeVerses.length > 0) {
          sendVersesToProjection(rangeVerses, 0, payload.sendLive);
        }
      } else {
        setSelectedVerseNums([]);
        const targetIdx = Math.max(
          0,
          fullVerses.findIndex((v) => v.verse === payload.verseStart)
        );
        if (fullVerses.length > 0) {
          // Projeta o capítulo inteiro iniciando no versículo alvo para permitir avançar versículo a versículo
          sendVersesToProjection(fullVerses, targetIdx, payload.sendLive);
        }
      }

      // Garante scroll imediato se o capítulo já estava renderizado no DOM
      window.requestAnimationFrame(() => {
        const el = verseRowNodesRef.current.get(payload.verseStart);
        if (el) {
          pendingScrollVerseRef.current = null;
          el.scrollIntoView({ block: 'center', behavior: 'auto' });
        }
      });
    },
    [loadChapterVerses, sendVersesToProjection]
  );

  const handleTextNavigate = useCallback(
    (delta: -1 | 1) => {
      const len = searchResult?.verses.length ?? 0;
      if (len === 0) return;
      setHighlightedSearchIdx((prev) => Math.max(0, Math.min(len - 1, prev + delta)));
    },
    [searchResult?.verses.length]
  );

  const handleTextSearchSubmit = useCallback(
    async (query: string, sendLive: boolean) => {
      const res =
        searchResult && searchResult.query === query ? searchResult : await runTextSearch(query);
      if (res && res.verses.length > 0) {
        const idx = Math.max(0, Math.min(highlightedSearchIdx, res.verses.length - 1));
        sendVersesToProjection(res.verses, idx, sendLive);
        setQuickSearchOpen(false);
      }
    },
    [searchResult, runTextSearch, highlightedSearchIdx, sendVersesToProjection]
  );

  const jumpToVerseChapter = useCallback(
    async (bookIndex: number, chapter: number, targetVerse = 1) => {
      setTextSearchQuery('');
      setSearchResult(null);
      setQuickSearchOpen(false);
      const verses = await loadChapterVerses(bookIndex, chapter);
      setSelectedBookIndex(bookIndex);
      setSelectedChapter(chapter);
      setChapterVerses(verses);
      setSelectedVerseNums([]);
      setActiveVerseNum(targetVerse);
      pendingScrollVerseRef.current = targetVerse;
    },
    [loadChapterVerses]
  );

  // Navegação contínua capítulo anterior / próximo capítulo (cruza fronteiras de livro)
  const handleStepChapter = useCallback(
    (delta: -1 | 1) => {
      if (books.length === 0) return;
      const currentPos = books.findIndex((b) => b.book_index === selectedBookIndex);
      if (currentPos < 0) return;
      const current = books[currentPos];

      if (delta === -1) {
        if (selectedChapter > 1) {
          setSelectedChapter(selectedChapter - 1);
          setSelectedVerseNums([]);
          setActiveVerseNum(1);
          pendingScrollVerseRef.current = 1;
        } else if (currentPos > 0) {
          const prevBook = books[currentPos - 1];
          setSelectedBookIndex(prevBook.book_index);
          setSelectedChapter(prevBook.chapters_count);
          setSelectedVerseNums([]);
          setActiveVerseNum(1);
          pendingScrollVerseRef.current = 1;
        }
      } else {
        if (selectedChapter < current.chapters_count) {
          setSelectedChapter(selectedChapter + 1);
          setSelectedVerseNums([]);
          setActiveVerseNum(1);
          pendingScrollVerseRef.current = 1;
        } else if (currentPos < books.length - 1) {
          const nextBook = books[currentPos + 1];
          setSelectedBookIndex(nextBook.book_index);
          setSelectedChapter(1);
          setSelectedVerseNums([]);
          setActiveVerseNum(1);
          pendingScrollVerseRef.current = 1;
        }
      }
    },
    [books, selectedBookIndex, selectedChapter]
  );

  const canStepPrev = useMemo(() => {
    if (books.length === 0) return false;
    const pos = books.findIndex((b) => b.book_index === selectedBookIndex);
    return selectedChapter > 1 || pos > 0;
  }, [books, selectedBookIndex, selectedChapter]);

  const canStepNext = useMemo(() => {
    if (books.length === 0) return false;
    const pos = books.findIndex((b) => b.book_index === selectedBookIndex);
    const current = pos >= 0 ? books[pos] : null;
    return Boolean(current && (selectedChapter < current.chapters_count || pos < books.length - 1));
  }, [books, selectedBookIndex, selectedChapter]);

  const isTextSearching = textSearchQuery.trim().length > 0;
  const isCleanSearch = viewStyle === 'clean-search';

  // Limpa referências antigas de nós DOM ao mudar capítulo
  useEffect(() => {
    verseRowNodesRef.current.clear();
    selectionAnchorVerseRef.current = null;
  }, [selectedBookIndex, selectedChapter, selectedVersion]);

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const contextMenuItems = useMemo<ContextMenuItem[]>(() => {
    if (!contextMenu) return [];
    const { kind, verse, index } = contextMenu;

    if (kind === 'search') {
      const verses = searchResult?.verses ?? [verse];
      return [
        {
          id: 'present-live',
          label: 'Apresentar Ao Vivo',
          icon: <Radio className="h-3.5 w-3.5" />,
          variant: 'live',
          onSelect: () => sendVersesToProjection(verses, index, true),
        },
        {
          id: 'present-preview',
          label: 'Apresentar na Prévia',
          icon: <Eye className="h-3.5 w-3.5" />,
          variant: 'preview',
          onSelect: () => sendVersesToProjection(verses, index, false),
        },
        { id: 'div-1', type: 'divider' },
        {
          id: 'add-schedule',
          label: 'Adicionar ao Culto',
          icon: <ListPlus className="h-3.5 w-3.5" />,
          variant: 'highlight',
          onSelect: () => handleAddVersesToSchedule([verse]),
        },
        {
          id: 'open-chapter',
          label: 'Abrir Capítulo',
          icon: <BookOpen className="h-3.5 w-3.5" />,
          onSelect: () => void jumpToVerseChapter(verse.book_index, verse.chapter, verse.verse),
        },
      ];
    }

    const useMultiSelection = selectedVerseNums.length > 1 && selectedVerseSet.has(verse.verse);
    const targetVerses = useMultiSelection
      ? chapterVerses.filter((v) => selectedVerseSet.has(v.verse))
      : chapterVerses;
    const targetIdx = useMultiSelection
      ? Math.max(
          0,
          targetVerses.findIndex((v) => v.verse === verse.verse)
        )
      : index;
    const scheduleVerses = useMultiSelection ? targetVerses : [verse];

    return [
      {
        id: 'present-live',
        label: 'Apresentar Ao Vivo',
        icon: <Radio className="h-3.5 w-3.5" />,
        variant: 'live',
        onSelect: () => sendVersesToProjection(targetVerses, targetIdx, true),
      },
      {
        id: 'present-preview',
        label: 'Apresentar na Prévia',
        icon: <Eye className="h-3.5 w-3.5" />,
        variant: 'preview',
        onSelect: () => sendVersesToProjection(targetVerses, targetIdx, false),
      },
      { id: 'div-1', type: 'divider' },
      {
        id: 'add-schedule',
        label: 'Adicionar ao Culto',
        icon: <ListPlus className="h-3.5 w-3.5" />,
        variant: 'highlight',
        onSelect: () => handleAddVersesToSchedule(scheduleVerses),
      },
    ];
  }, [
    chapterVerses,
    contextMenu,
    handleAddVersesToSchedule,
    jumpToVerseChapter,
    searchResult?.verses,
    selectedVerseNums.length,
    selectedVerseSet,
    sendVersesToProjection,
  ]);

  const contextMenuHeader = contextMenu
    ? contextMenu.kind === 'chapter' &&
      selectedVerseNums.length > 1 &&
      selectedVerseSet.has(contextMenu.verse.verse)
      ? `${contextMenu.verse.book_name} ${contextMenu.verse.chapter} (${selectedVerseNums.length} versículos)`
      : `${contextMenu.verse.book_name} ${contextMenu.verse.chapter}:${contextMenu.verse.verse} (${versionBadge})`
    : undefined;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-surface">
      {/* Barra superior com Busca Guiada 3 Estágios estilo Holyrics */}
      <div
        className={`flex flex-wrap items-center gap-2 border-b border-white/10 bg-chassis/60 px-3 ${
          isDedicatedView || isCleanSearch ? 'py-2.5' : 'py-2'
        }`}
      >
        <div className="relative flex min-w-[260px] flex-1 items-center">
          {quickSearchOpen ? (
            <HolyricsBibleQuickSearch
              open={quickSearchOpen}
              seed={quickSearchSeed}
              books={books}
              versionBadge={versionBadge}
              previewEnabled={previewEnabled}
              isLarge={isDedicatedView || isCleanSearch}
              getCachedChapterVerses={getCachedChapterVerses}
              loadChapterVerses={loadChapterVerses}
              onCommitReference={(payload) => void handleQuickCommit(payload)}
              onTextQueryChange={setTextSearchQuery}
              onTextNavigate={handleTextNavigate}
              onTextSearchSubmit={(q, live) => void handleTextSearchSubmit(q, live)}
              onClose={closeQuickSearch}
            />
          ) : (
            <div className="flex w-full items-center gap-1.5">
              <button
                type="button"
                onClick={() => openQuickSearch(isTextSearching ? 'text' : 'reference', textSearchQuery)}
                className={`flex w-full items-center gap-2 rounded-md border border-white/15 bg-well px-3 text-left transition-colors hover:border-gold/55 ${
                  isDedicatedView || isCleanSearch ? 'py-2 text-sm' : 'py-1.5 text-xs'
                }`}
                aria-label="Abrir busca rápida guiada da Bíblia (Ctrl+B)"
              >
                <Search className="h-3.5 w-3.5 shrink-0 text-gold" />
                {isTextSearching ? (
                  <span className="min-w-0 flex-1 truncate font-medium text-ink">
                    Trecho: "{textSearchQuery.trim()}"
                  </span>
                ) : (
                  <span className="min-w-0 flex-1 truncate text-ink-muted">
                    {quickTypeEnabled
                      ? 'Comece a digitar o livro (ex: 1 corin, jo, sl, ap) ou Ctrl+B...'
                      : 'Busca guiada (Ctrl+B): livro, capítulo e versículo...'}
                  </span>
                )}
                <span className="hidden shrink-0 rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary sm:inline">
                  Ctrl+B
                </span>
              </button>

              {isTextSearching && (
                <button
                  type="button"
                  onClick={() => {
                    setTextSearchQuery('');
                    setSearchResult(null);
                  }}
                  className="rounded-md border border-white/12 bg-elevated p-1.5 text-ink-muted hover:text-ink"
                  aria-label="Limpar busca por trecho"
                  title="Voltar para o capítulo"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        <select
          value={selectedVersion}
          onChange={(e) => setSelectedVersion(e.target.value)}
          className="rounded-md border border-white/12 bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink"
          aria-label="Versão da Bíblia"
        >
          {versions.map((ver) => (
            <option key={ver.code} value={ver.code}>
              {formatVersionBadge(ver.code)} — {ver.name}
            </option>
          ))}
        </select>

        {/* Seletor rápido de Design da Bíblia (Clássico 3 Colunas vs Limpo Busca Direta) */}
        {onChangeViewStyle && (
          <div
            className="inline-flex rounded-md border border-white/12 bg-chassis p-0.5"
            role="group"
            aria-label="Estilo visual da Bíblia"
          >
            <button
              type="button"
              onClick={() => onChangeViewStyle('classic')}
              title="Visual clássico em 3 colunas (Livros, Capítulos e Versículos)"
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                viewStyle === 'classic'
                  ? 'bg-elevated text-gold'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Columns3 className="h-3 w-3" />
              {density !== 'clean' && <span>3 Colunas</span>}
            </button>
            <button
              type="button"
              onClick={() => onChangeViewStyle('clean-search')}
              title="Visual limpo focado em digitação rápida (estilo Holyrics)"
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                viewStyle === 'clean-search'
                  ? 'bg-elevated text-gold'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Sparkles className="h-3 w-3" />
              {density !== 'clean' && <span>Limpo</span>}
            </button>
          </div>
        )}

        {/* Toggle digitação instantânea */}
        {onToggleQuickType && (
          <button
            type="button"
            onClick={onToggleQuickType}
            title="Quando ligado, basta começar a digitar para abrir a busca guiada sem clicar no campo"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors ${
              quickTypeEnabled
                ? 'border-tally-preview/40 bg-tally-preview/12 text-tally-preview'
                : 'border-white/12 bg-elevated text-ink-muted hover:text-ink'
            }`}
          >
            <Keyboard className="h-3.5 w-3.5" />
            {density !== 'clean' && <span>Digitar direto</span>}
          </button>
        )}

        {/* Alternar Aba Exclusiva no Topo (F2) vs Integrada */}
        {onChangeWorkspaceMode && (
          <button
            type="button"
            onClick={() =>
              onChangeWorkspaceMode(workspaceMode === 'dedicated-page' ? 'tab' : 'dedicated-page')
            }
            title={
              workspaceMode === 'dedicated-page'
                ? 'Voltar a Bíblia para a barra de abas da Biblioteca'
                : 'Abrir Bíblia em aba exclusiva dedicada no topo (atalho F2)'
            }
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors ${
              workspaceMode === 'dedicated-page'
                ? 'border-gold/50 bg-gold/15 text-gold'
                : 'border-white/12 bg-elevated text-ink-secondary hover:border-gold/40 hover:text-gold'
            }`}
          >
            {workspaceMode === 'dedicated-page' ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                <span>Integrar</span>
              </>
            ) : (
              <>
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Aba Exclusiva</span>
              </>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => onOpenCatalog('bibles')}
          className="inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-gold/50 hover:text-gold"
        >
          <Download className="h-3.5 w-3.5" />
          {density === 'clean' ? 'Versões' : '+ Baixar versões'}
        </button>

        {density === 'studio' && (
          <span className="hidden font-mono text-[10px] text-ink-muted 2xl:inline">
            Ctrl+B: Busca guiada · Ctrl+F: Trecho
          </span>
        )}
      </div>

      {/* Área principal: Resultados de Busca por Trecho OU Modo Limpo OU Navegador 3 Colunas */}
      {isTextSearching ? (
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-white/8 bg-chassis/40 px-3 py-1.5 text-xs">
            <div className="flex items-center gap-2 text-ink-secondary">
              <BookOpen className="h-3.5 w-3.5 text-gold" />
              {searching ? (
                <span>Pesquisando em {versionBadge}...</span>
              ) : (
                <span>
                  {searchResult?.verses.length ?? 0} resultado(s) para "{textSearchQuery.trim()}" em{' '}
                  {versionBadge}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {searchResult && searchResult.verses.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => handleAddVersesToSchedule(searchResult.verses)}
                    className="inline-flex items-center gap-1 rounded border border-white/10 bg-elevated px-2 py-1 text-[11px] font-medium text-ink hover:border-gold/50 hover:text-gold"
                  >
                    <ListPlus className="h-3 w-3" />
                    + Culto
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      sendVersesToProjection(
                        searchResult.verses,
                        Math.min(highlightedSearchIdx, searchResult.verses.length - 1),
                        true
                      )
                    }
                    className="inline-flex items-center gap-1 rounded bg-tally-live px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                  >
                    <Radio className="h-3 w-3" />
                    Projetar
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setTextSearchQuery('');
                  setSearchResult(null);
                }}
                className="rounded border border-white/10 bg-elevated px-2 py-1 text-[11px] font-medium text-ink-secondary hover:text-ink"
              >
                Voltar ao capítulo
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-white/6">
            {!searching && (!searchResult || searchResult.verses.length === 0) ? (
              <div className="flex h-full flex-col items-center justify-center px-6 text-center text-xs text-ink-muted">
                <p>Nenhum versículo encontrado para "{textSearchQuery.trim()}".</p>
                <p className="mt-1">
                  Pressione Ctrl+B para navegar diretamente por livro, capítulo e versículo.
                </p>
              </div>
            ) : (
              searchResult?.verses.map((v, idx) => {
                const isHighlighted = idx === highlightedSearchIdx;
                return (
                  <div
                    key={`${v.book_index}-${v.chapter}-${v.verse}`}
                    onClick={() => setHighlightedSearchIdx(idx)}
                    onDoubleClick={() => {
                      setHighlightedSearchIdx(idx);
                      sendVersesToProjection(searchResult.verses, idx, !previewEnabled);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setHighlightedSearchIdx(idx);
                      setContextMenu({
                        position: { x: e.clientX, y: e.clientY },
                        kind: 'search',
                        verse: v,
                        index: idx,
                      });
                    }}
                    className={`group flex cursor-pointer items-start justify-between gap-3 px-4 py-2.5 transition-colors ${
                      isHighlighted ? 'bg-gold/10' : 'hover:bg-elevated/80'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <span className="mr-2 font-mono text-xs font-semibold text-gold">
                        {v.book_name} {v.chapter}:{v.verse}
                      </span>
                      <span
                        className={`leading-relaxed text-ink ${
                          isDedicatedView || isCleanSearch ? 'text-sm' : 'text-xs'
                        }`}
                      >
                        {v.text}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void jumpToVerseChapter(v.book_index, v.chapter, v.verse);
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        className="rounded border border-white/10 bg-chassis px-2 py-0.5 text-[11px] text-ink-secondary hover:text-ink"
                      >
                        Abrir cap.
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          sendVersesToProjection(searchResult.verses, idx, true);
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        className="rounded bg-tally-live/90 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-tally-live"
                      >
                        Projetar
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : isCleanSearch ? (
        /* MODO LIMPO / BUSCA DIRETA (estilo Holyrics — capítulo completo visível com navegação contínua) */
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-chassis/35 px-3.5 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={selectedBookIndex}
                onChange={(e) => {
                  setSelectedBookIndex(Number(e.target.value));
                  setSelectedChapter(1);
                  setSelectedVerseNums([]);
                  setActiveVerseNum(1);
                }}
                className="rounded-md border border-white/12 bg-elevated px-2.5 py-1 text-xs font-semibold text-ink"
                aria-label="Selecionar livro da Bíblia"
              >
                {books.map((book) => (
                  <option key={book.book_index} value={book.book_index}>
                    {book.book_name}
                  </option>
                ))}
              </select>

              <div className="inline-flex items-center rounded-md border border-white/12 bg-elevated">
                <button
                  type="button"
                  onClick={() => handleStepChapter(-1)}
                  disabled={!canStepPrev}
                  className="px-1.5 py-1 text-ink-secondary hover:text-gold disabled:opacity-35"
                  aria-label="Capítulo anterior"
                  title="Capítulo anterior"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <select
                  value={selectedChapter}
                  onChange={(e) => {
                    setSelectedChapter(Number(e.target.value));
                    setSelectedVerseNums([]);
                    setActiveVerseNum(1);
                  }}
                  className="bg-transparent px-1 py-1 font-mono text-xs tabular-nums text-gold"
                  aria-label="Selecionar capítulo"
                >
                  {chapterNumbers.map((num) => (
                    <option key={num} value={num} className="bg-elevated text-ink">
                      Cap. {num}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => handleStepChapter(1)}
                  disabled={!canStepNext}
                  className="px-1.5 py-1 text-ink-secondary hover:text-gold disabled:opacity-35"
                  aria-label="Próximo capítulo"
                  title="Próximo capítulo"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="hidden items-center gap-1 lg:flex">
                {QUICK_BOOK_SHORTCUTS.map((sc) => (
                  <button
                    key={sc.label}
                    type="button"
                    onClick={() => void jumpToVerseChapter(sc.bookIndex, sc.chapter, sc.verse)}
                    className="rounded border border-white/8 bg-chassis/80 px-2 py-0.5 text-[11px] text-ink-secondary transition-colors hover:border-gold/45 hover:text-gold"
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {selectedVerseNums.length > 0 ? (
                <>
                  <button
                    type="button"
                    onClick={() => setSelectedVerseNums([])}
                    className="rounded px-2 py-0.5 text-[11px] text-ink-muted hover:text-ink"
                  >
                    Limpar ({selectedVerseNums.length})
                  </button>
                  {previewEnabled && (
                    <button
                      type="button"
                      onClick={() => handleProjectSelectedRange(false)}
                      className="rounded border border-tally-preview/40 bg-tally-preview/15 px-2 py-0.5 text-[11px] font-medium text-tally-preview hover:bg-tally-preview/25"
                    >
                      Prévia
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleProjectSelectedRange(true)}
                    className="inline-flex items-center gap-1 rounded bg-tally-live px-2.5 py-0.5 text-[11px] font-semibold text-white hover:opacity-90"
                  >
                    <Radio className="h-3 w-3" />
                    Projetar Seleção
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleGoLiveCurrentChapter}
                  disabled={chapterVerses.length === 0}
                  className="inline-flex items-center gap-1 rounded bg-tally-live px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-40"
                >
                  <Radio className="h-3 w-3" />
                  Projetar Ao Vivo
                </button>
              )}
              <button
                type="button"
                onClick={() => handleAddVersesToSchedule(getSelectedChapterVerses())}
                disabled={chapterVerses.length === 0}
                className="inline-flex items-center gap-1 rounded border border-white/12 bg-elevated px-2 py-1 text-[11px] font-medium text-ink transition-colors hover:border-gold/50 hover:text-gold disabled:opacity-40"
              >
                <ListPlus className="h-3 w-3" />
                + Culto
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-white/6">
            {loadingChapter ? (
              <div className="flex h-full items-center justify-center text-xs text-ink-muted">
                Carregando versículos...
              </div>
            ) : chapterVerses.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-ink-muted">
                Nenhum versículo disponível neste capítulo.
              </div>
            ) : (
              chapterVerses.map((v, idx) => (
                <VerseRow
                  key={v.verse}
                  verse={v}
                  index={idx}
                  checked={selectedVerseSet.has(v.verse)}
                  highlighted={activeVerseNum === v.verse}
                  compact={false}
                  isDedicatedView={isDedicatedView}
                  onToggleSelect={toggleVerseSelection}
                  onClickVerse={handleClickChapterVerse}
                  onDoubleClickVerse={handleDoubleClickChapterVerse}
                  onContextMenuVerse={handleContextMenuChapterVerse}
                  onGoLiveClick={handleGoLiveChapterVerse}
                  onRegisterRow={registerVerseRow}
                />
              ))
            )}
          </div>
        </div>
      ) : (
        /* MODO CLÁSSICO 3 COLUNAS (Livros | Capítulos | Versículos) */
        <div className="grid flex-1 min-h-0 grid-cols-[190px_132px_minmax(0,1fr)] divide-x divide-white/10">
          {/* Coluna 1: Livros (AT/NT) */}
          <div className="flex min-h-0 flex-col bg-chassis/40">
            <div className="flex items-center gap-1 border-b border-white/8 p-1.5">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'ot', label: 'AT' },
                  { id: 'nt', label: 'NT' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTestamentFilter(t.id)}
                  className={`flex-1 rounded py-1 text-[11px] font-semibold transition-colors ${
                    testamentFilter === t.id
                      ? 'bg-elevated text-gold'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="flex-1 overflow-y-auto py-1">
              {filteredBooks.map((book) => {
                const isSelected = book.book_index === selectedBookIndex;
                return (
                  <button
                    key={book.book_index}
                    type="button"
                    onClick={() => {
                      setSelectedBookIndex(book.book_index);
                      setSelectedChapter(1);
                      setSelectedVerseNums([]);
                      setActiveVerseNum(1);
                    }}
                    className={`flex w-full items-center justify-between px-2.5 py-1.5 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-elevated font-semibold text-gold'
                        : 'text-ink-secondary hover:bg-elevated/50 hover:text-ink'
                    }`}
                  >
                    <span className="truncate">{book.book_name}</span>
                    <span className="ml-1.5 font-mono text-[10px] text-ink-muted">
                      {book.book_abbrev}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Coluna 2: Capítulos */}
          <div className="flex min-h-0 flex-col bg-chassis/25">
            <div className="border-b border-white/8 px-2.5 py-1.5 text-[11px] font-semibold text-ink-secondary">
              Capítulos ({chapterNumbers.length})
            </div>
            <div className="grid flex-1 grid-cols-3 content-start gap-1 overflow-y-auto p-1.5">
              {chapterNumbers.map((num) => {
                const isSelected = num === selectedChapter;
                return (
                  <button
                    key={num}
                    type="button"
                    onClick={() => {
                      setSelectedChapter(num);
                      setSelectedVerseNums([]);
                      setActiveVerseNum(1);
                    }}
                    className={`rounded py-1 font-mono text-xs tabular-nums transition-colors ${
                      isSelected
                        ? 'bg-gold font-semibold text-[#0D0F12]'
                        : 'bg-elevated/60 text-ink-secondary hover:bg-elevated hover:text-ink'
                    }`}
                  >
                    {num}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Coluna 3: Versículos */}
          <div className="flex min-h-0 flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-chassis/30 px-3 py-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <button
                  type="button"
                  onClick={() => handleStepChapter(-1)}
                  disabled={!canStepPrev}
                  className="rounded border border-white/10 bg-elevated p-0.5 text-ink-secondary hover:border-gold/45 hover:text-gold disabled:opacity-35"
                  aria-label="Capítulo anterior"
                  title="Capítulo anterior"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span>
                  {activeBook?.book_name ?? 'Bíblia'} {selectedChapter}
                </span>
                <button
                  type="button"
                  onClick={() => handleStepChapter(1)}
                  disabled={!canStepNext}
                  className="rounded border border-white/10 bg-elevated p-0.5 text-ink-secondary hover:border-gold/45 hover:text-gold disabled:opacity-35"
                  aria-label="Próximo capítulo"
                  title="Próximo capítulo"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <span className="rounded bg-well px-1.5 py-0.5 font-mono text-[10px] text-gold">
                  {versionBadge}
                </span>
                {selectedVerseNums.length > 0 && (
                  <span className="text-[11px] font-normal text-tally-preview">
                    {selectedVerseNums.length} selecionado(s)
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {selectedVerseNums.length > 0 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setSelectedVerseNums([])}
                      className="rounded px-2 py-0.5 text-[11px] text-ink-muted hover:text-ink"
                    >
                      Limpar
                    </button>
                    {previewEnabled && (
                      <button
                        type="button"
                        onClick={() => handleProjectSelectedRange(false)}
                        className="rounded border border-tally-preview/40 bg-tally-preview/15 px-2 py-0.5 text-[11px] font-medium text-tally-preview hover:bg-tally-preview/25"
                      >
                        Prévia Seleção
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleProjectSelectedRange(true)}
                      className="inline-flex items-center gap-1 rounded bg-tally-live px-2 py-0.5 text-[11px] font-semibold text-white hover:opacity-90"
                    >
                      <Radio className="h-3 w-3" />
                      Projetar Seleção
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleGoLiveCurrentChapter}
                    disabled={chapterVerses.length === 0}
                    className="inline-flex items-center gap-1 rounded bg-tally-live px-2 py-0.5 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-40"
                  >
                    <Radio className="h-3 w-3" />
                    Projetar Ao Vivo
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleAddVersesToSchedule(getSelectedChapterVerses())}
                  disabled={chapterVerses.length === 0}
                  className="inline-flex items-center gap-1 rounded border border-white/12 bg-elevated px-2 py-0.5 text-[11px] font-medium text-ink transition-colors hover:border-gold/50 hover:text-gold disabled:opacity-40"
                >
                  <ListPlus className="h-3 w-3" />
                  + Culto
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/6">
              {loadingChapter ? (
                <div className="flex h-full items-center justify-center text-xs text-ink-muted">
                  Carregando versículos...
                </div>
              ) : chapterVerses.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-ink-muted">
                  Nenhum versículo disponível neste capítulo.
                </div>
              ) : (
                chapterVerses.map((v, idx) => (
                  <VerseRow
                    key={v.verse}
                    verse={v}
                    index={idx}
                    checked={selectedVerseSet.has(v.verse)}
                    highlighted={activeVerseNum === v.verse}
                    compact
                    isDedicatedView={isDedicatedView}
                    onToggleSelect={toggleVerseSelection}
                    onClickVerse={handleClickChapterVerse}
                    onDoubleClickVerse={handleDoubleClickChapterVerse}
                    onContextMenuVerse={handleContextMenuChapterVerse}
                    onGoLiveClick={handleGoLiveChapterVerse}
                    onRegisterRow={registerVerseRow}
                  />
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <ContextMenu
        position={contextMenu?.position ?? null}
        header={contextMenuHeader}
        items={contextMenuItems}
        onClose={closeContextMenu}
      />
    </div>
  );
});
