// Lógica pura do autocompletar bíblico e máquina de estados 3 estágios estilo Holyrics (sem React, sem IPC).

export interface AcBook {
  book_index: number;
  book_abbrev: string;
  book_name: string;
  chapters_count: number;
  /** Contagem de versículos por capítulo (índice 0 = capítulo 1) */
  chapter_verse_counts?: number[];
}

export interface AcSuggestion {
  book: AcBook;
  score: number;
}

export type AcHintKind = 'info' | 'ok' | 'warn';

export interface AcParsed {
  // book: ainda digitando o livro; reference: livro resolvido; text: busca livre; empty
  stage: 'empty' | 'book' | 'reference' | 'text';
  suggestions: AcSuggestion[];
  book: AcBook | null;
  chapter: number | null;
  verseStart: number | null;
  verseEnd: number | null;
  /** Dígitos de versículo ainda sendo digitados (para filtrar chips) */
  verseTyped: string;
  hint: { kind: AcHintKind; text: string } | null;
}

export type QuickSearchStage = 'book' | 'chapter' | 'verse' | 'text';

export interface VerseSelectionSpec {
  verseStart: number;
  verseEnd: number;
  /** Lista explícita quando o usuário informa ex.: "16,18" ou "16,18-20" */
  verses: number[] | null;
  /** True quando há faixa ("16-18") ou lista explícita ("16,18") */
  isExplicitRange: boolean;
}

export interface BookMatchResult {
  /** Matches por prefixo de nome, abreviação ou alias PT-BR (define ambiguidade e auto-avanço) */
  prefixMatches: AcSuggestion[];
  /** Sugestões visuais (usa prefixMatches; recorre a palavra/substring apenas se houver 0 prefixos) */
  suggestions: AcSuggestion[];
  /** Preenchido apenas quando 1 único livro casa inequivocamente por prefixo */
  unambiguousBook: AcBook | null;
  /** Sufixos restantes normalizados do livro inequívoco para absorção de digitação rápida */
  remainingSuffixes: string[];
}

export interface QuickSearchState {
  stage: QuickSearchStage;
  bookInput: string;
  chapterInput: string;
  verseInput: string;
  textInput: string;
  selectedBook: AcBook | null;
  selectedChapter: number | null;
  highlightedBookIdx: number;
  /** Impede loop de re-avanço logo após voltar estágio com Backspace */
  suppressAutoAdvance: boolean;
  /** True quando o capítulo 1 foi preenchido automaticamente (livros de 1 capítulo) */
  chapterAutoFilled: boolean;
  /** Prefixo cru acumulado quando o livro auto-avançou (permite destravar para busca por texto se divergir) */
  autoBookRaw: string | null;
  /** Sufixos normalizados restantes aceitos silenciosamente antes dos dígitos de capítulo */
  remainingBookSuffixes: string[];
  feedback: { kind: AcHintKind; text: string } | null;
}

export interface QuickSearchCommitPayload {
  book: AcBook;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  verses: number[] | null;
  isExplicitRange: boolean;
  sendLive: boolean;
}

// Aliases PT-BR seguros indexados por book_index canônico (0..65) para evitar colisões com abreviações de traduções (ex.: "jó" em pt_acf.json)
const PT_ALIASES_BY_INDEX: Record<number, string[]> = {
  0: ['gn', 'gen'],
  1: ['ex', 'exo'],
  2: ['lv', 'lev'],
  3: ['nm', 'num'],
  4: ['dt', 'deut'],
  5: ['js', 'jos'],
  6: ['jz', 'jui'],
  7: ['rt', 'rut'],
  8: ['1sm', '1sam'],
  9: ['2sm', '2sam'],
  10: ['1rs', '1re'],
  11: ['2rs', '2re'],
  12: ['1cr', '1cro'],
  13: ['2cr', '2cro'],
  14: ['ed', 'esd'],
  15: ['ne', 'nee'],
  16: ['et', 'est'],
  17: ['job'],
  18: ['sl', 'sal', 'salmo'],
  19: ['pv', 'pro', 'prov', 'proverbio'],
  20: ['ec', 'ecl'],
  21: ['ct', 'cant', 'cantares', 'canticos'],
  22: ['is', 'isa'],
  23: ['jr', 'jer'],
  24: ['lm', 'lam'],
  25: ['ez', 'eze'],
  26: ['dn', 'dan'],
  27: ['os', 'ose'],
  28: ['jl', 'joe'],
  29: ['am', 'amo'],
  30: ['ob', 'oba'],
  31: ['jn', 'jon'],
  32: ['mq', 'miq'],
  33: ['na', 'nau'],
  34: ['hc', 'hab'],
  35: ['sf', 'sof'],
  36: ['ag', 'age'],
  37: ['zc', 'zac'],
  38: ['ml', 'mal'],
  39: ['mt', 'mat'],
  40: ['mc', 'mar'],
  41: ['lc', 'luc'],
  42: ['jo', 'joa'],
  43: ['at', 'ato', 'atos'],
  44: ['rm', 'rom'],
  45: ['1co', '1cor'],
  46: ['2co', '2cor'],
  47: ['gl', 'gal'],
  48: ['ef', 'efe'],
  49: ['fp', 'fil'],
  50: ['cl', 'col'],
  51: ['1ts', '1tes'],
  52: ['2ts', '2tes'],
  53: ['1tm', '1tim'],
  54: ['2tm', '2tim'],
  55: ['tt', 'tit'],
  56: ['fm', 'flm', 'filemon'],
  57: ['hb', 'heb'],
  58: ['tg', 'tia'],
  59: ['1pe', '1ped'],
  60: ['2pe', '2ped'],
  61: ['1jo', '1joa'],
  62: ['2jo', '2joa'],
  63: ['3jo', '3joa'],
  64: ['jd', 'jud'],
  65: ['ap', 'apo', 'apoc'],
};

