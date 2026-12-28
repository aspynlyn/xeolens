import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { decode } from "../../suggest/site";
import { auditLimits } from "../audit";
import { fetchText } from "../fetch";
import { crawlSite, HygieneAbort, resolveBase, spaced } from "./crawl";
import { extractHygieneFacts } from "./extract";
import { probeImage } from "./images";
import { unread } from "./rules";
import { parseEntries } from "./sitemap";
import type { HygienePage } from "./types";
import { keyOf, toPath } from "./url";

type Handler = (req: IncomingMessage, res: ServerResponse, nth: number) => void;
let routes: Record<string, Handler> = {};
let hits: string[] = [];
let base = "";

const server = createServer((req, res) => {
  const nth = hits.filter((h) => h === req.url).length;
  hits.push(req.url!);
  const handler = routes[req.url!];
  if (handler) handler(req, res, nth);
  else res.writeHead(404, { "content-type": "text/html" }).end("없음");
});
before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  routes = {};
  hits = [];
});

const send = (body: string, type = "text/html", status = 200, headers: Record<string, string> = {}): Handler =>
  (_, res) => void res.writeHead(status, { "content-type": type, ...headers }).end(body);
const cut: Handler = (_, res) => {
  res.writeHead(200, { "content-type": "text/html", "content-length": "1000" });
  res.write("<title>반쪽");
  setTimeout(() => res.destroy(), 10);
};
const html = (body = "") => send(`<title>에이크미</title>${body}`);
const sitemap = (...paths: string[]) =>
  send(`<urlset>${paths.map((p) => `<url><loc>${p.startsWith("http") ? p : base + p}</loc></url>`).join("")}</urlset>`, "application/xml");

async function crawl(opts: { maxPages?: number; delayMs?: number } = {}) {
  const pages: HygienePage[] = [];
  const waits: number[] = [];
  const run = crawlSite({
    base, lang: "ko", maxPages: opts.maxPages ?? 100, delayMs: opts.delayMs ?? 0,
    save: async (p) => void pages.push(p),
    wait: async (ms) => void waits.push(ms),
  });
  const error = await run.then(() => null, (e: unknown) => e);
  return { crawl: error ? null : await run, error, pages, waits, page: (path: string) => pages.find((p) => p.path === path) };
}
const none = async () => {};
const probe = (url: string, own: string) => probeImage(url, own, none);
const aborted = (error: unknown, message: RegExp) => {
  assert.ok(error instanceof HygieneAbort, String(error));
  assert.match(error.message, message);
};

test("주소: 페이지 기준으로 풀고 ?page=N 만 남긴다", () => {
  const b = "https://acme.test";
  const at = (raw: string, page = "/faq/") => toPath(raw, b + page, b);
  assert.equal(at(""), "/faq/");
  assert.equal(keyOf("/faq/"), "/faq");
  assert.equal(keyOf("/"), "/");
  assert.equal(at("?page=2"), "/faq/?page=2");
  assert.equal(keyOf("/faq/?page=2"), "/faq?page=2");
  assert.equal(at("?sort=a"), "/faq/");
  assert.equal(at("?page=2&s=1"), "/faq/");
  assert.equal(at("foo", "/a/b"), "/a/foo");
  assert.equal(at("../x", "/a/b/c"), "/a/x");
  assert.equal(at("https://ACME.test/A"), "/A");
  assert.equal(at("http://acme.test/a"), null);
  assert.equal(at("https://acme.test.other.test/a"), null);
  assert.equal(at("mailto:x@acme.test"), null);
  assert.equal(at("/가"), at("/%ea%b0%80"));
  assert.equal(at("/100%"), "/100%");
});

test("엔티티: 글자가 될 수 없는 번호는 던지지 않고 버린다", async () => {
  assert.equal(decode("a&#99999999;b&#0;c&#xD800;d&#44032;"), "abcd가");
  routes["/nul"] = send("a\0b");
  assert.equal((await fetchText(`${base}/nul`, "text/html", 100)).body, "ab");
});

const extract = (body: string, xRobotsTag: string | null = null, contentType: string | null = "text/html") =>
  extractHygieneFacts("https://acme.test/a/b", body, { contentType, xRobotsTag }, "https://acme.test", true);

test("추출: 속성 순서·따옴표를 가리지 않고 svg·주석·스크립트 안은 세지 않는다", () => {
  const f = extract(`<html lang=ko><!-- <title>주석</title><meta name="robots" content="noindex"> --><svg><title>아이콘</title></svg>
    <title>에이크미 &amp; 볼트폰</title><meta content='설명  글' name=description><link href=/a/b rel="alternate canonical">
    <meta name="og:title" content="이름"><meta content="속성" property="og:title"><meta property="og:image" content=""><meta name="og:image" content="/i.png?a=1&amp;b=2">
    <script>"<meta name='robots' content='noindex'>"</script><script type="application/ld+json">{"@type":["Product","Thing"]}</script><h1>1</h1><!-- <h1>2</h1> -->`);
  assert.deepEqual(f, {
    contentType: "text/html", title: "에이크미 & 볼트폰", description: "설명 글", canonical: "/a/b",
    ogTitle: "속성", ogDescription: "", ogImage: "/i.png?a=1&b=2", noindex: false, robots: "", h1Count: 1, lang: "ko",
    ldTypes: ["Product", "Thing"], links: [],
  });
});

test("추출: 구조화 데이터 유형에서 jsonb 가 받지 않는 글자를 뺀다", () => {
  const f = extract(String.raw`<script type="application/ld+json">{"@type":["A\u0000","B\ud800"]}</script>`);
  assert.deepEqual(f.ldTypes, ["A", "B\ufffd"]);
});

test("추출: 이름이 svg 로 시작하는 요소, 스스로 닫는 svg, 스크립트 속 주석 표시가 뒤의 내용을 지우지 않는다", () => {
  const page = `<title>가이드</title><meta name="description" content="설명"><a href="/a">1</a><h1>제목</h1><a href="/b">2</a>`;
  for (const before of [`<svg-icon name="menu"></svg-icon>`, `<template-card></template-card>`, `<svg class="i"/>`, `<svg class=i />`, `<script>var a = "<!--";</script>`, "<!-->", "<!--$-->"]) {
    const f = extract(`${before}${page}<svg><title>아이콘</title><a href="/icon">x</a></svg><!-- 끝 --><template><h1>x</h1></template>`);
    assert.deepEqual([f.title, f.description, f.h1Count, f.links], ["가이드", "설명", 1, ["/a", "/b", "/icon"]], before);
  }
});

