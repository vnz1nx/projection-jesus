import { parseQuery, type AcBook } from '../src/renderer/components/tabs/bibleAutocomplete';

const B = (i: number, a: string, n: string, c: number): AcBook => ({
  book_index: i, book_abbrev: a, book_name: n, chapters_count: c,
});
const books = [
  B(0, 'gn', 'Gênesis', 50), B(17, 'job', 'Jó', 42), B(18, 'sl', 'Salmos', 150),
  B(41, 'jo', 'João', 21), B(45, '1co', '1 Coríntios', 16), B(46, '2co', '2 Coríntios', 13),
  B(65, 'ap', 'Apocalipse', 22),
];
for (const q of ['jo', 'joa', 'jó', '1co', '1 co', 'sl 23', 'sal 23:1-3', 'gn 50', 'gn 51', 'ap 22.21', 'amor de deus', 'João 3,16-18']) {
  const p = parseQuery(q, books);
  console.log(q.padEnd(14), p.stage.padEnd(9), p.suggestions.map((s) => s.book.book_name).join('|').padEnd(28),
    p.book?.book_abbrev ?? '-', p.chapter ?? '-', p.verseStart ?? '-', p.verseEnd ?? '-', '→', p.hint?.kind, p.hint?.text);
}
