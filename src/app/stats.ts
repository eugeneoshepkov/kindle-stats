import { ACTIVE_WINDOW_DAYS, DAY_MS, dayAfter, parseDayKey, type Book, type DayEntry, type Library } from "./model";
import { authorIdentity, languagesByYear, median } from "./interests";

export type Period = { kind: "all" } | { kind: "year"; year: number };

export type Streak = { length: number; start: string; end: string };

export type SeriesPoint = { key: string; value: number; compare?: number };

export function periodKey(period: Period): string {
  return period.kind === "all" ? "all" : String(period.year);
}

export function entriesIn(library: Library, period: Period): DayEntry[] {
  return period.kind === "all" ? library.entries : library.entries.filter((entry) => entry.year === period.year);
}

/** Calendar days in [start, end]. */
export function daysInclusive(start: string, end: string): number {
  const [startYear, startMonth, startDay] = start.split("-").map(Number);
  const [endYear, endMonth, endDay] = end.split("-").map(Number);
  return Math.round((Date.UTC(endYear, endMonth - 1, endDay) - Date.UTC(startYear, startMonth - 1, startDay)) / DAY_MS) + 1;
}

/** The days a period spans: a year is clipped to the data's first and last day, "all" spans the whole export. */
export function periodBounds(library: Library, period: Period): { start: string; end: string } | null {
  if (library.entries.length === 0) {
    return null;
  }

  if (period.kind === "all") {
    return { start: library.firstDay, end: library.lastDay };
  }

  const start = `${period.year}-01-01` < library.firstDay ? library.firstDay : `${period.year}-01-01`;
  const end = `${period.year}-12-31` > library.lastDay ? library.lastDay : `${period.year}-12-31`;
  return start <= end ? { start, end } : null;
}

export function dailyTotals(entries: DayEntry[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const entry of entries) {
    totals.set(entry.day, (totals.get(entry.day) ?? 0) + entry.ms);
  }
  return totals;
}

function readingTime(daily: Map<string, number>) {
  const totalMs = [...daily.values()].reduce((sum, ms) => sum + ms, 0);
  const readingDays = daily.size;
  return { totalMs, readingDays, avgPerReadingDayMs: readingDays > 0 ? totalMs / readingDays : 0 };
}

/** Two complete, adjacent 28-day windows ending on the supplied day in the export. */
export function rollingFourWeeks(library: Library, endDay: string) {
  const currentStart = dayAfter(endDay, -27);
  const previousStart = dayAfter(currentStart, -28);
  if (previousStart < library.firstDay || endDay > library.lastDay || !library.entries.length) {
    return null;
  }

  const windowSummary = (start: string, end: string) => {
    const entries = library.entries.filter((entry) => entry.day >= start && entry.day <= end);
    return { start, end, ...readingTime(dailyTotals(entries)) };
  };
  return {
    previous: windowSummary(previousStart, dayAfter(currentStart, -1)),
    current: windowSummary(currentStart, endDay)
  };
}

/**
 * Longest run of consecutive reading days, plus the run still alive at `today`
 * (one that ended yesterday is still alive: today may not be over yet).
 */
export function streaks(days: Iterable<string>, today?: string): { longest: Streak | null; current: Streak | null } {
  const sorted = [...new Set(days)].sort();
  let longest: Streak | null = null;
  let run: Streak | null = null;

  for (const day of sorted) {
    if (run !== null && dayAfter(run.end, 1) === day) {
      run = { start: run.start, length: run.length + 1, end: day };
    } else {
      run = { length: 1, start: day, end: day };
    }
    if (!longest || run.length > longest.length) {
      longest = run;
    }
  }

  const current = run && today && (run.end === today || run.end === dayAfter(today, -1)) ? run : null;
  return { longest, current };
}

export function finishesIn(library: Library, period: Period): Array<{ book: Book; date: string }> {
  const finishes: Array<{ book: Book; date: string }> = [];
  for (const book of library.books) {
    for (const date of book.finishedOn) {
      if (period.kind === "all" || date.startsWith(`${period.year}-`)) {
        finishes.push({ book, date });
      }
    }
  }
  return finishes.sort((left, right) => right.date.localeCompare(left.date));
}

