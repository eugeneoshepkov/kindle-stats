import type { ReactNode } from "react";
import { formatCount, formatDate, formatDateRange, formatDuration, formatShortDate, joinAuthors } from "../app/format";
import type { Book } from "../app/model";
import type { wrapped2026 } from "../app/stats";
import { BookCover } from "../components/ui";
import "./wrapped-details.css";

type Recap = NonNullable<ReturnType<typeof wrapped2026>>;
type Run = NonNullable<Recap["pace"]>["fastest"];

const days = (count: number) => `${formatCount(count)} ${count === 1 ? "day" : "days"}`;
const range = (start: string, end: string) => (start === end ? formatDate(start) : formatDateRange(start, end));

function listNames(names: string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function PaceRow({ label, run, value, detail, onOpenBook }: {
  label: string; run: Run; value: ReactNode; detail: ReactNode; onOpenBook: (book: Book) => void;
}) {
  return (
    <li>
      <button type="button" className="wrapped-pace-row" onClick={() => onOpenBook(run.book)}>
        <BookCover book={run.book} size="medium" />
        <span className="wrapped-book">
          <span className="wrapped-pace-label">{label}</span>
          <strong>{run.book.title}</strong>
          <span>{joinAuthors(run.book.authors)}</span>
          <span>{range(run.start, run.finish)}</span>
        </span>
        <span className="wrapped-pace-value">
          <strong>{value}</strong>
          <span>{detail}</span>
        </span>
      </button>
    </li>
  );
}

export function WrappedDetails({ recap, onOpenBook }: { recap: Recap; onOpenBook: (id: string) => void }) {
  const { pace, longestBreak, dayLengths, discovery, readingDays, days: calendar } = recap;
  const open = (book: Book) => onOpenBook(book.id);
  const newNames = discovery.newAuthors.slice(0, 3).map(({ name }) => name);
  const outcomes = [
    { key: "finished", label: "finished", count: discovery.finished },
    { key: "reading", label: "still reading", count: discovery.reading },
    { key: "aside", label: "set aside", count: discovery.setAside }
  ].filter(({ count }) => count > 0);

  return (
    <div className="wrapped-bento">
      <div className="wrapped-stack">
        <section className="card wrapped-break" data-reveal>
          <h2 className="card-title">Longest break</h2>
          <p className="wrapped-figure">{days(longestBreak?.length ?? 0)}</p>
          <p className="card-subtitle">
            {longestBreak ? `${range(longestBreak.start, longestBreak.end)}. I read on ${formatCount(readingDays)} of ${formatCount(calendar.length)} days.`
              : "I read every day of the year so far."}
          </p>
          <dl className="wrapped-minis">
            <div><dt>1 h or more</dt><dd>{days(dayLengths.hourOrMore)}</dd></div>
            <div><dt>2 h or more</dt><dd>{days(dayLengths.twoHoursOrMore)}</dd></div>
            <div><dt>Median reading day</dt><dd>{formatDuration(dayLengths.medianMs)}</dd></div>
          </dl>
        </section>

        {discovery.authors > 0 && (
          <section className="card wrapped-discovery" data-reveal>
            <h2 className="card-title">Discovery</h2>
            <p className="wrapped-figure">{formatCount(discovery.newAuthors.length)} new {discovery.newAuthors.length === 1 ? "author" : "authors"}</p>
            <p className="wrapped-copy">
              Of the {formatCount(discovery.authors)} authors I read in 2026, {formatCount(discovery.newAuthors.length)} were new to me.
              {newNames.length > 0 && <> The ones I read most: <strong>{listNames(newNames)}</strong>.</>}
            </p>
            {discovery.started > 0 && (
              <div className="wrapped-outcomes">
                <p className="wrapped-outcomes-title">{formatCount(discovery.started)} books started this year</p>
                <div className="wrapped-outcome-bar" aria-hidden="true">
                  {outcomes.map(({ key, count }) => <span key={key} className={`is-${key}`} style={{ flexGrow: count }} />)}
                </div>
                <ul className="legend">
                  {outcomes.map(({ key, label, count }) => (
                    <li key={key} className="legend-item"><span className={`swatch is-${key}`} aria-hidden="true" />{formatCount(count)} {label}</li>
                  ))}
                </ul>
                {discovery.setAside > 0 && (
                  <p className="card-subtitle">
                    Set aside means unfinished and {discovery.stopped > 0 ? "either dropped or " : ""}not opened in the 30 days up to {formatShortDate(recap.end)}.
                  </p>
                )}
              </div>
            )}
          </section>
        )}
      </div>

      {pace && (
        <section className="card wrapped-pace" data-reveal>
          <h2 className="card-title">Pace</h2>
          <p className="card-subtitle">Books I finished in 2026, timed from the first day I read them. A month or more away restarts the clock.</p>
          <ol className="wrapped-pace-list">
            <PaceRow label="Fastest finish" run={pace.fastest} onOpenBook={open}
              value={days(pace.fastest.days)} detail={`${formatDuration(pace.fastest.ms)} of reading`} />
            <PaceRow label="Biggest binge" run={pace.binge} onOpenBook={open}
              value={`${formatDuration(pace.binge.msPerReadingDay)} a day`} detail={`over ${days(pace.binge.readingDays)}`} />
            <PaceRow label="Slowest burn" run={pace.slowest} onOpenBook={open}
              value={days(pace.slowest.days)} detail={`${formatDuration(pace.slowest.ms)} on ${days(pace.slowest.readingDays)}`} />
          </ol>
        </section>
      )}
    </div>
  );
}
