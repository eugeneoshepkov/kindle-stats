type Env = { ASSETS: { fetch(request: Request): Promise<Response> } };
type Format = "html" | "md" | "json";

const MEDIA_TYPES: Record<Format, string> = { html: "text/html", md: "text/markdown", json: "application/json" };
const AGENT_ASSETS: Record<string, string> = {
  "/stats.md": "text/markdown; charset=utf-8",
  "/stats.json": "application/json; charset=utf-8",
  "/llms.txt": "text/plain; charset=utf-8",
  "/processed/reading.json": "application/json; charset=utf-8"
};
const LINKS = '</llms.txt>; rel="describedby"; type="text/plain", </stats.md>; rel="alternate"; type="text/markdown", </stats.json>; rel="alternate"; type="application/json"';

/** Honor explicit media preferences; a wildcard alone keeps the normal browser experience. */
export function preferredFormat(accept: string | null): Format | null {
  if (!accept?.trim()) return "html";
  const ranges = accept.toLowerCase().split(",").map((entry) => {
    const [type, ...parameters] = entry.trim().split(";");
    const weight = parameters.map((value) => value.trim()).find((value) => value.startsWith("q="));
    const q = weight === undefined ? 1 : Number(weight.slice(2));
    return { type: type.trim(), q: Number.isFinite(q) && q >= 0 && q <= 1 ? q : 0 };
  });
  let best: { format: Format; q: number; specificity: number } | null = null;
  for (const format of ["html", "md", "json"] as const) {
    const media = MEDIA_TYPES[format];
    const match = ranges.map((range) => ({ ...range, specificity: range.type === media ? 2 : range.type === `${media.split("/")[0]}/*` ? 1 : range.type === "*/*" ? 0 : -1 }))
      .filter((range) => range.specificity >= 0)
      .sort((left, right) => right.specificity - left.specificity || right.q - left.q)[0];
    if (match && match.q > 0 && (!best || match.q > best.q || (match.q === best.q && match.specificity > best.specificity))) {
      best = { format, q: match.q, specificity: match.specificity };
    }
  }
  return best?.format ?? null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const isHome = url.pathname === "/" || url.pathname === "/index.html";
    const isRead = request.method === "GET" || request.method === "HEAD";
    if (!isRead) return env.ASSETS.fetch(request);

    let path = url.pathname;
    if (isHome) {
      const query = url.searchParams.get("format");
      if (query !== null && !["html", "md", "markdown", "json"].includes(query)) {
        return new Response(request.method === "HEAD" ? null : "Supported formats: html, md, markdown, json.\n", { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8", Vary: "Accept" } });
      }
      const format = query === null ? preferredFormat(request.headers.get("Accept")) : query === "markdown" ? "md" : query as Format;
      if (format === null) {
        return new Response(request.method === "HEAD" ? null : "Available representations: text/html, text/markdown, application/json.\n", { status: 406, headers: { "Content-Type": "text/plain; charset=utf-8", Vary: "Accept", Link: LINKS } });
      }
      path = format === "html" ? "/" : `/stats.${format}`;
    }

    const assetUrl = new URL(request.url);
    assetUrl.pathname = path;
    // Formats are static snapshots: query parameters don't filter or change their content.
    if (isHome || AGENT_ASSETS[path]) assetUrl.search = "";
    const response = await env.ASSETS.fetch(new Request(assetUrl, request));
    const headers = new Headers(response.headers);
    headers.set("Link", [headers.get("Link"), LINKS].filter(Boolean).join(", "));
    if (isHome) {
      const vary = (headers.get("Vary") ?? "").split(",").map((part) => part.trim()).filter(Boolean);
      if (!vary.some((part) => part.toLowerCase() === "accept" || part === "*")) vary.push("Accept");
      headers.set("Vary", vary.join(", "));
    }
    if (AGENT_ASSETS[path] && response.ok) {
      // Never label an SPA fallback as JSON or Markdown if the public build was skipped.
      if (headers.get("Content-Type")?.includes("text/html")) {
        return new Response(request.method === "HEAD" ? null : "Agent data is unavailable. Please try again later.\n", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", Vary: "Accept" } });
      }
      headers.set("Content-Type", AGENT_ASSETS[path]);
      headers.set("Access-Control-Allow-Origin", "*");
      headers.set("X-Content-Type-Options", "nosniff");
    }
    return new Response(request.method === "HEAD" ? null : response.body, { status: response.status, statusText: response.statusText, headers });
  }
};