// Lista canônica completa dos 66 livros (fallback offline/browser com contagem real de capítulos)
export const CANONICAL_FALLBACK_BOOKS: AcBook[] = [
  { book_index: 0, book_abbrev: 'gn', book_name: 'Gênesis', chapters_count: 50 },
  { book_index: 1, book_abbrev: 'ex', book_name: 'Êxodo', chapters_count: 40 },
  { book_index: 2, book_abbrev: 'lv', book_name: 'Levítico', chapters_count: 27 },
  { book_index: 3, book_abbrev: 'nm', book_name: 'Números', chapters_count: 36 },
  { book_index: 4, book_abbrev: 'dt', book_name: 'Deuteronômio', chapters_count: 34 },
  { book_index: 5, book_abbrev: 'js', book_name: 'Josué', chapters_count: 24 },
  { book_index: 6, book_abbrev: 'jz', book_name: 'Juízes', chapters_count: 21 },
  { book_index: 7, book_abbrev: 'rt', book_name: 'Rute', chapters_count: 4 },
  { book_index: 8, book_abbrev: '1sm', book_name: '1 Samuel', chapters_count: 31 },
  { book_index: 9, book_abbrev: '2sm', book_name: '2 Samuel', chapters_count: 24 },
  { book_index: 10, book_abbrev: '1rs', book_name: '1 Reis', chapters_count: 22 },
  { book_index: 11, book_abbrev: '2rs', book_name: '2 Reis', chapters_count: 25 },
  { book_index: 12, book_abbrev: '1cr', book_name: '1 Crônicas', chapters_count: 29 },
  { book_index: 13, book_abbrev: '2cr', book_name: '2 Crônicas', chapters_count: 36 },
  { book_index: 14, book_abbrev: 'ed', book_name: 'Esdras', chapters_count: 10 },
  { book_index: 15, book_abbrev: 'ne', book_name: 'Neemias', chapters_count: 13 },
  { book_index: 16, book_abbrev: 'et', book_name: 'Ester', chapters_count: 10 },
  { book_index: 17, book_abbrev: 'job', book_name: 'Jó', chapters_count: 42 },
  { book_index: 18, book_abbrev: 'sl', book_name: 'Salmos', chapters_count: 150 },
  { book_index: 19, book_abbrev: 'pv', book_name: 'Provérbios', chapters_count: 31 },
  { book_index: 20, book_abbrev: 'ec', book_name: 'Eclesiastes', chapters_count: 12 },
  { book_index: 21, book_abbrev: 'ct', book_name: 'Cânticos', chapters_count: 8 },
  { book_index: 22, book_abbrev: 'is', book_name: 'Isaías', chapters_count: 66 },
  { book_index: 23, book_abbrev: 'jr', book_name: 'Jeremias', chapters_count: 52 },
  { book_index: 24, book_abbrev: 'lm', book_name: 'Lamentações', chapters_count: 5 },
  { book_index: 25, book_abbrev: 'ez', book_name: 'Ezequiel', chapters_count: 48 },
  { book_index: 26, book_abbrev: 'dn', book_name: 'Daniel', chapters_count: 12 },
  { book_index: 27, book_abbrev: 'os', book_name: 'Oséias', chapters_count: 14 },
  { book_index: 28, book_abbrev: 'jl', book_name: 'Joel', chapters_count: 3 },
  { book_index: 29, book_abbrev: 'am', book_name: 'Amós', chapters_count: 9 },
  { book_index: 30, book_abbrev: 'ob', book_name: 'Obadias', chapters_count: 1 },
  { book_index: 31, book_abbrev: 'jn', book_name: 'Jonas', chapters_count: 4 },
  { book_index: 32, book_abbrev: 'mq', book_name: 'Miquéias', chapters_count: 7 },
  { book_index: 33, book_abbrev: 'na', book_name: 'Naum', chapters_count: 3 },
  { book_index: 34, book_abbrev: 'hc', book_name: 'Habacuque', chapters_count: 3 },
  { book_index: 35, book_abbrev: 'sf', book_name: 'Sofonias', chapters_count: 3 },
  { book_index: 36, book_abbrev: 'ag', book_name: 'Ageu', chapters_count: 2 },
  { book_index: 37, book_abbrev: 'zc', book_name: 'Zacarias', chapters_count: 14 },
  { book_index: 38, book_abbrev: 'ml', book_name: 'Malaquias', chapters_count: 4 },
  { book_index: 39, book_abbrev: 'mt', book_name: 'Mateus', chapters_count: 28 },
  { book_index: 40, book_abbrev: 'mc', book_name: 'Marcos', chapters_count: 16 },
  { book_index: 41, book_abbrev: 'lc', book_name: 'Lucas', chapters_count: 24 },
  { book_index: 42, book_abbrev: 'jo', book_name: 'João', chapters_count: 21 },
  { book_index: 43, book_abbrev: 'at', book_name: 'Atos', chapters_count: 28 },
  { book_index: 44, book_abbrev: 'rm', book_name: 'Romanos', chapters_count: 16 },
  { book_index: 45, book_abbrev: '1co', book_name: '1 Coríntios', chapters_count: 16 },
  { book_index: 46, book_abbrev: '2co', book_name: '2 Coríntios', chapters_count: 13 },
  { book_index: 47, book_abbrev: 'gl', book_name: 'Gálatas', chapters_count: 6 },
  { book_index: 48, book_abbrev: 'ef', book_name: 'Efésios', chapters_count: 6 },
  { book_index: 49, book_abbrev: 'fp', book_name: 'Filipenses', chapters_count: 4 },
  { book_index: 50, book_abbrev: 'cl', book_name: 'Colossenses', chapters_count: 4 },
  { book_index: 51, book_abbrev: '1ts', book_name: '1 Tessalonicenses', chapters_count: 5 },
  { book_index: 52, book_abbrev: '2ts', book_name: '2 Tessalonicenses', chapters_count: 3 },
  { book_index: 53, book_abbrev: '1tm', book_name: '1 Timóteo', chapters_count: 6 },
  { book_index: 54, book_abbrev: '2tm', book_name: '2 Timóteo', chapters_count: 4 },
  { book_index: 55, book_abbrev: 'tt', book_name: 'Tito', chapters_count: 3 },
  { book_index: 56, book_abbrev: 'fm', book_name: 'Filemom', chapters_count: 1 },
  { book_index: 57, book_abbrev: 'hb', book_name: 'Hebreus', chapters_count: 13 },
  { book_index: 58, book_abbrev: 'tg', book_name: 'Tiago', chapters_count: 5 },
  { book_index: 59, book_abbrev: '1pe', book_name: '1 Pedro', chapters_count: 5 },
  { book_index: 60, book_abbrev: '2pe', book_name: '2 Pedro', chapters_count: 3 },
  { book_index: 61, book_abbrev: '1jo', book_name: '1 João', chapters_count: 5 },
  { book_index: 62, book_abbrev: '2jo', book_name: '2 João', chapters_count: 1 },
  { book_index: 63, book_abbrev: '3jo', book_name: '3 João', chapters_count: 1 },
  { book_index: 64, book_abbrev: 'jd', book_name: 'Judas', chapters_count: 1 },
  { book_index: 65, book_abbrev: 'ap', book_name: 'Apocalipse', chapters_count: 22 },
];