test("추출: noscript·svg 안의 링크는 세고, 그 안의 제목·메타·h1 은 세지 않는다", () => {
  const f = extract(`<title>목록</title><noscript><title>x</title><meta name="description" content="x"><meta name="robots" content="noindex"><h1>x</h1>
    <a href="/list?page=2">다음</a></noscript><svg><a href="/map/seoul"><title>서울</title></a></svg><a href="/after">뒤</a>`);
  assert.deepEqual([f.title, f.description, f.noindex, f.h1Count, f.links], ["목록", "", false, 0, ["/after", "/list?page=2", "/map/seoul"]]);
});

test("추출: --!> 로 닫은 주석도 닫힌 것이다", () => {
  const f = extract(`<!-- 배너 --!><h1>제목</h1><a href="/a">1</a><!-- 끝 --><a href="/b">2</a><!--!><a href="/c">3</a>--><a href="/d">4</a>`);
  assert.deepEqual([f.h1Count, f.links], [1, ["/a", "/b", "/d"]]);
});

test("추출: 속성은 이름 전체로 찾고 따옴표 안의 > 에서 끊지 않는다", () => {
  const f = extract(`<html data-lang="en" lang="ko"><meta data-name="foo" name="description" data-content="x" content="홈 > 가이드 > 하나">
    <meta property="og:title" content="홈 > 둘"><meta property="og:image" content='/i.png?a=>1'><link rel="canonical" data-href="/zzz" href="/a/b">`);
  assert.deepEqual([f.lang, f.description, f.ogTitle, f.ogImage, f.canonical], ["ko", "홈 > 가이드 > 하나", "홈 > 둘", "/i.png?a=>1", "/a/b"]);
  assert.equal(extract(`<html xml:lang="ko">`).lang, "");
  // 닫지 않은 따옴표에서 엉뚱한 값을 만들지 않는다
  assert.equal(extract(`<meta name="description" content="홈 > 가이드>`).description, "");
});

test("추출: 짝 없는 따옴표가 뒤의 링크를 삼키지 않는다", () => {
  assert.deepEqual(extract(`<a href="/a" title=Don't>a</a><a href="/b">b</a><p>it's</p><a href="/c">c</a>`).links, ["/a", "/b", "/c"]);
  assert.deepEqual(extract(`<a href="/a" title=Don't>a</a><a href="/b">b</a>`).links, ["/a", "/b"]);
});

test("추출: 닫지 않은 태그가 많아도 오래 걸리지 않는다", () => {
  const started = performance.now();
  for (const piece of ["<!--", "<svg>", "<a x='", "<a ", '<a b="']) extract(piece.repeat(200_000));
  assert.ok(performance.now() - started < 5000);
});

test("추출: noindex 를 빈칸이나 ; 로 나눠 적어도 읽고, 누구에게 한 말인지 모르면 단정하지 않는다", () => {
  const meta = (content: string) => extract(`<meta name="robots" content="${content}">`).noindex;
  assert.equal(meta("noindex nofollow"), true);
  assert.equal(meta("nofollow; noindex"), true);
  assert.equal(meta("nofollow max-image-preview: none"), false);
  const header = (value: string) => {
    const f = extract("", value);
    return f.noindexUnclear ? "unclear" : f.noindex;
  };
  assert.equal(header("noindex nofollow"), true);
  // fetch 가 헤더 두 개를 이은 것인지 한 줄인지 구분할 수 없다
  assert.equal(header("bingbot: nofollow, noindex"), "unclear");
  assert.equal(header("noindex, bingbot: nofollow"), true);
  assert.equal(header("bingbot: noindex, nofollow"), false);
  assert.equal(header("googlebot: nofollow, noindex"), true);
});

test("추출: noindex 는 모두에게 또는 googlebot 에게 준 것만 센다", () => {
  const robots = (content: string) => extract(`<meta name="robots" content="${content}">`).noindex;
  assert.equal(robots("NOINDEX, follow"), true);
  assert.equal(robots("none"), true);
  assert.equal(robots("max-image-preview:none"), false);
  assert.equal(extract("", "bingbot: noindex").noindex, false);
  assert.equal(extract("", "googlebot: noindex").noindex, true);
});

test("추출: 내부 링크", () => {
  const f = extract(`<a data-href="/x" href="/y/">1</a><a class="[&>p]:x" href='/q'>2</a><a href=/u>3</a><a href="foo#t">4</a>
    <a href="#top">5</a><a href="mailto:x@acme.test">6</a><a href="https://other.test/">7</a><a href="/f.pdf">8</a><a href="/_next/a">9</a>
    <a href="">10</a><!-- <a href="/c">11</a> --><a href="/y/">12</a>`);
  assert.deepEqual(f.links, ["/a/b", "/a/foo", "/q", "/u", "/y/"]);
  assert.equal(extract(Array.from({ length: 250 }, (_, i) => `<a href="/p/${i}">x</a>`).join("")).links.length, 250);
  assert.deepEqual(extract(`<title>x</title><a href="/y">1</a>`, null, "application/pdf").links, []);
  assert.equal(extract("<title>x</title>", null, null).title, "x");
});

test("추출: 파일처럼 끝나는 페이지로 가는 링크도 센다", () => {
  const body = ["/docs/next.js", "/learn/robots.txt", "/feed.xml", "/brochure.pdf", "/photo.png"].map((p) => `<a href="${p}">x</a>`).join("");
  assert.deepEqual(extract(body).links, ["/docs/next.js", "/feed.xml", "/learn/robots.txt"]);
  const listed = extractHygieneFacts("https://acme.test/", body, { contentType: null, xRobotsTag: null }, "https://acme.test", true, (p) => p === "/brochure.pdf");
  assert.ok(listed.links.includes("/brochure.pdf"));
});

