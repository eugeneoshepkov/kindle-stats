import { useCallback, useEffect, useState } from "react";

export const VIEWS = ["overview", "wrapped", "interests", "books", "habits", "finished"] as const;
export type View = (typeof VIEWS)[number];

export type Route = {
  view: View;
  /** Selected year, or null for all time. */
  year: number | null;
  /** Book shown in the detail panel. */
  book: string | null;
  /** Books view search text. */
  query: string;
};

export function parseRoute({ pathname, search: queryString, hash }: Pick<Location, "pathname" | "search" | "hash">): Route {
  const [path, search = ""] = /^\/wrapped(?:\/|\.html)?$/.test(pathname)
    ? ["wrapped", queryString]
    : hash.replace(/^#\/?/, "").split("?");
  const params = new URLSearchParams(search);
  const year = Number(params.get("year"));

  return {
    view: (VIEWS as readonly string[]).includes(path) ? (path as View) : "overview",
    year: Number.isInteger(year) && year > 0 ? year : null,
    book: params.get("book"),
    query: params.get("q") ?? ""
  };
}

export function routeHref(route: Route): string {
  const params = new URLSearchParams();
  if (route.year !== null && route.view !== "wrapped") {
    params.set("year", String(route.year));
  }
  if (route.query) {
    params.set("q", route.query);
  }
  if (route.book) {
    params.set("book", route.book);
  }
  const search = params.toString();
  const path = route.view === "wrapped" ? "/wrapped" : `/#/${route.view}`;
  return `${path}${search ? `?${search}` : ""}`;
}

export function useRoute(): [Route, (patch: Partial<Route>, options?: { replace?: boolean }) => void] {
  const [route, setRoute] = useState(() => parseRoute(window.location));

  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location));
    window.addEventListener("popstate", onChange);
    window.addEventListener("hashchange", onChange);
    return () => {
      window.removeEventListener("popstate", onChange);
      window.removeEventListener("hashchange", onChange);
    };
  }, []);

  const update = useCallback((patch: Partial<Route>, options?: { replace?: boolean }) => {
    const next = { ...parseRoute(window.location), ...patch };
    const href = routeHref(next);
    if (options?.replace) window.history.replaceState(null, "", href);
    else window.history.pushState(null, "", href);
    setRoute(next);
  }, []);

  return [route, update];
}