export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const squash = (s: string) => normalizeText(s).replace(/[^a-z0-9]/g, '');

function normalizeRomanPrefix(raw: string): string {
  const trimmed = raw.trimStart();
  const romanMatch = /^(iii|ii|i)\s+([a-zA-ZÀ-ÿ])/i.exec(trimmed);
  if (!romanMatch) return trimmed;
  const digit = romanMatch[1].length === 3 ? '3' : romanMatch[1].length === 2 ? '2' : '1';
  return `${digit}${trimmed.slice(romanMatch[1].length)}`;
}

function isJobBook(book: AcBook): boolean {
  const name = squash(book.book_name);
  const abbrev = squash(book.book_abbrev);
  return book.book_index === 17 || name === 'jo' || name === 'job' || abbrev === 'job';
}

function isJohnGospelBook(book: AcBook): boolean {
  const name = squash(book.book_name);
  return name === 'joao' || name === 'john' || (book.book_index === 42 && !isJobBook(book));
}

function getBookPrefixKeys(book: AcBook): {
  abbrev: string;
  name: string;
  aliases: string[];
  allKeys: string[];
} {
  const abbrev = squash(book.book_abbrev);
  const name = squash(book.book_name);
  // Prioriza identidade semântica de Jó/João (suporta pt_acf.json com abbrev "jó" e fixtures parciais)
  const aliases = isJobBook(book)
    ? PT_ALIASES_BY_INDEX[17]
    : isJohnGospelBook(book)
      ? PT_ALIASES_BY_INDEX[42]
      : (PT_ALIASES_BY_INDEX[book.book_index] ?? []);
  const keySet = new Set<string>();
  if (name) keySet.add(name);
  if (abbrev) keySet.add(abbrev);
  for (const alias of aliases) {
    if (alias) keySet.add(alias);
  }
  return { abbrev, name, aliases, allKeys: Array.from(keySet) };
}

/**
 * Classifica sugestões de livros separando matches por prefixo (usados para ambiguidade
 * e auto-avanço) de matches de fallback por palavra interna ou substring.
 */
export function matchBooksForQuickSearch(
  books: AcBook[],
  rawInput: string,
  limit = 8
): BookMatchResult {
  const converted = normalizeRomanPrefix(rawInput);
  const compact = squash(converted);
  if (!compact) {
    return {
      prefixMatches: [],
      suggestions: [],
      unambiguousBook: null,
      remainingSuffixes: [],
    };
  }

  const isExplicitJob = rawInput.trim().toLowerCase() === 'jó';
  const prefixMatches: AcSuggestion[] = [];
  const fallbackMatches: AcSuggestion[] = [];

  for (const book of books) {
    const { abbrev, name, aliases } = getBookPrefixKeys(book);
    const isJob = isJobBook(book);
    const isJohn = isJohnGospelBook(book);
    let prefixScore = -1;

    if (isExplicitJob && isJob) {
      prefixScore = -10;
    } else if (!isExplicitJob && compact === 'jo' && isJohn) {
      prefixScore = 0;
    } else if (!isExplicitJob && compact === 'jo' && isJob) {
      prefixScore = 0.5;
    } else if (abbrev === compact) {
      prefixScore = 0;
    } else if (name === compact || aliases.includes(compact)) {
      prefixScore = 0.5;
    } else if (abbrev.startsWith(compact)) {
      prefixScore = 1;
    } else if (name.startsWith(compact)) {
      prefixScore = 2;
    } else if (aliases.some((a) => a.startsWith(compact))) {
      prefixScore = 3;
    }

    if (prefixScore !== -1) {
      prefixMatches.push({ book, score: prefixScore });
      continue;
    }

    // Fallback visual apenas quando não há prefixo direto (ex.: "cor" lista 1Co/2Co)
    const words = normalizeText(book.book_name).split(/\s+/);
    if (words.some((w) => w.startsWith(compact))) {
      fallbackMatches.push({ book, score: 4 });
    } else if (compact.length >= 2 && name.includes(compact)) {
      fallbackMatches.push({ book, score: 5 });
    }
  }

  prefixMatches.sort((a, b) => a.score - b.score || a.book.book_index - b.book.book_index);
  fallbackMatches.sort((a, b) => a.score - b.score || a.book.book_index - b.book.book_index);

  const hasLetter = /[a-z]/.test(compact);
  const isUnambiguous = compact.length >= 2 && hasLetter && prefixMatches.length === 1;
  const unambiguousBook = isUnambiguous ? prefixMatches[0].book : null;

  let remainingSuffixes: string[] = [];
  if (unambiguousBook) {
    const { allKeys } = getBookPrefixKeys(unambiguousBook);
    const suffixes = new Set<string>();
    for (const key of allKeys) {
      if (key.startsWith(compact)) {
        suffixes.add(key.slice(compact.length));
      }
    }
    remainingSuffixes = Array.from(suffixes);
  }

  const combined = prefixMatches.length > 0 ? prefixMatches : fallbackMatches;
  return {
    prefixMatches,
    suggestions: combined.slice(0, limit),
    unambiguousBook,
    remainingSuffixes,
  };
}