test("크롤: 파일처럼 끝나는 사이트맵 페이지는 고아가 아니고, 그런 주소의 깨진 링크도 읽는다", async () => {
  routes["/sitemap.xml"] = sitemap("/", "/docs/next.js", "/brochure.pdf");
  routes["/"] = html(`<a href="/docs/next.js">1</a><a href="/brochure.pdf">2</a><a href="/docs/node.js">3</a><a href="/other.pdf">4</a>`);
  routes["/docs/next.js"] = html();
  routes["/brochure.pdf"] = send("", "application/pdf");
  const r = await crawl();
  assert.deepEqual(r.page("/")!.facts!.links, ["/brochure.pdf", "/docs/next.js", "/docs/node.js"]);
  assert.equal(r.page("/docs/node.js")!.statusCode, 404);
  assert.equal(hits.includes("/other.pdf"), false);
});

test("사이트맵 해석: 속성, CDATA, 다른 이름공간, 형식이 아닌 것", () => {
  assert.deepEqual(
    parseEntries(`<urlset xmlns="x"><url id="1"><image:image><image:loc>https://acme.test/i.png</image:loc></image:image>
      <loc><![CDATA[ https://acme.test/a?x=1&y=2 ]]></loc><lastmod> 2026-12-01 </lastmod></url><!-- <url><loc>https://acme.test/c</loc></url> -->
      <url><loc>https://acme.test/b?x=1&amp;y=2</loc><lastmod/></url></urlset>`),
    { kind: "urlset", entries: [{ loc: "https://acme.test/a?x=1&y=2", lastmod: "2026-12-01" }, { loc: "https://acme.test/b?x=1&y=2", lastmod: null }] },
  );
  assert.equal(parseEntries("<sitemapindex><sitemap><loc>https://acme.test/s.xml</loc></sitemap></sitemapindex>").kind, "index");
  assert.equal(parseEntries("<html>점검 중</html>").kind, null);
  assert.equal(parseEntries("<urlset><url><loc>https://acme.test/a</loc></url><url><loc>https://acme").kind, "cut");
  assert.equal(parseEntries("<sitemapindex><sitemap><loc>https://acme.test/s.xml</loc></sitemap>").kind, "cut");
  assert.equal(parseEntries(`<urlset xmlns="x"/>`).kind, "urlset");
});

test("크롤: 중첩된 사이트맵을 따라가고 1차 뒤에 링크 대상을 읽는다", async () => {
  const index = (...names: string[]) => send(`<sitemapindex>${names.map((n) => `<sitemap><loc>${base}${n}</loc></sitemap>`).join("")}</sitemapindex>`);
  routes["/robots.txt"] = send(`User-agent: *\nDisallow: /private\nSitemap: https://other.test/s.xml\nSitemap: ${base}/index.xml`, "text/plain");
  routes["/index.xml"] = index("/nested.xml");
  routes["/nested.xml"] = index("/index.xml", "/pages.xml");
  routes["/pages.xml"] = sitemap("/faq/", "/faq", "/", "/view?id=1", "/view?id=2", "https://other.test/x", `/${"a".repeat(2001)}`);
  routes["/"] = html(`<a href="/new/">1</a><a href="/new">2</a><a href="/private/x">3</a><a href="/faq">4</a><a href="/${"b".repeat(2001)}">5</a>`);
  routes["/faq/"] = html();
  routes["/view?id=1"] = html();
  routes["/new"] = html(`<a href="/deeper">6</a>`);
  const r = await crawl();
  assert.equal(r.error, null);
  assert.deepEqual(r.pages.map((p) => [p.path, p.url, p.pass]), [
    ["/", `${base}/`, 1], ["/faq", `${base}/faq/`, 1], ["/view", `${base}/view`, 1], ["/new", `${base}/new`, 2],
  ]);
  assert.deepEqual(hits, ["/robots.txt", "/index.xml", "/nested.xml", "/pages.xml", "/", "/faq/", "/view?id=1", "/new", "/new/"]);
  assert.deepEqual({ ...r.crawl, robots: null }, { robots: null, lang: "ko", images: {}, offHost: 1, merged: 1, tooLong: 2 });
  assert.deepEqual(r.page("/")!.facts!.links, ["/faq", "/new", "/new/", "/private/x"]);
  assert.deepEqual(r.page("/new")!.facts!.links, []);
  assert.equal(r.page("/view")!.statusCode, 200);
});

test("크롤: 비교는 쿼리를 뗀 경로로 하고 요청은 적힌 쿼리를 붙여 한다", async () => {
  routes["/robots.txt"] = send("User-agent: *\nDisallow: /*?secret=", "text/plain");
  routes["/sitemap.xml"] = sitemap("/", "/deal?cur=SKT", "/list?page=2");
  routes["/"] = html(`<a href="/deal?cur=KT">1</a><a href="/trend?storage=512GB">2</a><a href="/trend?storage=256GB&amp;a=1">3</a>
    <a href="/both?utm=x">4</a><a href="/both">5</a><a href="/slash?q=1">6</a><a href="/hidden?secret=1">7</a><a href="/list?page=3">8</a><a href="/some?secret=1">9</a><a href="/some?z=1">10</a>`);
  const moved = `${base}/slash/?q=1`;
  for (const path of ["/deal?cur=SKT", "/list?page=2", "/list?page=3", "/trend?storage=256GB&a=1", "/both", "/slash/?q=1", "/some?z=1"]) routes[path] = html();
  routes["/slash?q=1"] = send("", "text/html", 308, { location: moved });
  const r = await crawl();
  assert.equal(r.error, null);
  assert.deepEqual(hits.slice(2), ["/", "/deal?cur=SKT", "/list?page=2", "/both", "/list?page=3", "/slash?q=1", "/slash/?q=1", "/some?z=1", "/trend?storage=256GB&a=1"]);
  assert.deepEqual(r.pages.filter((p) => p.statusCode !== 200).map((p) => [p.path, p.skippedByRobots]), [["/hidden", true]]);
  assert.deepEqual([r.page("/deal")!.url, r.page("/trend")!.url], [`${base}/deal`, `${base}/trend`]);
});

