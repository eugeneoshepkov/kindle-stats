import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { toPublicDataset, type ReadingDataset } from "../src/lib/readingDataset";
import { buildAgentStats, renderAgentHtml, renderAgentMarkdown, renderLlmsTxt } from "../src/lib/agentStats";

// Runs after `vite build`: dist/processed ends up holding only the public copy of reading.json.
const workspaceRoot = process.cwd();
const distProcessedDir = join(workspaceRoot, "dist", "processed");
const datasetPath = join(workspaceRoot, "data", "processed", "reading.json");
const overridesPath = join(workspaceRoot, "data", "raw", "book-overrides.json");

if (!existsSync(join(workspaceRoot, "dist", "index.html"))) {
  throw new Error("dist/ is missing. Run `bun run build:public`, which builds the app first.");
}
if (!existsSync(datasetPath)) {
  throw new Error("data/processed/reading.json is missing. Run `bun run ingest` first.");
}

const dataset = JSON.parse(await readFile(datasetPath, "utf8")) as ReadingDataset;
const overrides = existsSync(overridesPath)
  ? (JSON.parse(await readFile(overridesPath, "utf8")) as { byBookId?: Record<string, { hidden?: boolean }> })
  : {};
const hiddenBookIds = new Set(
  Object.entries(overrides.byBookId ?? {})
    .filter(([, override]) => override.hidden === true)
    .map(([bookId]) => bookId)
);

const publicDataset = toPublicDataset(dataset, hiddenBookIds);

rmSync(distProcessedDir, { recursive: true, force: true });
mkdirSync(distProcessedDir, { recursive: true });
await writeFile(join(distProcessedDir, "reading.json"), JSON.stringify(publicDataset));

// Agent representations must use the same filtered public copy as the dashboard.
const stats = buildAgentStats(publicDataset);
await writeFile(join(workspaceRoot, "dist", "stats.json"), JSON.stringify(stats, null, 2) + "\n");
await writeFile(join(workspaceRoot, "dist", "stats.md"), renderAgentMarkdown(stats));
await writeFile(join(workspaceRoot, "dist", "llms.txt"), renderLlmsTxt(stats));

// Fetchers that don't run JavaScript see this summary instead of an empty app shell.
const indexPath = join(workspaceRoot, "dist", "index.html");
const indexHtml = await readFile(indexPath, "utf8");
const emptyRoot = '<div id="root"></div>';
if (!indexHtml.includes(emptyRoot)) throw new Error(`dist/index.html has no ${emptyRoot} to fill.`);
await writeFile(indexPath, indexHtml.replace(emptyRoot, `<div id="root">\n${renderAgentHtml(stats)}\n</div>`));

const sourceMarker = /anna.?s archive|z-?lib|libgen|pdfdrive|oceanofpdf|\.(epub|pdf|azw\d*|mobi)\b/i;
const suspiciousTitles = publicDataset.books.filter((book) => sourceMarker.test(book.title));

console.log(
  `Public build ready in dist/: ${publicDataset.books.length} books (${dataset.books.length - publicDataset.books.length} hidden), ` +
    `data through ${publicDataset.lastDay}, times in ${publicDataset.timeZone}.`
);
if (suspiciousTitles.length > 0) {
  console.warn("These titles look like file names or source tags; fix or hide them in data/raw/book-overrides.json:");
  for (const book of suspiciousTitles) {
    const original = dataset.books.find((entry) => entry.title === book.title);
    console.warn(`  ${original?.id ?? book.id}: ${book.title}`);
  }
}