export function suggestBooks(books: AcBook[], token: string, limit = 8): AcSuggestion[] {
  return matchBooksForQuickSearch(books, token, limit).suggestions;
}

export function completeBookText(book: AcBook): string {
  return `${book.book_name} `;
}

export function formatRef(
  book: AcBook,
  chapter: number,
  vs: number | null,
  ve: number | null
): string {
  if (vs == null) return `${book.book_name} ${chapter}`;
  if (ve != null && ve !== vs) return `${book.book_name} ${chapter}:${vs}-${ve}`;
  return `${book.book_name} ${chapter}:${vs}`;
}

export function canChapterAutoAdvance(chapter: number, totalChapters: number): boolean {
  return (
    Number.isInteger(chapter) &&
    Number.isInteger(totalChapters) &&
    chapter >= 1 &&
    chapter <= totalChapters &&
    chapter * 10 > totalChapters
  );
}

export function getChapterVerseCount(
  book: AcBook | null,
  chapter: number | null,
  fallbackLoadedCount?: number | null
): number | null {
  if (book && chapter != null && chapter >= 1) {
    const fromMeta = book.chapter_verse_counts?.[chapter - 1];
    if (typeof fromMeta === 'number' && fromMeta > 0) {
      return fromMeta;
    }
  }
  if (typeof fallbackLoadedCount === 'number' && fallbackLoadedCount > 0) {
    return fallbackLoadedCount;
  }
  return null;
}

export function parseVerseInput(
  raw: string,
  maxVerses?: number | null
): { spec: VerseSelectionSpec | null; error: string | null } {
  const cleaned = raw.trim().replace(/^[:.,\s]+/, '');
  if (!cleaned) {
    return { spec: null, error: null };
  }

  const hasMax = typeof maxVerses === 'number' && maxVerses > 0;

  // Lista explícita separada por vírgula (ex.: "16,18" ou "16,18-20")
  if (cleaned.includes(',')) {
    const parts = cleaned
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length === 0) return { spec: null, error: null };

    const collected = new Set<number>();
    for (const part of parts) {
      const m = /^(\d+)(?:\s*(?:-|a|ate|até)\s*(\d+)?)?$/i.exec(part);
      if (!m) {
        return { spec: null, error: 'Use números, faixa (16-18) ou lista (16,18)' };
      }
      const start = parseInt(m[1], 10);
      const end = m[2] ? parseInt(m[2], 10) : start;
      if (!Number.isFinite(start) || start < 1) {
        return { spec: null, error: 'Versículo deve começar em 1' };
      }
      if (m[2] && end < start) {
        return { spec: null, error: `Faixa inválida: ${start}-${end}` };
      }
      if (hasMax && (start > maxVerses! || end > maxVerses!)) {
        return { spec: null, error: `Este capítulo tem apenas ${maxVerses} versículos` };
      }
      for (let v = start; v <= end; v++) {
        collected.add(v);
      }
    }

    const sorted = Array.from(collected).sort((a, b) => a - b);
    return {
      spec: {
        verseStart: sorted[0],
        verseEnd: sorted[sorted.length - 1],
        verses: sorted,
        isExplicitRange: true,
      },
      error: null,
    };
  }

  // Faixa em digitação ou completa ("16-18", "16-", "16 a 18", "16 18")
  const rangeMatch = /^(\d+)\s*(?:-|a|ate|até|\s+)\s*(\d*)$/i.exec(cleaned);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    if (!Number.isFinite(start) || start < 1) {
      return { spec: null, error: 'Versículo deve começar em 1' };
    }
    if (hasMax && start > maxVerses!) {
      return { spec: null, error: `Este capítulo tem apenas ${maxVerses} versículos` };
    }
    if (!rangeMatch[2]) {
      return {
        spec: {
          verseStart: start,
          verseEnd: start,
          verses: null,
          isExplicitRange: true,
        },
        error: null,
      };
    }
    const end = parseInt(rangeMatch[2], 10);
    if (end < start) {
      return { spec: null, error: `Faixa inválida: ${start}-${end}` };
    }
    if (hasMax && end > maxVerses!) {
      return { spec: null, error: `Este capítulo tem apenas ${maxVerses} versículos` };
    }
    return {
      spec: {
        verseStart: start,
        verseEnd: end,
        verses: null,
        isExplicitRange: end !== start,
      },
      error: null,
    };
  }

  // Versículo único ("16")
  const singleMatch = /^(\d+)$/.exec(cleaned);
  if (!singleMatch) {
    return { spec: null, error: 'Use números, faixa (16-18) ou lista (16,18)' };
  }
  const v = parseInt(singleMatch[1], 10);
  if (!Number.isFinite(v) || v < 1) {
    return { spec: null, error: 'Versículo deve começar em 1' };
  }
  if (hasMax && v > maxVerses!) {
    return { spec: null, error: `Este capítulo tem apenas ${maxVerses} versículos` };
  }
  return {
    spec: {
      verseStart: v,
      verseEnd: v,
      verses: null,
      isExplicitRange: false,
    },
    error: null,
  };
}

