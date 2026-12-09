import { useEffect, useState } from "react";
import { formatCount, formatDateRange, formatHours } from "../app/format";
import { loadLibrary, type Library } from "../app/model";
import { wrapped2026 } from "../app/stats";
import { BookCover, GlowingCover } from "../components/ui";
import { RollingNumber } from "./RollingNumber";
import "./wrapped.css";
import "./wrapped-story.css";

/** Recorded by `bun run story` from the public build; the page offers it to the share sheet. */
const VIDEO_URL = "/wrapped-2026-story.mp4";
/** `?record` drops the controls and fills the window, so the recorder captures the frame alone. */
const recording = new URLSearchParams(window.location.search).has("record");

type Day = { day: string; ms: number };

/** The year's reading as one beam per day, the same shape as the Wrapped hero. */
function beamPath(days: Day[]): string {
  const max = Math.max(1, ...days.map(({ ms }) => ms));
  return days.map(({ ms }, index) => (ms > 0 ? `M${index + 0.2} 100V${(100 - (ms / max) * 100).toFixed(2)}h.6V100z` : "")).join("");
}

/** Fetches the recorded video up front: iOS only opens the share sheet inside the tap, with no download in between. */
function useStoryVideo(): File | null | "missing" {
  const [video, setVideo] = useState<File | null | "missing">(null);
  useEffect(() => {
    if (recording) return;
    fetch(VIDEO_URL)
      .then((response) => (response.ok ? response.blob() : Promise.reject(new Error(String(response.status)))))
      .then((blob) => setVideo(new File([blob], "2026-in-books.mp4", { type: "video/mp4" })))
      .catch(() => setVideo("missing"));
  }, []);
  return video;
}

function ShareButton({ video }: { video: File | null | "missing" }) {
  if (video === "missing") return null;
  if (video === null) return <button type="button" className="story-button is-primary" disabled>Preparing video…</button>;
  const files = [video];
  if (typeof navigator.canShare === "function" && navigator.canShare({ files })) {
    const share = () => navigator.share({ files }).catch(() => undefined);
    return <button type="button" className="story-button is-primary" onClick={share}>Share video</button>;
  }
  return <a className="story-button is-primary" href={VIDEO_URL} download="2026-in-books.mp4">Download video</a>;
}

/** A 9:16 Instagram story of the year: everything sized in container units, so it scales from a phone to the 1080x1920 recording. */
export function WrappedStory() {
  const [library, setLibrary] = useState<Library | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [take, setTake] = useState(0);
  const video = useStoryVideo();

  useEffect(() => {
    loadLibrary().then(setLibrary, (loadError: Error) => setError(loadError.message));
  }, []);

  const recap = library ? wrapped2026(library) : null;
  if (error || (library && !recap)) {
    return <main className="story-page"><p className="story-message">{error ?? "No reading recorded for 2026 in this snapshot."}</p></main>;
  }
  if (!recap) return <main className="story-page" />;

  const lead = recap.topBooks[0];
  const [hours] = formatHours(recap.totalMs).split(" ");
  return (
    <main className={`story-page wrapped${recording ? " is-recording" : ""}`}>
      <div key={take} className="story-frame" data-ready="" aria-label="2026 in books, an animated story">
        <p className="story-eyebrow">read.eone.work · {formatDateRange(recap.start, recap.end)}</p>
        <h1 className="story-title">
          <span className="story-year">2026</span>
          <span className="story-name">in books</span>
        </h1>

        {lead && (
          <figure className="story-feature">
            <div className="story-stage" aria-hidden="true">
              {recap.topBooks.slice(0, 3).map(({ book }, index) => (
                <div key={book.id} className={`story-volume story-volume-${index + 1}`}>
                  {index === 0 ? <GlowingCover book={book} size="large" /> : <BookCover book={book} size="large" />}
                </div>
              ))}
            </div>
            <figcaption className="story-credit">Most read: <strong>{lead.book.title}</strong> · {formatHours(lead.ms)}</figcaption>
          </figure>
        )}

        <div className="story-spectrum" aria-hidden="true">
          <svg viewBox={`0 0 ${recap.days.length} 100`} preserveAspectRatio="none">
            <defs>
              <linearGradient id="story-beam" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="100" y2="0">
                <stop offset="0" className="story-beam-base" />
                <stop offset="0.3" className="story-beam-mid" />
                <stop offset="1" className="story-beam-tip" />
              </linearGradient>
            </defs>
            <path d={beamPath(recap.days)} fill="url(#story-beam)" />
          </svg>
          <span className="story-playhead" />
        </div>

        <dl className="story-totals">
          <div><dt>hours read</dt><dd><RollingNumber value={hours} delay={5400} /></dd></div>
          <div><dt>reading days</dt><dd><RollingNumber value={formatCount(recap.readingDays)} delay={5700} /></dd></div>
          <div><dt>books finished</dt><dd><RollingNumber value={formatCount(recap.finished)} delay={6000} /></dd></div>
        </dl>
      </div>

      {!recording && (
        <div className="story-controls">
          <button type="button" className="story-button" onClick={() => setTake((count) => count + 1)}>Replay</button>
          <ShareButton video={video} />
        </div>
      )}
    </main>
  );
}
