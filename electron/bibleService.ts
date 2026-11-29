import { CANONICAL_PT_BOOKS, DatabaseService, normalizeForSearch } from './db';
import type {
  BibleBookInfo,
  BibleBookSuggestion,
  BibleSearchResult,
  BibleVerse,
  ParsedBibleReference,
} from '../src/shared/types';

// Aliases completos PT-BR + EN para busca instantânea estilo Holyrics (ex.: "jo 3 16", "1co 13:4-7", "sl 23")
const BOOK_ALIASES: Record<number, string[]> = {
  0: ['gn', 'gen', 'genesis'],
  1: ['ex', 'exo', 'exodo', 'exodus'],
  2: ['lv', 'lev', 'levitico', 'leviticus'],
  3: ['nm', 'num', 'numeros', 'numbers'],
  4: ['dt', 'deut', 'deuteronomio', 'deuteronomy'],
  5: ['js', 'jos', 'josue', 'joshua'],
  6: ['jz', 'jui', 'juizes', 'judges', 'judg'],
  7: ['rt', 'rut', 'rute', 'ruth'],
  8: ['1sm', '1sam', '1samuel', 'ism', 'isamuel'],
  9: ['2sm', '2sam', '2samuel', 'iism', 'iisamuel'],
  10: ['1rs', '1re', '1reis', '1ki', '1kgs', '1kings', 'irs'],
  11: ['2rs', '2re', '2reis', '2ki', '2kgs', '2kings', 'iirs'],
  12: ['1cr', '1cro', '1cronicas', '1ch', '1chr', '1chronicles'],
  13: ['2cr', '2cro', '2cronicas', '2ch', '2chr', '2chronicles'],
  14: ['ed', 'esd', 'esdras', 'ezr', 'ezra'],
  15: ['ne', 'nee', 'neemias', 'neh', 'nehemiah'],
  16: ['et', 'est', 'ester', 'esther'],
  17: ['job', 'jo_at', 'jo18', 'jó'],
  18: ['sl', 'sal', 'salmo', 'salmos', 'ps', 'psa', 'psalm', 'psalms'],
  19: ['pv', 'pro', 'prov', 'proverbio', 'proverbios', 'proverbs'],
  20: ['ec', 'ecl', 'eclesiastes', 'ecclesiastes'],
  21: ['ct', 'cant', 'canticos', 'cantares', 'cantaresdesalomao', 'song', 'sos'],
  22: ['is', 'isa', 'isaias', 'isaiah'],
  23: ['jr', 'jer', 'jeremias', 'jeremiah'],
  24: ['lm', 'lam', 'lamentacoes', 'lamentations'],
  25: ['ez', 'eze', 'ezequiel', 'ezek', 'ezekiel'],
  26: ['dn', 'dan', 'daniel'],
  27: ['os', 'ose', 'oseias', 'hos', 'hosea'],
  28: ['jl', 'joe', 'joel'],
  29: ['am', 'amo', 'amos'],
  30: ['ob', 'oba', 'obadias', 'obadiah'],
  31: ['jn', 'jon', 'jonas', 'jonah'],
  32: ['mq', 'miq', 'miqueias', 'mic', 'micah'],
  33: ['na', 'nau', 'naum', 'nah', 'nahum'],
  34: ['hc', 'hab', 'habacuque', 'habakkuk'],
  35: ['sf', 'sof', 'sofonias', 'zep', 'zeph', 'zephaniah'],
  36: ['ag', 'age', 'ageu', 'hag', 'haggai'],
  37: ['zc', 'zac', 'zacarias', 'zec', 'zech', 'zechariah'],
  38: ['ml', 'mal', 'malaquias', 'malachi'],
  39: ['mt', 'mat', 'mateus', 'matt', 'matthew'],
  40: ['mc', 'mar', 'marcos', 'mk', 'mark'],
  41: ['lc', 'luc', 'lucas', 'lk', 'luke'],
  42: ['jo', 'joa', 'joao', 'jn_nt', 'john'],
  43: ['at', 'ato', 'atos', 'atosdosapostolos', 'act', 'acts'],
  44: ['rm', 'rom', 'romanos', 'romans'],
  45: ['1co', '1cor', '1corintios', '1corinthians', 'ico'],
  46: ['2co', '2cor', '2corintios', '2corinthians', 'iico'],
  47: ['gl', 'gal', 'galatas', 'galatians'],
  48: ['ef', 'efe', 'efesios', 'eph', 'ephesians'],
  49: ['fp', 'fil', 'filipenses', 'php', 'phil', 'philippians'],
  50: ['cl', 'col', 'colossenses', 'colossians'],
  51: ['1ts', '1tes', '1tessalonicenses', '1th', '1thess', '1thessalonians'],
  52: ['2ts', '2tes', '2tessalonicenses', '2th', '2thess', '2thessalonians'],
  53: ['1tm', '1tim', '1timoteo', '1timothy'],
  54: ['2tm', '2tim', '2timoteo', '2timothy'],
  55: ['tt', 'tit', 'tito', 'titus'],
  56: ['fm', 'flm', 'filemom', 'filemon', 'phm', 'philemon'],
  57: ['hb', 'heb', 'hebreus', 'hebrews'],
  58: ['tg', 'tia', 'tiago', 'jas', 'james'],
  59: ['1pe', '1ped', '1pedro', '1pt', '1pet', '1peter'],
  60: ['2pe', '2ped', '2pedro', '2pt', '2pet', '2peter'],
  61: ['1jo', '1joa', '1joao', '1jn', '1john'],
  62: ['2jo', '2joa', '2joao', '2jn', '2john'],
  63: ['3jo', '3joa', '3joao', '3jn', '3john'],
  64: ['jd', 'jud', 'judas', 'jude'],
  65: ['ap', 'apo', 'apoc', 'apocalipse', 'rev', 'revelation'],
};