export type PeriodSummary = {
  totalMs: number;
  readingDays: number;
  periodDays: number;
  finished: number;
  avgPerReadingDayMs: number;
  longestStreak: Streak | null;
  /** Only set when the period contains the export's last day. */
  currentStreak: Streak | null;
};

export function summarize(library: Library, period: Period): PeriodSummary {
  const entries = entriesIn(library, period);
  const daily = dailyTotals(entries);
  const bounds = periodBounds(library, period);
  const { longest, current } = streaks(daily.keys(), library.lastDay);

  return {
    ...readingTime(daily),
    periodDays: bounds ? daysInclusive(bounds.start, bounds.end) : 0,
    finished: finishesIn(library, period).length,
    longestStreak: longest,
    currentStreak: bounds && bounds.end === library.lastDay ? current : null
  };
}

function monthKey(year: number, monthIndex: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
}

/** Reading time per month. A year is compared month by month with the year before it. */
export function monthlySeries(library: Library, period: Period): SeriesPoint[] {
  const totals = new Map<string, number>();
  for (const entry of library.entries) {
    const key = entry.day.slice(0, 7);
    totals.set(key, (totals.get(key) ?? 0) + entry.ms);
  }

  if (period.kind === "year") {
    const hasPreviousYear = library.entries.some((entry) => entry.year === period.year - 1);
    return Array.from({ length: 12 }, (_, month) => ({
      key: monthKey(period.year, month),
      value: totals.get(monthKey(period.year, month)) ?? 0,
      compare: hasPreviousYear ? (totals.get(monthKey(period.year - 1, month)) ?? 0) : undefined
    }));
  }

  const bounds = periodBounds(library, period);
  if (!bounds) {
    return [];
  }

  const points: SeriesPoint[] = [];
  let year = Number(bounds.start.slice(0, 4));
  let month = Number(bounds.start.slice(5, 7)) - 1;
  const endKey = bounds.end.slice(0, 7);
  while (monthKey(year, month) <= endKey) {
    points.push({ key: monthKey(year, month), value: totals.get(monthKey(year, month)) ?? 0 });
    month += 1;
    if (month === 12) {
      month = 0;
      year += 1;
    }
  }
  return points;
}

/** Books by reading time; hidden books (index -1) are left out. */
export function topBooks(library: Library, entries: DayEntry[], limit: number): Array<{ book: Book; ms: number }> {
  const totals = new Map<number, number>();
  for (const entry of entries) {
    if (entry.book >= 0) {
      totals.set(entry.book, (totals.get(entry.book) ?? 0) + entry.ms);
    }
  }

  return [...totals]
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([index, ms]) => ({ book: library.books[index], ms }));
}

function peakThreeHours(hours: number[][]) {
  const hourlyMs = Array.from({ length: 24 }, (_, hour) => hours.reduce((sum, day) => sum + (day[hour] ?? 0), 0) * 1000);
  const totalMs = hourlyMs.reduce((sum, ms) => sum + ms, 0);
  if (totalMs === 0) return null;

  const windows = hourlyMs.map((ms, hour) => ms + hourlyMs[(hour + 1) % 24] + hourlyMs[(hour + 2) % 24]);
  const ms = Math.max(...windows);
  const startHour = windows.indexOf(ms);
  return { startHour, endHour: (startHour + 3) % 24, ms, share: ms / totalMs, hourlyMs };
}

function peakWeek(days: { day: string; ms: number }[]) {
  let bestStart = 0;
  let bestMs = 0;
  for (let start = 0; start + 7 <= days.length; start++) {
    const ms = days.slice(start, start + 7).reduce((sum, day) => sum + day.ms, 0);
    if (ms > bestMs) {
      bestMs = ms;
      bestStart = start;
    }
  }
  if (bestMs === 0) return null;
  const week = days.slice(bestStart, bestStart + 7);
  return { start: week[0].day, end: week[6].day, ms: bestMs, days: week };
}

