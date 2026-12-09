import { buildLibrary } from "../app/model";
import { dailyTotals, monthlySeries, rollingFourWeeks, summarize, type Period, type PeriodSummary } from "../app/stats";
import { MIN_BOOK_READING_MINUTES, SITTING_BINS, type HabitSummary, type ReadingDataset } from "./readingDataset";

export const SITE_URL = "https://read.eone.work";

const DEFINITIONS = {
  inclusion: `The dashboard counts books and their activity once a book reaches ${MIN_BOOK_READING_MINUTES} minutes of recorded reading across all dates and linked copies.`,
  source: "Amazon Kindle privacy exports, aggregated by the dashboard. This is a snapshot, not a live reading feed.",
  coverage: "firstDay and lastDay bound recorded reading sessions. A finish date can fall outside that range. Missing activity is not proof that no reading occurred.",
  durations: "All durations are in seconds. Dates and weekday/hour buckets use timeZone; hours are 0–23 and weekdays run Monday–Sunday.",
  finishes: "Finished counts are recorded completion events for listed books, including re-reads, rather than unique books or verified cover-to-cover reads.",
  status: "Book status is inferred relative to lastDay, not today. Reading means opened in the final 30 days and not marked by the reader as stopped (a stop lasts until the book is read again after it); a finished book needs at least 30 minutes after its last finish date to count as reading again.",
  sittings: "Sittings merge reading fragments less than 10 minutes apart. They are inferred, not raw sessions.",
  privacy: "Only public aggregates are included. Unlisted reading contributes to time totals but not book lists or finish counts. Public book IDs are local to this snapshot; they can change between builds."
};

function summaryFields(summary: PeriodSummary) {
  return {
    secondsRead: summary.totalMs / 1000,
    readingDays: summary.readingDays,
    periodDays: summary.periodDays,
    finished: summary.finished,
    averageSecondsPerReadingDay: summary.avgPerReadingDayMs / 1000,
    longestStreak: summary.longestStreak,
    currentStreak: summary.currentStreak
  };
}

function windowFields(window: NonNullable<ReturnType<typeof rollingFourWeeks>>["current"]) {
  return {
    start: window.start,
    end: window.end,
    secondsRead: window.totalMs / 1000,
    readingDays: window.readingDays,
    averageSecondsPerReadingDay: window.avgPerReadingDayMs / 1000
  };
}

function habitFields(habits: HabitSummary) {
  return {
    secondsByWeekdayAndHour: habits.hours,
    sittingCount: habits.sittingCount,
    medianSittingSeconds: habits.medianSittingSeconds,
    longestSittingSeconds: habits.longestSittingSeconds,
    sittingLengthDistribution: habits.sittingBins.map(([count, seconds], index) => ({
      label: SITTING_BINS[index].label,
      count,
      secondsRead: seconds
    }))
  };
}

/** Call only with the result of toPublicDataset, after hidden books and Amazon IDs are removed. */
export function buildAgentStats(dataset: ReadingDataset) {
  const library = buildLibrary(dataset);
  const all: Period = { kind: "all" };
  const hasReading = dataset.days.length > 0;
  const comparison = rollingFourWeeks(library, library.lastDay);

  return {
    schemaVersion: 1,
    title: "Evgeny Oshchepkov’s Kindle reading stats",
    url: SITE_URL,
    generatedAt: dataset.generatedAt,
    timeZone: dataset.timeZone,
    coverage: { firstDay: dataset.firstDay, lastDay: dataset.lastDay },
    definitions: DEFINITIONS,
    links: { markdown: `${SITE_URL}/stats.md`, json: `${SITE_URL}/stats.json`, dataset: `${SITE_URL}/processed/reading.json` },
    summary: summaryFields(summarize(library, all)),
    rollingFourWeeks: comparison ? { current: windowFields(comparison.current), previous: windowFields(comparison.previous) } : null,
    years: library.years.map((year) => ({ year, ...summaryFields(summarize(library, { kind: "year", year })) })),
    monthly: monthlySeries(library, all).map(({ key, value }) => ({ month: key, secondsRead: value / 1000 })),
    daily: [...dailyTotals(library.entries)].sort(([left], [right]) => left.localeCompare(right))
      .map(([day, ms]) => ({ day, secondsRead: ms / 1000 })),
    books: library.books.map((book) => ({
      id: book.id,
      title: book.title,
      authors: book.authors,
      seriesTitle: book.seriesTitle,
      genres: book.genres,
      status: book.status,
      secondsRead: book.totalMs / 1000,
      readingDays: book.readingDays,
      firstRead: book.firstRead,
      lastRead: book.lastRead,
      finishedOn: book.finishedOn,
      highlights: book.highlights,
      sittings: book.sittings,
      link: book.link ?? null
    })),
    habits: Object.fromEntries(Object.entries(dataset.habits).map(([period, habits]) => [period, habitFields(habits)])),
    // buildLibrary uses today's date for an empty dataset; don't publish that fallback as snapshot evidence.
    asOf: hasReading ? dataset.lastDay : null
  };
}

