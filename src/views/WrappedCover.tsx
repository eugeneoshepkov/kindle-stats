import { useState, type PointerEvent } from "react";
import { formatDate, formatDateRange, formatDuration, formatHours } from "../app/format";
import type { Book } from "../app/model";
import { useElementWidth } from "../components/chartUtils";
import { Tooltip } from "../components/Tooltip";
import { BookCover, GlowingCover } from "../components/ui";
import "./wrapped-cover.css";

type Day = { day: string; ms: number };
type WrappedCoverProps = {
  topBooks: { book: Book; ms: number }[];
  days: Day[];
  start: string;
  end: string;
  onOpenBook: (id: string) => void;
};

/** The year as light: one beam per day, as tall as the time read that day. */
function YearSpectrum({ days }: { days: Day[] }) {
  const [frameRef, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<{ index: number; x: number; y: number } | null>(null);
  const max = Math.max(1, ...days.map(({ ms }) => ms));
  const activeDay = active ? days[active.index] : null;

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const index = Math.min(days.length - 1, Math.max(0, Math.floor((x / rect.width) * days.length)));
    setActive({ index, x, y: event.clientY - rect.top });
  };

  return (
    <div className="wrapped-spectrum" ref={frameRef} onPointerMove={onPointerMove} onPointerLeave={() => setActive(null)}>
      <svg
        viewBox={`0 0 ${days.length} 100`}
        preserveAspectRatio="none"
        role="img"
        aria-label="Reading time for each day of the year so far. Taller beams mean more reading."
      >
        <defs>
          <linearGradient id="wrapped-beam" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="100" y2="0">
            <stop offset="0" className="wrapped-beam-base" />
            <stop offset="0.3" className="wrapped-beam-mid" />
            <stop offset="1" className="wrapped-beam-tip" />
          </linearGradient>
          {/* Used by the monthly bars further down the page. */}
          <linearGradient id="wrapped-bar" x1="0" x2="0" y1="1" y2="0">
            <stop offset="0" className="wrapped-beam-base" />
            <stop offset="1" className="wrapped-beam-bar" />
          </linearGradient>
        </defs>
        {active ? <rect className="hover-band" x={active.index} y="0" width="1" height="100" /> : null}
        <path
          className="wrapped-beams"
          d={days.map(({ ms }, index) => (ms > 0 ? `M${index + 0.2} 100V${(100 - (ms / max) * 100).toFixed(2)}h.6V100z` : "")).join("")}
        />
      </svg>
      <Tooltip
        frameWidth={width}
        state={active && activeDay ? {
          x: active.x,
          y: active.y,
          content: (
            <>
              <div className="tooltip-title">{formatDate(activeDay.day)}</div>
              <div className="tooltip-row">{activeDay.ms > 0 ? formatDuration(activeDay.ms) : "No reading"}</div>
            </>
          )
        } : null}
      />
    </div>
  );
}

export function WrappedCover({ topBooks, days, start, end, onOpenBook }: WrappedCoverProps) {
  const [replay, setReplay] = useState(0);
  const lead = topBooks[0];

  return (
    <header className="card wrapped-hero">
      <button type="button" className="wrapped-replay" onClick={() => setReplay((n) => n + 1)}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M13 8a5 5 0 1 1-1.6-3.7M13 2v3h-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Replay intro
      </button>

      <div key={replay} className="wrapped-hero-body">
        <div className="wrapped-headline">
          <h1 id="wrapped-title">
            <span className="wrapped-year">2026</span> <span className="wrapped-year-name">in books</span>
          </h1>
          <p className="wrapped-dates">{formatDateRange(start, end)}. Each beam below is a day.</p>
        </div>

        {lead && (
          <figure className="wrapped-feature">
            <div className="wrapped-stage" aria-hidden="true">
              {topBooks.slice(0, 3).map(({ book }, index) => (
                <div key={book.id} className={`wrapped-volume wrapped-volume-${index + 1}`}>
                  {/* Only the lead casts its colours; three would muddy the stage light. */}
                  {index === 0 ? <GlowingCover book={book} size="large" /> : <BookCover book={book} size="large" />}
                </div>
              ))}
            </div>
            <figcaption className="wrapped-credit">
              Most read:{" "}
              <button type="button" onClick={() => onOpenBook(lead.book.id)}>{lead.book.title}</button>, {formatHours(lead.ms)}
            </figcaption>
          </figure>
        )}

        <YearSpectrum days={days} />
      </div>
    </header>
  );
}