function mostReadDaysBook(library: Library, entries: DayEntry[]) {
  const byBook = new Map<number, { days: Set<string>; ms: number }>();
  for (const { book, day, ms } of entries) {
    if (book < 0 || ms <= 0) continue;
    const total = byBook.get(book) ?? { days: new Set<string>(), ms: 0 };
    total.days.add(day);
    total.ms += ms;
    byBook.set(book, total);
  }
  const [winner] = [...byBook].sort(([a, left], [b, right]) =>
    right.days.size - left.days.size || right.ms - left.ms || library.books[a].id.localeCompare(library.books[b].id)
  );
  if (!winner) return null;
  const [index, { days, ms }] = winner;
  const dates = [...days].sort();
  return { book: library.books[index], readingDays: dates.length, ms, firstRead: dates[0], lastRead: dates[dates.length - 1] };
}

type Range = { start: string; end: string };
const inRange = (day: string, { start, end }: Range) => day >= start && day <= end;

/** The same dates in 2025, when the export covers all of them. */
function sameDates2025(library: Library, { start, end }: Range): Range | null {
  const previous = { start: `2025${start.slice(4)}`, end: `2025${end.slice(4)}` };
  return previous.start >= library.firstDay && previous.end <= library.lastDay ? previous : null;
}

function wrappedLanguages(library: Library, bounds: Range, prior: Range | null) {
  const entries = library.entries.filter(({ day }) => inRange(day, bounds) || (prior !== null && inRange(day, prior)));
  const { years } = languagesByYear({ ...library, entries });
  const current = years.find(({ year }) => year === 2026);
  if (!current?.total) return [];

  const previous = years.find(({ year }) => year === 2025);
  return Object.entries(current.byLanguage)
    .filter(([, ms]) => ms > 0)
    .sort(([a, aMs], [b, bMs]) => bMs - aMs || a.localeCompare(b))
    .map(([language, ms]) => ({
      language, ms, share: ms / current.total,
      previousShare: previous?.total ? (previous.byLanguage[language] ?? 0) / previous.total : null
    }));
}

/**
 * Each finish with the run of reading behind it, up to the finish date. The run starts after the book's
 * previous finish (so a re-read starts fresh) and after any 30+ days away from it (so it measures
 * reading, not years on the shelf; the same window decides "currently reading").
 */
function finishRuns(library: Library, finishes: Array<{ book: Book; date: string }>) {
  const byBook = new Map<number, DayEntry[]>();
  for (const entry of library.entries) {
    if (entry.book >= 0 && entry.ms > 0) {
      byBook.set(entry.book, [...(byBook.get(entry.book) ?? []), entry]);
    }
  }
  return finishes.flatMap(({ book, date }) => {
    const earlier = book.finishedOn.filter((finish) => finish < date).at(-1);
    const sinceFinish = (byBook.get(book.index) ?? [])
      .filter(({ day }) => day <= date && (!earlier || day > earlier))
      .sort((left, right) => left.day.localeCompare(right.day));
    let restart = 0;
    for (let index = 1; index < sinceFinish.length; index += 1) {
      if (daysInclusive(sinceFinish[index - 1].day, sinceFinish[index].day) - 2 >= ACTIVE_WINDOW_DAYS) restart = index;
    }
    const run = sinceFinish.slice(restart);
    if (run.length === 0) return [];
    const start = run[0].day;
    const ms = run.reduce((sum, entry) => sum + entry.ms, 0);
    // All reading since the previous finish, including before any long break: what the finish took in all.
    const msSincePreviousFinish = sinceFinish.reduce((sum, entry) => sum + entry.ms, 0);
    return [{ book, start, finish: date, days: daysInclusive(start, date), readingDays: run.length, ms, msPerReadingDay: ms / run.length, msSincePreviousFinish }];
  });
}

type FinishRun = ReturnType<typeof finishRuns>[number];

