import { describe, expect, test } from "bun:test";
import { favoriteAuthors, fictionShare, languagesByYear, parallelReading, topicSummaries, yearShifts } from "../src/app/interests";
import { buildLibrary } from "../src/app/model";
import { daysInclusive } from "../src/app/stats";
import type { DatasetBook, HabitSummary, ReadingDataset } from "../src/lib/readingDataset";

const HOUR = 3_600_000;

function book(id: string, overrides: Partial<DatasetBook> = {}): DatasetBook {
  return {
    id,
    title: id,
    authors: [],
    coverUrl: null,
    seriesTitle: null,
    genres: [],
    finishedOn: [],
    highlights: 0,
    sittings: 0,
    topic: null,
    language: "en",
    ...overrides
  };
}

function habits(cells: Array<[number, number, number]>): HabitSummary {
  const hours = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const [weekday, hour, seconds] of cells) {
    hours[weekday][hour] = seconds;
  }
  return { hours, sittingCount: 0, medianSittingSeconds: 0, longestSittingSeconds: 0, sittingBins: [] };
}

/** Rows are [bookIndex, day, hours]. */
function library(books: DatasetBook[], rows: Array<[number, string, number]>, extra: Partial<ReadingDataset> = {}) {
  const firstDay = rows.map(([, day]) => day).sort()[0];
  return buildLibrary({
    version: 3,
    generatedAt: "2026-10-06T00:00:00.000Z",
    timeZone: "Europe/Vienna",
    firstDay,
    lastDay: rows.map(([, day]) => day).sort().at(-1)!,
    books,
    days: rows.map(([index, day, hours]) => [index, daysInclusive(firstDay, day) - 1, hours * 3600]),
    habits: {},
    topics: [
      { name: "War", fiction: false },
      { name: "Sci-fi", fiction: true }
    ],
    authorAliases: {},
    ...extra
  });
}

describe("topics", () => {
  test("ranks topics by time and counts finishes among books read an hour or more", () => {
    const lib = library(
      [
        book("a", { topic: "War", finishedOn: ["2025-01-10"] }),
        book("b", { topic: "War" }),
        book("c", { topic: "Sci-fi", finishedOn: ["2025-02-01"] }),
        book("sample", { topic: "Sci-fi" })
      ],
      [
        [0, "2025-01-01", 5],
        [1, "2025-01-02", 3],
        [2, "2025-01-03", 2],
        [3, "2025-01-04", 0.25]
      ]
    );

    const topics = topicSummaries(lib);
    expect(topics.map((topic) => [topic.name, topic.ms / HOUR, topic.started, topic.finished])).toEqual([
      ["War", 8, 2, 1],
      ["Sci-fi", 2.25, 1, 1]
    ]);
    expect(fictionShare(topics)).toBeCloseTo(2.25 / 10.25);
  });
});

describe("languages", () => {
  test("splits each year's reading by the language of the edition", () => {
    const lib = library(
      [book("ru", { language: "ru" }), book("en"), book("de", { language: "de" })],
      [
        [0, "2021-07-01", 3],
        [1, "2021-07-02", 1],
        [1, "2025-03-01", 3],
        [2, "2025-03-02", 2]
      ]
    );

    const { languages, years } = languagesByYear(lib);
    expect(languages).toEqual(["en", "ru", "de"]);
    expect(years.map((year) => [year.year, year.byLanguage])).toEqual([
      [2021, { ru: 3 * HOUR, en: 1 * HOUR }],
      [2025, { en: 3 * HOUR, de: 2 * HOUR }]
    ]);
  });
});

describe("favorite authors", () => {
  test("merges spellings across scripts, word order and patronymics, and needs two books", () => {
    const lib = library(
      [
        book("tb1", { authors: ["Лю Цысинь"] }),
        book("tb2", { authors: ["Цысинь Лю"] }),
        book("tb3", { authors: ["Cixin Liu"] }),
        book("post", { authors: ["Дмитрий Глуховский"] }),
        book("reg", { authors: ["Дмитрий Алексеевич Глуховский"] }),
        book("solo", { authors: ["Andy Weir"] })
      ],
      [
        [0, "2025-01-01", 9],
        [1, "2025-01-02", 17],
        [2, "2025-01-03", 26],
        [3, "2025-01-04", 14],
        [4, "2025-01-05", 9],
        [5, "2025-01-06", 19]
      ],
      { authorAliases: { "Cixin Liu": ["Лю Цысинь", "Цысинь Лю"] } }
    );

    expect(favoriteAuthors(lib, 5).map((author) => [author.name, author.books.length, author.ms / HOUR])).toEqual([
      ["Cixin Liu", 3, 52],
      ["Дмитрий Глуховский", 2, 23]
    ]);
  });
});

describe("habits over time", () => {
  test("counts books read in parallel per month", () => {
    const lib = library(
      [book("a"), book("b"), book("c")],
      [
        [0, "2025-01-01", 1],
        [1, "2025-01-02", 1],
        [2, "2025-01-03", 0.25],
        [0, "2025-02-01", 1]
      ]
    );
    expect(parallelReading(lib)).toEqual({ median: 1.5, shareOfMonthsWithThreePlus: 0 });
  });

  test("measures late-night and weekend shares per year", () => {
    const lib = library([book("a")], [[0, "2025-01-01", 1]], {
      habits: {
        all: habits([]),
        // Monday 22:00 and Saturday 10:00, one hour each.
        "2025": habits([
          [0, 22, 3600],
          [5, 10, 3600]
        ])
      }
    });
    expect(yearShifts(lib)).toEqual([{ year: 2025, ms: 2 * HOUR, lateNightShare: 0.5, weekendShare: 0.5, mainLanguage: "en" }]);
  });
});
