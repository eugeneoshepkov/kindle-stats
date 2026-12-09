# Kindle Stats

A local-first Kindle reading dashboard built from Amazon Kindle export data.

Run `bun run dev` and open http://localhost:5173. Views:

- **Overview**: time read, reading days, books finished and streaks for all time or any year; a four-week comparison of reading time, active days and time per reading day; reading time by month (compared with the previous year); a daily reading calendar; currently reading; most read books; year by year
- **2026 Wrapped** brings together the year’s reading time, most-read books, monthly rhythm, finishes and longest streak. It also shows peak reading hours, the longest reading day and how edition languages compare with the same dates last year. The totals are compared with the same dates in 2025. There's also pace (fastest finish, biggest binge, slowest burn), the longest break from reading, discovery (new authors and what became of the books started this year), and a scrollable shelf of every book finished, oldest first. Coverage ends on the latest day in the snapshot.
- **Books**: searchable and sortable books with at least 20 minutes of lifetime reading, with a detail panel per book. The same cutoff applies to dashboard totals and habits.
- **Habits**: when you read (weekday x hour), by weekday and time of day, and how long your sittings last
- **Finished**: books marked finished, grouped by year

## Data provenance

This project uses data from Amazon's Kindle privacy export / "Request your data" flow.

Main raw inputs:

- `Amazon Kindle Data.zip`
- `Amazon Data Descriptions.csv`

For a fuller explanation of where the data comes from, which archive members are parsed, and which metrics are factual vs heuristic, see:

- `AGENTS.md`

## Publishing

`bun run build:public` writes a deployable `dist/` holding only aggregated reading data: no session timestamps, no Amazon ids, nothing from the raw export. To leave a book out, add `"hidden": true` to its entry in `data/raw/book-overrides.json`. Days and hours use `READING_TIME_ZONE` (default: this machine's zone), so every visitor sees the same numbers.

Live at https://read.eone.work. `bun run deploy` runs the public build and ships it to Cloudflare (`wrangler.toml`); never deploy a plain `bun run build`.

## Access for agents

The public build generates these endpoints from the same filtered dataset as the dashboard:

- `/llms.txt`: discovery guide, snapshot dates, and interpretation notes
- `/stats.md`: Markdown summary, the latest four-week comparison, yearly totals, and all listed books
- `/stats.json`: schema version 1, with summaries, the latest four-week comparison, books, daily/monthly totals, and habits
- `/processed/reading.json`: the existing compact per-book daily dataset, documented in `/llms.txt`

No authentication or JavaScript is needed. The home URL also negotiates formats with `Accept` (including quality weights), or accepts an explicit `format` query:

```sh
curl -H 'Accept: text/markdown' https://read.eone.work/
curl -H 'Accept: application/json' https://read.eone.work/
curl 'https://read.eone.work/?format=json'
```

Durations are seconds; dates and habit buckets use the dataset's IANA time zone. `generatedAt` is the snapshot build time, and `coverage` is the range of recorded reading. Status and current streaks refer to the export's last day. Public book IDs can change between snapshots. Hidden books remain excluded; their reading time still contributes to totals. Markdown links to JSON for detailed daily/monthly totals and habit grids.

The Cloudflare Worker in `src/worker.ts` handles negotiation, MIME types, `HEAD`, and discovery headers. Ordinary browser requests receive HTML; no user-agent detection is used. Responses from the home URL vary on `Accept`. `bun run deploy` builds these files before deploying the Worker and assets together. `vite preview` serves the generated files directly but does not emulate Worker negotiation; use `wrangler dev` after `bun run build:public` to test that locally.

## Commands

- `bun run extract`
- `bun run metrics`
- `bun run ingest`
- `bun run snapshot`
- `bun run sync`
- `bun run dev`
- `bun test`

## Refresh with a new export

1. Add the latest archive from Amazon to `data/exports/`, keeping older exports there: newer exports drop older device history, so all of them are merged.
2. Run `bun run ingest`.

## Versioned snapshot workflow

If you want a simpler "drop export and version it" flow:

1. Put the new Amazon Kindle zip into `data/exports/`.
2. Run `bun run snapshot`.

That command will:

- merge every zip in `data/exports/` and name the snapshot after the newest
- refresh the current processed app data
- create a dated snapshot under `data/snapshots/<snapshot-id>/processed/`
- write `snapshot.json` metadata alongside it

Processed outputs are written to:

- `data/processed/`
- `public/processed/`

