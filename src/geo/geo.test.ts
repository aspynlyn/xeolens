import assert from "node:assert/strict";
import { test } from "node:test";
import { judgePage, judgeSeo, judgeSite, type AuditPageInput, type SiteFacts } from "./checks";
import { extractPageFacts, parseSitemap, splitDirectives } from "./extract";
import { isAllowed, parseRobots, type RobotsFetch } from "./robots";

const ok = (body: string): RobotsFetch => ({ kind: "ok", body });

test("robots: 이름이 맞는 그룹을 쓰고, 없으면 * 그룹을 쓴다", () => {
  const r = ok("User-agent: *\nDisallow: /\n\nUser-agent: OAI-SearchBot\nAllow: /\n");
  assert.equal(isAllowed(r, "OAI-SearchBot", "/guide"), true);
  assert.equal(isAllowed(r, "GPTBot", "/guide"), false);
});

test("robots: 같은 이름의 그룹은 합치고, 연달아 쓴 user-agent 는 한 그룹이다", () => {
  const r = ok("User-agent: GPTBot\nUser-agent: PerplexityBot\nDisallow: /private\n\nUser-agent: gptbot\nDisallow: /tmp\n");
  assert.equal(isAllowed(r, "PerplexityBot", "/private/a"), false);
  assert.equal(isAllowed(r, "GPTBot", "/tmp/x"), false);
  assert.equal(isAllowed(r, "GPTBot", "/public"), true);
});

test("robots: 가장 긴 규칙이 이기고, 길이가 같으면 allow", () => {
  const r = ok("User-agent: *\nDisallow: /shop\nAllow: /shop/guide\nDisallow: /a\nAllow: /a\n");
  assert.equal(isAllowed(r, "x", "/shop/cart"), false);
  assert.equal(isAllowed(r, "x", "/shop/guide/1"), true);
  assert.equal(isAllowed(r, "x", "/a"), true);
});

test("robots: * 와 $ 를 지원하고 빈 disallow 는 막지 않는다", () => {
  const r = ok("User-agent: *\nDisallow: /*.pdf$\nDisallow: /search?*q=\nDisallow:\n");
  assert.equal(isAllowed(r, "x", "/files/a.pdf"), false);
  assert.equal(isAllowed(r, "x", "/files/a.pdf?v=1"), true);
  assert.equal(isAllowed(r, "x", "/search?page=2&q=폰"), false);
  assert.equal(isAllowed(r, "x", "/"), true);
});

test("robots: 4xx 면 모두 허용, 5xx 면 모두 막힘, sitemap 줄은 따로 모은다", () => {
  assert.equal(isAllowed({ kind: "missing", status: 404 }, "GPTBot", "/"), true);
  assert.equal(isAllowed({ kind: "unreachable", status: 503 }, "GPTBot", "/"), false);
  assert.deepEqual(parseRobots("Sitemap: https://acme.test/sitemap.xml\nUser-agent: *\nDisallow:\n").sitemaps, [
    "https://acme.test/sitemap.xml",
  ]);
});

const PAGE = `<!doctype html><html lang="ko"><head><title>에이크미 가이드</title>
<meta name="robots" content="index, max-snippet:-1">
<meta property="article:modified_time" content="2026-11-20">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Article","author":{"@type":"Organization","name":"에이크미"}}</script>
<script type="application/ld+json">{ broken</script>
</head><body><h2>개통</h2><p>${"본문 ".repeat(150)}</p>
<a href="/a#top">A</a><a href="https://acme.test/b">B</a><a href="https://other.test/">밖</a><a href="mailto:x@acme.test">메일</a>
<script>var hidden = "${"x".repeat(5000)}";</script></body></html>`;

test("추출: 본문 글자 수는 스크립트를 빼고 세고, 같은 사이트 링크만 모은다", () => {
  const f = extractPageFacts("https://acme.test/guide", PAGE, { contentType: "text/html", xRobotsTag: null });
  assert.equal(f.lang, "ko");
  assert.equal(f.title, "에이크미 가이드");
  assert.ok(f.textLength >= 400 && f.textLength < 1000, `textLength ${f.textLength}`);
  assert.equal(f.h2Count, 1);
  assert.deepEqual(f.links, ["https://acme.test/a", "https://acme.test/b"]);
  assert.deepEqual(f.jsonLd, { blocks: 2, errors: 1, types: ["Article", "Organization"], hasDates: false });
  assert.equal(f.metaDates, true);
  assert.deepEqual(f.robotsDirectives, ["index", "max-snippet:-1"]);
});

