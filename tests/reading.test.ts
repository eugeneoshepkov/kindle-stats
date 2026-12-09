import { describe, expect, test } from "bun:test";
import { buildLibrary } from "../src/app/model";
import { daysInclusive, monthlySeries, rollingFourWeeks, streaks, summarize, topBooks, wrapped2026 } from "../src/app/stats";
import {
  buildReadingDataset,
  selectReadingSessions,
  toPublicDataset,
  type DatasetBook,
  type ReadingDataset
} from "../src/lib/readingDataset";
import type { NormalizedBook, NormalizedReadingSession } from "../src/lib/types";

const MINUTE = 60_000;
const VIENNA = "Europe/Vienna";

function normalizedSession(overrides: Partial<NormalizedReadingSession>): NormalizedReadingSession {
  return {
    id: "s",
    bookId: "asin:A",
    source: "readingInsights",
    startTime: "2026-01-01T10:00:00.000Z",
    endTime: null,
    durationMs: 10 * MINUTE,
    marketplace: null,
    deviceFamily: null,
    contentType: null,
    pageFlips: null,
    ...overrides
  };
}

function normalizedBook(id: string): NormalizedBook {
  return {
    id,
    title: id,
    asin: null,
    isbn: null,
    personalDocumentId: null,
    nonAsinId: null,
    authors: [],
    seriesTitle: null,
    seriesAuthor: null,
    genres: [],
    tags: [],
    ownershipTypes: [],
    resourceType: null,
    contentType: null,
    marketplace: null,
    isPersonalDocument: false,
    coverUrl: null,
    coverSource: null
  };
}

function build(sessions: Array<Partial<NormalizedReadingSession>>, extra: Partial<Parameters<typeof buildReadingDataset>[0]> = {}) {
  const bookIds = [...new Set(sessions.map((session) => session.bookId ?? "asin:A"))];
  return buildReadingDataset({
    books: bookIds.map(normalizedBook),
    sessions: sessions.map(normalizedSession),
    completions: [],
    annotations: [],
    timeZone: VIENNA,
    ...extra
  });
}

function datasetBook(id: string, finishedOn: string[] = []): DatasetBook {
  return { id, title: id, authors: [], coverUrl: null, seriesTitle: null, genres: [], finishedOn, highlights: 0, sittings: 0, topic: null, language: "en" };
}

/** A dataset from [bookIndex, day, minutes] rows, as the pipeline would emit it. */
function dataset(books: DatasetBook[], rows: Array<[number, string, number]>, lastDay?: string): ReadingDataset {
  const days = rows.map(([, day]) => day).sort();
  const firstDay = days[0];
  return {
    version: 3,
    generatedAt: "2026-10-05T00:00:00.000Z",
    timeZone: VIENNA,
    firstDay,
    lastDay: lastDay ?? days.at(-1)!,
    books,
    days: rows.map(([book, day, minutes]) => [book, daysInclusive(firstDay, day) - 1, minutes * 60]),
    habits: {},
    topics: [],
    authorAliases: {}
  };
}

describe("selectReadingSessions", () => {
  test("uses Reading Insights and ignores the duplicate device log for the same period", () => {
    const selected = selectReadingSessions([
      normalizedSession({ id: "insights", startTime: "2026-01-01T10:00:00.000Z" }),
      normalizedSession({ id: "device-duplicate", source: "deviceReadingSession", startTime: "2026-01-01T10:00:00.000Z" }),
      normalizedSession({ id: "device-later", source: "deviceReadingSession", startTime: "2026-01-02T10:00:00.000Z" })
    ]);

    expect(selected.map((session) => session.id)).toEqual(["insights", "device-later"]);
  });

  test("drops untimed and zero-length sessions, and falls back to the device log alone", () => {
    const selected = selectReadingSessions([
      normalizedSession({ id: "zero", source: "deviceReadingSession", durationMs: 0 }),
      normalizedSession({ id: "untimed", source: "deviceReadingSession", startTime: null }),
      normalizedSession({ id: "device", source: "deviceReadingSession" })
    ]);

    expect(selected.map((session) => session.id)).toEqual(["device"]);
  });
});

