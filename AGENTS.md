# Kindle Stats Agent Notes

## Data Source

This project is built from Amazon's Kindle export archive, typically downloaded from the Amazon "Request your data" / privacy export flow.

The primary input file expected by the scripts is:

- `Amazon Kindle Data.zip`

The app also uses:

- `Amazon Data Descriptions.csv`

That CSV is not user reading history itself; it is a reference file that helps explain Amazon export datasets.

## What The Archive Contains

`Amazon Kindle Data.zip` is a mixed export with many CSV and JSON files. Only some of them are directly useful for reading analytics. The project currently parses Kindle-specific datasets for:

- document metadata
- reading sessions
- book ownership
- completions / mark-as-read signals
- annotations and notebook behavior
- recommendation views, clicks, and impressions
- search and discovery signals
- Send to Kindle deliveries
- Kindle challenge / rewards events
- library snapshot metrics
- reading day and reader profile summaries

## Main Parsed File Families

Important archive members currently used by the pipeline include:

- `Kindle.KindleDocs.DocumentMetadata.csv`
- `Kindle.reading-insights-sessions_with_adjustments.csv`
- `Kindle.Devices.ReadingSession.csv`
- `Kindle.UserUniqueTitlesCompleted.csv`
- `Kindle.Devices.autoMarkAsRead.csv`
- `Digital.Content.Whispersync/whispersync.csv`
- `Digital.Content.Ownership/*.json`
- `Kindle.ReadingInsightsDayUnits.csv`
- `Kindle.ReadingBehaviorCounts.csv`
- `Kindle.KindleHome.CardViewsOnKindleForAndroidV2.csv`
- `Kindle.KindleHome.CardClicksOnKindleForAndroidV2.csv`
- `Kindle.Ads.or.Recommendations.Info_v1/...csv`
- `Kindle.Devices.MostRecentPageReadActionPerformed_v1/...csv`
- `Kindle.Devices.MostRecentPageRead.Dialog.Actions_v1/...csv`
- `Kindle.Devices.EreaderOpenBook_v1/...csv`
- `Kindle.Devices.EreaderCloseBook_v1/...csv`
- `Kindle.Devices.EReaderAnnotationActions_v2/...csv`
- `Kindle.Devices.EReaderAnnotationActions_v3/...csv`
- `Kindle.Devices.NotebookActions/...csv`
- `Kindle.Devices.kindleNotebookActions_v1/...csv`
- `Kindle.Devices.KindleAppSearchEventGeneral_v2/...csv`
- `Kindle.Devices.KindleAppSearchEventOutcome_v2/...csv`
- `Kindle.Devices.KindleAppSearchEventSectionAsin_v3/...csv`
- `Kindle.SendToKindleEvents/...csv`
- `Kindle.BookRewards.Achievements.2/...csv`
- `Kindle.Devices.KindleMetricsLibrarySize_v2/...csv`

Naming varies between exports. Older exports use versioned names (`..._v1.csv`) and region-suffixed library index files (`_FRA`, `_ZAZ`); newer exports (from 2026-10 on) drop the `_vN` suffix and number the library index files (`.1.1`, `.2.1`). The extractor accepts both. Device telemetry (recommendation impressions, annotation actions, notebook actions, Send to Kindle, search results) is a rolling window, so a newer export does not contain all the history of an older one, and newer exports omit search query text. That is why the extractor merges every export it is given (see below).

## Processed Outputs

The scripts normalize those raw export members into local JSON artifacts under:

- `data/processed/`
- `public/processed/`

The main generated files are:

- `extracted.json`: every parsed dataset, merged across exports
- `reading.json`: the only file the dashboard UI reads (see below)
- `dashboard.json`, `recommendations.json`, `analytics_summary.json`: older pre-aggregated outputs; local only (not copied to `public/`), not used by the UI

Additional event-level JSON files are also written for specific analytics families, such as search, resume/open events, notebook actions, and Send to Kindle history.

## Dashboard Data (`reading.json`)