export type AgentStats = ReturnType<typeof buildAgentStats>;

/** Keep book metadata on one table row and prevent it from introducing Markdown or HTML markup. */
function cell(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ")
    .replace(/([`*_[\]])/g, "\\$1");
}

export function renderAgentMarkdown(stats: AgentStats): string {
  const lines = [
    `# ${stats.title}`,
    "",
    `Source: ${SITE_URL}. Generated: ${stats.generatedAt}.`,
    `Recorded reading: ${stats.coverage.firstDay ?? "none"} through ${stats.coverage.lastDay ?? "none"}. Time zone: ${stats.timeZone}.`,
    "",
    `Full structured data (including daily/monthly totals and habit grids): [stats.json](${stats.links.json}).`,
    `Per-book daily data: [public reading dataset](${stats.links.dataset}).`,
    "",
    "## How to interpret this snapshot",
    "",
    ...Object.values(stats.definitions).map((definition) => `- ${definition}`),
    "",
    "## All time",
    "",
    `- Seconds read: ${stats.summary.secondsRead}`,
    `- Reading days: ${stats.summary.readingDays}`,
    `- Covered calendar days: ${stats.summary.periodDays}`,
    `- Recorded finishes: ${stats.summary.finished}`,
    `- Average seconds per reading day: ${stats.summary.averageSecondsPerReadingDay}`,
    `- Longest streak: ${stats.summary.longestStreak ? `${stats.summary.longestStreak.length} days (${stats.summary.longestStreak.start} through ${stats.summary.longestStreak.end})` : "none"}`,
    `- Current streak as of ${stats.asOf ?? "no recorded reading"}: ${stats.summary.currentStreak?.length ?? 0} days`,
    "",
    ...(stats.rollingFourWeeks ? [
      "## Four-week comparison",
      "",
      "| Dates (inclusive) | Seconds read | Reading days | Average seconds per reading day |",
      "| --- | ---: | ---: | ---: |",
      ...[stats.rollingFourWeeks.current, stats.rollingFourWeeks.previous].map(
        (window) => `| ${window.start} through ${window.end} | ${window.secondsRead} | ${window.readingDays} | ${Math.round(window.averageSecondsPerReadingDay)} |`
      ),
      ""
    ] : []),
    "## By year",
    "",
    "| Year | Seconds read | Reading days | Covered days | Recorded finishes | Longest streak (days) |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...stats.years.map((year) => `| ${year.year} | ${year.secondsRead} | ${year.readingDays} | ${year.periodDays} | ${year.finished} | ${year.longestStreak?.length ?? 0} |`),
    "",
    "## Books",
    "",
    "Status is inferred at the end of the export. All reading times below are in seconds.",
    "",
    "| ID | Title | Authors | Status | Seconds read | Reading days | First read | Last read | Finished on | Highlights | Sittings |",
    "| --- | --- | --- | --- | ---: | ---: | --- | --- | --- | ---: | ---: |",
    ...stats.books.map((book) => `| ${cell(book.id)} | ${cell(book.title)} | ${cell(book.authors.join(", "))} | ${book.status} | ${book.secondsRead} | ${book.readingDays} | ${book.firstRead ?? "—"} | ${book.lastRead ?? "—"} | ${book.finishedOn.join(", ") || "—"} | ${book.highlights} | ${book.sittings} |`),
    "",
    "## Sittings",
    "",
    "| Period | Sittings | Median seconds | Longest seconds |",
    "| --- | ---: | ---: | ---: |",
    ...Object.entries(stats.habits).map(([period, habits]) => `| ${cell(period)} | ${habits.sittingCount} | ${habits.medianSittingSeconds} | ${habits.longestSittingSeconds} |`),
    ""
  ];
  return lines.join("\n");
}

export function renderLlmsTxt(stats: AgentStats): string {
  return `# Kindle Stats\n\n> Public reading statistics for Evgeny Oshchepkov, from Amazon Kindle privacy exports.\n\nSnapshot generated ${stats.generatedAt}; recorded reading ${stats.coverage.firstDay ?? "none"} through ${stats.coverage.lastDay ?? "none"}, in ${stats.timeZone}. This is not a live feed.\n\n## Reading data\n\n- [Reading stats in Markdown](${SITE_URL}/stats.md): Summary, yearly totals, all listed books, and metric definitions.\n- [Reading stats in JSON](${SITE_URL}/stats.json): Versioned, self-describing aggregates, books, daily/monthly totals, and habit grids. Durations are seconds; dates use the snapshot's time zone.\n- [Public reading dataset](${SITE_URL}/processed/reading.json): Compact per-book daily data. days entries are [bookIndex, dayOffsetFromFirstDay, seconds]; bookIndex -1 is unattributed reading. habits keys are all or a year; hours is seconds by weekday (Monday=0) and hour (0–23).\n\n## Access\n\nNo authentication or JavaScript is required. GET or HEAD the URLs above. The home page also supports Accept: text/markdown or Accept: application/json, and ?format=md or ?format=json. Ordinary browser requests receive the dashboard. URL fragments such as #/books are browser state and are not sent to the server.\n\n## Interpretation\n\n${Object.values(stats.definitions).map((definition) => `- ${definition}`).join("\n")}\n`;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function hours(seconds: number): string {
  return `${Math.round(seconds / 3600).toLocaleString("en-US")} hours`;
}

function bookItem(book: AgentStats["books"][number]): string {
  const authors = book.authors.length > 0 ? ` by ${escapeHtml(book.authors.join(", "))}` : "";
  return `<li>${escapeHtml(book.title)}${authors}</li>`;
}

/**
 * Static summary placed inside #root for clients that don't run JavaScript (most agent fetchers);
 * React replaces it on first render. Head <link>s and <noscript> are dropped by most HTML-to-text tools.
 */
export function renderAgentHtml(stats: AgentStats): string {
  const { summary, coverage } = stats;
  const reading = stats.books.filter((book) => book.status === "reading");
  const lastFinish = (book: AgentStats["books"][number]) => book.finishedOn.reduce((latest, day) => (day > latest ? day : latest), "");
  const recentlyFinished = stats.books.filter((book) => book.finishedOn.length > 0)
    .sort((left, right) => lastFinish(right).localeCompare(lastFinish(left)))
    .slice(0, 10);

  const parts = [
    `<h1>${escapeHtml(stats.title)}</h1>`,
    `<p>${hours(summary.secondsRead)} of Kindle reading on ${summary.readingDays.toLocaleString("en-US")} days, ` +
      `from ${coverage.firstDay ?? "none"} through ${coverage.lastDay ?? "none"} (${escapeHtml(stats.timeZone)}). ` +
      `${summary.finished} recorded finishes. Snapshot generated ${stats.generatedAt}; not a live feed.</p>`,
    `<p>Full data, no JavaScript needed: <a href="${stats.links.markdown}">stats in Markdown</a>, ` +
      `<a href="${stats.links.json}">stats in JSON</a>, <a href="${SITE_URL}/llms.txt">agent guide</a>.</p>`
  ];
  if (stats.years.length > 0) {
    parts.push(
      "<h2>By year</h2>",
      `<ul>${stats.years.map((year) => `<li>${year.year}: ${hours(year.secondsRead)}, ${year.finished} finished</li>`).join("")}</ul>`
    );
  }
  if (reading.length > 0) parts.push("<h2>Reading now</h2>", `<ul>${reading.map(bookItem).join("")}</ul>`);
  if (recentlyFinished.length > 0) parts.push("<h2>Recently finished</h2>", `<ul>${recentlyFinished.map(bookItem).join("")}</ul>`);
  return parts.join("\n");
}