// Índices pré-calculados uma única vez no boot (evita normalizeForSearch repetido a cada tecla)
const ALIAS_LOOKUP = new Map<string, number>();
const NORMALIZED_BOOK_ALIASES = new Map<number, string[]>();

for (const [indexStr, aliases] of Object.entries(BOOK_ALIASES)) {
  const index = Number(indexStr);
  const normalizedList: string[] = [];
  for (const alias of aliases) {
    const key = normalizeForSearch(alias).replace(/[^a-z0-9]/g, '');
    if (key) {
      if (!normalizedList.includes(key)) {
        normalizedList.push(key);
      }
      if (!ALIAS_LOOKUP.has(key)) {
        ALIAS_LOOKUP.set(key, index);
      }
    }
  }
  const canonical = CANONICAL_PT_BOOKS[index];
  if (canonical) {
    const abbrevKey = normalizeForSearch(canonical.abbrev).replace(/[^a-z0-9]/g, '');
    const nameKey = normalizeForSearch(canonical.name).replace(/[^a-z0-9]/g, '');
    if (abbrevKey) {
      ALIAS_LOOKUP.set(abbrevKey, index);
      if (!normalizedList.includes(abbrevKey)) normalizedList.push(abbrevKey);
    }
    if (nameKey) {
      ALIAS_LOOKUP.set(nameKey, index);
      if (!normalizedList.includes(nameKey)) normalizedList.push(nameKey);
    }
  }
  NORMALIZED_BOOK_ALIASES.set(index, normalizedList);
}
// Garante "jo" sem acento mapeado para João (42); "jó" com acento é tratado explicitamente em resolveBookIndex/suggestBooks
ALIAS_LOOKUP.set('jo', 42);

interface NormalizedBookEntry {
  book: BibleBookInfo;
  abbrevNorm: string;
  nameNorm: string;
  aliases: string[];
}

const FALLBACK_BOOKS: BibleBookInfo[] = CANONICAL_PT_BOOKS.map((b, idx) => ({
  book_index: idx,
  book_abbrev: b.abbrev,
  book_name: b.name,
  chapters_count: 50,
}));

export class BibleService {
  private normalizedBooksCache = new Map<
    string,
    { sourceRef: BibleBookInfo[]; entries: NormalizedBookEntry[] }
  >();

  constructor(private readonly db: DatabaseService) {}

  public listBooks(versionCode: string): BibleBookInfo[] {
    return this.db.listBibleBooks(versionCode);
  }

  public getChapter(versionCode: string, bookIndex: number, chapter: number): BibleVerse[] {
    return this.db.getBibleChapter(versionCode, bookIndex, chapter);
  }

  public getBookChapterCounts(versionCode: string, bookIndex: number): number[] {
    return this.db.getBookChapterCounts(versionCode, bookIndex);
  }

  public getChapterVerseCount(versionCode: string, bookIndex: number, chapter: number): number {
    return this.db.getChapterVerseCount(versionCode, bookIndex, chapter);
  }

