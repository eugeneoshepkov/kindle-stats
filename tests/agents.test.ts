import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { buildAgentStats, renderAgentHtml, renderAgentMarkdown, renderLlmsTxt } from "../src/lib/agentStats";
import { toPublicDataset, type DatasetBook, type ReadingDataset } from "../src/lib/readingDataset";
import worker, { preferredFormat } from "../src/worker";

function book(id: string, title: string, finishedOn: string[] = []): DatasetBook {
  return { id, title, authors: ["An Author"], coverUrl: null, seriesTitle: null, genres: [], finishedOn, highlights: 2, sittings: 3, topic: null, language: "en" };
}

function fixture(): ReadingDataset {
  return {
    version: 2,
    generatedAt: "2026-01-04T12:00:00Z",
    timeZone: "Europe/Vienna",
    firstDay: "2026-01-01",
    lastDay: "2026-01-03",
    books: [book("asin:SECRET", "Hidden title", ["2026-01-02"]), book("doc:VISIBLE", "Visible | title\n<script>", ["2026-01-02"])],
    days: [[0, 0, 1800], [1, 1, 600], [1, 2, 1200]],
    topics: [],
    authorAliases: {},
    habits: {
      all: { hours: Array.from({ length: 7 }, () => Array(24).fill(0)), sittingCount: 2, medianSittingSeconds: 1800, longestSittingSeconds: 1800, sittingBins: [[0, 0], [0, 0], [0, 0], [2, 3600], [0, 0]] }
    }
  };
}