export function createInitialQuickSearchState(): QuickSearchState {
  return {
    stage: 'book',
    bookInput: '',
    chapterInput: '',
    verseInput: '',
    textInput: '',
    selectedBook: null,
    selectedChapter: null,
    highlightedBookIdx: 0,
    suppressAutoAdvance: false,
    chapterAutoFilled: false,
    autoBookRaw: null,
    remainingBookSuffixes: [],
    feedback: null,
  };
}

function enterStageAfterBook(
  base: QuickSearchState,
  book: AcBook,
  bookInput: string,
  autoBookRaw: string | null,
  remainingBookSuffixes: string[]
): QuickSearchState {
  if (book.chapters_count <= 1) {
    return {
      ...base,
      stage: 'verse',
      bookInput,
      chapterInput: '1',
      verseInput: '',
      selectedBook: book,
      selectedChapter: 1,
      highlightedBookIdx: 0,
      suppressAutoAdvance: false,
      chapterAutoFilled: true,
      autoBookRaw,
      remainingBookSuffixes,
      feedback: null,
    };
  }
  return {
    ...base,
    stage: 'chapter',
    bookInput,
    chapterInput: '',
    verseInput: '',
    selectedBook: book,
    selectedChapter: null,
    highlightedBookIdx: 0,
    suppressAutoAdvance: false,
    chapterAutoFilled: false,
    autoBookRaw,
    remainingBookSuffixes,
    feedback: null,
  };
}

export function confirmBookSelection(state: QuickSearchState, book: AcBook): QuickSearchState {
  return enterStageAfterBook(state, book, book.book_name, null, []);
}

export function switchToTextSearch(state: QuickSearchState, initialText = ''): QuickSearchState {
  return {
    ...createInitialQuickSearchState(),
    stage: 'text',
    textInput: initialText,
  };
}

export function switchToReferenceSearch(): QuickSearchState {
  return createInitialQuickSearchState();
}

export function moveHighlightedBook(
  state: QuickSearchState,
  delta: number,
  suggestionsLength: number
): QuickSearchState {
  if (suggestionsLength <= 0) return state;
  const next = Math.max(0, Math.min(suggestionsLength - 1, state.highlightedBookIdx + delta));
  return { ...state, highlightedBookIdx: next };
}

/**
 * Estágio 1 (Livro): avalia digitação, auto-avança no instante em que 1 livro
 * casa inequivocamente por prefixo, suporta colagem completa ("jo 3:16") e
 * redireciona automaticamente para busca por texto quando não há livro compatível.
 */
export function updateBookInput(
  state: QuickSearchState,
  nextBookInput: string,
  books: AcBook[]
): QuickSearchState {
  const isGrowing = nextBookInput.length > state.bookInput.length;
  const suppress = isGrowing ? false : state.suppressAutoAdvance;

  if (!nextBookInput.trim()) {
    return {
      ...state,
      stage: 'book',
      bookInput: nextBookInput,
      selectedBook: null,
      selectedChapter: null,
      chapterInput: '',
      verseInput: '',
      highlightedBookIdx: 0,
      suppressAutoAdvance: false,
      chapterAutoFilled: false,
      autoBookRaw: null,
      remainingBookSuffixes: [],
      feedback: null,
    };
  }

  // Aceita numeral inicial com espaço enquanto digita "1 co", "2 sm", "3 jo"
  if (/^[1-3]\s*$/.test(nextBookInput)) {
    return {
      ...state,
      stage: 'book',
      bookInput: nextBookInput,
      highlightedBookIdx: 0,
      suppressAutoAdvance: suppress,
      feedback: null,
    };
  }

  // Se já veio livro + dígitos (ex.: "jo3", "jo 3 16", "1 corin 13 4" colado ou digitado)
  const bookAndDigits = /^([1-3]?\s*[a-zA-ZÀ-ÿ]+)\s*(\d.*)$/.exec(nextBookInput.trimStart());
  if (bookAndDigits) {
    const rawBookPart = bookAndDigits[1].trim();
    const restDigits = bookAndDigits[2];
    const match = matchBooksForQuickSearch(books, rawBookPart);
    const chosen =
      match.prefixMatches[state.highlightedBookIdx]?.book ??
      match.prefixMatches[0]?.book ??
      match.suggestions[0]?.book ??
      null;

    if (chosen) {
      const locked = enterStageAfterBook(state, chosen, chosen.book_name, null, []);
      if (locked.stage === 'verse') {
        const cleanedVerse = restDigits.replace(/^1[\s.:,]+/, '');
        return updateVerseInput(locked, cleanedVerse);
      }
      return updateChapterInput(locked, restDigits);
    }
    return switchToTextSearch(state, nextBookInput);
  }

  // Espaço após token com letra confirma o livro destacado (ex.: "jo " -> João)
  if (/\s$/.test(nextBookInput)) {
    const trimmed = nextBookInput.trim();
    const hasLetter = /[a-zA-ZÀ-ÿ]/.test(trimmed);
    if (hasLetter) {
      const match = matchBooksForQuickSearch(books, trimmed);
      const chosen =
        match.prefixMatches[state.highlightedBookIdx]?.book ??
        match.prefixMatches[0]?.book ??
        null;
      if (chosen) {
        return enterStageAfterBook(state, chosen, chosen.book_name, null, []);
      }
      return switchToTextSearch(state, nextBookInput);
    }
  }

  const match = matchBooksForQuickSearch(books, nextBookInput);
  const compact = squash(normalizeRomanPrefix(nextBookInput));

  // Auto-avanço imediato quando 1 único livro casa inequivocamente por prefixo
  if (match.unambiguousBook && !suppress) {
    return enterStageAfterBook(
      state,
      match.unambiguousBook,
      nextBookInput,
      nextBookInput,
      match.remainingSuffixes
    );
  }

  // Nenhum livro compatível após 2+ caracteres -> busca livre por texto
  if (match.suggestions.length === 0 && compact.length >= 2) {
    return switchToTextSearch(state, nextBookInput);
  }

  const clampedIdx =
    match.suggestions.length > 0
      ? Math.min(state.highlightedBookIdx, match.suggestions.length - 1)
      : 0;

  return {
    ...state,
    stage: 'book',
    bookInput: nextBookInput,
    highlightedBookIdx: clampedIdx,
    suppressAutoAdvance: suppress,
    feedback: null,
  };
}