  private getNormalizedBooks(versionCode: string): NormalizedBookEntry[] {
    const dbBooks = this.db.listBibleBooks(versionCode);
    const source = dbBooks.length > 0 ? dbBooks : FALLBACK_BOOKS;
    const cached = this.normalizedBooksCache.get(versionCode);
    if (cached && cached.sourceRef === source) {
      return cached.entries;
    }

    const entries: NormalizedBookEntry[] = source.map((book) => ({
      book,
      abbrevNorm: normalizeForSearch(book.book_abbrev).replace(/[^a-z0-9]/g, ''),
      nameNorm: normalizeForSearch(book.book_name).replace(/[^a-z0-9]/g, ''),
      aliases: NORMALIZED_BOOK_ALIASES.get(book.book_index) ?? [],
    }));
    this.normalizedBooksCache.set(versionCode, { sourceRef: source, entries });
    return entries;
  }

  // Resolve nome/abreviação de livro (ex: "jo", "1 co", "salmos", "jó") para o índice 0..65
  private resolveBookIndex(rawBookToken: string, originalRawToken: string): number | null {
    // Diferencia "Jó" (com acento agudo) de "Jo" (João) quando digitado explicitamente com acento
    if (originalRawToken.trim().toLowerCase() === 'jó') {
      return 17;
    }

    const compact = normalizeForSearch(rawBookToken).replace(/[^a-z0-9]/g, '');
    if (!compact) return null;

    const exact = ALIAS_LOOKUP.get(compact);
    if (exact !== undefined) return exact;

    // Prefixo único (ex: "ge", "co", "filip", "apocal", "1corin")
    if (compact.length >= 2) {
      const matches: number[] = [];
      for (const [alias, idx] of ALIAS_LOOKUP.entries()) {
        if (alias.startsWith(compact) && !matches.includes(idx)) {
          matches.push(idx);
          if (matches.length > 1) break;
        }
      }
      if (matches.length === 1) {
        return matches[0];
      }
    }

    return null;
  }

  /**
   * Parser estilo Holyrics:
   * - "jo 3 16" / "jo 3:16" / "jo 3.16" / "jo 3,16" / "jo3:16" -> João 3:16
   * - "jo 3:16-18" / "jo 3 16 a 18" -> João 3:16-18
   * - "jo 3:16,18" / "jo 3 16, 18-20" -> João 3:16,18 (lista explícita)
   * - "sl 23" -> Salmos 23 (capítulo inteiro)
   * - "1 co 13 4 7" / "1co 13:4-7" -> 1 Coríntios 13:4-7
   */
  public parseReference(query: string): ParsedBibleReference | null {
    const trimmed = query.trim();
    if (!trimmed) return null;

    const match = trimmed.match(
      /^([1-3]?\s*[a-zA-ZÀ-ÿ]+(?:\s+[a-zA-ZÀ-ÿ]+){0,3})\s*(\d+)(.*)$/i
    );
    if (!match) return null;

    const rawBook = match[1];
    const chapter = parseInt(match[2], 10);
    const rawRest = (match[3] ?? '').trim();

    if (!Number.isFinite(chapter) || chapter <= 0) return null;

    const bookIndex = this.resolveBookIndex(rawBook, rawBook);
    if (bookIndex === null) return null;

    let verseStart: number | undefined;
    let verseEnd: number | undefined;
    let verses: number[] | undefined;

    if (rawRest.length > 0) {
      const verseSpec = rawRest.replace(/^[:.,\s]+/, '').trim();
      if (!verseSpec) return null;

      if (verseSpec.includes(',')) {
        const parts = verseSpec.split(',').map((p) => p.trim()).filter(Boolean);
        if (parts.length === 0) return null;
        const collected = new Set<number>();
        for (const part of parts) {
          const partMatch = part.match(/^(\d+)(?:\s*(?:-|a|ate|até)\s*(\d+))?$/i);
          if (!partMatch) return null;
          const start = parseInt(partMatch[1], 10);
          const end = partMatch[2] ? parseInt(partMatch[2], 10) : start;
          if (!Number.isFinite(start) || start <= 0) return null;
          const safeEnd = end >= start ? end : start;
          for (let v = start; v <= safeEnd; v++) {
            collected.add(v);
          }
        }
        const sorted = Array.from(collected).sort((a, b) => a - b);
        verses = sorted;
        verseStart = sorted[0];
        verseEnd = sorted[sorted.length - 1];
      } else {
        const rangeMatch = verseSpec.match(/^(\d+)\s*(?:-|a|ate|até|\s)\s*(\d+)$/i);
        const singleMatch = verseSpec.match(/^(\d+)$/);
        if (rangeMatch) {
          const start = parseInt(rangeMatch[1], 10);
          const end = parseInt(rangeMatch[2], 10);
          if (!Number.isFinite(start) || start <= 0) return null;
          verseStart = start;
          verseEnd = Number.isFinite(end) && end >= start ? end : start;
        } else if (singleMatch) {
          const v = parseInt(singleMatch[1], 10);
          if (!Number.isFinite(v) || v <= 0) return null;
          verseStart = v;
          verseEnd = v;
        } else {
          return null;
        }
      }
    }

    const canonical = CANONICAL_PT_BOOKS[bookIndex];
    return {
      book_index: bookIndex,
      book_abbrev: canonical?.abbrev ?? `b${bookIndex + 1}`,
      book_name: canonical?.name ?? rawBook,
      chapter,
      verseStart,
      verseEnd,
      ...(verses ? { verses } : {}),
    };
  }