`buildDerivedMetrics.ts` writes `reading.json` via `src/lib/readingDataset.ts`. A book enters the dashboard once its recorded sessions total at least 20 minutes across all dates and linked copies. The cutoff applies to all views, totals, finishes and habits. The dataset holds book metadata, reading time per book per day, and per-period habit summaries (weekday x hour grid, sitting-length bins). Everything is aggregated in the reader's time zone (`READING_TIME_ZONE`, default: the machine's zone), so every visitor sees the reader's own clock, and the file holds no session timestamps.

Reading time comes from **one** session source. Kindle logs the same reading twice, in `Kindle.reading-insights-sessions_with_adjustments.csv` and in `Kindle.Devices.ReadingSession.csv`, so summing both doubles every total. Reading Insights is the source of truth; device sessions only fill the day or so after its last session. Highlights count only `kindle.highlight` rows in Whispersync; most Whispersync rows are sync markers (last read position and similar), not annotations.

The UI has six views: Overview (period stats, monthly chart, calendar, currently reading or, with nothing in progress, the latest books finished or stopped, year by year), 2026 Wrapped (a neon recap of the year at `/wrapped`, with its own link preview in `wrapped.html`; `App.tsx` forces the dark theme there, so its styles have no light values), Interests (topics, languages by year, favorite authors, how reading shifted), Books (search, filter, sort, per-book detail), Habits (weekday x hour, sitting length) and Finished (by year). Reading fragments less than 10 minutes apart count as one "sitting". "Reading" status means an unfinished book opened in the 30 days before the export's last session, or a finished one re-read for 30+ minutes since, unless `stoppedOn` (below) marks it stopped. `data/raw/book-overrides.json` (keyed by book id) corrects the list by hand:

- `title`, `authors`: replace what Kindle and the catalog lookups produced
- `coverUrl`: a verified cover URL, or `""` for no cover (the app shows a neutral placeholder, which beats a wrong cover)
- `sameAs`: this entry is a duplicate (another file or a store copy of the same book); its reading, finishes and highlights move to that id
- `exclude: true`: not a book; drop it and its reading
- `listed: false`: keep the reading in totals but don't list it as a book (Kindle's `title:untitled` catch-all is one)
- `finished: false`: ignore Kindle's finished mark. Kindle marks books finished manually (`_MANUAL` in `Kindle.UserUniqueTitlesCompleted.csv`) or automatically (`_AUTOMATIC`); automatic marks can fire when a file opens at its end
- `language`: ISO 639-1 code of the edition read, when the title doesn't tell (Cyrillic titles count as `ru`, everything else as `en`)
- `stoppedOn`: the day (YYYY-MM-DD) I stopped reading the book, so it isn't "currently reading" (and counts as set aside in Wrapped) without waiting 30 days for a newer export; reading after that day makes it current again
- `hidden: true`: leave the book out of the public build only

`data/raw/book-links.json` (`byBookId`: an https URL, or `null` for "looked up, no confident match") gives each book's page elsewhere, shown as a button in the book panel and as `link` in `stats.json`. `bun run links` fills it for books it doesn't list yet: Russian books on LiveLib (Goodreads as a fallback), the rest on Goodreads, searching by title and accepting a result only when its title and an author agree with the book (summaries and study guides never count; the most-rated edition wins). It skips hidden books, never overwrites an entry, so a link fixed by hand stays, and `--retry-missing` looks up the `null` ones again. `bun run metrics` copies the links into the dataset.

`data/raw/interests.json` holds the Interests page's topic grouping (each topic: `name`, `fiction`, `books` as book ids) and `authorAliases` (canonical name to spellings in other scripts). The topics are a hand-made grouping, not Kindle data. `bun run metrics` lists books without a topic; add them so new exports keep the page complete.

Without a manual title or author, `src/lib/bookNames.ts` cleans names automatically: "Last, First" becomes "First Last", credentials and "Unknown" are dropped, and store edition tags and "A Novel" subtitles are removed.

## Publishing The Dashboard

`bun run build:public` builds the app into `dist/` and replaces `dist/processed/` with a public copy of `reading.json` (`scripts/preparePublicBuild.ts`):

