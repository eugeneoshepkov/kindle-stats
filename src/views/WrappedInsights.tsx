import type { CSSProperties } from "react";
import { formatDate, formatDateRange, formatDuration, formatHourRange, formatHours, formatPercent, formatShortDate, joinAuthors } from "../app/format";
import { languageName, LANGUAGE_SLOTS } from "../app/interests";
import { parseDayKey } from "../app/model";
import type { wrapped2026 } from "../app/stats";
import { BarChart } from "../components/BarChart";
import { BookCover } from "../components/ui";
import "./wrapped-insights.css";

type Recap = NonNullable<ReturnType<typeof wrapped2026>>;
type InsightProps = {
  recap: Pick<Recap, "peakHours" | "peakDay" | "languages" | "avgPerReadingDayMs" | "peakWeek" | "mostReadDaysBook">;
  timeZone: string;
  onOpenBook: (id: string) => void;
};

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

export function WrappedInsights({ recap, timeZone, onOpenBook }: InsightProps) {
  const { peakHours, peakDay, languages, avgPerReadingDayMs, peakWeek, mostReadDaysBook } = recap;
  const peakBook = peakDay?.topBook;
  const lead = languages[0];
  const change = lead?.previousShare != null ? Math.round((lead.share - lead.previousShare) * 100) : null;
  return (
    <div className="wrapped-bento">
      {peakHours && (
        <section className="card wrapped-hours" data-reveal>
          <h2 className="card-title">When I read</h2>
          <p className="wrapped-figure">{hourLabel(peakHours.startHour)}–{hourLabel(peakHours.endHour)}</p>
          <p className="wrapped-copy">I spent <strong>{formatHours(peakHours.ms)}</strong> reading during these three hours of the day. That’s {formatPercent(peakHours.share)} of my recorded reading time.</p>
          <ReadingClock hours={peakHours} />
          <p className="card-subtitle">Local time · {timeZone}</p>
        </section>
      )}

      <div className="wrapped-stack">
        {peakDay && (
          <section className="card" data-reveal>
            <h2 className="card-title">My longest reading day</h2>
            <p className="wrapped-figure"><time dateTime={peakDay.day}>{dateCard.format(parseDayKey(peakDay.day))}</time></p>
            <p className="wrapped-copy">I read for <strong>{formatDuration(peakDay.ms)}</strong> that day. My average on days I read was {formatDuration(avgPerReadingDayMs)}.</p>
            {peakBook && (
              <button type="button" className="wrapped-day-book" onClick={() => onOpenBook(peakBook.book.id)}>
                <BookCover book={peakBook.book} size="medium" />
                <span className="wrapped-book">
                  <strong>{peakBook.book.title}</strong>
                  <span>{joinAuthors(peakBook.book.authors)}</span>
                  <span>{formatDuration(peakBook.ms)} of that day</span>
                </span>
              </button>
            )}
          </section>
        )}

        {lead && (
          <section className="card" data-reveal>
            <h2 className="card-title">The languages I read</h2>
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
        )}
      </div>

      {peakWeek && (
        <section className="card wrapped-week" data-reveal>
          <h2 className="card-title">My strongest seven days</h2>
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
      )}

      {mostReadDaysBook && (
        <section className="card wrapped-companion" data-reveal>
          <h2 className="card-title">The book I read on the most days</h2>
          <button type="button" className="wrapped-companion-book" onClick={() => onOpenBook(mostReadDaysBook.book.id)}>
            <BookCover book={mostReadDaysBook.book} size="large" />
            <span className="wrapped-book">
              <strong>{mostReadDaysBook.book.title}</strong>
              <span>{joinAuthors(mostReadDaysBook.book.authors)}</span>
            </span>
          </button>
          <p className="wrapped-copy">I spent <strong>{formatDuration(mostReadDaysBook.ms)}</strong> with this book across <strong>{mostReadDaysBook.readingDays} {mostReadDaysBook.readingDays === 1 ? "day" : "days"}</strong>.</p>
          <p className="card-subtitle">{formatDateRange(mostReadDaysBook.firstRead, mostReadDaysBook.lastRead)}</p>
        </section>
      )}
    </div>
  );
}