test("추출: 빈 앱 뿌리만 있으면 appShell", () => {
  const f = extractPageFacts("https://acme.test/", `<html><body><div id="root"></div><script src="/app.js"></script></body></html>`, {
    contentType: "text/html",
    xRobotsTag: null,
  });
  assert.equal(f.appShell, true);
  assert.equal(f.textLength, 0);
});

test("추출: 지시어는 크롤러 지정과 max-snippet 값을 구분한다", () => {
  assert.deepEqual(splitDirectives("googlebot: nosnippet, max-snippet: 0"), ["googlebot: nosnippet", "googlebot: max-snippet:0"]);
  assert.deepEqual(splitDirectives("noindex", "googlebot"), ["googlebot: noindex"]);
  assert.deepEqual(splitDirectives("otherbot: noindex"), ["otherbot: noindex"]);
});

test("사이트맵: urlset 과 index 를 구분한다", () => {
  assert.deepEqual(parseSitemap("<urlset><url><loc> https://acme.test/a?x=1&amp;y=2 </loc></url></urlset>"), {
    kind: "urlset",
    locs: ["https://acme.test/a?x=1&y=2"],
  });
  assert.equal(parseSitemap("<sitemapindex><sitemap><loc>https://acme.test/s1.xml</loc></sitemap></sitemapindex>").kind, "index");
});

const site = (robots: string): SiteFacts => ({ host: "acme.test", origin: "https://acme.test", robots: ok(robots), llmsTxt: false });
const page = (html: string, extra: Partial<AuditPageInput> = {}): AuditPageInput => ({
  url: "https://acme.test/guide",
  finalUrl: "https://acme.test/guide",
  statusCode: 200,
  error: null,
  skippedByRobots: false,
  facts: extractPageFacts("https://acme.test/guide", html, { contentType: "text/html; charset=utf-8", xRobotsTag: null }),
  ...extra,
});
const resultOf = (findings: { check: string; result: string }[], check: string) => findings.find((f) => f.check === check)?.result;

test("판정: 검색 크롤러가 막히면 실패, 학습 크롤러만 막히면 통과", () => {
  const blocksSearch = judgePage(page(PAGE), site("User-agent: PerplexityBot\nDisallow: /\n"));
  assert.equal(resultOf(blocksSearch, "ai_crawler_access"), "fail");
  const blocksTraining = judgePage(page(PAGE), site("User-agent: GPTBot\nDisallow: /\nUser-agent: Google-Extended\nDisallow: /\n"));
  assert.equal(resultOf(blocksTraining, "ai_crawler_access"), "pass");
  const blocksUser = judgePage(page(PAGE), site("User-agent: ChatGPT-User\nDisallow: /\n"));
  assert.equal(resultOf(blocksUser, "ai_crawler_access"), "warn");
});

test("판정: 인용을 막는 지시어, 본문, 구조화 데이터, 날짜, 제목 구조", () => {
  const f = judgePage(page(PAGE), site(""));
  assert.equal(resultOf(f, "page_fetch"), "pass");
  assert.equal(resultOf(f, "snippet_controls"), "pass");
  assert.equal(resultOf(f, "server_text"), "pass");
  assert.equal(resultOf(f, "structured_data"), "fail"); // 깨진 블록이 있다
  assert.equal(resultOf(f, "content_dates"), "pass");
  assert.equal(resultOf(f, "heading_structure"), undefined); // 1000자 미만이라 보지 않는다

  const blocked = judgePage(page(`<html><head><meta name="googlebot" content="nosnippet"></head><body>짧음</body></html>`), site(""));
  assert.equal(resultOf(blocked, "snippet_controls"), "fail");
  assert.equal(resultOf(blocked, "server_text"), "fail");
  assert.equal(resultOf(blocked, "structured_data"), "warn");
  assert.equal(resultOf(blocked, "content_dates"), "warn");

  const long = judgePage(page(`<html><body><p>${"글 ".repeat(600)}</p></body></html>`), site(""));
  assert.equal(resultOf(long, "heading_structure"), "warn");
});

test("판정: 못 읽은 페이지는 실패로 남기고 나머지 검사는 하지 않는다", () => {
  const f = judgePage(page("", { statusCode: 404, facts: null }), site(""));
  assert.deepEqual(f.map((x) => [x.check, x.result]), [["page_fetch", "fail"]]);
  const skipped = judgePage(page("", { skippedByRobots: true, facts: null, statusCode: null }), site("User-agent: *\nDisallow: /\n"));
  assert.deepEqual(skipped.map((x) => [x.check, x.result]), [
    ["page_fetch", "info"],
    ["ai_crawler_access", "fail"],
  ]);
});