/**
 * Estágio 2 (Capítulo): aceita dígitos de 1..N, absorve letras restantes de digitação
 * rápida do nome do livro (ou destrava para busca por texto se divergir, ex.: "amor"),
 * e auto-avança para Versículo assim que `c * 10 > N` ou ao digitar separador.
 */
export function updateChapterInput(state: QuickSearchState, nextRaw: string): QuickSearchState {
  if (!state.selectedBook) return state;
  const totalChapters = state.selectedBook.chapters_count;
  const isGrowing = nextRaw.length > state.chapterInput.length;
  const suppress = isGrowing ? false : state.suppressAutoAdvance;

  // Absorção de digitação rápida quando o livro auto-avançou e o capítulo ainda está vazio
  if (state.chapterInput === '' && state.autoBookRaw !== null) {
    if (nextRaw === '') {
      return { ...state, chapterInput: '', selectedChapter: null, feedback: null };
    }

    // Separa letras iniciais/espaços de eventuais dígitos subsequentes
    const leadingNonDigits = /^([^\d]+)(\d.*)?$/.exec(nextRaw);
    if (leadingNonDigits) {
      const nonDigitChunk = leadingNonDigits[1];
      const trailingDigits = leadingNonDigits[2] ?? '';

      // Apenas espaços após terminar o nome do livro: absorve silenciosamente
      if (/^\s+$/.test(nonDigitChunk)) {
        const nextState: QuickSearchState = {
          ...state,
          chapterInput: '',
          feedback: null,
        };
        return trailingDigits ? updateChapterInput(nextState, trailingDigits) : nextState;
      }

      let currentSuffixes = state.remainingBookSuffixes;
      let nextAutoRaw = state.autoBookRaw;
      let nextBookInput = state.bookInput;

      for (let i = 0; i < nonDigitChunk.length; i++) {
        const rawChar = nonDigitChunk[i];
        if (/\s/.test(rawChar)) {
          // Espaço após o nome do livro continua no estágio de capítulo
          if (currentSuffixes.length > 0) {
            nextAutoRaw += rawChar;
            continue;
          }
          return switchToTextSearch(state, `${nextAutoRaw}${nonDigitChunk.slice(i)}${trailingDigits}`);
        }

        const normChar = normalizeText(rawChar).replace(/[^a-z]/g, '');
        if (!normChar) {
          return switchToTextSearch(state, `${nextAutoRaw}${nonDigitChunk.slice(i)}${trailingDigits}`);
        }

        const matchedSuffixes = currentSuffixes
          .filter((s) => s.startsWith(normChar))
          .map((s) => s.slice(1));

        if (matchedSuffixes.length === 0) {
          // Divergiu do nome do livro (ex.: "am" para "amo" para "amor"): destrava para busca por texto!
          const restOfText = nonDigitChunk.slice(i) + trailingDigits;
          return switchToTextSearch(state, `${nextAutoRaw}${restOfText}`);
        }

        currentSuffixes = matchedSuffixes;
        nextAutoRaw += rawChar;
        nextBookInput += rawChar;
      }

      const absorbedState: QuickSearchState = {
        ...state,
        bookInput: nextBookInput,
        autoBookRaw: nextAutoRaw,
        remainingBookSuffixes: currentSuffixes,
        chapterInput: '',
        feedback: null,
      };
      return trailingDigits ? updateChapterInput(absorbedState, trailingDigits) : absorbedState;
    }
  }

  // Separador após dígitos de capítulo (ex.: "1 ", "1:", "1.", "1,16") avança para Versículo
  const sepMatch = /^(\d+)[\s.:,]+(.*)$/.exec(nextRaw.trimStart());
  if (sepMatch) {
    const ch = parseInt(sepMatch[1], 10);
    const verseTail = sepMatch[2].trim();
    if (!Number.isFinite(ch) || ch < 1 || ch > totalChapters) {
      return {
        ...state,
        feedback: {
          kind: 'warn',
          text: `${state.selectedBook.book_name} tem capítulos de 1 a ${totalChapters}`,
        },
      };
    }
    const verseStage: QuickSearchState = {
      ...state,
      stage: 'verse',
      chapterInput: String(ch),
      selectedChapter: ch,
      verseInput: '',
      suppressAutoAdvance: false,
      autoBookRaw: null,
      remainingBookSuffixes: [],
      feedback: null,
    };
    return verseTail ? updateVerseInput(verseStage, verseTail) : verseStage;
  }

  // Limpeza completa do campo de capítulo
  const trimmed = nextRaw.trim();
  if (!trimmed) {
    return {
      ...state,
      chapterInput: '',
      selectedChapter: null,
      suppressAutoAdvance: suppress,
      feedback: null,
    };
  }

  // Ignora não-dígitos quando o livro foi travado manualmente (não auto-avançado)
  if (!/^\d+$/.test(trimmed)) {
    return {
      ...state,
      feedback: {
        kind: 'info',
        text: `Digite o número do capítulo (1 a ${totalChapters})`,
      },
    };
  }

  // Rejeita zero inicial
  if (/^0/.test(trimmed)) {
    return {
      ...state,
      feedback: {
        kind: 'warn',
        text: 'Capítulo começa em 1',
      },
    };
  }

  const chapterNum = parseInt(trimmed, 10);
  if (chapterNum > totalChapters) {
    return {
      ...state,
      feedback: {
        kind: 'warn',
        text: `${state.selectedBook.book_name} tem apenas ${totalChapters} ${
          totalChapters === 1 ? 'capítulo' : 'capítulos'
        }`,
      },
    };
  }

  if (!suppress && canChapterAutoAdvance(chapterNum, totalChapters)) {
    return {
      ...state,
      stage: 'verse',
      chapterInput: String(chapterNum),
      selectedChapter: chapterNum,
      verseInput: '',
      suppressAutoAdvance: false,
      autoBookRaw: null,
      remainingBookSuffixes: [],
      feedback: null,
    };
  }

  return {
    ...state,
    stage: 'chapter',
    chapterInput: String(chapterNum),
    selectedChapter: chapterNum,
    suppressAutoAdvance: suppress,
    autoBookRaw: null,
    remainingBookSuffixes: [],
    feedback: null,
  };
}