describe("buildReadingDataset", () => {
  test("dedupes finish dates and counts only highlights on books with enough reading", () => {
    const result = buildReadingDataset({
      books: [normalizedBook("asin:A"), normalizedBook("asin:B"), normalizedBook("asin:Unread")],
      sessions: [normalizedSession({ bookId: "asin:A", startTime: "2026-01-01T10:00:00.000Z", durationMs: 30 * MINUTE })],
      completions: [
        { bookId: "asin:A", completedAt: "2026-01-05T00:00:00Z", source: "readingInsights" },
        { bookId: "asin:A", completedAt: "2026-01-05T18:00:00Z", source: "autoMarkAsRead" },
        { bookId: "asin:B", completedAt: "2025-03-01T00:00:00Z", source: "readingInsights" }
      ],
      annotations: [
        { bookId: "asin:A", annotationType: "kindle.highlight", noteCount: 0, highlightCount: 0, lastUpdatedAt: null },
        { bookId: "asin:A", annotationType: "kindle.last_read", noteCount: 0, highlightCount: 0, lastUpdatedAt: null }
      ],
      timeZone: VIENNA
    });

    expect(result.books.map((book) => book.id)).toEqual(["asin:A"]);
    expect(result.books[0].finishedOn).toEqual(["2026-01-05"]);
    expect(result.books[0].highlights).toBe(1);
    expect(result.days).toEqual([[0, 0, 1800]]);
    expect(result.firstDay).toBe("2026-01-01");
  });

  test("drops a book below 20 minutes from the library, overview and habits even when Kindle marks it finished", () => {
    const sample = { bookId: "sample", startTime: "2026-01-03T10:00:00Z", durationMs: 20 * MINUTE - 1 };
    const result = build([
      { bookId: "kept", durationMs: 25 * MINUTE },
      sample,
      { ...sample, source: "deviceReadingSession" }
    ], {
      completions: [{ bookId: "sample", completedAt: sample.startTime, source: "readingInsights" }],
      annotations: [{ bookId: "sample", annotationType: "kindle.highlight", noteCount: 0, highlightCount: 0, lastUpdatedAt: null }]
    });

    expect(result.books.map(({ id, highlights }) => [id, highlights])).toEqual([["kept", 0]]);
    expect(result.days).toEqual([[0, 0, 25 * 60]]);
    expect(summarize(buildLibrary(result), { kind: "all" })).toMatchObject({
      totalMs: 25 * MINUTE, readingDays: 1, finished: 0
    });
    expect(result.habits.all.hours.flat().reduce((sum, seconds) => sum + seconds, 0)).toBe(25 * 60);
    expect(result.habits.all.sittingCount).toBe(1);
  });

  test("attributes reading to the reader's local day and hour, in winter and summer time", () => {
    const result = build([
      // 23:30 UTC on Jan 5 is 00:30 on Tuesday Jan 6 in Vienna (UTC+1).
      { startTime: "2026-01-05T23:30:00.000Z", durationMs: 20 * MINUTE },
      // 19:10 UTC on Jul 6 is 21:10 on Monday in Vienna (UTC+2).
      { startTime: "2026-07-06T19:10:00.000Z", durationMs: 20 * MINUTE }
    ]);

    expect(result.firstDay).toBe("2026-01-06");
    expect(result.lastDay).toBe("2026-07-06");
    expect(result.days.map(([, offset]) => offset)).toEqual([0, 181]);
    expect(result.habits.all.hours[1][0]).toBe(1200);
    expect(result.habits.all.hours[0][21]).toBe(1200);
    expect(result.habits["2026"].hours[0][21]).toBe(1200);
  });

  test("splits a session across the hours it spans and merges nearby fragments into sittings", () => {
    const result = build([
      // 20:40 UTC is 21:40 in Vienna; 40 minutes run into the next hour.
      { startTime: "2026-01-05T20:40:00.000Z", durationMs: 40 * MINUTE },
      // Starts 5 minutes after the first ends: same sitting.
      { startTime: "2026-01-05T21:25:00.000Z", durationMs: 10 * MINUTE },
      { startTime: "2026-01-06T20:00:00.000Z", durationMs: 2 * MINUTE }
    ]);

    expect(result.habits.all.hours[0][21]).toBe(20 * 60);
    expect(result.habits.all.hours[0][22]).toBe(30 * 60);
    expect(result.habits.all.sittingCount).toBe(2);
    expect(result.habits.all.longestSittingSeconds).toBe(50 * 60);
    expect(result.habits.all.sittingBins.map(([count]) => count)).toEqual([1, 0, 0, 1, 0]);
    expect(result.books[0].sittings).toBe(2);
  });
});

