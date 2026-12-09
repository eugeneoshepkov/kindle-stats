import { useEffect, useRef } from "react";
import { formatCount, formatDateRange, formatDuration, formatHours, formatMonth, formatMonthYear, joinAuthors } from "../app/format";
import type { Library } from "../app/model";
import type { Route } from "../app/router";
import { wrapped2026 } from "../app/stats";
import { BarChart } from "../components/BarChart";
import { BookCover, EmptyState } from "../components/ui";
// Shared Wrapped styles come first, so the section stylesheets can override them.
import "./wrapped.css";
import { WrappedCover } from "./WrappedCover";
import { WrappedDetails } from "./WrappedDetails";
import { WrappedFinished } from "./WrappedFinished";
import { WrappedInsights } from "./WrappedInsights";

/** "Up 32%" for time, "5 more" for counts, measured against the same dates in 2025. */
function Change({ current, previous, percent }: { current: number; previous: number; percent?: boolean }) {
  if (percent && previous === 0) return null;
  const change = percent ? Math.round((current / previous - 1) * 100) : current - previous;
  if (change === 0) return <>Level with 2025</>;
  const amount = percent ? `${Math.abs(change)}%` : formatCount(Math.abs(change));
  return percent
    ? <><strong>{change > 0 ? "Up" : "Down"} {amount}</strong> on 2025</>
    : <><strong>{amount} {change > 0 ? "more" : "fewer"}</strong> than 2025</>;
}

function RollingNumber({ value }: { value: string }) {
  return (
    <>
      <span className="visually-hidden">{value}</span>
      <span className="wrapped-number" aria-hidden="true">
        {Array.from(value, (character, index) => {
          if (!/\d/.test(character)) return character;
          const digit = Number(character);
          return (
            <span className="wrapped-digit" key={index}>
              <span className="wrapped-reel" style={{ animationDelay: `${index * 140}ms` }}>
                {[3, 2, 1, 0].map((offset) => <span key={offset}>{(digit + 10 - offset) % 10}</span>)}
              </span>
            </span>
          );
        })}
      </span>
    </>
  );
}

export function WrappedView({ library, update }: { library: Library; update: (patch: Partial<Route>) => void }) {
  const article = useRef<HTMLElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.setAttribute("data-in-view", "");
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.18 });
    article.current?.querySelectorAll("[data-reveal]").forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [library]);

  const recap = wrapped2026(library);
  if (!recap) {
    return (
      <div className="page">
        <div className="page-header"><h1>2026 Wrapped</h1></div>
        <section className="card"><EmptyState>No reading recorded for 2026 in this snapshot.</EmptyState></section>
      </div>
    );
  }

  const [time, unit] = formatHours(recap.totalMs).split(" ");
  const { longestStreak: streak, previous } = recap;
  const openBook = (id: string) => update({ book: id });
  return (
    <article className="page wrapped" ref={article} aria-labelledby="wrapped-title">
      <WrappedCover topBooks={recap.topBooks} days={recap.days} start={recap.start} end={recap.end} onOpenBook={openBook} />

      <dl className="wrapped-totals" data-reveal aria-label="My reading totals for 2026">
        <div className="card">
          <dt>Time read</dt><dd><RollingNumber value={time} /> <small>{unit}</small></dd>
          {previous && <dd className="wrapped-change"><Change current={recap.totalMs} previous={previous.totalMs} percent /></dd>}
        </div>
        <div className="card">
          <dt>Reading days</dt><dd><RollingNumber value={formatCount(recap.readingDays)} /></dd>
          {previous && <dd className="wrapped-change"><Change current={recap.readingDays} previous={previous.readingDays} /></dd>}
        </div>
        <div className="card">
          <dt>Books finished</dt><dd><RollingNumber value={formatCount(recap.finished)} /></dd>
          {previous && <dd className="wrapped-change"><Change current={recap.finished} previous={previous.finished} /></dd>}
        </div>
      </dl>
      {previous && (
        <p className="wrapped-footnote">
          2025 figures cover the same dates, {formatDateRange(previous.start, previous.end)}: {formatHours(previous.totalMs)},{" "}
          {formatCount(previous.readingDays)} reading days and {formatCount(previous.finished)} books finished.
        </p>
      )}

      <div className="wrapped-bento">
        <section className="card wrapped-shelf" data-reveal>
          <h2 className="card-title">Most-read books</h2>
          {recap.topBooks.length > 0 ? (
            <ol className="wrapped-ranks">
              {recap.topBooks.map(({ book, ms }, index) => (
                <li key={book.id} style={{ animationDelay: `${index * 190}ms` }}>
                  <button type="button" onClick={() => openBook(book.id)}>
                    <BookCover book={book} size="medium" />
                    <span className="wrapped-book">
                      <strong>{book.title}</strong>
                      <span>{joinAuthors(book.authors)}</span>
                      <span className="wrapped-track" aria-hidden="true">
                        <span style={{ width: `${(ms / recap.topBooks[0].ms) * 100}%`, animationDelay: `${index * 190}ms` }} />
                      </span>
                    </span>
                    <span className="wrapped-duration">{formatHours(ms)}</span>
                  </button>
                </li>
              ))}
            </ol>
          ) : <EmptyState>This snapshot has no listed books with recorded reading time in 2026.</EmptyState>}
        </section>

        <div className="wrapped-stack">
          <section className="card wrapped-months" data-reveal>
            <h2 className="card-title">Reading by month</h2>
            {recap.peakMonth ? (
              <>
                <p className="card-subtitle">My busiest month was {formatMonthYear(recap.peakMonth.key)} with {formatDuration(recap.peakMonth.value)} of reading.</p>
                <BarChart
                  points={recap.months}
                  ariaLabel="Reading time per month in 2026"
                  label={formatMonthYear}
                  tickLabel={formatMonth}
                  formatValue={formatHours}
                  seriesName="Reading time"
                  height={244}
                />
              </>
            ) : <EmptyState>No timed reading recorded for these months.</EmptyState>}
          </section>
          {streak && (
            <section className="card wrapped-streak" data-reveal>
              <div>
                <h2 className="card-title">Longest streak</h2>
                <p className="wrapped-figure"><RollingNumber value={formatCount(streak.length)} /> {streak.length === 1 ? "day" : "days"}</p>
                <p className="card-subtitle">{formatDateRange(streak.start, streak.end)}</p>
              </div>
              <div className="wrapped-cells" aria-hidden="true">
                {Array.from({ length: streak.length }, (_, i) => <span key={i} style={{ animationDelay: `${Math.round(1650 * i / streak.length)}ms` }} />)}
              </div>
            </section>
          )}
        </div>
      </div>
      <WrappedInsights recap={recap} timeZone={library.timeZone} onOpenBook={openBook} />
      <WrappedDetails recap={recap} onOpenBook={openBook} />
      {recap.finishedBooks.length > 0 && <WrappedFinished books={recap.finishedBooks} onOpenBook={openBook} />}
    </article>
  );
}