export function confirmChapterStage(state: QuickSearchState): QuickSearchState {
  if (state.stage !== 'chapter' || !state.selectedBook) return state;
  const totalChapters = state.selectedBook.chapters_count;
  const ch = state.chapterInput ? parseInt(state.chapterInput, 10) : null;
  if (ch == null || !Number.isFinite(ch) || ch < 1 || ch > totalChapters) {
    return {
      ...state,
      feedback: {
        kind: 'info',
        text: `Digite um capítulo de 1 a ${totalChapters}`,
      },
    };
  }
  return {
    ...state,
    stage: 'verse',
    chapterInput: String(ch),
    selectedChapter: ch,
    verseInput: '',
    suppressAutoAdvance: false,
    autoBookRaw: null,
    remainingBookSuffixes: [],
    feedback: null,
  };
}

/**
 * Estágio 3 (Versículo): aceita versículo único, faixa (16-18) ou lista (16,18).
 */
export function updateVerseInput(
  state: QuickSearchState,
  nextRaw: string,
  maxVerses?: number | null
): QuickSearchState {
  const sanitized = nextRaw.replace(/[^0-9\s,\-aAtTeEéÉ.:]/g, '');
  const resolvedMax = getChapterVerseCount(state.selectedBook, state.selectedChapter, maxVerses);
  const parsed = parseVerseInput(sanitized, resolvedMax);

  return {
    ...state,
    verseInput: sanitized,
    feedback: parsed.error ? { kind: 'warn', text: parsed.error } : null,
  };
}

/**
 * Backspace em estágio vazio retrocede 1 estágio (Versículo -> Capítulo -> Livro)
 * com `suppressAutoAdvance` ativo para não saltar imediatamente de volta.
 */
export function stepBackStage(state: QuickSearchState): QuickSearchState {
  if (state.stage === 'verse' && state.verseInput === '') {
    if (state.chapterAutoFilled || (state.selectedBook && state.selectedBook.chapters_count <= 1)) {
      return {
        ...state,
        stage: 'book',
        bookInput: state.bookInput || state.selectedBook?.book_name || '',
        chapterInput: '',
        verseInput: '',
        selectedBook: null,
        selectedChapter: null,
        suppressAutoAdvance: true,
        chapterAutoFilled: false,
        autoBookRaw: null,
        remainingBookSuffixes: [],
        feedback: null,
      };
    }
    return {
      ...state,
      stage: 'chapter',
      verseInput: '',
      suppressAutoAdvance: true,
      autoBookRaw: null,
      remainingBookSuffixes: [],
      feedback: null,
    };
  }

  if (state.stage === 'chapter' && state.chapterInput === '') {
    return {
      ...state,
      stage: 'book',
      bookInput: state.bookInput || state.selectedBook?.book_name || '',
      chapterInput: '',
      verseInput: '',
      selectedBook: null,
      selectedChapter: null,
      suppressAutoAdvance: true,
      chapterAutoFilled: false,
      autoBookRaw: null,
      remainingBookSuffixes: [],
      feedback: null,
    };
  }

  if (state.stage === 'text' && state.textInput === '') {
    return createInitialQuickSearchState();
  }

  return state;
}

/**
 * Helper determinístico para testar sequências de teclado (1 char ou 'Backspace'/'Tab'/'ArrowDown'/'ArrowUp').
 */
