/**
 * Finding each book's page on Goodreads (English, German and the rest) or LiveLib (Russian), for the link in the
 * book panel. `scripts/fetchBookLinks.ts` runs the searches; this module parses the results and picks a match.
 * A result counts only when its title and an author both agree with the book, so an unsure lookup gives no link,
 * never a wrong one.
 */

export type LinkCandidate = { url: string; title: string; authors: string[]; ratings: number };

const SITE_NAMES: [RegExp, string][] = [
  [/(^|\.)goodreads\.com$/, "Goodreads"],
  [/(^|\.)livelib\.ru$/, "LiveLib"],
  [/(^|\.)litres\.ru$/, "Litres"]
];

/** "Goodreads", "LiveLib", ... for a link's button; the host name for sites added by hand. */
export function linkSiteName(url: string): string {
  const host = new URL(url).hostname.replace(/^www\./, "");
  return SITE_NAMES.find(([pattern]) => pattern.test(host))?.[1] ?? host;
}

/** Lower case, no accents or punctuation: "Ёлка: Сказка!" and "елка сказка" compare equal. */
export function normalizeText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** The title without its subtitle or series: "Bad Blood: Secrets and Lies" and "Bad Blood (The Naturals, #4)" give "Bad Blood". */
export function mainTitle(title: string): string {
  return title.split(/\s*[:(]|\.\s|\s[—–-]\s/)[0].trim() || title;
}

const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "i", к: "k", л: "l", м: "m", н: "n",
  о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y",
  ь: "", э: "e", ю: "yu", я: "ya"
};

/** Latin letters for a Cyrillic name, loosely, so "Хаффнер" and "Haffner" can be compared. */
function latin(text: string): string {
  return Array.from(normalizeText(text), (letter) => TRANSLIT[letter] ?? letter).join("");
}

function editDistance(left: string, right: string): number {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= right.length; j += 1) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[right.length];
}

/** Each author's surname (the last word of the name), in Latin letters. */
function surnames(authors: string[]): string[] {
  return authors.map((name) => latin(name).split(" ").filter((word) => word.length > 1).at(-1) ?? "").filter(Boolean);
}

/** Whether one of the book's authors appears among the result's, allowing for transliteration ("Kurilov", "Курилов"). */
export function authorsMatch(bookAuthors: string[], candidateAuthors: string[]): boolean {
  const theirs = candidateAuthors.flatMap((name) => latin(name).split(" "));
  return surnames(bookAuthors).some((surname) =>
    theirs.some((word) => word === surname || (surname.length >= 6 && editDistance(word, surname) <= 2))
  );
}

/**
 * 3 when the full titles agree, 2 when the titles without subtitles do, 1 when one is the other plus more words,
 * 0 otherwise. The difference between 3 and 2 tells «Пост» from «Пост: Спастись и сохранить».
 */
export function titleScore(bookTitle: string, candidateTitle: string): number {
  if (normalizeText(bookTitle) && normalizeText(bookTitle) === normalizeText(candidateTitle)) return 3;
  const ours = normalizeText(mainTitle(bookTitle));
  const theirs = normalizeText(mainTitle(candidateTitle));
  if (!ours || !theirs) return 0;
  if (ours === theirs) return 2;
  return theirs.startsWith(`${ours} `) || ours.startsWith(`${theirs} `) ? 1 : 0;
}

/** Summaries, study guides and workbooks borrow a book's title and author; they are never the book. */
const SPIN_OFF = /\b(summary|study guide|analysis of|workbook|conversation starters|sparknotes|quicklet)\b|саммари|краткое содержание|конспект/i;

/**
 * The result that is this book: title and author agree, not a spin-off; among those, the closest title and then
 * the most ratings (the main edition, with the reviews). Null when nothing qualifies.
 */
export function pickMatch(book: { title: string; authors: string[] }, candidates: LinkCandidate[]): LinkCandidate | null {
  if (book.authors.length === 0) return null;
  const scored = candidates
    .filter((candidate) => !SPIN_OFF.test(candidate.title))
    .map((candidate) => ({ candidate, score: titleScore(book.title, candidate.title) }))
    .filter(({ candidate, score }) => score > 0 && authorsMatch(book.authors, candidate.authors));
  scored.sort((left, right) => right.score - left.score || right.candidate.ratings - left.candidate.ratings);
  return scored[0]?.candidate ?? null;
}

type GoodreadsResult = { bookUrl?: string; bookTitleBare?: string; title?: string; ratingsCount?: number; author?: { name?: string } };

/** Results of Goodreads' search suggestions (`/book/auto_complete?format=json&q=`). */
export function parseGoodreadsResults(results: GoodreadsResult[]): LinkCandidate[] {
  return results
    .filter((result) => result.bookUrl)
    .map((result) => ({
      url: new URL(result.bookUrl!.split("?")[0], "https://www.goodreads.com").href,
      title: result.bookTitleBare ?? result.title ?? "",
      authors: result.author?.name ? [result.author.name.replace(/\s+/g, " ")] : [],
      ratings: result.ratingsCount ?? 0
    }));
}

const ENTITIES: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", laquo: "«", raquo: "»", mdash: "—", ndash: "–" };

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[\da-f]+|\w+);/gi, (entity, code: string) => {
    if (code.startsWith("#")) {
      const value = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(value) ? String.fromCodePoint(value) : entity;
    }
    return ENTITIES[code.toLowerCase()] ?? entity;
  });
}

/** Results of LiveLib's book search page (`/find/books/<query>`): one block per book, with its readers' rating count. */
export function parseLivelibResults(html: string): LinkCandidate[] {
  return html
    .split('class="object-wrapper object-edition')
    .slice(1)
    .flatMap((block) => {
      const path = block.match(/data-link="(\/book\/\d+[^"]*)"/)?.[1];
      const title = block.match(/class="title">([^<]+)</)?.[1];
      if (!path || !title) return [];
      const authors = [...block.matchAll(/class="description"[^>]*title="([^"]+)"/g)].map((match) => decodeEntities(match[1]));
      const ratings = Number(block.match(/\((\d+)\s+читател/)?.[1] ?? 0);
      return [{ url: `https://www.livelib.ru${path}`, title: decodeEntities(title).trim(), authors, ratings }];
    });
}