function pace(runs: FinishRun[]) {
  if (runs.length < 2) return null;
  const pick = (better: (run: FinishRun, best: FinishRun) => boolean) => runs.reduce((best, run) => (better(run, best) ? run : best));
  return {
    fastest: pick((run, best) => run.days < best.days || (run.days === best.days && run.ms > best.ms)),
    binge: pick((run, best) => run.msPerReadingDay > best.msPerReadingDay),
    slowest: pick((run, best) => run.days > best.days || (run.days === best.days && run.ms < best.ms))
  };
}

/** The longest run of days without reading, or null when every day had some. */
function longestBreak(daily: Map<string, number>, { start, end }: Range): Streak | null {
  let longest: Streak | null = null;
  let breakStart: string | null = null;
  for (let day = start; day <= end; day = dayAfter(day, 1)) {
    if ((daily.get(day) ?? 0) > 0) {
      breakStart = null;
      continue;
    }
    breakStart ??= day;
    const length = daysInclusive(breakStart, day);
    if (!longest || length > longest.length) longest = { start: breakStart, end: day, length };
  }
  return longest;
}

/** New authors (by first author, as on the Interests page) and what became of the books started in the period. */
function discovery(library: Library, entries: DayEntry[], bounds: Range) {
  const identity = authorIdentity(library);
  const firstRead = new Map<string, string>();
  for (const { book, day, ms } of library.entries) {
    const author = book >= 0 && ms > 0 ? library.books[book].authors[0] : undefined;
    if (!author) continue;
    const key = identity(author);
    if (!firstRead.has(key) || day < firstRead.get(key)!) firstRead.set(key, day);
  }

  const authors = new Map<string, { name: string; ms: number }>();
  for (const { book, ms } of entries) {
    const author = book >= 0 ? library.books[book].authors[0] : undefined;
    if (!author) continue;
    const key = identity(author);
    const total = authors.get(key) ?? { name: key.startsWith("alias:") ? key.slice(6) : author, ms: 0 };
    total.ms += ms;
    authors.set(key, total);
  }

  const started = library.books.filter((book) => book.firstRead !== null && inRange(book.firstRead, bounds));
  const finished = started.filter((book) => book.finishedOn.some((date) => inRange(date, bounds)));
  const reading = started.filter((book) => !finished.includes(book) && book.status === "reading");
  const setAside = started.filter((book) => !finished.includes(book) && !reading.includes(book));
  return {
    authors: authors.size,
    newAuthors: [...authors].filter(([key]) => inRange(firstRead.get(key)!, bounds)).map(([, author]) => author)
      .sort((left, right) => right.ms - left.ms || left.name.localeCompare(right.name)),
    started: started.length,
    finished: finished.length,
    reading: reading.length,
    setAside: setAside.length,
    /** How many of the set-aside books I marked as stopped by hand (`stoppedOn`) rather than left unopened. */
    stopped: setAside.filter((book) => book.stoppedOn).length
  };
}