export function simulateTypedSequence(books: AcBook[], keys: string[]): QuickSearchState {
  let state = createInitialQuickSearchState();
  for (const key of keys) {
    if (key === 'Backspace') {
      if (state.stage === 'verse') {
        state = state.verseInput
          ? updateVerseInput(state, state.verseInput.slice(0, -1))
          : stepBackStage(state);
      } else if (state.stage === 'chapter') {
        state = state.chapterInput
          ? updateChapterInput(state, state.chapterInput.slice(0, -1))
          : stepBackStage(state);
      } else if (state.stage === 'book') {
        state = updateBookInput(state, state.bookInput.slice(0, -1), books);
      } else {
        state = state.textInput
          ? { ...state, textInput: state.textInput.slice(0, -1) }
          : stepBackStage(state);
      }
      continue;
    }

    if (key === 'ArrowDown' || key === 'ArrowUp') {
      if (state.stage === 'book') {
        const match = matchBooksForQuickSearch(books, state.bookInput);
        state = moveHighlightedBook(state, key === 'ArrowDown' ? 1 : -1, match.suggestions.length);
      }
      continue;
    }

    if (key === 'Tab') {
      if (state.stage === 'book') {
        const match = matchBooksForQuickSearch(books, state.bookInput);
        const chosen = match.suggestions[state.highlightedBookIdx]?.book ?? match.suggestions[0]?.book;
        if (chosen) state = confirmBookSelection(state, chosen);
      } else if (state.stage === 'chapter') {
        state = confirmChapterStage(state);
      }
      continue;
    }

    if (state.stage === 'book') {
      state = updateBookInput(state, state.bookInput + key, books);
    } else if (state.stage === 'chapter') {
      if (key === ' ' || key === ':' || key === '.' || key === ',') {
        state = state.chapterInput ? confirmChapterStage(state) : updateChapterInput(state, key);
      } else {
        state = updateChapterInput(state, state.chapterInput + key);
      }
    } else if (state.stage === 'verse') {
      state = updateVerseInput(state, state.verseInput + key);
    } else {
      state = { ...state, textInput: state.textInput + key };
    }
  }
  return state;
}

const EMPTY: AcParsed = {
  stage: 'empty',
  suggestions: [],
  book: null,
  chapter: null,
  verseStart: null,
  verseEnd: null,
  verseTyped: '',
  hint: null,
};

/**
 * Compatibilidade com parser de string única (ex.: "jo 3:16", "sl 23", "amor de deus").
 */
export function parseQuery(input: string, books: AcBook[], verseCount?: number | null): AcParsed {
  const norm = normalizeText(input.replace(/^\s+/, ''));
  if (!norm) return EMPTY;
  const trailingSpace = /\s$/.test(input);

  const m = /^([1-3])?\s*([a-z]+)(.*)$/.exec(norm.replace(/\s+$/, trailingSpace ? ' ' : ''));
  if (!m) return { ...EMPTY, stage: 'text' };

  const rawBookToken = /^([1-3]?\s*[a-zA-ZÀ-ÿ]+)/.exec(input.trimStart())?.[1]?.trim() ?? '';
  const token = `${m[1] ?? ''}${m[2]}`;
  const rest = m[3] ?? '';
  const match = matchBooksForQuickSearch(books, rawBookToken.toLowerCase() === 'jó' ? 'jó' : token);
  const suggestions = match.suggestions;
  if (suggestions.length === 0) return { ...EMPTY, stage: 'text' };

  // Só o livro, sem separador depois
  if (rest === '') {
    const top = suggestions[0].book;
    return {
      ...EMPTY,
      stage: 'book',
      suggestions,
      hint: {
        kind: 'info',
        text: `Tab ou Enter completa "${top.book_name}" (${top.chapters_count} cap.)`,
      },
    };
  }

  // Resto precisa ser capítulo[sep verso[-verso]] com separadores livres
  const r = /^[\s.:,]*(?:(\d+)(?:[\s.:,]+(\d+)?(?:\s*-\s*(\d+)?)?)?)?\s*$/.exec(rest);
  if (!r || !/^[\s.:,\d]/.test(rest)) return { ...EMPTY, stage: 'text' };

  const book = suggestions[0].book;
  const chapter = r[1] ? parseInt(r[1], 10) : null;
  const vs = r[2] ? parseInt(r[2], 10) : null;
  const ve = r[3] ? parseInt(r[3], 10) : null;
  const base = { ...EMPTY, stage: 'reference' as const, suggestions, book };

  if (chapter == null) {
    return {
      ...base,
      hint: {
        kind: 'info',
        text: `${book.book_name} — digite o capítulo (1 a ${book.chapters_count})`,
      },
    };
  }
  if (chapter < 1 || chapter > book.chapters_count) {
    return {
      ...base,
      chapter,
      hint: {
        kind: 'warn',
        text: `${book.book_name} só tem ${book.chapters_count} ${
          book.chapters_count === 1 ? 'capítulo' : 'capítulos'
        }`,
      },
    };
  }
  if (vs == null) {
    return {
      ...base,
      chapter,
      verseTyped: '',
      hint: { kind: 'ok', text: `${book.book_name} ${chapter} — capítulo inteiro` },
    };
  }
  const resolvedVerseCount = getChapterVerseCount(book, chapter, verseCount);
  if (
    resolvedVerseCount != null &&
    resolvedVerseCount > 0 &&
    (vs < 1 || vs > resolvedVerseCount || (ve != null && ve > resolvedVerseCount))
  ) {
    return {
      ...base,
      chapter,
      verseStart: vs,
      verseEnd: ve,
      verseTyped: String(vs),
      hint: {
        kind: 'warn',
        text: `${book.book_name} ${chapter} só tem ${resolvedVerseCount} versículos`,
      },
    };
  }
  if (ve != null && ve < vs) {
    return {
      ...base,
      chapter,
      verseStart: vs,
      verseEnd: ve,
      verseTyped: String(vs),
      hint: { kind: 'warn', text: `Faixa inválida: ${vs}-${ve}` },
    };
  }
  const typingVerse = ve == null && !/-\s*$/.test(rest) && !/\s$/.test(rest);
  return {
    ...base,
    chapter,
    verseStart: vs,
    verseEnd: ve,
    verseTyped: typingVerse ? String(vs) : '',
    hint: { kind: 'ok', text: formatRef(book, chapter, vs, ve) },
  };
}
