import { useCallback, useEffect, useRef, useState } from "react";
import { formatCount, formatHours, formatShortDate, joinAuthors } from "../app/format";
import type { wrapped2026 } from "../app/stats";
import { GlowingCover } from "../components/ui";
import "./wrapped-finished.css";

type FinishedBook = NonNullable<ReturnType<typeof wrapped2026>>["finishedBooks"][number];

function Arrow({ direction }: { direction: "left" | "right" }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d={direction === "left" ? "M10 3.5 5.5 8l4.5 4.5" : "M6 3.5 10.5 8 6 12.5"} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A side-scrolling shelf of every book finished in the year, oldest first. */
export function WrappedFinished({ books, onOpenBook }: { books: FinishedBook[]; onOpenBook: (id: string) => void }) {
  const track = useRef<HTMLOListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  const measure = useCallback(() => {
    const element = track.current;
    if (!element) return;
    setEdges({ start: element.scrollLeft <= 1, end: element.scrollLeft + element.clientWidth >= element.scrollWidth - 1 });
  }, []);

  useEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    if (track.current) observer.observe(track.current);
    return () => observer.disconnect();
  }, [measure, books]);

  // Scrolls by most of a screenful; the stylesheet makes it smooth unless reduced motion is asked for.
  const page = (direction: 1 | -1) => track.current?.scrollBy({ left: direction * track.current.clientWidth * 0.8 });

  return (
    <section className="card wrapped-finished" data-reveal>
      <header className="card-header">
        <div>
          <h3 className="card-title">Finished in 2026</h3>
          <p className="card-subtitle">{formatCount(books.length)} {books.length === 1 ? "book" : "books"}, in the order I finished them</p>
        </div>
        {!(edges.start && edges.end) && (
          <div className="card-actions">
            <button type="button" className="icon-button" onClick={() => page(-1)} disabled={edges.start} aria-label="Scroll to earlier books">
              <Arrow direction="left" />
            </button>
            <button type="button" className="icon-button" onClick={() => page(1)} disabled={edges.end} aria-label="Scroll to later books">
              <Arrow direction="right" />
            </button>
          </div>
        )}
      </header>

      <ol
        ref={track}
        className="wrapped-finished-track"
        aria-label="Books I finished in 2026, oldest first"
        data-at-start={edges.start || undefined}
        data-at-end={edges.end || undefined}
        onScroll={measure}
      >
        {books.map(({ book, date, ms }, index) => (
          <li key={`${book.id}-${date}`} style={{ animationDelay: `${Math.min(index, 8) * 70}ms` }}>
            <button type="button" className="wrapped-finished-book" onClick={() => onOpenBook(book.id)}>
              <GlowingCover book={book} size="large" />
              <time className="wrapped-finished-date" dateTime={date}>{formatShortDate(date)}</time>
              <strong>{book.title}</strong>
              <span>{joinAuthors(book.authors)}</span>
              {ms !== null && <span>{formatHours(ms)}</span>}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