describe("agent representations", () => {
  test("uses public data, retaining hidden reading time without hidden metadata or finishes", () => {
    const stats = buildAgentStats(toPublicDataset(fixture(), new Set(["asin:SECRET"])));
    assert.equal(stats.schemaVersion, 1);
    assert.deepEqual(stats.coverage, { firstDay: "2026-01-01", lastDay: "2026-01-03" });
    assert.equal(stats.summary.secondsRead, 3600);
    assert.equal(stats.summary.finished, 1);
    assert.equal(stats.summary.readingDays, 3);
    assert.equal(stats.summary.longestStreak?.length, 3);
    assert.equal(stats.rollingFourWeeks, null);
    assert.doesNotMatch(renderAgentMarkdown(stats), /## Four-week comparison/);
    assert.equal(stats.years[0].secondsRead, 3600);
    assert.deepEqual(stats.monthly, [{ month: "2026-01", secondsRead: 3600 }]);
    assert.deepEqual(stats.daily, [{ day: "2026-01-01", secondsRead: 1800 }, { day: "2026-01-02", secondsRead: 600 }, { day: "2026-01-03", secondsRead: 1200 }]);
    assert.equal(stats.books.length, 1);
    assert.equal(stats.books[0].id, "b1");
    assert.equal(stats.books[0].secondsRead, 1800);
    assert.equal(stats.books[0].status, "finished");
    assert.equal(stats.habits.all.sittingLengthDistribution[3].secondsRead, 3600);
    for (const representation of [JSON.stringify(stats), renderAgentMarkdown(stats), renderLlmsTxt(stats), renderAgentHtml(stats)]) {
      assert.doesNotMatch(representation, /Hidden title|SECRET|doc:VISIBLE|asin:/);
      assert.match(representation, /2026-01-03/);
      assert.match(representation, /snapshot|Snapshot/);
    }
    const markdown = renderAgentMarkdown(stats);
    assert.match(markdown, /Visible \\\| title &lt;script&gt;/);
    assert.doesNotMatch(markdown, /<script>/);
    assert.match(renderLlmsTxt(stats), /https:\/\/read\.eone\.work\/stats\.json/);
    const html = renderAgentHtml(stats);
    assert.match(html, /Visible \| title\n&lt;script&gt;/);
    assert.doesNotMatch(html, /<script>/);
    assert.match(html, /href="https:\/\/read\.eone\.work\/stats\.md"/);
  });

  test("publishes both complete four-week windows in seconds", () => {
    const dataset = fixture();
    dataset.lastDay = "2026-02-25";
    dataset.days = [[0, 0, 1800], [1, 28, 1200], [1, 55, 2400]];
    const stats = buildAgentStats(toPublicDataset(dataset, new Set(["asin:SECRET"])));
    assert.deepEqual(stats.rollingFourWeeks, {
      current: { start: "2026-01-29", end: "2026-02-25", secondsRead: 3600, readingDays: 2, averageSecondsPerReadingDay: 1800 },
      previous: { start: "2026-01-01", end: "2026-01-28", secondsRead: 1800, readingDays: 1, averageSecondsPerReadingDay: 1800 }
    });
    const markdown = renderAgentMarkdown(stats);
    assert.match(markdown, /2026-01-29 through 2026-02-25 \| 3600 \| 2 \| 1800/);
    assert.match(markdown, /2026-01-01 through 2026-01-28 \| 1800 \| 1 \| 1800/);
  });

  test("does not substitute today's date for an empty snapshot", () => {
    const stats = buildAgentStats({ ...fixture(), books: [], days: [], habits: {}, firstDay: null, lastDay: null });
    assert.deepEqual(stats.coverage, { firstDay: null, lastDay: null });
    assert.equal(stats.asOf, null);
    assert.equal(stats.summary.secondsRead, 0);
    assert.equal(stats.summary.periodDays, 0);
    assert.deepEqual(stats.years, []);
    assert.deepEqual(stats.monthly, []);
    assert.match(renderAgentMarkdown(stats), /Recorded reading: none through none/);
  });

  test("the public-build script generates every format after filtering and removes private artifacts", () => {
    const root = mkdtempSync(join(tmpdir(), "kindle-public-"));
    try {
      for (const directory of ["data/processed", "data/raw", "dist/processed"]) mkdirSync(join(root, directory), { recursive: true });
      writeFileSync(join(root, "dist/index.html"), '<html><body><div id="root"></div></body></html>');
      writeFileSync(join(root, "dist/processed/extracted.json"), '{"private":"remove me"}');
      writeFileSync(join(root, "data/processed/reading.json"), JSON.stringify(fixture()));
      writeFileSync(join(root, "data/raw/book-overrides.json"), JSON.stringify({ byBookId: { "asin:SECRET": { hidden: true } } }));
      const script = fileURLToPath(new URL("../scripts/preparePublicBuild.ts", import.meta.url));
      const args = process.versions.bun ? ["run", script] : [...process.execArgv, script];
      const result = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(readdirSync(join(root, "dist/processed")), ["reading.json"]);
      for (const path of ["stats.json", "stats.md", "llms.txt", "processed/reading.json", "index.html"]) {
        assert.doesNotMatch(readFileSync(join(root, "dist", path), "utf8"), /Hidden title|SECRET|doc:VISIBLE/);
      }
      const stats = JSON.parse(readFileSync(join(root, "dist/stats.json"), "utf8"));
      assert.equal(stats.summary.secondsRead, 3600);
      assert.equal(stats.summary.finished, 1);
      assert.deepEqual(stats.books.map((book: { id: string }) => book.id), ["b1"]);
      assert.match(readFileSync(join(root, "dist/index.html"), "utf8"), /<div id="root">\n<h1>[\s\S]*stats\.md[\s\S]*<\/div>/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("content negotiation", () => {
  test("keeps browsers and wildcard-only requests on HTML", () => {
    for (const accept of [null, "", "*/*", "text/*", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"]) {
      assert.equal(preferredFormat(accept), "html", accept ?? "no Accept header");
    }
  });

  test("respects media types, quality weights, specificity and explicit exclusions", () => {
    assert.equal(preferredFormat("text/markdown"), "md");
    assert.equal(preferredFormat("application/json, */*"), "json");
    assert.equal(preferredFormat("TEXT/MARKDOWN; charset=utf-8"), "md");
    assert.equal(preferredFormat("application/json;q=0.4,text/markdown;q=0.8,text/html;q=0.1"), "md");
    assert.equal(preferredFormat("text/markdown;q=0, text/*;q=0.8"), "html");
    assert.equal(preferredFormat("application/json;q=0, */*;q=1"), "html");
    assert.equal(preferredFormat("application/json;q=invalid, text/html"), "html");
    assert.equal(preferredFormat("application/json;q=2"), null);
    assert.equal(preferredFormat("image/png"), null);
  });
});

function assets(fallback = false) {
  const requests: Request[] = [];
  const env = { ASSETS: { async fetch(request: Request) {
    requests.push(request);
    const path = new URL(request.url).pathname;
    const body = !fallback && path === "/stats.json" ? '{"schemaVersion":1}' : !fallback && path === "/stats.md" ? "# Stats\n" : "<html>Dashboard</html>";
    return new Response(body, { headers: { "Content-Type": fallback || path === "/" ? "text/html" : "text/plain", Vary: "Accept-Encoding" } });
  } } };
  return { env, requests };
}

describe("Cloudflare agent routing", () => {
  test("serves JSON at the home URL without a redirect, with cache variation and discovery", async () => {
    const { env, requests } = assets();
    const response = await worker.fetch(new Request("https://read.eone.work/", { headers: { Accept: "application/json" } }), env);
    assert.equal(new URL(requests[0].url).pathname, "/stats.json");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Content-Type"), "application/json; charset=utf-8");
    assert.equal(response.headers.get("Vary"), "Accept-Encoding, Accept");
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");
    assert.match(response.headers.get("Link")!, /llms\.txt/);
    assert.deepEqual(await response.json(), { schemaVersion: 1 });
  });

  test("supports Markdown, explicit format overrides, and direct endpoints", async () => {
    for (const [url, accept] of [
      ["/", "text/markdown"], ["/index.html", "text/markdown"], ["/?format=markdown", "text/html"], ["/?format=md", "*/*"], ["/stats.md", "*/*"]
    ]) {
      const { env } = assets();
      const response = await worker.fetch(new Request(`https://read.eone.work${url}`, { headers: { Accept: accept } }), env);
      assert.equal(response.headers.get("Content-Type"), "text/markdown; charset=utf-8");
      assert.equal(await response.text(), "# Stats\n");
    }
    const { env } = assets();
    const response = await worker.fetch(new Request("https://read.eone.work/?format=html", { headers: { Accept: "application/json" } }), env);
    assert.equal(response.headers.get("Content-Type"), "text/html");
    assert.match(await response.text(), /Dashboard/);
  });

  test("handles HEAD and bad format requests without a body or asset lookup", async () => {
    const { env, requests } = assets();
    const head = await worker.fetch(new Request("https://read.eone.work/", { method: "HEAD", headers: { Accept: "application/json" } }), env);
    assert.equal(head.headers.get("Content-Type"), "application/json; charset=utf-8");
    assert.equal(await head.text(), "");
    assert.equal(requests[0].method, "HEAD");
    const invalid = await worker.fetch(new Request("https://read.eone.work/?format=xml"), env);
    assert.equal(invalid.status, 400);
    const unsupported = await worker.fetch(new Request("https://read.eone.work/", { headers: { Accept: "image/png" } }), env);
    assert.equal(unsupported.status, 406);
    assert.equal(requests.length, 1);
  });

  test("preserves normal asset errors and methods, and rejects an HTML fallback for agent data", async () => {
    const failedEnv = { ASSETS: { async fetch() { return new Response("Missing", { status: 404 }); } } };
    assert.equal((await worker.fetch(new Request("https://read.eone.work/stats.json"), failedEnv)).status, 404);
    const { env, requests } = assets();
    await worker.fetch(new Request("https://read.eone.work/", { method: "POST", body: "payload" }), env);
    assert.equal(requests[0].method, "POST");
    const fallback = await worker.fetch(new Request("https://read.eone.work/", { headers: { Accept: "application/json" } }), assets(true).env);
    assert.equal(fallback.status, 503);
    assert.equal(fallback.headers.get("Cache-Control"), "no-store");
    assert.match(await fallback.text(), /unavailable/);
  });
});
