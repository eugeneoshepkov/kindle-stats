import { useMemo, useState } from "react";
import { formatCount, formatDuration, formatHours, formatPercent } from "../app/format";
import {
  favoriteAuthors,
  fictionShare,
  languageName,
  languagesByYear,
  LANGUAGE_SLOTS,
  parallelReading,
  STARTED_MIN_MS,
  topicSummaries,
  yearShifts,
  type LanguageYear,
  type TopicSummary,
  type YearShift
} from "../app/interests";
import type { Book, Library } from "../app/model";
import type { Route } from "../app/router";
import { useElementWidth } from "../components/chartUtils";
import { Tooltip, TooltipRow, type TooltipState } from "../components/Tooltip";
import { BookCover, Card, DataTable, StatTile } from "../components/ui";

type ViewProps = { library: Library; route: Route; update: (patch: Partial<Route>) => void };

/** Topics need this many started books before their finish rate is worth comparing. */
const MIN_STARTED_FOR_FINISH_RATE = 5;

function slotClass(language: string): string {
  return `cat-${LANGUAGE_SLOTS[language] ?? 4}`;
}

function finishStory(topics: TopicSummary[]): string | null {
  const comparable = topics.filter((topic) => topic.started >= MIN_STARTED_FOR_FINISH_RATE);
  if (comparable.length < 2) {
    return null;
  }
  const byRate = [...comparable].sort((left, right) => right.finished / right.started - left.finished / left.started);
  const best = byRate[0];
  const worst = byRate.at(-1)!;
  return `I finish ${best.finished} of ${best.started} books I start in ${best.name}, but only ${worst.finished} of ${worst.started} in ${worst.name}.`;
}

function languageStory(years: LanguageYear[]): string | null {
  if (years.length < 2) {
    return null;
  }
  const share = (year: LanguageYear, language: string) => (year.total > 0 ? (year.byLanguage[language] ?? 0) / year.total : 0);
  const first = years[0];
  const last = years.at(-1)!;
  const leader = (year: LanguageYear) => Object.entries(year.byLanguage).sort((left, right) => right[1] - left[1])[0]?.[0];
  const leading = leader(first);
  const leadingNow = leader(last);
  if (!leading || !leadingNow) {
    return null;
  }
  const parts = [
    leadingNow === leading
      ? `${languageName(leading)} went from ${formatPercent(share(first, leading))} of my reading in ${first.year} to ${formatPercent(share(last, leading))} in ${last.year}.`
      : `${languageName(leading)} went from ${formatPercent(share(first, leading))} of my reading in ${first.year} to ${formatPercent(share(last, leading))} in ${last.year}, and ${languageName(leadingNow)} took over at ${formatPercent(share(last, leadingNow))}.`
  ];

  // The story beyond the main languages: whichever other language grew the most.
  const growers = Object.keys(LANGUAGE_SLOTS)
    .filter((language) => language !== leading && language !== leadingNow)
    .map((language) => {
      const peak = years.reduce((best, year) => (share(year, language) > share(best, language) ? year : best), first);
      return { language, peak, gain: share(peak, language) - share(first, language) };
    })
    .filter((entry) => entry.gain >= 0.1)
    .sort((left, right) => right.gain - left.gain);
  if (growers[0]) {
    const { language, peak } = growers[0];
    parts.push(`${languageName(language)} grew from ${formatPercent(share(first, language))} to ${formatPercent(share(peak, language))} at its peak in ${peak.year}.`);
  }
  return parts.join(" ");
}

function lateNightStory(shifts: YearShift[], firstDay: string): string | null {
  // A year the export starts in mid-way isn't a fair baseline.
  const full = shifts.filter((shift) => !(String(shift.year) === firstDay.slice(0, 4) && firstDay.slice(5) > "01-31"));
  if (full.length < 2) {
    return null;
  }
  const first = full[0];
  const peak = full.reduce((best, shift) => (shift.lateNightShare > best.lateNightShare ? shift : best), first);
  if (peak === first) {
    return null;
  }
  return `Reading after 22:00 went from ${formatPercent(first.lateNightShare)} of my time in ${first.year} to ${formatPercent(peak.lateNightShare)} in ${peak.year}.`;
}

