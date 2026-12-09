import type { CSSProperties } from "react";
import { formatDate, formatDateRange, formatDuration, formatHourRange, formatHours, formatPercent, formatShortDate, joinAuthors } from "../app/format";
import { languageName, LANGUAGE_SLOTS } from "../app/interests";
import { parseDayKey } from "../app/model";
import type { wrapped2026 } from "../app/stats";
import { BarChart } from "../components/BarChart";
import { GlowingCover } from "../components/ui";
import "./wrapped-insights.css";

type Recap = NonNullable<ReturnType<typeof wrapped2026>>;

const dateCard = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" });
const hourLabel = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

function ReadingClock({ hours }: { hours: NonNullable<Recap["peakHours"]> }) {
  const max = Math.max(...hours.hourlyMs);
  return (
    <svg className="wrapped-clock" viewBox="0 0 320 320" role="img" aria-label="Reading time by hour on a 24-hour clock">
      <desc>Longer spokes mean more reading. The highlighted three hours account for {formatPercent(hours.share)} of reading time.</desc>
      <circle cx="160" cy="160" r="66" className="wrapped-clock-guide" />
      <circle cx="160" cy="160" r="136" className="wrapped-clock-guide" />
      {hours.hourlyMs.map((ms, hour) => {
        const highlighted = (hour - hours.startHour + 24) % 24 < 3;
        return (
          <g key={hour} transform={`rotate(${hour * 15} 160 160)`}>
            <title>{formatHourRange(hour)} · {formatHours(ms)}</title>
            <rect x="150" y="24" width="20" height="70" fill="transparent" />
            {ms > 0 && <line x1="160" x2="160" y1="86" y2={86 - (ms / max) * 56}
              pathLength="1" className={`wrapped-spoke${highlighted ? " is-peak" : ""}`}
              style={{ animationDelay: `${hour * 65}ms` }} />}
          </g>
        );
      })}
      <g className="wrapped-clock-labels" textAnchor="middle" dominantBaseline="central" aria-hidden="true">
        <text x="160" y="10">00</text><text x="310" y="160">06</text>
        <text x="160" y="310">12</text><text x="10" y="160">18</text>
        <text x="160" y="153" className="wrapped-clock-share">{formatPercent(hours.share)}</text>
        <text x="160" y="181">of reading</text>
      </g>
    </svg>
  );
}

export function HoursCard({ peakHours, timeZone }: { peakHours: Recap["peakHours"]; timeZone: string }) {
  if (!peakHours) return null;
  return (
    <section className="card wrapped-hours" data-reveal>
      <h3 className="card-title">When I read</h3>
      <p className="wrapped-figure">{hourLabel(peakHours.startHour)}–{hourLabel(peakHours.endHour)}</p>
      <p className="wrapped-copy">I spent <strong>{formatHours(peakHours.ms)}</strong> reading during these three hours of the day. That’s {formatPercent(peakHours.share)} of my recorded reading time.</p>
      <ReadingClock hours={peakHours} />
      <p className="card-subtitle">Local time · {timeZone}</p>
    </section>
  );
}

export function PeakDayCard({ recap, onOpenBook }: { recap: Pick<Recap, "peakDay" | "avgPerReadingDayMs">; onOpenBook: (id: string) => void }) {
  const { peakDay, avgPerReadingDayMs } = recap;
  if (!peakDay) return null;
  const peakBook = peakDay.topBook;
  return (
    <section className="card" data-reveal>
      <h3 className="card-title">My longest reading day</h3>
      <p className="wrapped-figure"><time dateTime={peakDay.day}>{dateCard.format(parseDayKey(peakDay.day))}</time></p>
      <p className="wrapped-copy">I read for <strong>{formatDuration(peakDay.ms)}</strong> that day. My average on days I read was {formatDuration(avgPerReadingDayMs)}.</p>
      {peakBook && (
        <button type="button" className="wrapped-day-book" onClick={() => onOpenBook(peakBook.book.id)}>
          <GlowingCover book={peakBook.book} size="medium" />
          <span className="wrapped-book">
            <strong>{peakBook.book.title}</strong>
            <span>{joinAuthors(peakBook.book.authors)}</span>
            <span>{formatDuration(peakBook.ms)} of that day</span>
          </span>
        </button>
      )}
    </section>
  );
}

export function LanguagesCard({ languages }: { languages: Recap["languages"] }) {
  const lead = languages[0];
  if (!lead) return null;
  const change = lead.previousShare != null ? Math.round((lead.share - lead.previousShare) * 100) : null;
  return (
    <section className="card wrapped-languages" data-reveal>
      <h3 className="card-title">The languages I read</h3>
      <p className="wrapped-figure">{formatPercent(lead.share)} {languageName(lead.language)}</p>
      <p className="wrapped-copy">
        {change === null ? "Share of reading time on listed books, by edition language."
          : change === 0 ? "Its share of listed reading time held steady to the nearest percentage point compared with the same dates in 2025."
          : `Its share of reading time on listed books ${change > 0 ? "rose" : "fell"} ${Math.abs(change)} percentage point${Math.abs(change) === 1 ? "" : "s"} compared with the same dates in 2025.`}
      </p>
      <ul className="wrapped-language-list" aria-label="Reading time by edition language">
        {languages.map(({ language, ms, share }, index) => (
          <li key={language}>
            <span>{languageName(language)}</span>
            <span className="wrapped-duration">{formatHours(ms)} · {formatPercent(share)}</span>
            <span className="wrapped-track" aria-hidden="true">
              <span style={{ "--light": `var(--cat-${LANGUAGE_SLOTS[language] ?? 4})`, width: `${share * 100}%`, animationDelay: `${index * 220}ms` } as CSSProperties} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PeakWeekCard({ peakWeek }: { peakWeek: Recap["peakWeek"] }) {
  if (!peakWeek) return null;
  return (
    <section className="card wrapped-week" data-reveal>
      <h3 className="card-title">My strongest seven days</h3>
      <p className="wrapped-figure">{formatDuration(peakWeek.ms)}</p>
      <p className="wrapped-copy">{formatDateRange(peakWeek.start, peakWeek.end)} was my busiest seven-day stretch of reading.</p>
      <BarChart
        points={peakWeek.days.map(({ day, ms }) => ({ key: day, value: ms }))}
        ariaLabel="Reading time on each day of my strongest week"
        label={formatDate}
        tickLabel={formatShortDate}
        formatValue={formatDuration}
        seriesName="Reading time"
        height={172}
      />
    </section>
  );
}

/** A full-width feature: the cover, lit by its own colours, and how long the book kept me company. */
export function CompanionCard({ companion, onOpenBook }: { companion: Recap["mostReadDaysBook"]; onOpenBook: (id: string) => void }) {
  if (!companion) return null;
  const { book, ms, readingDays, firstRead, lastRead } = companion;
  return (
    <section className="card wrapped-companion" data-reveal>
      <h3 className="card-title">The book I read on the most days</h3>
      <button type="button" className="wrapped-companion-book" onClick={() => onOpenBook(book.id)}>
        <GlowingCover book={book} size="large" />
        <span className="wrapped-book">
          <strong>{book.title}</strong>
          <span>{joinAuthors(book.authors)}</span>
        </span>
      </button>
      <div className="wrapped-companion-stats">
        <p className="wrapped-figure">{readingDays} {readingDays === 1 ? "day" : "days"}</p>
        <p className="wrapped-copy">I spent <strong>{formatDuration(ms)}</strong> with this book between {formatDateRange(firstRead, lastRead)}.</p>
      </div>
    </section>
  );
}
