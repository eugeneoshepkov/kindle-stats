import { describe, expect, test } from "bun:test";
import { authorsMatch, linkSiteName, mainTitle, parseGoodreadsResults, parseLivelibResults, pickMatch, titleScore } from "../src/lib/bookLinks";

describe("book links", () => {
  test("picks the book itself, not a spin-off or a same-titled book by someone else", () => {
    const candidates = parseGoodreadsResults([
      { bookUrl: "/book/show/51335759-good-girl-bad-blood?from_search=true", bookTitleBare: "Good Girl, Bad Blood", ratingsCount: 864974, author: { name: "Holly  Jackson" } },
      { bookUrl: "/book/show/27424547-bad-blood", bookTitleBare: "Bad Blood (The Naturals, #4)", ratingsCount: 197401, author: { name: "Jennifer Lynn Barnes" } },
      { bookUrl: "/book/show/1-summary", bookTitleBare: "Summary: Bad Blood: Secrets and Lies", ratingsCount: 12, author: { name: "John Carreyrou" } },
      { bookUrl: "/book/show/37976541-bad-blood", bookTitleBare: "Bad Blood: Secrets and Lies in a Silicon Valley Startup", ratingsCount: 300358, author: { name: "John Carreyrou" } }
    ]);
    const book = { title: "Bad Blood: Secrets and Lies in a Silicon Valley Startup", authors: ["John Carreyrou"] };
    expect(pickMatch(book, candidates)?.url).toBe("https://www.goodreads.com/book/show/37976541-bad-blood");
  });

  test("prefers the most-rated edition among equal titles, and gives nothing without an author to check", () => {
    const candidates = [
      { url: "https://www.goodreads.com/book/show/22894542", title: "Im Westen nichts Neues", authors: ["Erich Maria Remarque"], ratings: 533 },
      { url: "https://www.goodreads.com/book/show/1192995", title: "Im Westen nichts Neues", authors: ["Erich Maria Remarque"], ratings: 547477 }
    ];
    expect(pickMatch({ title: "Im Westen nichts Neues", authors: ["Erich Maria Remarque"] }, candidates)?.url).toBe("https://www.goodreads.com/book/show/1192995");
    expect(pickMatch({ title: "Im Westen nichts Neues", authors: [] }, candidates)).toBeNull();
  });

  test("matches authors across scripts and titles across subtitles", () => {
    expect(authorsMatch(["Себастиан Хафнер"], ["Sebastian Haffner"])).toBe(true);
    expect(authorsMatch(["Slava Kurilov"], ["Слава Курилов"])).toBe(true);
    expect(authorsMatch(["Павел Катаев"], ["Слава Курилов"])).toBe(false);
    expect(titleScore("Пункт обогрева. Как я занимался благотворительностью", "Пункт обогрева")).toBe(2);
    expect(titleScore("Пост: Спастись и сохранить", "Пост. Спастись и сохранить")).toBe(3);
    expect(titleScore("Ёлка", "Елка")).toBe(3);
    expect(titleScore("Bad Blood", "Good Girl, Bad Blood")).toBe(0);
    expect(mainTitle("Один в океане. История побега")).toBe("Один в океане");
  });

  test("reads LiveLib's search results and skips its summaries", () => {
    const block = (path: string, title: string, author: string, readers: number) => `
      <div class="object-wrapper object-edition ll-redirect" data-link="${path}" >
        <a href="${path}" class="title">${title}</a>
        <a class="description" href="/author/1" title="${author}">${author}</a>
        <span title="Рейтинг 4.1 (${readers}  читателей, рейтинг ожидания 4.0)"></span>
      </div>`;
    const html = `<div id="objects-block">${block("/book/1008643612-sammari", "Саммари книги «Хрупкие люди»", "Юлия Пирумова", 50)}${block("/book/1006989559-hrupkie-lyudi", "Хрупкие люди. Тайная дверь в мир нарциссов", "Юлия Пирумова", 900)}</div>`;
    const results = parseLivelibResults(html);
    expect(results).toHaveLength(2);
    expect(results[0]).toEqual({ url: "https://www.livelib.ru/book/1008643612-sammari", title: "Саммари книги «Хрупкие люди»", authors: ["Юлия Пирумова"], ratings: 50 });
    expect(pickMatch({ title: "Хрупкие люди. Тайная дверь в мир нарциссов", authors: ["Юлия Пирумова"] }, results)?.url).toBe("https://www.livelib.ru/book/1006989559-hrupkie-lyudi");
  });

  test("names the site a link points to", () => {
    expect(linkSiteName("https://www.goodreads.com/book/show/1")).toBe("Goodreads");
    expect(linkSiteName("https://www.livelib.ru/book/1")).toBe("LiveLib");
    expect(linkSiteName("https://example.org/book")).toBe("example.org");
  });
});