function TopicList({ topics, onOpen }: { topics: TopicSummary[]; onOpen: (book: Book) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const max = topics[0]?.ms ?? 0;

  return (
    <ul className="topics">
      {topics.map((topic) => {
        const expanded = open === topic.name;
        const panelId = `topic-${topic.name.replace(/\W+/g, "-")}`;
        return (
          <li key={topic.name}>
            <button
              type="button"
              className="topic-row"
              aria-expanded={expanded}
              aria-controls={panelId}
              onClick={() => setOpen(expanded ? null : topic.name)}
            >
              <span className="topic-name">
                {topic.name}
                {topic.fiction ? <span className="topic-tag">Fiction</span> : null}
              </span>
              <span className="ranked-bar" aria-hidden="true">
                <span style={{ width: `${max > 0 ? Math.max(2, (topic.ms / max) * 100) : 0}%` }} />
              </span>
              <span className="topic-value">{formatHours(topic.ms)}</span>
              <span className="topic-value topic-share">{formatPercent(topic.share)}</span>
              <span className="topic-finish">
                {topic.started > 0 ? `${topic.finished} of ${topic.started} finished` : "—"}
              </span>
              <span className="topic-chevron" aria-hidden="true">
                {expanded ? "−" : "+"}
              </span>
            </button>
            {expanded ? (
              <div className="topic-books" id={panelId}>
                {topic.books
                  .filter((book) => book.totalMs > 0)
                  .slice(0, 12)
                  .map((book) => (
                    <button key={book.id} type="button" className="topic-book" onClick={() => onOpen(book)} title={book.title}>
                      <BookCover book={book} size="medium" />
                      <span className="topic-book-title">{book.title}</span>
                      <span className="topic-book-meta">{formatHours(book.totalMs)}</span>
                    </button>
                  ))}
                {topic.books.filter((book) => book.totalMs > 0).length > 12 ? (
                  <span className="topic-more">+{topic.books.filter((book) => book.totalMs > 0).length - 12} more</span>
                ) : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function LanguageBars({ languages, years }: { languages: string[]; years: LanguageYear[] }) {
  const [frameRef, width] = useElementWidth<HTMLDivElement>();
  const [tooltip, setTooltip] = useState<TooltipState>(null);

  return (
    <div className="chart-frame" ref={frameRef} onPointerLeave={() => setTooltip(null)}>
      <div className="legend language-legend">
        {languages.map((language) => (
          <span className="legend-item" key={language}>
            <span className={`swatch ${slotClass(language)}`} aria-hidden="true" />
            {languageName(language)}
          </span>
        ))}
      </div>
      <div className="language-bars" role="img" aria-label="Share of reading time by language, per year">
        {years.map((year) => (
          <div className="language-row" key={year.year}>
            <span className="language-year">{year.year}</span>
            <span className="language-track">
              {languages
                .filter((language) => (year.byLanguage[language] ?? 0) > 0)
                .map((language) => {
                  const share = (year.byLanguage[language] ?? 0) / year.total;
                  return (
                    <span
                      key={language}
                      className={`language-segment ${slotClass(language)}`}
                      style={{ flexGrow: share }}
                      onPointerEnter={(event) => {
                        const frame = frameRef.current!.getBoundingClientRect();
                        const target = event.currentTarget.getBoundingClientRect();
                        setTooltip({
                          x: target.left - frame.left + target.width / 2,
                          y: target.top - frame.top,
                          content: (
                            <>
                              <div className="tooltip-title">
                                {year.year} · {languageName(language)}
                              </div>
                              <TooltipRow label="Share" value={formatPercent(share)} />
                              <TooltipRow label="Time" value={formatDuration(year.byLanguage[language] ?? 0)} />
                            </>
                          )
                        });
                      }}
                    >
                      {share >= 0.08 ? <span className="language-label">{formatPercent(share)}</span> : null}
                    </span>
                  );
                })}
            </span>
          </div>
        ))}
      </div>
      <Tooltip state={tooltip} frameWidth={width} />
    </div>
  );
}

export function InterestsView({ library, update }: ViewProps) {
  const openBook = (book: Book) => update({ book: book.id });
  const topics = useMemo(() => topicSummaries(library), [library]);
  const languages = useMemo(() => languagesByYear(library), [library]);
  const authors = useMemo(() => favoriteAuthors(library, 6), [library]);
  const parallel = useMemo(() => parallelReading(library), [library]);
  const shifts = useMemo(() => yearShifts(library), [library]);

  const nonfiction = 1 - fictionShare(topics);
  const topTopic = topics[0];
  const topAuthor = authors[0];
  const finishLine = finishStory(topics);
  const languageLine = languageStory(languages.years);
  const lateLine = lateNightStory(shifts, library.firstDay);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Interests</h1>
          <p className="page-subtitle">
            What I read about, in which languages, and how that changed since {library.firstDay.slice(0, 4)}. Topics are my own
            grouping of the books.
          </p>
        </div>
      </div>

      <div className="stats">
        <StatTile label="Nonfiction" value={formatPercent(nonfiction)} detail="of my reading time" />
        {topTopic ? (
          <StatTile label="Most-read topic" value={<span className="stat-value-text">{topTopic.name}</span>} detail={`${formatPercent(topTopic.share)} of my reading time`} />
        ) : null}
        {topAuthor ? (
          <StatTile
            label="Most-read author"
            value={<span className="stat-value-text">{topAuthor.name}</span>}
            detail={`${formatHours(topAuthor.ms)} across ${topAuthor.books.length} books`}
          />
        ) : null}
        <StatTile
          label="Books at once"
          value={formatCount(parallel.median)}
          detail={`in a typical month; ${formatPercent(parallel.shareOfMonthsWithThreePlus)} of months have 3 or more`}
        />
      </div>

      <Card
        title="What I read about"
        subtitle={finishLine ?? "Share of my reading time by topic"}
        table={
          <DataTable
            caption="Reading time by topic"
            rows={topics}
            rowKey={(topic) => topic.name}
            columns={[
              { key: "topic", header: "Topic", cell: (topic) => topic.name },
              { key: "time", header: "Time", numeric: true, cell: (topic) => formatHours(topic.ms) },
              { key: "share", header: "Share", numeric: true, cell: (topic) => formatPercent(topic.share) },
              { key: "books", header: "Books", numeric: true, cell: (topic) => topic.books.length },
              {
                key: "finished",
                header: `Finished (of read ${STARTED_MIN_MS / 3_600_000} h+)`,
                numeric: true,
                cell: (topic) => `${topic.finished} of ${topic.started}`
              }
            ]}
          />
        }
      >
        <p className="card-note">Select a topic to see its books.</p>
        <TopicList topics={topics} onOpen={openBook} />
      </Card>

      <Card
        title="Languages I read in"
        subtitle={languageLine ?? "Share of each year's reading time by the language of the edition"}
        table={
          <DataTable
            caption="Share of reading time by language and year"
            rows={languages.years}
            rowKey={(year) => String(year.year)}
            columns={[
              { key: "year", header: "Year", cell: (year) => year.year },
              ...languages.languages.map((language) => ({
                key: language,
                header: languageName(language),
                numeric: true,
                cell: (year: LanguageYear) => formatPercent((year.byLanguage[language] ?? 0) / year.total)
              }))
            ]}
          />
        }
      >
        <LanguageBars languages={languages.languages} years={languages.years} />
      </Card>

      <Card title="Authors I keep coming back to" subtitle="Authors I've read at least two books by, by reading time">
        <ul className="authors">
          {authors.map((author) => (
            <li key={author.name} className="author">
              <div className="author-covers">
                {author.books.slice(0, 3).map((book) => (
                  <button key={book.id} type="button" className="author-cover" onClick={() => openBook(book)} title={book.title}>
                    <BookCover book={book} size="medium" />
                  </button>
                ))}
              </div>
              <div className="author-text">
                <span className="author-name">{author.name}</span>
                <span className="author-meta">
                  {formatHours(author.ms)} across {author.books.length} books
                </span>
                <span className="author-books">{author.books.map((book) => book.title.split(/[:.]\s/)[0]).join(" · ")}</span>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="How my reading moved" subtitle={lateLine ?? "When and in which language I read, year by year"}>
        <div className="table-scroll">
          <DataTable
            caption="Reading time, late-night and weekend share, and main language per year"
            rows={[...shifts].reverse()}
            rowKey={(shift) => String(shift.year)}
            columns={[
              { key: "year", header: "Year", cell: (shift) => shift.year },
              { key: "time", header: "Time", numeric: true, cell: (shift) => formatHours(shift.ms) },
              { key: "late", header: "After 22:00", numeric: true, cell: (shift) => formatPercent(shift.lateNightShare) },
              { key: "weekend", header: "Weekends", numeric: true, cell: (shift) => formatPercent(shift.weekendShare) },
              {
                key: "language",
                header: "Mostly in",
                cell: (shift) => (shift.mainLanguage ? languageName(shift.mainLanguage) : "—")
              }
            ]}
          />
        </div>
      </Card>

      <p className="page-footnote">
        Hours count reading Kindle tied to a book. Books count as started after {STARTED_MIN_MS / 3_600_000} hour of reading.
      </p>
    </div>
  );
}