test("크롤: 상한은 2차를 자르고, 사이트맵이 넘으면 멈춘다", async () => {
  routes["/sitemap.xml"] = sitemap("/", "/a");
  routes["/"] = html(`<a href="/x">1</a><a href="/y">2</a>`);
  routes["/a"] = routes["/x"] = routes["/y"] = html();
  assert.deepEqual((await crawl({ maxPages: 3 })).pages.map((p) => p.path), ["/", "/a", "/x"]);
  const over = await crawl({ maxPages: 1 });
  aborted(over.error, /2개가 상한 1개/);
  assert.equal(over.pages.length, 0);
});

test("크롤: 상한을 넘은 순간 남은 사이트맵을 받지 않는다", async () => {
  routes["/sitemap.xml"] = send(`<sitemapindex>${["/1.xml", "/2.xml", "/3.xml"].map((p) => `<sitemap><loc>${base}${p}</loc></sitemap>`).join("")}</sitemapindex>`);
  routes["/1.xml"] = sitemap("/a", "/b", "/c");
  aborted((await crawl({ maxPages: 2 })).error, /3개 이상이 상한 2개/);
  assert.deepEqual(hits, ["/robots.txt", "/sitemap.xml", "/1.xml"]);
});

test("크롤: 사이트맵이 중간에 끊겼으면 멈춘다", async () => {
  routes["/sitemap.xml"] = send(`<urlset><url><loc>${base}/</loc></url><url><loc>${base}/a`, "application/xml");
  const r = await crawl();
  aborted(r.error, /중간에 끊겨 있습니다: \/sitemap\.xml$/);
  assert.equal(r.pages.length, 0);
});

test("크롤: 끝 슬래시만 다른 두 주소가 링크돼 있으면 열리는 쪽을 읽고 다른 쪽의 응답도 남긴다", async () => {
  routes["/sitemap.xml"] = sitemap("/");
  routes["/"] = html(`<a href="/z/">1</a><a href="/z">2</a><a href="/y/">3</a><a href="/y">4</a>`);
  routes["/z"] = send("", "text/html", 308, { location: "/z/" });
  routes["/z/"] = routes["/y/"] = html();
  const r = await crawl();
  const z = r.page("/z")!;
  assert.deepEqual([z.url, z.statusCode, z.facts!.alias], [`${base}/z/`, 200, { statusCode: 308, redirectUrl: `${base}/z/` }]);
  assert.equal(r.page("/y")!.facts!.alias!.statusCode, 404);
  assert.equal(r.pages.length, 3);

  // 먼저 읽은 쪽이 열려도 다른 쪽의 문제를 놓치지 않는다
  routes["/z"] = html();
  routes["/z/"] = send("", "text/html", 308, { location: "/z" });
  routes["/y"] = html();
  const again = await crawl();
  assert.deepEqual([again.page("/z")!.url, again.page("/z")!.facts!.alias!.statusCode], [`${base}/z`, 308]);
  assert.equal(again.page("/y")!.facts!.alias, undefined);
});

test("크롤: 열리는 모양이 없는데 못 읽은 모양이 있으면 그 페이지는 못 읽은 것이다", async () => {
  routes["/sitemap.xml"] = sitemap("/");
  routes["/"] = html(`<a href="/z">1</a><a href="/z/">2</a>`);
  routes["/z"] = send("", "text/html", 308, { location: "/z/" });
  routes["/z/"] = send("", "text/html", 503);
  assert.deepEqual([(await crawl()).page("/z")!].map((p) => [p.url, p.statusCode, unread(p)]), [[`${base}/z/`, 503, true]]);
  routes["/z/"] = (req) => void req.socket.destroy();
  assert.ok((await crawl()).page("/z")!.error);

  routes["/robots.txt"] = send("User-agent: *\nDisallow: /z/", "text/plain");
  hits = [];
  const z = (await crawl()).page("/z")!;
  assert.deepEqual([z.url, z.statusCode, z.skippedByRobots], [`${base}/z`, 308, true]);
  assert.equal(hits.includes("/z/"), false);
  // 막히지 않은 모양이 열리면 읽은 것이다
  routes["/z"] = html();
  assert.equal((await crawl()).page("/z")!.skippedByRobots, false);
});

test("크롤: 사이트맵 주소가 끝 슬래시만 바꿔 넘기면 넘긴 쪽의 내용과 링크를 읽는다", async () => {
  routes["/sitemap.xml"] = sitemap("/", "/a", "/b", "/c", "/d", "/e");
  routes["/"] = html(`<a href="/a/">1</a><a href="/b">2</a><a href="/c/">3</a>`);
  for (const p of ["/a", "/b", "/d", "/e"]) routes[p] = send("", "text/html", 308, { location: `${p}/?from=1` });
  routes["/a/"] = html(`<a href="/a">나</a><a href="/deep">4</a>`);
  // 넘기지 않아도, 링크에 적힌 모양이 열리면 그쪽을 본다
  routes["/b/?from=1"] = routes["/c/"] = html();
  routes["/d/?from=1"] = send("", "text/html", 503);
  routes["/e/?from=1"] = (req) => void req.socket.destroy();
  const r = await crawl();
  assert.equal(r.error, null);
  const seen = (path: string) => {
    const p = r.page(path)!;
    return [p.url.slice(base.length), p.statusCode, unread(p), p.facts?.listed?.statusCode, p.facts?.alias?.statusCode];
  };
  assert.deepEqual(seen("/a"), ["/a/", 200, false, 308, undefined]); // 자기 링크는 세지 않는다
  assert.deepEqual(seen("/b"), ["/b/", 200, false, 308, 308]);
  assert.deepEqual(seen("/c"), ["/c/", 200, false, 404, undefined]);
  assert.deepEqual(seen("/d"), ["/d/", 503, true, 308, undefined]);
  assert.deepEqual(seen("/e"), ["/e/", null, true, 308, undefined]);
  assert.deepEqual(r.page("/a")!.facts!.listed, { path: "/a", statusCode: 308, redirectUrl: `${base}/a/?from=1` });
  assert.equal(r.page("/deep")!.pass, 2);
  assert.equal(new Set(hits).size, hits.length - 2, "다시 읽은 것은 /d/ 와 /e/ 뿐이다");
});