export function wrapped2026(library: Library) {
  const period = { kind: "year", year: 2026 } as const;
  const bounds = periodBounds(library, period);
  if (!bounds) return null;

  const entries = entriesIn(library, period);
  const finishes = finishesIn(library, period).filter(({ date }) => inRange(date, bounds));
  const finished = finishes.length;
  if (entries.length === 0 && finished === 0) return null;

  const daily = dailyTotals(entries);
  const [bestDay] = [...daily].filter(([, ms]) => ms > 0)
    .sort(([a, aMs], [b, bMs]) => bMs - aMs || a.localeCompare(b));
  const months = monthlySeries(library, period)
    .filter(({ key }) => key >= bounds.start.slice(0, 7) && key <= bounds.end.slice(0, 7))
    .map(({ key, value }) => ({ key, value }));
  const peakMonth = months.reduce((peak, month) => month.value > peak.value ? month : peak);
  const days: { day: string; ms: number }[] = [];
  for (let day = bounds.start; day <= bounds.end; day = dayAfter(day, 1)) {
    days.push({ day, ms: daily.get(day) ?? 0 });
  }
  const readingDayMs = days.filter(({ ms }) => ms > 0).map(({ ms }) => ms);
  const prior = sameDates2025(library, bounds);
  const priorDaily = prior && dailyTotals(library.entries.filter(({ day }) => inRange(day, prior)));
  const runs = finishRuns(library, finishes);

  return {
    ...bounds,
    days,
    ...readingTime(daily),
    finished,
    peakWeek: peakWeek(days),
    mostReadDaysBook: mostReadDaysBook(library, entries),
    longestStreak: streaks(daily.keys()).longest,
    peakDay: bestDay ? {
      day: bestDay[0],
      ms: bestDay[1],
      topBook: topBooks(library, entries.filter(({ day, ms }) => day === bestDay[0] && ms > 0), 1)[0] ?? null
    } : null,
    peakHours: peakThreeHours(library.habits[period.year]?.hours ?? []),
    languages: wrappedLanguages(library, bounds, prior),
    /** The same dates in 2025, or null when the export doesn't cover them all. */
    previous: prior && priorDaily ? {
      ...prior,
      ...readingTime(priorDaily),
      finished: finishesIn(library, { kind: "year", year: 2025 }).filter(({ date }) => inRange(date, prior)).length
    } : null,
    pace: pace(runs),
    /** Every finish, oldest first, with all the reading since the book's previous finish (null when none was recorded). */
    finishedBooks: [...finishes].reverse().map(({ book, date }) => ({
      book, date, ms: runs.find((run) => run.book === book && run.finish === date)?.msSincePreviousFinish ?? null
    })),
    longestBreak: longestBreak(daily, bounds),
    dayLengths: {
      medianMs: median(readingDayMs),
      hourOrMore: readingDayMs.filter((ms) => ms >= 3_600_000).length,
      twoHoursOrMore: readingDayMs.filter((ms) => ms >= 7_200_000).length
    },
    discovery: discovery(library, entries, bounds),
    topBooks: topBooks(library, entries, 5),
    months,
    peakMonth: peakMonth.value > 0 ? peakMonth : null
  };
}

/** Monday = 0. */
export function weekdayIndex(ms: number): number {
  return (new Date(ms).getDay() + 6) % 7;
}

export type YearSummary = PeriodSummary & { year: number };

export function yearSummaries(library: Library): YearSummary[] {
  return library.years.map((year) => ({ ...summarize(library, { kind: "year", year }), year }));
}

export type ActivityUnit = "day" | "week" | "month";

/** Reading time for one book, bucketed by day, week (Mondays) or month depending on how long it was read. */
export function bookActivity(entries: DayEntry[]): { unit: ActivityUnit; points: SeriesPoint[] } {
  if (entries.length === 0) {
    return { unit: "day", points: [] };
  }

  const first = entries.reduce((min, entry) => (entry.day < min ? entry.day : min), entries[0].day);
  const last = entries.reduce((max, entry) => (entry.day > max ? entry.day : max), entries[0].day);
  const span = daysInclusive(first, last);
  const unit: ActivityUnit = span <= 45 ? "day" : span <= 400 ? "week" : "month";
  const bucketOf = (day: string) =>
    unit === "day" ? day : unit === "week" ? dayAfter(day, -weekdayIndex(parseDayKey(day).getTime())) : day.slice(0, 7);
  const step = (key: string) => {
    if (unit === "day") {
      return dayAfter(key, 1);
    }
    if (unit === "week") {
      return dayAfter(key, 7);
    }
    const [year, month] = key.split("-").map(Number);
    return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
  };

  const totals = new Map<string, number>();
  for (const entry of entries) {
    const key = bucketOf(entry.day);
    totals.set(key, (totals.get(key) ?? 0) + entry.ms);
  }

  const points: SeriesPoint[] = [];
  for (let key = bucketOf(first); key <= bucketOf(last); key = step(key)) {
    points.push({ key, value: totals.get(key) ?? 0 });
  }
  return { unit, points };
}