describe("duplicates and exclusions", () => {
  test("keeps exactly 20 minutes across a canonical book and its duplicate, and drops excluded books", () => {
    const result = buildReadingDataset({
      books: [normalizedBook("doc:MAIN"), normalizedBook("asin:COPY"), normalizedBook("doc:JUNK")],
      sessions: [
        normalizedSession({ bookId: "doc:MAIN", startTime: "2026-01-01T10:00:00.000Z", durationMs: 12 * MINUTE }),
        normalizedSession({ bookId: "asin:COPY", startTime: "2026-01-02T10:00:00.000Z", durationMs: 8 * MINUTE }),
        normalizedSession({ bookId: "doc:JUNK", startTime: "2026-01-02T11:00:00.000Z", durationMs: 25 * MINUTE })
      ],
      completions: [{ bookId: "asin:COPY", completedAt: "2026-01-02T00:00:00Z", source: "readingInsights" }],
      annotations: [],
      timeZone: VIENNA,
      canonicalIds: new Map([
        ["asin:COPY", "doc:MAIN"],
        ["doc:JUNK", null]
      ])
    });

    expect(result.books.map((book) => [book.id, book.finishedOn])).toEqual([["doc:MAIN", ["2026-01-02"]]]);
    expect(result.days).toEqual([
      [0, 0, 12 * 60],
      [0, 1, 8 * 60]
    ]);
  });
});

describe("mistaken finish marks", () => {
  test("ignores Kindle's finished mark for books listed as not finished", () => {
    const result = buildReadingDataset({
      books: [normalizedBook("doc:OPENED_AT_END"), normalizedBook("doc:REALLY_DONE")],
      sessions: [
        normalizedSession({ bookId: "doc:OPENED_AT_END", startTime: "2026-09-21T18:00:00.000Z", durationMs: 25 * MINUTE }),
        normalizedSession({ bookId: "doc:REALLY_DONE", startTime: "2026-09-21T19:00:00.000Z", durationMs: 25 * MINUTE })
      ],
      completions: [
        { bookId: "doc:OPENED_AT_END", completedAt: "2026-09-21T00:00:00Z", source: "readingInsights" },
        { bookId: "doc:REALLY_DONE", completedAt: "2026-09-21T00:00:00Z", source: "readingInsights" }
      ],
      annotations: [],
      timeZone: VIENNA,
      notFinishedIds: new Set(["doc:OPENED_AT_END"])
    });

    expect(result.books.map((book) => [book.id, book.finishedOn])).toEqual([
      ["doc:OPENED_AT_END", []],
      ["doc:REALLY_DONE", ["2026-09-21"]]
    ]);
  });

  test("records the day I stopped a book only on that book", () => {
    const result = buildReadingDataset({
      books: [normalizedBook("doc:DROPPED"), normalizedBook("doc:STILL_GOING")],
      sessions: [
        normalizedSession({ bookId: "doc:DROPPED", startTime: "2026-09-21T18:00:00.000Z", durationMs: 25 * MINUTE }),
        normalizedSession({ bookId: "doc:STILL_GOING", startTime: "2026-09-21T19:00:00.000Z", durationMs: 25 * MINUTE })
      ],
      completions: [],
      annotations: [],
      timeZone: VIENNA,
      stoppedOnByBook: new Map([["doc:DROPPED", "2026-09-22"]])
    });

    expect(result.books.map((book) => [book.id, book.stoppedOn])).toEqual([
      ["doc:DROPPED", "2026-09-22"],
      ["doc:STILL_GOING", undefined]
    ]);
    expect("stoppedOn" in result.books[1]).toBe(false);
  });
});