test("크롤: 뒤늦게 읽은 페이지가 알려 준 다른 모양도 읽고, 다른 모양이 다 안 열리면 링크에 적힌 쪽의 응답을 남긴다", async () => {
  routes["/sitemap.xml"] = sitemap("/", "/a", "/b", "/c");
  routes["/"] = html(`<a href="/b/">1</a><a href="/c/">2</a>`);
  routes["/b/"] = html(`<a href="/a/">3</a>`);
  routes["/a/"] = html();
  routes["/c/"] = send("", "text/html", 410);
  const r = await crawl();
  assert.deepEqual([r.page("/a")!.url, r.page("/b")!.url], [`${base}/a/`, `${base}/b/`]);
  assert.deepEqual([r.page("/c")!.statusCode, r.page("/c")!.facts!.alias!.statusCode, r.page("/c")!.facts!.listed], [404, 410, undefined]);
});

test("크롤: 사이트맵 밖 페이지도 끝 슬래시만 바꿔 넘기면 따라가고, 거기가 막혔으면 내용을 못 읽은 것이다", async () => {
  routes["/sitemap.xml"] = sitemap("/", "/s");
  routes["/"] = html(`<a href="/z">1</a>`);
  routes["/z"] = send("", "text/html", 308, { location: "/z/" });
  routes["/z/"] = html(`<a href="/next">2</a>`);
  routes["/s"] = send("", "text/html", 308, { location: "/s/" });
  routes["/s/"] = html();
  const z = (await crawl()).page("/z")!;
  assert.deepEqual([z.url, z.statusCode, z.facts!.alias!.statusCode, z.facts!.links, z.facts!.unfollowed], [`${base}/z/`, 200, 308, [], ["/next"]]);

  routes["/robots.txt"] = send("User-agent: *\nDisallow: /z/\nDisallow: /s/", "text/plain");
  hits = [];
  const r = await crawl();
  assert.equal(hits.some((h) => h === "/z/" || h === "/s/"), false);
  assert.deepEqual([r.page("/z")!.statusCode, r.page("/z")!.skippedByRobots], [308, true]);
  assert.deepEqual([r.page("/s")!.skippedByRobots, r.page("/s")!.facts!.listed!.statusCode], [true, 308]);
});

test("크롤: 다른 모양의 주소가 응답하지 않은 것도 실패로 세고, 429 를 깨진 링크로 남기지 않는다", async () => {
  const names = ["/a", "/b", "/c", "/d"];
  routes["/sitemap.xml"] = sitemap("/");
  routes["/"] = html(names.map((n) => `<a href="${n}">1</a><a href="${n}/">2</a>`).join(""));
  for (const n of names) {
    routes[n] = html();
    routes[`${n}/`] = n === "/d" ? html() : send("", "text/html", 429);
  }
  const r = await crawl();
  assert.equal(r.error, null);
  assert.deepEqual(r.page("/a")!.facts!.alias, { statusCode: null, redirectUrl: null });
  routes["/d/"] = send("", "text/html", 429);
  aborted((await crawl()).error, /^2차 페이지 4개 중 4개/);
});

test("크롤: 끝에 슬래시를 계속 붙이는 리다이렉트는 하나 붙은 모양까지만 따라간다", async () => {
  routes["/sitemap.xml"] = sitemap("/", "/loop");
  routes["/"] = html(`<a href="/loop">1</a>`);
  for (let p = "/loop"; p.length < 20; p += "/") routes[p] = send("", "text/html", 301, { location: `${p}/` });
  const r = await crawl();
  assert.deepEqual(hits.filter((h) => h.startsWith("/loop")), ["/loop", "/loop/"]);
  assert.deepEqual([r.page("/loop")!.url, r.page("/loop")!.statusCode, unread(r.page("/loop")!)], [`${base}/loop`, 301, false]);
});

test("크롤: 5xx·403 페이지의 링크는 따라가지 않는다", async () => {
  routes["/sitemap.xml"] = sitemap("/", "/down", "/closed");
  routes["/"] = html();
  routes["/down"] = send(`<a href="/status">x</a>`, "text/html", 503);
  routes["/closed"] = send(`<a href="/login">x</a>`, "text/html", 403);
  const r = await crawl();
  assert.deepEqual(r.pages.map((p) => [p.path, p.facts!.links]), [["/", []], ["/closed", []], ["/down", []]]);
});

test("요청: 브라우저처럼 아무 형식이나 받는다고 알린다", async () => {
  const strict = (type: string): Handler => (req, res) => void res.writeHead(req.headers.accept?.includes("*/*") ? 200 : 406, { "content-type": type }).end();
  routes["/sitemap.xml"] = sitemap("/", "/feed");
  routes["/"] = html(`<a href="/data">x</a>`);
  routes["/feed"] = strict("application/rss+xml");
  routes["/data"] = strict("application/json");
  const r = await crawl();
  assert.deepEqual([r.page("/feed")!.statusCode, r.page("/data")!.statusCode], [200, 200]);
});

test("요청: 문서가 적은 문자셋으로 풀고, 사이트 진단의 읽기는 그대로 둔다", async () => {
  // "서울", "대전" 의 EUC-KR 바이트
  const euc = (bytes: number[], head = "") => (_: IncomingMessage, res: ServerResponse) =>
    void res.writeHead(200, { "content-type": head ? "text/html" : "text/html; charset=euc-kr" })
      .end(Buffer.concat([Buffer.from(`${head}<title>`), Buffer.from(bytes), Buffer.from("</title>")]));
  routes["/sitemap.xml"] = sitemap("/a", "/b", "/c");
  routes["/a"] = euc([0xbc, 0xad, 0xbf, 0xef]);
  routes["/b"] = euc([0xb4, 0xeb, 0xc0, 0xfc], `<meta http-equiv="content-type" content="text/html; charset=euc-kr">`);
  routes["/c"] = send("<title>부산</title>", "text/html; charset=nope");
  const r = await crawl();
  assert.deepEqual(r.pages.map((p) => p.facts!.title), ["서울", "대전", "부산"]);
  assert.match((await fetchText(`${base}/a`, "text/html", 100)).body!, /\ufffd/);
});