test("판정: robots.txt 를 못 읽으면 사이트 실패", () => {
  assert.equal(judgeSite({ ...site(""), robots: { kind: "unreachable", status: 500 } })[0]!.result, "fail");
  assert.equal(judgeSite({ ...site(""), robots: { kind: "missing", status: 404 } })[0]!.result, "info");
});

const seoPage = (path: string, head: string, body = "<h1>제목</h1>", extra: Partial<AuditPageInput> = {}): AuditPageInput => {
  const url = `https://acme.test${path}`;
  const html = `<html><head>${head}</head><body>${body}</body></html>`;
  return page("", { url, finalUrl: url, facts: extractPageFacts(url, html, { contentType: "text/html", xRobotsTag: null }), ...extra });
};
const meta = (title: string, desc: string, canonical: string) =>
  `<title>${title}</title><meta name="description" content="${desc}"><link rel="canonical" href="${canonical}">`;

test("추출: SEO 사실은 주석·svg 안의 태그를 세지 않는다", () => {
  const f = seoPage("/a", `<!-- <title>주석</title> -->`, `<svg><title>아이콘</title></svg><!-- <h1>x</h1> -->`).facts!;
  assert.equal(f.title, null);
  assert.deepEqual(f.seo, { description: null, h1Count: 0, canonicals: [] });
});

test("SEO 판정: 정상, 없음, 중복", () => {
  const [a, b, c, d] = judgeSeo([
    seoPage("/a", meta("같은 제목", "설명 A", "/a")),
    seoPage("/b", meta("같은 제목", "설명 B", "https://acme.test/b")),
    seoPage("/c", "", "본문"),
    // 다른 주소를 대표로 둔 변형은 제목이 같아도 중복이 아니다
    seoPage("/a?sort=1", meta("같은 제목", "설명 A", "/a")),
  ]);
  assert.deepEqual(["seo_title", "seo_description", "seo_h1", "seo_canonical"].map((k) => resultOf(a!, k)), ["warn", "pass", "pass", "pass"]);
  assert.equal(a!.find((f) => f.check === "seo_title")!.detail!.duplicates, 1);
  assert.equal(resultOf(b!, "seo_title"), "warn");
  assert.deepEqual(["seo_title", "seo_description", "seo_h1", "seo_canonical"].map((k) => resultOf(c!, k)), ["fail", "warn", "warn", "warn"]);
  assert.deepEqual(["seo_title", "seo_canonical"].map((k) => resultOf(d!, k)), ["pass", "info"]);
});

test("SEO 판정: canonical 이 가리키는 곳과 깨진 내부 링크", () => {
  const gone = page("", { url: "https://acme.test/gone", finalUrl: "https://acme.test/gone", statusCode: 404, facts: null });
  const [toGone, otherHost, many, invalid, links, unknown] = judgeSeo([
    seoPage("/1", meta("1", "1", "/gone")),
    seoPage("/2", meta("2", "2", "https://other.test/2")),
    seoPage("/3", meta("3", "3", "/3") + `<link rel="canonical" href="/x">`),
    seoPage("/4", meta("4", "4", "")),
    seoPage("/5", meta("5", "5", "/5"), `<h1>5</h1><a href="/gone">없는 곳</a><a href="/1">있는 곳</a><a href="/unread">안 읽은 곳</a>`),
    seoPage("/6", meta("6", "6", "/6"), `<h1>6</h1><a href="/unread">안 읽은 곳</a>`),
    gone,
  ]);
  assert.deepEqual([toGone, otherHost, many, invalid].map((f) => resultOf(f!, "seo_canonical")), ["fail", "warn", "fail", "fail"]);
  const l = links!.find((f) => f.check === "seo_internal_links")!;
  assert.equal(l.result, "fail");
  assert.deepEqual(l.detail, { links: 3, checked: 2, broken: 1, urls: ["https://acme.test/gone"] });
  assert.equal(resultOf(unknown!, "seo_internal_links"), undefined);
});

test("SEO 판정: noindex, 못 읽은 페이지, SEO 사실이 없는 옛 진단은 판정하지 않는다", () => {
  const old = seoPage("/old", meta("옛", "옛", "/old"));
  delete old.facts!.seo;
  assert.deepEqual(
    judgeSeo([seoPage("/n", `<meta name="robots" content="noindex">`), page("", { statusCode: 500, facts: null }), old]),
    [[], [], []],
  );
});
