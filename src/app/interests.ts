import type { Book, Library } from "./model";

/** Books need this much reading before they count as "started" when comparing how often topics get finished. */
export const STARTED_MIN_MS = 3_600_000;
/** Reading at least this much of a book in a month counts it as one of the books read in parallel that month. */
const PARALLEL_MIN_MS = 30 * 60_000;
const LATE_NIGHT_HOURS = [22, 23, 0, 1];
export const UNSORTED_TOPIC = "Not sorted yet";

/** Fixed colour slot per language, so a language keeps its colour whatever its rank. */
export const LANGUAGE_SLOTS: Record<string, number> = { en: 1, ru: 2, de: 3 };

export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function median(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

export type TopicSummary = {
  name: string;
  fiction: boolean;
  ms: number;
  share: number;
  /** Books in the topic, most read first. */
  books: Book[];
  started: number;
  finished: number;
};

export function topicSummaries(library: Library): TopicSummary[] {
  const listedMs = library.books.reduce((sum, book) => sum + book.totalMs, 0);
  const fiction = new Map(library.topics.map((topic) => [topic.name, topic.fiction]));
  const groups = new Map<string, Book[]>();
  for (const book of library.books) {
    const name = book.topic ?? UNSORTED_TOPIC;
    groups.set(name, [...(groups.get(name) ?? []), book]);
  }

  return [...groups]
    .map(([name, books]) => {
      const ms = books.reduce((sum, book) => sum + book.totalMs, 0);
      const started = books.filter((book) => book.totalMs >= STARTED_MIN_MS);
      return {
        name,
        fiction: fiction.get(name) ?? false,
        ms,
        share: listedMs > 0 ? ms / listedMs : 0,
        books: [...books].sort((left, right) => right.totalMs - left.totalMs),
        started: started.length,
        finished: started.filter((book) => book.finishedOn.length > 0).length
      };
    })
    .filter((topic) => topic.ms > 0)
    .sort((left, right) => right.ms - left.ms);
}

export function fictionShare(topics: TopicSummary[]): number {
  const total = topics.reduce((sum, topic) => sum + topic.ms, 0);
  return total > 0 ? topics.filter((topic) => topic.fiction).reduce((sum, topic) => sum + topic.ms, 0) / total : 0;
}

export type LanguageYear = { year: number; total: number; byLanguage: Record<string, number> };

/** Reading time per language per year, for books with a known language (all listed books). */
export function languagesByYear(library: Library): { languages: string[]; years: LanguageYear[] } {
  const years = new Map<number, LanguageYear>();
  const totals = new Map<string, number>();
  for (const entry of library.entries) {
    if (entry.book < 0) {
      continue;
    }
    const language = library.books[entry.book].language;
    const year = years.get(entry.year) ?? { year: entry.year, total: 0, byLanguage: {} };
    year.total += entry.ms;
    year.byLanguage[language] = (year.byLanguage[language] ?? 0) + entry.ms;
    years.set(entry.year, year);
    totals.set(language, (totals.get(language) ?? 0) + entry.ms);
  }

  return {
    languages: [...totals].sort((left, right) => right[1] - left[1]).map(([language]) => language),
    years: [...years.values()].sort((left, right) => left.year - right.year)
  };
}

function authorKey(name: string): string {
  // First and last word only, in either order: drops patronymics and nicknames ("Brian "Head" Welch").
  const words = name.toLowerCase().split(/\s+/u).filter((word) => !/^["«“']/u.test(word));
  return words.length > 1 ? [words[0], words.at(-1)!].sort().join(" ") : (words[0] ?? "");
}

/** One key per author: spellings in other scripts merge through the dataset's aliases, and an alias key reads "alias:<name>". */
export function authorIdentity(library: Library): (name: string) => string {
  const canonical = new Map<string, string>();
  for (const [name, variants] of Object.entries(library.authorAliases)) {
    for (const variant of [name, ...variants]) {
      canonical.set(authorKey(variant), name);
    }
  }
  return (name) => {
    const key = authorKey(name);
    return canonical.has(key) ? `alias:${canonical.get(key)}` : key;
  };
}

export type AuthorSummary = { name: string; ms: number; books: Book[] };

/** Authors with at least two books, by reading time. */
export function favoriteAuthors(library: Library, limit: number): AuthorSummary[] {
  const identity = authorIdentity(library);

  type AuthorGroup = { names: Map<string, number>; books: Book[]; ms: number };
  const groups = new Map<string, AuthorGroup>();
  for (const book of library.books) {
    const author = book.authors[0];
    if (!author || book.totalMs === 0) {
      continue;
    }
    const key = identity(author);
    const group: AuthorGroup = groups.get(key) ?? { names: new Map(), books: [], ms: 0 };
    group.books.push(book);
    group.ms += book.totalMs;
    group.names.set(author, (group.names.get(author) ?? 0) + book.totalMs);
    groups.set(key, group);
  }

  return [...groups]
    .filter(([, group]) => group.books.length > 1)
    .map(([key, group]) => ({
      // An alias names the author; otherwise the spelling used on the most-read book.
      name: key.startsWith("alias:") ? key.slice(6) : [...group.names].sort((left, right) => right[1] - left[1])[0][0],
      ms: group.ms,
      books: group.books.sort((left, right) => right.totalMs - left.totalMs)
    }))
    .sort((left, right) => right.ms - left.ms)
    .slice(0, limit);
}

/** How many books I typically read in the same month (30+ minutes each). */
export function parallelReading(library: Library): { median: number; shareOfMonthsWithThreePlus: number } {
  const months = new Map<string, Map<number, number>>();
  for (const entry of library.entries) {
    if (entry.book < 0) {
      continue;
    }
    const month = entry.day.slice(0, 7);
    const books = months.get(month) ?? new Map<number, number>();
    books.set(entry.book, (books.get(entry.book) ?? 0) + entry.ms);
    months.set(month, books);
  }
  const counts = [...months.values()].map((books) => [...books.values()].filter((ms) => ms >= PARALLEL_MIN_MS).length);
  return {
    median: median(counts),
    shareOfMonthsWithThreePlus: counts.length > 0 ? counts.filter((count) => count >= 3).length / counts.length : 0
  };
}

export type YearShift = { year: number; ms: number; lateNightShare: number; weekendShare: number; mainLanguage: string | null };

/** Per year: how much of the reading happened late at night and on weekends, and in which language. */
export function yearShifts(library: Library): YearShift[] {
  const { years } = languagesByYear(library);
  return Object.entries(library.habits)
    .filter(([key]) => key !== "all")
    .map(([key, habits]) => {
      const total = habits.hours.flat().reduce((sum, seconds) => sum + seconds, 0);
      const late = habits.hours.reduce((sum, row) => sum + LATE_NIGHT_HOURS.reduce((acc, hour) => acc + row[hour], 0), 0);
      const weekend = [...habits.hours[5], ...habits.hours[6]].reduce((sum, seconds) => sum + seconds, 0);
      const languages = years.find((entry) => entry.year === Number(key))?.byLanguage ?? {};
      const mainLanguage = Object.entries(languages).sort((left, right) => right[1] - left[1])[0]?.[0] ?? null;
      return {
        year: Number(key),
        ms: total * 1000,
        lateNightShare: total > 0 ? late / total : 0,
        weekendShare: total > 0 ? weekend / total : 0,
        mainLanguage
      };
    })
    .filter((entry) => entry.ms > 0)
    .sort((left, right) => left.year - right.year);
}