test("요청: meta 의 문자셋은 진짜 선언만 따르고, UTF-16 이라고 적힌 문서는 UTF-8 로 읽는다", async () => {
  const heads = [
    `<meta charset="utf-16">`,
    `<meta http-equiv="Content-Type" content="text/html; charset=unicode">`,
    `<!-- <meta charset="euc-kr"> --><meta charset="utf-8">`,
    `<!-- <meta charset="euc-kr"> ${"x".repeat(1100)} --><meta charset="utf-8">`,
    `<meta name="keywords" content="charset=euc-kr"><meta charset="utf-8">`,
    `<meta name="keywords" content="charset=euc-kr">`,
  ];
  routes["/sitemap.xml"] = sitemap(...heads.map((_, i) => `/${i}`));
  heads.forEach((head, i) => (routes[`/${i}`] = send(`${head}<title>에이크미 요금제</title>`)));
  assert.deepEqual((await crawl()).pages.map((p) => p.facts!.title), heads.map(() => "에이크미 요금제"));
});

test("요청: BOM 이 있으면 헤더의 문자셋보다 BOM 을 따른다", async () => {
  const docs = [
    ["iso-8859-1", Buffer.from("\ufeff<title>볼트폰 요금제</title>")],
    ["euc-kr", Buffer.from("\ufeff<title>볼트폰 요금제</title>")],
    ["iso-8859-1", Buffer.from("\ufeff<title>볼트폰 요금제</title>", "utf16le")],
  ] as const;
  routes["/sitemap.xml"] = sitemap(...docs.map((_, i) => `/${i}`));
  docs.forEach(([charset, body], i) => {
    routes[`/${i}`] = (_, res) => void res.writeHead(200, { "content-type": `text/html; charset=${charset}` }).end(body);
  });
  assert.deepEqual((await crawl()).pages.map((p) => p.facts!.title), docs.map(() => "볼트폰 요금제"));
});

test("요청: 헤더의 문자셋이 모르는 이름이면 meta 를 따른다", async () => {
  const title = Buffer.from([0xbc, 0xad, 0xbf, 0xef]); // "서울" 의 EUC-KR 바이트
  const heads = [`<meta charset="euc-kr">`, `<!-- 머리 --!><meta charset="euc-kr">`, `<meta charset="nope"><meta http-equiv="content-type" content="text/html; charset=euc-kr">`];
  routes["/sitemap.xml"] = sitemap(...heads.map((_, i) => `/${i}`));
  heads.forEach((head, i) => {
    routes[`/${i}`] = (_, res) => void res.writeHead(200, { "content-type": "text/html; charset=MS949" }).end(Buffer.concat([Buffer.from(`${head}<title>`), title, Buffer.from("</title>")]));
  });
  assert.deepEqual((await crawl()).pages.map((p) => p.facts!.title), heads.map(() => "서울"));
});

test("요청: 앞 1024바이트에 없어도 body 전의 meta 문자셋을 따른다", async () => {
  const title = Buffer.from([0xbc, 0xad, 0xbf, 0xef]); // "서울" 의 EUC-KR 바이트
  const script = `<script>var a = "${"x".repeat(1100)}";</script>`;
  const docs = [`<head>${script}<meta charset="euc-kr"><title>`, `<head>${script}<title>`];
  routes["/sitemap.xml"] = sitemap("/0", "/1");
  docs.forEach((head, i) => {
    const tail = i ? `</title></head><body><meta charset="euc-kr">` : "</title>";
    routes[`/${i}`] = (_, res) => void res.writeHead(200, { "content-type": "text/html" }).end(Buffer.concat([Buffer.from(head), title, Buffer.from(tail)]));
  });
  const [late, inBody] = (await crawl()).pages.map((p) => p.facts!.title);
  assert.equal(late, "서울");
  // body 를 연 뒤의 meta 로는 다시 풀지 않는다.
  assert.match(inBody!, /\ufffd/);
});

test("요청: 사이트맵은 90초, 페이지는 45초까지 기다리고, 시간 초과는 연결 실패와 다르게 적는다", async (t) => {
  const limits: number[] = [];
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, "timeout", (ms: number) => (limits.push(ms), timeout(200)));
  routes["/sitemap.xml"] = sitemap("/");
  routes["/"] = html();
  assert.equal((await crawl()).error, null);
  assert.deepEqual(limits.slice(1), [90_000, 45_000]);
  routes["/sitemap.xml"] = () => {};
  aborted((await crawl()).error, /\/sitemap\.xml \(시간 초과\)$/);
  routes["/sitemap.xml"] = (req) => void req.socket.destroy();
  aborted((await crawl()).error, /\/sitemap\.xml \(연결 실패\)$/);
});

test("요청: 이미지의 리다이렉트와 다시 묻기, 시작 주소 확인도 사이를 띄운다", async () => {
  routes["/sitemap.xml"] = sitemap("/");
  routes["/"] = html(`<meta property="og:image" content="${base}/hop.png">`);
  routes["/hop.png"] = send("", "text/plain", 302, { location: "/i.png" });
  routes["/i.png"] = send("", "text/plain", 405);
  const r = await crawl({ delayMs: 7 });
  assert.deepEqual(hits.slice(-4), ["/hop.png", "/i.png", "/hop.png", "/i.png"]);
  assert.deepEqual(r.waits, hits.map(() => 7));

  hits = [];
  const waits: number[] = [];
  await resolveBase(base, ["127.0.0.1"], spaced(7, async (ms) => void waits.push(ms)));
  assert.deepEqual([hits, waits], [["/robots.txt", "/"], [7, 7]]);
});

test("크롤: robots.txt 가 429 면 기다렸다 다시 읽고, 끝까지 429 면 없는 것으로 치지 않고 멈춘다", async () => {
  const rules = send(`User-agent: *\nDisallow: /private\nSitemap: ${base}/real.xml`, "text/plain");
  const busy = send("", "text/plain", 429);
  routes["/robots.txt"] = (req, res, nth) => (nth ? rules : busy)(req, res, nth);
  routes["/real.xml"] = sitemap("/", "/private/a");
  routes["/"] = html();
  const r = await crawl();
  assert.equal(r.error, null);
  assert.deepEqual(hits, ["/robots.txt", "/robots.txt", "/real.xml", "/"]);
  assert.deepEqual(r.waits.filter(Boolean), [30_000]);

  routes["/robots.txt"] = busy;
  hits = [];
  aborted((await crawl()).error, /robots\.txt.*HTTP 429/);
  assert.deepEqual(hits, ["/robots.txt", "/robots.txt", "/robots.txt"]);
});