describe("toPublicDataset", () => {
  test("drops hidden books but keeps their time, and replaces Amazon ids", () => {
    const original = dataset(
      [datasetBook("asin:SECRET", ["2026-01-02"]), datasetBook("doc:PUBLIC")],
      [
        [0, "2026-01-01", 30],
        [1, "2026-01-01", 10],
        [1, "2026-01-02", 20]
      ]
    );
    const published = toPublicDataset(original, new Set(["asin:SECRET"]));

    expect(published.books.map((book) => [book.id, book.title])).toEqual([["b1", "doc:PUBLIC"]]);
    expect(published.days).toEqual([
      [-1, 0, 1800],
      [0, 0, 600],
      [0, 1, 1200]
    ]);

    const library = buildLibrary(published);
    expect(summarize(library, { kind: "all" }).totalMs).toBe(60 * MINUTE);
    expect(summarize(library, { kind: "all" }).finished).toBe(0);
    expect(topBooks(library, library.entries, 5).map(({ book }) => book.id)).toEqual(["b1"]);
  });
});

describe("buildLibrary statuses", () => {
  test("separates reading, finished and unfinished books", () => {
    const library = buildLibrary(
      dataset(
        [datasetBook("reading"), datasetBook("just-finished", ["2026-09-20"]), datasetBook("rereading", ["2025-01-10"]), datasetBook("abandoned")],
        [
          [0, "2026-09-30", 20],
          [1, "2026-09-19", 60],
          // Reopened briefly after finishing: still finished.
          [1, "2026-09-25", 5],
          [2, "2026-09-28", 45],
          [3, "2026-03-01", 90]
        ],
        "2026-10-01"
      )
    );

    expect(library.books.map((book) => [book.id, book.status])).toEqual([
      ["reading", "reading"],
      ["just-finished", "finished"],
      ["rereading", "reading"],
      ["abandoned", "unfinished"]
    ]);
    expect(library.years).toEqual([2026, 2025]);
  });

  test("keeps a book I stopped out of reading until I read it after the stop", () => {
    const library = buildLibrary(
      dataset(
        [
          { ...datasetBook("dropped"), stoppedOn: "2026-09-30" },
          { ...datasetBook("picked-up-again"), stoppedOn: "2026-09-20" },
          { ...datasetBook("dropped-reread", ["2025-01-10"]), stoppedOn: "2026-09-30" }
        ],
        [
          [0, "2026-09-28", 40],
          [1, "2026-09-15", 40],
          [1, "2026-09-25", 10],
          [2, "2026-09-28", 45]
        ],
        "2026-10-01"
      )
    );

    expect(library.books.map((book) => [book.id, book.status])).toEqual([
      ["dropped", "unfinished"],
      ["picked-up-again", "reading"],
      ["dropped-reread", "finished"]
    ]);
  });
});

describe("streaks", () => {
  test("finds the longest run and keeps a run that ended yesterday alive", () => {
    const result = streaks(["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-10", "2026-01-11"], "2026-01-12");
    expect(result.longest).toEqual({ length: 3, start: "2026-01-01", end: "2026-01-03" });
    expect(result.current).toEqual({ length: 2, start: "2026-01-10", end: "2026-01-11" });
  });

  test("has no current streak after a missed day", () => {
    expect(streaks(["2026-01-01"], "2026-01-03").current).toBeNull();
  });

  test("counts calendar days across a daylight saving change", () => {
    expect(daysInclusive("2026-03-28", "2026-03-30")).toBe(3);
    expect(streaks(["2026-03-28", "2026-03-29", "2026-03-30"]).longest?.length).toBe(3);
  });
});

