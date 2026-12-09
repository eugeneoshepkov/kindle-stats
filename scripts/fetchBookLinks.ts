// Finds each listed book's page on LiveLib (Russian books, Goodreads as a fallback) or Goodreads (the rest) and
// records it in data/raw/book-links.json; `bun run metrics` then puts it on the book as `link`.
// Only books missing from that file are looked up, so links fixed by hand stay. null means "looked, found nothing";
// pass --retry-missing to look those up again. Hidden books are never searched for.
import { join } from "node:path";
import { type LinkCandidate, mainTitle, parseGoodreadsResults, parseLivelibResults, pickMatch, titleScore } from "../src/lib/bookLinks";
import type { ReadingDataset } from "../src/lib/readingDataset";

type BookLinks = { byBookId: Record<string, string | null> };
type Site = { name: string; delayMs: number; search: (query: string) => Promise<LinkCandidate[]> };

const root = join(import.meta.dir, "..");
const linksPath = join(root, "data", "raw", "book-links.json");
const datasetPath = join(root, "data", "processed", "reading.json");
const overridesPath = join(root, "data", "raw", "book-overrides.json");
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9,ru;q=0.8"
};

async function readJson<T>(path: string, fallback: T): Promise<T> {
  const file = Bun.file(path);
  return (await file.exists()) ? ((await file.json()) as T) : fallback;
}

/** A site is limiting requests: its books are left for the next run rather than recorded as missing. */
class RateLimited extends Error {
  constructor(readonly site: string, detail: string) {
    super(`${site} is limiting requests (${detail})`);
  }
}

const goodreads: Site = {
  name: "Goodreads",
  delayMs: 1500,
  async search(query) {
    const response = await fetch(`https://www.goodreads.com/book/auto_complete?format=json&q=${encodeURIComponent(query)}`, { headers: HEADERS, signal: AbortSignal.timeout(20_000) });
    if (response.status === 429 || response.status === 503) throw new RateLimited(this.name, String(response.status));
    if (!response.ok) throw new Error(`Goodreads answered ${response.status}`);
    return parseGoodreadsResults(await response.json());
  }
};

const livelib: Site = {
  name: "LiveLib",
  // LiveLib asks for a captcha after about a hundred quick searches.
  delayMs: 4000,
  async search(query) {
    const response = await fetch(`https://www.livelib.ru/find/books/${encodeURIComponent(query)}`, { headers: HEADERS, redirect: "manual", signal: AbortSignal.timeout(20_000) });
    // Over its limit LiveLib redirects to /service/ratelimitcaptcha; that page would read as "not found".
    if (response.status === 429 || (response.status >= 300 && response.status < 400)) {
      throw new RateLimited(this.name, response.headers.get("location") ?? String(response.status));
    }
    if (!response.ok) throw new Error(`LiveLib answered ${response.status}`);
    return parseLivelibResults(await response.text());
  }
};

const sitesFor = (book: { language: string }) => (book.language === "ru" ? [livelib, goodreads] : [goodreads]);

/**
 * Searches each site in turn by the title without its subtitle, then, unless that already found the exact full
 * title, by the full title; the closer match wins («Пост» alone would otherwise stand in for «Пост: Спастись и
 * сохранить»). A title too common to find on its own ("Will", "War") gets a last search with the author's surname.
 */
async function findLink(book: { title: string; authors: string[]; language: string }): Promise<string | null> {
  const short = mainTitle(book.title);
  const surname = book.authors[0]?.split(/\s+/).at(-1);
  for (const site of sitesFor(book)) {
    const matches: { url: string; score: number }[] = [];
    const tryQuery = async (query: string) => {
      const match = pickMatch(book, await site.search(query));
      await Bun.sleep(site.delayMs);
      if (match) matches.push({ url: match.url, score: titleScore(book.title, match.title) });
    };
    for (const query of new Set([short, book.title])) {
      await tryQuery(query);
      if (matches.some(({ score }) => score === 3)) break;
    }
    if (matches.length === 0 && surname) await tryQuery(`${short} ${surname}`);
    // Stable sort: on equal scores the first search's match stays ahead.
    const best = matches.sort((left, right) => right.score - left.score)[0];
    if (best) return best.url;
  }
  return null;
}

const retryMissing = process.argv.includes("--retry-missing");
const links = await readJson<BookLinks>(linksPath, { byBookId: {} });
const dataset = await readJson<ReadingDataset | null>(datasetPath, null);
if (!dataset) throw new Error("No data/processed/reading.json yet. Run `bun run ingest` first.");
const overrides = await readJson<{ byBookId: Record<string, { hidden?: boolean }> }>(overridesPath, { byBookId: {} });
const hidden = new Set(Object.entries(overrides.byBookId).filter(([, override]) => override.hidden).map(([id]) => id));

const pending = dataset.books.filter((book) => {
  if (hidden.has(book.id)) return false;
  const known = links.byBookId[book.id];
  return known === undefined || (retryMissing && known === null);
});
const minutes = Math.ceil(pending.reduce((total, book) => total + sitesFor(book)[0].delayMs * 2, 0) / 60000);
console.log(`Looking up ${pending.length} of ${dataset.books.length} books (about ${minutes} min).`);

const missing: string[] = [];
const limited = new Set<string>();
let deferred = 0;
for (const [index, book] of pending.entries()) {
  const step = `${String(index + 1).padStart(3)}/${pending.length}`;
  // Don't let a Russian book fall back to Goodreads just because LiveLib is busy.
  if (limited.has(sitesFor(book)[0].name)) {
    deferred += 1;
    continue;
  }
  try {
    const url = await findLink(book);
    links.byBookId[book.id] = url;
    if (!url) missing.push(`${book.title} (${book.authors.join(", ") || "no author"})`);
    console.log(`${step} ${url ? "✓" : "·"} ${book.title}${url ? ` → ${url}` : ""}`);
  } catch (error) {
    // A refused request leaves the book unrecorded, so the next run tries it again.
    console.warn(`${step} ! ${book.title}: ${(error as Error).message}`);
    if (error instanceof RateLimited) {
      limited.add(error.site);
      deferred += 1;
    } else {
      await Bun.sleep(5000);
    }
  }
  await Bun.write(linksPath, JSON.stringify(links, null, 2) + "\n");
}

const found = Object.values(links.byBookId).filter(Boolean).length;
console.log(`\n${found} books have a link. Run \`bun run metrics\` to put them in the dataset.`);
if (deferred > 0) console.log(`${[...limited].join(" and ")} stopped answering; run \`bun run links\` again later for the ${deferred} books left.`);
if (missing.length > 0) console.log(`No confident match this run, so no link:\n  ${missing.join("\n  ")}`);