test("크롤: 사이트맵을 다 못 읽으면 멈춘다", async () => {
  routes["/sitemap.xml"] = send(`<sitemapindex><sitemap><loc>${base}/ok.xml</loc></sitemap><sitemap><loc>${base}/gone.xml?key=비밀</loc></sitemap></sitemapindex>`);
  routes["/ok.xml"] = sitemap("/");
  const child = await crawl();
  aborted(child.error, /\/gone\.xml \(HTTP 404\)$/);
  assert.equal(child.pages.length, 0);
  routes["/sitemap.xml"] = html();
  aborted((await crawl()).error, /형식이 아닙니다/);
  routes["/sitemap.xml"] = sitemap("https://other.test/");
  aborted((await crawl()).error, /페이지가 없습니다/);
});

test("크롤: robots.txt 를 못 읽으면 멈추고, 404 면 계속하고, 막힌 페이지는 요청하지 않는다", async () => {
  routes["/sitemap.xml"] = sitemap("/", "/secret");
  routes["/"] = routes["/secret"] = html();
  routes["/robots.txt"] = send("", "text/plain", 503);
  const down = await crawl();
  aborted(down.error, /robots\.txt.*HTTP 503/);
  assert.deepEqual(hits, ["/robots.txt", "/robots.txt"]);
  assert.deepEqual(down.waits, [3000]);

  delete routes["/robots.txt"];
  assert.equal((await crawl()).pages.length, 2);

  hits = [];
  routes["/robots.txt"] = send("User-agent: xeolens\nDisallow: /secret", "text/plain");
  const blocked = await crawl();
  assert.equal(blocked.error, null);
  assert.equal(hits.includes("/secret"), false);
  const p = blocked.page("/secret")!;
  assert.deepEqual([p.skippedByRobots, p.statusCode, p.error, p.facts], [true, null, null, null]);
});

test("크롤: robots.txt 에 한글 그대로 적은 규칙도 지킨다", async () => {
  routes["/sitemap.xml"] = sitemap("/", "/관리/a");
  routes["/"] = html();
  routes["/robots.txt"] = send("User-agent: *\nDisallow: /관리", "text/plain");
  const { page } = await crawl();
  assert.equal(page(encodeURI("/관리/a"))?.skippedByRobots, true);
  assert.deepEqual(hits, ["/robots.txt", "/sitemap.xml", "/"]);
});

test("요청: 리다이렉트는 따라가지 않고, 5xx 는 다시 읽고, 잘린 응답은 못 받은 것이다", async () => {
  routes["/sitemap.xml"] = sitemap("/old", "/flaky", "/down", "/cut", "/big", "/file");
  routes["/old"] = send("", "text/html", 301, { location: "/new?a=1" });
  routes["/flaky"] = (req, res, nth) => (nth ? html() : send("", "text/html", 502))(req, res, nth);
  routes["/down"] = send("", "text/html", 500);
  routes["/cut"] = cut;
  routes["/big"] = html("x".repeat(10_000_001));
  routes["/file"] = send("x".repeat(10_000_001), "application/pdf");
  const r = await crawl({ delayMs: 7 });
  assert.equal(r.error, null);
  assert.equal(hits.includes("/new?a=1"), false);
  assert.deepEqual([r.page("/old")!.statusCode, r.page("/old")!.redirectUrl], [301, `${base}/new?a=1`]);
  assert.deepEqual([r.page("/flaky")!.statusCode, r.page("/flaky")!.error], [200, null]);
  assert.deepEqual([r.page("/down")!.statusCode, r.page("/down")!.error], [500, null]);
  assert.deepEqual([r.page("/cut")!.statusCode, r.page("/cut")!.facts], [null, null]);
  assert.ok(r.page("/cut")!.error);
  assert.deepEqual([r.page("/big")!.statusCode, r.page("/big")!.facts], [200, null]);
  assert.match(r.page("/big")!.error!, /잘림/);
  // HTML 이 아니면 본문을 쓰지 않으므로 상태만으로 충분하다
  assert.equal(r.page("/file")!.error, null);
  // 요청마다 한 번씩 쉰다. 재시도 앞에서는 3초가 그 쉼을 대신한다
  assert.equal(r.waits.length, hits.length);
  assert.deepEqual(r.waits.filter((w) => w !== 7), [3000, 3000, 3000]);
});

test("요청: 429 는 Retry-After 가 쓸 만할 때만 따르고, 끝까지 429 면 못 받은 것이다", async () => {
  routes["/sitemap.xml"] = sitemap("/");
  for (const [after, expected] of [["45", [45_000, 60_000]], ["121", [30_000, 60_000]], ["Mon, 21 Dec 2026 00:00:00 GMT", [30_000, 60_000]]] as const) {
    routes["/"] = send("", "text/html", 429, { "retry-after": after });
    const r = await crawl();
    assert.deepEqual(r.waits.filter(Boolean), expected, after);
    assert.deepEqual([r.page("/")!.statusCode, r.page("/")!.error, r.page("/")!.facts], [429, "HTTP 429", null]);
  }
});

test("실패 한도: 3개까지 넘어가고 4개째에 요청을 멈춘다. 2차는 따로 센다", async () => {
  const bad = send("", "text/html", 429);
  routes["/sitemap.xml"] = sitemap("/", "/1", "/2", "/3", "/8", "/9");
  routes["/"] = html(["/a", "/b", "/c", "/d", "/e"].map((p) => `<a href="${p}">x</a>`).join(""));
  routes["/8"] = routes["/9"] = html();
  routes["/1"] = routes["/2"] = routes["/3"] = bad;
  routes["/a"] = routes["/b"] = routes["/c"] = bad;
  assert.equal((await crawl()).error, null);

  routes["/d"] = bad;
  hits = [];
  aborted((await crawl()).error, /^2차 페이지 5개 중 4개/);
  assert.equal(hits.includes("/e"), false);

  routes["/8"] = bad;
  hits = [];
  aborted((await crawl()).error, /^1차 페이지 6개 중 4개/);
  assert.equal(hits.includes("/9"), false);
});