describe("period summaries", () => {
  test("Wrapped ranks reading within 2026 and stops at the snapshot's coverage", () => {
    const source = dataset(
      [datasetBook("long-last-year", ["2025-12-31", "2026-01-02", "2026-02-02"]), datasetBook("winner"), datasetBook("hidden", ["2026-01-01"])],
      [
        [0, "2025-12-31", 300],
        [0, "2026-01-01", 20],
        [2, "2026-01-02", 90],
        [1, "2026-01-02", 30],
        [1, "2026-02-01", 60]
      ]
    );
    const result = wrapped2026(buildLibrary(toPublicDataset(source, new Set(["hidden"]))));
    expect(result).toMatchObject({
      start: "2026-01-01", end: "2026-02-01", totalMs: 200 * MINUTE, readingDays: 3, finished: 1,
      longestStreak: { start: "2026-01-01", end: "2026-01-02", length: 2 },
      months: [{ key: "2026-01", value: 140 * MINUTE }, { key: "2026-02", value: 60 * MINUTE }],
      peakMonth: { key: "2026-01", value: 140 * MINUTE }
    });
    expect(result?.days).toHaveLength(32);
    expect(result?.days.slice(0, 3)).toEqual([
      { day: "2026-01-01", ms: 20 * MINUTE }, { day: "2026-01-02", ms: 120 * MINUTE }, { day: "2026-01-03", ms: 0 }
    ]);
    expect(result?.peakDay).toMatchObject({ day: "2026-01-02", ms: 120 * MINUTE, topBook: { book: { title: "winner" }, ms: 30 * MINUTE } });
    expect(result?.languages).toEqual([{ language: "en", ms: 110 * MINUTE, share: 1, previousShare: null }]);
    expect(result?.topBooks.map(({ book, ms }) => [book.title, ms])).toEqual([["winner", 90 * MINUTE], ["long-last-year", 20 * MINUTE]]);
  });

  test("Wrapped compares listed reading across the same dates and finds a local window spanning midnight", () => {
    const source = dataset([datasetBook("english"), { ...datasetBook("german"), language: "de" }], [
      [0, "2025-01-01", 20], [1, "2025-01-03", 60], [0, "2025-11-02", 300],
      [0, "2026-01-01", 90], [1, "2026-01-01", 30], [-1, "2026-02-01", 120]
    ]);
    const hours = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
    hours[0][23] = 30;
    hours[1][0] = 40;
    hours[3][1] = 20;
    hours[6][11] = 10;
    source.habits = { "2026": { hours, sittingCount: 0, medianSittingSeconds: 0, longestSittingSeconds: 0, sittingBins: [] } };

    const result = wrapped2026(buildLibrary(source));
    expect(result?.languages).toEqual([
      { language: "en", ms: 90 * MINUTE, share: 0.75, previousShare: 0.25 },
      { language: "de", ms: 30 * MINUTE, share: 0.25, previousShare: 0.75 }
    ]);
    expect(result?.peakDay?.day).toBe("2026-01-01");
    expect(result?.peakHours).toMatchObject({ startHour: 23, endHour: 2, ms: 90_000, share: 0.9 });
    expect(result?.peakHours?.hourlyMs).toHaveLength(24);
    expect(result?.peakHours?.hourlyMs[0]).toBe(40_000);
  });

  test("Wrapped picks the earliest strongest seven calendar days and includes unlisted time", () => {
    const source = dataset([datasetBook("book")], [
      [0, "2025-12-31", 1_000], [0, "2026-01-01", 5], [0, "2026-01-08", 30], [-1, "2026-01-10", 60]
    ], "2026-01-18");
    const week = wrapped2026(buildLibrary(source))?.peakWeek;
    expect(week).toMatchObject({ start: "2026-01-04", end: "2026-01-10", ms: 90 * MINUTE });
    expect(week?.days.map(({ ms }) => ms / MINUTE)).toEqual([0, 0, 0, 0, 30, 0, 60]);
    const noReading = dataset([datasetBook("finished", ["2026-01-03"])], [[0, "2025-12-31", 20]], "2026-01-12");
    expect(wrapped2026(buildLibrary(noReading))?.peakWeek).toBeNull();
  });

  test("Wrapped counts distinct 2026 dates per listed book, breaking ties by time then ID", () => {
    const source = dataset([datasetBook("z"), datasetBook("b"), datasetBook("long"), datasetBook("a")], [
      [0, "2025-12-30", 50], [0, "2026-02-01", 30], [0, "2026-02-05", 30],
      [1, "2026-02-04", 10], [1, "2026-02-02", 30], [1, "2026-02-04", 20],
      [2, "2026-02-01", 500], [2, "2026-02-05", 0],
      [3, "2026-02-01", 15], [3, "2026-02-05", 20],
      [-1, "2026-02-01", 70], [-1, "2026-02-02", 70], [-1, "2026-02-03", 70]
    ]);
    expect(wrapped2026(buildLibrary(source))?.mostReadDaysBook).toMatchObject({
      book: { id: "b" }, readingDays: 2, ms: 60 * MINUTE, firstRead: "2026-02-02", lastRead: "2026-02-04"
    });
  });

  test("Wrapped compares the same dates in 2025, times each finish and counts new authors", () => {
    const book = (id: string, author: string, finishedOn: string[] = []) => ({ ...datasetBook(id, finishedOn), authors: [author] });
    const source = dataset([
      book("quick", "Ann Lee", ["2026-01-03"]),
      book("reread", "Bo Ray", ["2025-06-01", "2026-01-20"]),
      book("set-aside", "Ann Lee"),
      book("current", "Cy Do"),
      book("resumed", "Bo Ray", ["2026-02-25"])
    ], [
      [1, "2025-01-01", 30], [1, "2025-02-10", 30], [1, "2025-06-01", 20],
      [0, "2026-01-02", 60], [0, "2026-01-03", 120],
      [1, "2026-01-05", 10], [1, "2026-01-20", 20],
      [2, "2026-01-10", 30], [3, "2026-02-20", 25],
      [4, "2025-12-01", 30], [4, "2026-02-24", 10], [4, "2026-02-25", 10]
    ], "2026-02-28");
    const result = wrapped2026(buildLibrary(source))!;

    expect(result.previous).toMatchObject({ start: "2025-01-01", end: "2025-02-28", totalMs: 60 * MINUTE, readingDays: 2, finished: 0 });
    expect(result).toMatchObject({ totalMs: 285 * MINUTE, readingDays: 8, finished: 3 });
    expect(result.pace).toMatchObject({
      fastest: { book: { id: "quick" }, start: "2026-01-02", days: 2, readingDays: 2, ms: 180 * MINUTE, msPerReadingDay: 90 * MINUTE },
      binge: { book: { id: "quick" } },
      // The re-read is timed from its first day after the 2025 finish; "resumed" restarts after 84 days away, so it isn't slowest.
      slowest: { book: { id: "reread" }, start: "2026-01-05", finish: "2026-01-20", days: 16, readingDays: 2, ms: 30 * MINUTE }
    });
    // The shelf counts all reading since the previous finish, so "resumed" keeps its December session.
    expect(result.finishedBooks.map(({ book, date, ms }) => [book.id, date, ms])).toEqual([
      ["quick", "2026-01-03", 180 * MINUTE], ["reread", "2026-01-20", 30 * MINUTE], ["resumed", "2026-02-25", 50 * MINUTE]
    ]);
    expect(result.longestBreak).toEqual({ start: "2026-01-21", end: "2026-02-19", length: 30 });
    expect(result.dayLengths).toEqual({ medianMs: 22.5 * MINUTE, hourOrMore: 2, twoHoursOrMore: 1 });
    expect(result.discovery).toEqual({
      authors: 3,
      newAuthors: [{ name: "Ann Lee", ms: 210 * MINUTE }, { name: "Cy Do", ms: 25 * MINUTE }],
      started: 3, finished: 1, reading: 1, setAside: 1, stopped: 0
    });
    // Marking the current book as stopped moves it to set aside, though I opened it eight days earlier.
    const dropped = { ...source, books: source.books.map((entry) => (entry.id === "current" ? { ...entry, stoppedOn: "2026-02-27" } : entry)) };
    expect(wrapped2026(buildLibrary(dropped))!.discovery).toMatchObject({ reading: 0, setAside: 2, stopped: 1 });
  });

  test("Wrapped handles a year without reading and a recap with only unlisted time", () => {
    const source = dataset([datasetBook("earlier")], [[0, "2025-12-31", 25]], "2026-02-15");
    expect(wrapped2026(buildLibrary(source))).toBeNull();
    const unlisted = wrapped2026(buildLibrary(dataset([], [[-1, "2026-04-03", 30]])));
    expect(unlisted).toMatchObject({
      start: "2026-04-03", end: "2026-04-03", topBooks: [], totalMs: 30 * MINUTE, readingDays: 1,
      peakDay: { day: "2026-04-03", ms: 30 * MINUTE, topBook: null }, peakHours: null, languages: [],
      peakWeek: null, mostReadDaysBook: null
    });
  });

  test("compares adjacent four-week windows, counting shared dates once and including unlisted reading", () => {
    const library = buildLibrary(dataset([datasetBook("a")], [
      [0, "2026-09-23", 100],
      [0, "2026-09-24", 20],
      [0, "2026-10-21", 30],
      [-1, "2026-10-21", 10],
      [-1, "2026-10-22", 15],
      [0, "2026-11-18", 25],
      [0, "2026-11-19", 100]
    ]));

    expect(rollingFourWeeks(library, "2026-11-18")).toEqual({
      previous: { start: "2026-09-24", end: "2026-10-21", totalMs: 60 * MINUTE, readingDays: 2, avgPerReadingDayMs: 30 * MINUTE },
      current: { start: "2026-10-22", end: "2026-11-18", totalMs: 40 * MINUTE, readingDays: 2, avgPerReadingDayMs: 20 * MINUTE }
    });
  });

  test("distinguishes an inactive window from incomplete coverage", () => {
    const library = buildLibrary(dataset([datasetBook("a")], [[0, "2026-09-24", 60]], "2026-11-18"));

    expect(rollingFourWeeks(library, "2026-11-18")?.current).toMatchObject({ totalMs: 0, readingDays: 0, avgPerReadingDayMs: 0 });
    expect(rollingFourWeeks(library, "2026-11-17")).toBeNull();
    expect(rollingFourWeeks(library, "2026-11-19")).toBeNull();
  });

  test("summarizes a year against its days in the export", () => {
    const library = buildLibrary(
      dataset(
        [datasetBook("a", ["2026-02-01"]), datasetBook("b")],
        [
          [0, "2025-12-31", 30],
          [0, "2026-01-01", 30],
          [1, "2026-01-01", 15],
          [1, "2026-01-10", 60]
        ]
      )
    );

    const summary = summarize(library, { kind: "year", year: 2026 });
    expect(summary.totalMs).toBe(105 * MINUTE);
    expect(summary.readingDays).toBe(2);
    expect(summary.periodDays).toBe(10);
    expect(summary.finished).toBe(1);
    expect(summary.currentStreak?.length).toBe(1);

    const allTime = summarize(library, { kind: "all" });
    expect(allTime.longestStreak).toEqual({ length: 2, start: "2025-12-31", end: "2026-01-01" });
  });

  test("compares each month with the previous year", () => {
    const library = buildLibrary(dataset([datasetBook("a")], [[0, "2025-03-05", 60], [0, "2026-03-05", 30]]));
    const march = monthlySeries(library, { kind: "year", year: 2026 })[2];
    expect(march).toEqual({ key: "2026-03", value: 30 * MINUTE, compare: 60 * MINUTE });
  });
});