  public suggestBooks(versionCode: string, query: string, limit = 8): BibleBookSuggestion[] {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const bookMatch = trimmed.match(/^([1-3]?\s*[a-zA-ZÀ-ÿ]+(?:\s+[a-zA-ZÀ-ÿ]+){0,3})/);
    if (!bookMatch) return [];

    const rawBook = bookMatch[1].trim();
    const compact = normalizeForSearch(rawBook).replace(/[^a-z0-9]/g, '');
    if (!compact) return [];

    const entries = this.getNormalizedBooks(versionCode);
    const isExplicitJob = rawBook.toLowerCase() === 'jó';
    const scored: Array<{ score: number; suggestion: BibleBookSuggestion }> = [];

    for (const entry of entries) {
      const { book, abbrevNorm, nameNorm, aliases } = entry;

      let score = 0;
      let matchedAlias: string | undefined;

      if (isExplicitJob && book.book_index === 17) {
        score = 120;
        matchedAlias = 'jó';
      } else if (!isExplicitJob && compact === 'jo' && book.book_index === 42) {
        // Sem acento ("jo"), prioriza João (42) acima de Jó (17) mesmo quando a tradução usa abbrev "jó"
        score = 110;
        matchedAlias = book.book_abbrev;
      } else if (!isExplicitJob && compact === 'jo' && book.book_index === 17) {
        score = 95;
        matchedAlias = book.book_abbrev;
      } else if (abbrevNorm === compact || nameNorm === compact || aliases.includes(compact)) {
        score = 100;
        matchedAlias = abbrevNorm === compact ? book.book_abbrev : compact;
      } else if (abbrevNorm.startsWith(compact) || nameNorm.startsWith(compact)) {
        score = 80;
        matchedAlias = abbrevNorm.startsWith(compact) ? book.book_abbrev : book.book_name;
      } else {
        const prefixAlias = aliases.find((a) => a.startsWith(compact));
        if (prefixAlias) {
          score = 65;
          matchedAlias = prefixAlias;
        } else if (
          compact.length >= 2 &&
          (nameNorm.includes(compact) || aliases.some((a) => a.includes(compact)))
        ) {
          score = 40;
          matchedAlias = book.book_abbrev;
        }
      }

      if (score > 0) {
        scored.push({
          score,
          suggestion: {
            book_index: book.book_index,
            book_abbrev: book.book_abbrev,
            book_name: book.book_name,
            chapters_count: book.chapters_count,
            matchedAlias,
          },
        });
      }
    }

    scored.sort((a, b) => b.score - a.score || a.suggestion.book_index - b.suggestion.book_index);
    return scored.slice(0, Math.max(1, limit)).map((item) => item.suggestion);
  }

  public search(versionCode: string, query: string, limit = 60): BibleSearchResult {
    const trimmed = query.trim();
    if (!trimmed) {
      return {
        mode: 'text',
        query: trimmed,
        versionCode,
        parsedReference: null,
        verses: [],
      };
    }

    const parsed = this.parseReference(trimmed);
    if (parsed) {
      let verses = this.db.getBibleVerseRange(
        versionCode,
        parsed.book_index,
        parsed.chapter,
        parsed.verseStart,
        parsed.verseEnd
      );

      if (parsed.verses && parsed.verses.length > 0) {
        const allowed = new Set(parsed.verses);
        verses = verses.filter((v) => allowed.has(v.verse));
      }

      // Atualiza nome real do livro conforme a versão instalada (ex.: inglês na KJV)
      if (verses.length > 0) {
        parsed.book_name = verses[0].book_name;
        parsed.book_abbrev = verses[0].book_abbrev;
      }

      return {
        mode: 'reference',
        query: trimmed,
        versionCode,
        parsedReference: parsed,
        verses,
      };
    }

    const normalized = normalizeForSearch(trimmed);
    const verses = this.db.searchBibleText(versionCode, normalized, limit);
    return {
      mode: 'text',
      query: trimmed,
      versionCode,
      parsedReference: null,
      verses,
    };
  }
}
