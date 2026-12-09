import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRoute, routeHref } from "../src/app/router";

test("Wrapped bookmarks share the public path and preserve the selected book", () => {
  for (const href of ["/#/wrapped?book=b12", "/wrapped?book=b12"]) {
    const route = parseRoute(new URL(href, "https://read.eone.work"));
    assert.equal(route.view, "wrapped");
    assert.equal(route.book, "b12");
    assert.equal(routeHref(route), "/wrapped?book=b12");
    assert.equal(routeHref({ ...route, book: null }), "/wrapped");
  }
  const books = "/#/books?year=2026&q=space+opera";
  assert.equal(routeHref(parseRoute(new URL(books, "https://read.eone.work"))), books);
});