- only `reading.json` is shipped; the extracted event files and older aggregates never leave `data/processed/`
- Amazon ids (ASINs, personal document ids) become neutral ids like `b12`
- books with `"hidden": true` in `data/raw/book-overrides.json` are removed; their reading time still counts in totals, their finishes don't
- the build warns about titles that still look like file names or source tags, so they can be fixed or hidden

It is deployed to https://read.eone.work as the Cloudflare Worker `read-eone-work` (`wrangler.toml`). Ship it with `bun run deploy`, which runs `build:public` before `wrangler deploy`; never deploy a plain `bun run build`, because its `dist/processed/` is the full local data.

The public preparation step also generates `dist/stats.json`, `dist/stats.md`, and `dist/llms.txt` via `src/lib/agentStats.ts`. Always generate them from `toPublicDataset`'s filtered result, never from the local dataset directly. They share the UI's summary/status calculations, use seconds for durations, and carry snapshot coverage and metric definitions. `src/worker.ts` serves them directly or negotiates Markdown/JSON at `/` using `Accept` or `?format=md|json`. Keep ordinary browser requests on HTML, and preserve `Vary: Accept` on negotiated responses. Hash-based UI filters are not server API parameters.

### Instagram story

`/wrapped/story` (`wrapped/story.html`, `src/views/WrappedStory.tsx`) plays a 9:16 animated story of the year and shares `public/wrapped-2026-story.mp4` through the phone's share sheet. `bun run story` records that video from the public build (so hidden books stay out): it serves `dist/`, opens `/wrapped/story?record` in Google Chrome at 1080x1920, steps every animation frame by frame and encodes 12 s at 30 fps with ffmpeg. Re-record it after a new export, before deploying. Every animation in the story counts its delay from the frame's first paint, so the recorder can seek them all to the same moment; keep new animations that way.

## Updating With A New Export

To refresh the project with a newer Amazon export:

1. Add the new archive to `data/exports/`. Keep the older exports there too.
2. Run `bun run ingest` (or `bun run snapshot`).
3. Run `bun run links` to find Goodreads or LiveLib pages for new books, then `bun run metrics` again.
4. Run `bun run story` to re-record the Instagram story video, then deploy.

The extractor reads every `.zip` in `data/exports/`, ordered by export date (the newest file inside each archive, not the file's mtime), and merges them:

- event datasets (sessions, opens/closes, recommendations, searches, annotation actions, ...) are unioned; identical records count once, keeping the most repeats any single export has
- state datasets (`book_annotations` from Whispersync, `book_ownership`, the reader profile) come from the newest export only, so deletions and returns are respected
- book metadata is merged, with newer exports overriding older ones

If `data/exports/` is empty, the root `Amazon Kindle Data.zip` is used. Set `KINDLE_ARCHIVE_PATH` to extract one archive on its own.

Useful related commands:

- `bun run extract`
- `bun run metrics`
- `bun run sync`
- `bun run snapshot`

## Simple Snapshot Workflow

For a simple versioned-refresh workflow:

1. Put a new Amazon export zip into `data/exports/`.
2. Run `bun run snapshot`.

`bun run snapshot` will:

- name the snapshot after the newest `.zip` in `data/exports/`
- run extract + metrics, merging every export in `data/exports/`
- refresh the current `data/processed/` and `public/processed/` outputs
- copy the resulting processed JSON files into `data/snapshots/<snapshot-id>/processed/`
- write `data/snapshots/<snapshot-id>/snapshot.json` metadata listing the newest export and every merged export

## Important Caveat

Some UI concepts are exact export-backed facts, while others are heuristics derived from the exported behavior.

Examples of strong facts:

- reading sessions
- last read timestamps
- ownership
- completion events
- annotation counts
- search / recommendation telemetry

Examples that should be treated as heuristics unless explicitly backed by a dataset:

- "currently reading" and re-read status (based on recent sessions, as described above)
- Wrapped's "set aside" books (started in the year, unfinished, and either not opened in the last 30 days or marked with `stoppedOn`) and its pace runs (timed from the first reading day after the previous finish and after any 30+ days away)
- sittings (merged session fragments)
- abandonment risk, resumption rate, inferred context labels like "deep work" or "before bed" (the current UI shows none of these)
- any per-book progress percentage if the export does not provide a trustworthy book-level progress field