test("이미지: HEAD 를 거절하면 Range 로 다시, 429 와 내부 주소는 판정하지 않는다", async () => {
  routes["/i.png"] = (req, res) =>
    void (req.method === "HEAD" ? res.writeHead(405) : res.writeHead(req.headers.range === "bytes=0-0" ? 206 : 400, { "content-type": "image/png" })).end();
  routes["/busy.png"] = send("", "text/plain", 429);
  routes["/hop.png"] = send("", "text/plain", 302, { location: "/i.png" });
  routes["/loop.png"] = send("", "text/plain", 302, { location: "/loop.png" });
  const outside = base.replace("127.0.0.1", "localhost");
  routes["/leak.png"] = send("", "text/plain", 302, { location: `${outside}/i.png` });
  const ok = { status: 200, contentType: "image/png", judged: true };
  const broken = { status: null, contentType: null, judged: true };
  const refused = { status: null, contentType: null, judged: false };
  assert.deepEqual(await probe(`${base}/i.png`, base), ok);
  assert.deepEqual(await probe(`${base}/hop.png`, base), ok);
  assert.equal((await probe(`${base}/loop.png`, base)).status, 302);
  assert.equal(hits.filter((h) => h === "/loop.png").length, 6);
  assert.equal((await probe(`${base}/busy.png`, base)).judged, false);
  assert.deepEqual(await probe("/i.png", base), broken);
  assert.deepEqual(await probe("data:image/png;base64,AA", base), broken);
  assert.deepEqual(await probe("http://127.0.0.1:1/i.png", "http://127.0.0.1:1"), broken);
  hits = [];
  for (const host of [outside, base.replace("127.0.0.1", "[::ffff:127.0.0.1]"), "http://169.254.169.254", "http://[::1]", "http://10.0.0.1"]) {
    assert.deepEqual(await probe(`${host}/i.png`, "https://acme.test"), refused, host);
  }
  assert.deepEqual(hits, []);
  assert.deepEqual(await probe(`${base}/leak.png`, base), refused);
  assert.deepEqual(hits, ["/leak.png"]);
});

test("요청: 한글을 그대로 적은 Location 도 따라간다", async () => {
  // 헤더는 바이트를 latin1 글자로 받으므로, UTF-8 바이트를 그대로 내보내려면 이렇게 적는다
  const raw = (path: string) => ({ location: Buffer.from(path).toString("latin1") });
  routes["/og"] = send("", "text/plain", 302, raw("/이미지.png"));
  routes[encodeURI("/이미지.png")] = send("", "image/png");
  assert.equal((await probe(`${base}/og`, base)).status, 200);
  routes["/sitemap.xml"] = sitemap("/old");
  routes["/old"] = send("", "text/html", 301, raw("/새 주소"));
  assert.equal((await crawl()).page("/old")!.redirectUrl, base + encodeURI("/새 주소"));
});

test("이미지: 판정할 페이지의 것만 한 번씩 확인한다", async () => {
  const og = (src: string, more = "") => html(`<meta property="og:image" content="${src}">${more}`);
  routes["/sitemap.xml"] = sitemap("/", "/a", "/hidden", "/a?page=2");
  routes["/"] = routes["/a"] = og(`${base}/i.png`);
  routes["/hidden"] = og(`${base}/h.png`, `<meta name="robots" content="noindex">`);
  routes["/a?page=2"] = og(`${base}/p.png`);
  routes["/i.png"] = send("", "image/png");
  const r = await crawl();
  assert.deepEqual(r.crawl!.images, { [`${base}/i.png`]: { status: 200, contentType: "image/png", judged: true } });
  assert.equal(hits.filter((h) => h === "/i.png").length, 1);
});

test("이미지: 응답 없는 호스트는 네 번까지만 묻고 나머지는 확인하지 못한 것으로 남긴다", async () => {
  const names = ["1", "2", "3", "4", "5", "6"];
  routes["/sitemap.xml"] = sitemap("/", ...names.map((n) => `/p${n}`));
  routes["/"] = html(`<meta property="og:image" content="/relative.png">`);
  for (const n of names) {
    routes[`/p${n}`] = html(`<meta property="og:image" content="${base}/${n}.png">`);
    routes[`/${n}.png`] = (req) => void req.socket.destroy();
  }
  const r = await crawl();
  const judged = names.map((n) => r.crawl!.images[`${base}/${n}.png`]!.judged);
  assert.deepEqual(judged, [true, true, true, true, false, false]);
  assert.equal(r.crawl!.images["/relative.png"]!.judged, true);
  assert.equal(hits.some((h) => h === "/5.png" || h === "/6.png"), false);
});

test("시작 주소: 리다이렉트를 따라가 사이트 주소와 첫 페이지를 정한다", async () => {
  const own = ["127.0.0.1"];
  routes["/"] = send("", "text/html", 302, { location: "/ko/?utm=1" });
  routes["/ko/?utm=1"] = html();
  assert.deepEqual(await resolveBase(base, own, none), { base, homePath: "/ko" });
  routes["/"] = send("", "text/html", 302, { location: base.replace("127.0.0.1", "localhost") + "/ko/?utm=1" });
  await assert.rejects(resolveBase(base, own, none), /자사 도메인 밖/);
  await assert.rejects(resolveBase("https://other.test", own, none), HygieneAbort);
  routes["/"] = send("", "text/html", 503);
  await assert.rejects(resolveBase(base, own, none), /HTTP 503/);
  routes["/robots.txt"] = send("User-agent: *\nDisallow: /", "text/plain");
  hits = [];
  assert.deepEqual(await resolveBase(base, own, none), { base, homePath: "/" });
  assert.deepEqual(hits, ["/robots.txt"]);
});

test("설정: 위생 감사 상한은 기본 2000, 0 이면 끔", () => {
  assert.equal(auditLimits({} as NodeJS.ProcessEnv).hygieneMaxPages, 2000);
  assert.equal(auditLimits({ AUDIT_HYGIENE_MAX_PAGES: "0" } as unknown as NodeJS.ProcessEnv).hygieneMaxPages, 0);
  // 잘못된 값은 위생 감사만 멈추고, 같은 함수를 쓰는 사이트 진단은 돌게 둔다.
  const wrong = auditLimits({ AUDIT_HYGIENE_MAX_PAGES: "abc" } as unknown as NodeJS.ProcessEnv);
  assert.equal(wrong.maxPages, 50);
  assert.throws(() => wrong.hygieneMaxPages, /올바르지 않습니다: abc/);
});
