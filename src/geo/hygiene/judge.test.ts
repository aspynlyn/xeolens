import assert from "node:assert/strict";
import { test } from "node:test";
import type { HygieneFindingOut, HygieneRule, HygieneState } from "../../metrics/types";
import { canMatch, matcher, normalizeGlob, normalizeRule, SITE_RULES } from "./exceptions";
import { cutLinks, formsBefore, judgeHygiene } from "./judge";
import { toLines } from "./lines";
import { buildPreview } from "./preview";
import { allowedBy, toRecall } from "./recall";
import { HYGIENE_RULES, linksRead, unread, width } from "./rules";
import { buildTemplateIndex } from "./template";
import type { Baseline, ExceptionRule, HygieneCrawl, HygieneFacts, HygieneInput, HygienePage } from "./types";
import { keyOf, toPath } from "./url";

const BASE = "https://acme.test";
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** 어떤 규칙에도 걸리지 않는 내용. 제목 폭 16~60, 설명 폭 50~160 */
const facts = (path: string, over: Partial<HygieneFacts> = {}): HygieneFacts => ({
  contentType: "text/html; charset=utf-8",
  title: `Acme page title for ${path}`,
  description: `Acme description that is long enough to be shown for ${path}`,
  canonical: BASE + path,
  ogTitle: `OG ${path}`, ogDescription: "", ogImage: `${BASE}/og.png`,
  noindex: false, robots: "", h1Count: 1, lang: "ko", ldTypes: ["WebPage"], links: [],
  ...over,
});
type Over = Partial<Omit<HygienePage, "facts">> & { facts?: Partial<HygieneFacts> | null };
const page = (path: string, { facts: f, ...over }: Over = {}): HygienePage => ({
  path, url: BASE + path, pass: 1, lastmod: "2026-12-01", statusCode: 200, redirectUrl: null, error: null,
  skippedByRobots: false, ...over, facts: f === null ? null : facts(path, f),
});
const lost = (path: string, over: Over = {}) => page(path, { statusCode: null, error: "연결 실패", facts: null, ...over });
const blocked = (path: string, over: Over = {}) => page(path, { statusCode: null, skippedByRobots: true, facts: null, ...over });

const OK_IMAGE = { status: 200, contentType: "image/png", judged: true };
const ROBOTS = `User-agent: *\nDisallow: /api/\n\nUser-agent: OtherBot\nDisallow: /\n\nSitemap: ${BASE}/sitemap.xml\n`;
const crawl = (over: Partial<HygieneCrawl> = {}): HygieneCrawl => ({
  robots: { kind: "ok", body: ROBOTS }, lang: "ko", images: { [`${BASE}/og.png`]: OK_IMAGE },
  offHost: 0, merged: 0, tooLong: 0, ...over,
});

const FILLER = range(32).map((i) => `/m${i}`);
/** 문제가 하나도 없는 33쪽 사이트에 extra 를 얹는다. 같은 경로면 바꾼다. 첫 페이지가 1차 페이지를 모두 링크한다 */
function site(extra: HygienePage[] = [], homeOver: Over = {}): HygienePage[] {
  const own = new Map([...FILLER.map((p) => page(p)), ...extra].map((p) => [p.path, p]));
  const links = [...own.values()].filter((p) => p.pass === 1).map((p) => p.path);
  const home = page("/", { ...homeOver, facts: homeOver.facts === null ? null : { links: [...links, "/m0"], ...homeOver.facts } });
  // 첫 페이지로 들어오는 링크
  const m1 = own.get("/m1");
  if (m1?.facts) m1.facts.links = ["/", ...m1.facts.links];
  return [home, ...[...own.values()].filter((p) => p.path !== "/")];
}
const linking = (path: string, ...links: string[]) => page(path, { facts: { links } });

type Ids = string[];
const baseline = (ids: Ids, over: Partial<Baseline> = {}): Baseline => ({
  findings: ids.map((id) => {
    const [rule, scope] = id.split("#") as [HygieneRule, string];
    return { rule, scope, template: scope, state: "open", detail: `지난 ${id}` };
  }),
  hidden: [], sitemap: 10, sitemapTop: {}, skippedRules: [], uncrawled: [], crawl: crawl(),
  read: [], unread: [], linksOnly: [], unreadForms: [], opened: [], answered: [], unfollowed: [], recalled: [], lostPages: [], lostSources: [], ...over,
});
const judge = (pages: HygienePage[], over: Partial<HygieneInput> = {}) =>
  judgeHygiene({
    base: BASE, homePath: "/", startedAt: new Date("2026-12-21T00:00:00Z"), runDate: "2026-12-21",
    crawl: crawl(), pages, baseline: null, exceptions: [], ...over,
  });
type Result = ReturnType<typeof judge>;
const ex = (id: number, rule: ExceptionRule["rule"], path: string, until: string | null = null): ExceptionRule => ({ id, rule, path, until });
const inState = (r: Result, ...states: HygieneState[]) =>
  r.findings.filter((f) => states.includes(f.state)).map((f) => `${f.rule}#${f.scope}`);
/** 이번에 걸린 것 */
const fired = (r: Result) => inState(r, "new", "open");
const detailOf = (r: Result, id: string) => r.findings.find((f) => `${f.rule}#${f.scope}` === id)?.detail ?? "";
const skippedOf = (r: Result) => r.summary.skippedRules.map((s) => s.rule);

test("폭: 한글과 이모지는 2, 나머지는 1", () => {
  assert.equal(width("abc"), 3);
  assert.equal(width("가"), 2);
  assert.equal(width("ㅣ"), 2);
  assert.equal(width("·"), 1);
  assert.equal(width("&"), 1);
  assert.equal(width("😀"), 2);
  assert.equal(width("🚀"), 1); // 원본 범위 밖
  assert.equal(width("에이크미ㅣ휴대폰 비교"), 21);
});

test("틀: 첫 조각은 그대로, 형제가 8개 이상이면 접는다", () => {
  const t = buildTemplateIndex([
    "/", "/stores", "/tips",
    ...range(12).map((i) => `/stores/s${i}`),
    ...range(9).map((i) => `/stores/region/r${i}`),
    ...range(9).map((i) => `/stores/region/r${i}/d${i}`),
    "/price/seoul", "/price/busan",
  ]);
  assert.equal(t("/stores"), "/stores");
  assert.equal(t("/stores/s3"), "/stores/*");
  assert.equal(t("/stores/region/r0"), "/stores/region/*");
  assert.equal(t("/stores/region/r0/d0"), "/stores/region/*/*");
  assert.equal(t("/price/seoul"), "/price/seoul");
  assert.equal(t("/"), "/");
  assert.equal(t("/stores/s3?page=2"), "/stores/*");
  const merged = buildTemplateIndex(["/s", ...range(9).flatMap((i) => [`/s/r${i}`, `/s/r${i}/only`])]);
  assert.equal(merged("/s/r0/only"), "/s/*/only");
  assert.equal(buildTemplateIndex(range(7).map((i) => `/a/${i}`))("/a/1"), "/a/1");
  assert.equal(buildTemplateIndex(range(8).map((i) => `/a/${i}`))("/a/1"), "/a/*");
});

test("예외: 규칙과 경로를 다듬고 잘못된 입력은 받지 않는다", () => {
  assert.equal(normalizeRule(" DESC-WIDTH-LONG "), "desc_width_long");
  assert.equal(normalizeRule("*"), "*");
  assert.equal(normalizeRule("bogus_rule"), null);
  assert.equal(normalizeRule("constructor"), null);
  assert.equal(normalizeGlob("@site"), "@site");
  assert.equal(normalizeGlob("*"), "**");
  assert.equal(normalizeGlob(" /faq/ "), "/faq");
  assert.equal(normalizeGlob("/"), "/");
  assert.equal(normalizeGlob("https://acme.test/tips/**"), "/tips/**");
  assert.equal(normalizeGlob("https://acme.test"), "/");
  assert.equal(normalizeGlob("/가이드/%ea%b0%80"), "/%EA%B0%80%EC%9D%B4%EB%93%9C/%EA%B0%80");
  for (const bad of ["", "faq", "?page=2", "https://acme.test?a=1", "/\ud800"]) assert.equal(normalizeGlob(bad), null, bad);
});

test("예외: 붙여 넣은 페이지 주소는 그 페이지의 범위와 맞는 모양이 된다", () => {
  const cases = [
    ["https://acme.test/event/a?utm_source=mail", "/event/a"], ["https://acme.test/event/a/#top", "/event/a"], ["/a#x?y=1", "/a"],
    ["/이벤트 안내", encodeURI("/이벤트 안내")], ["/list/?page=2#top", "/list?page=2"], ["https://acme.test/?utm=1", "/"], ["/a/../b", "/b"],
  ] as const;
  for (const [raw, scope] of cases) {
    assert.equal(normalizeGlob(raw), scope, raw);
    if (!raw.startsWith("/list")) assert.equal(keyOf(toPath(raw, BASE, BASE)!), scope, raw);
  }
  // 와일드카드는 그대로 두고, 맞을 페이지가 없는 쿼리의 와일드카드는 받지 않는다
  for (const glob of ["/list?page=*", "/list?*", "**?page=2", "**/a b"]) assert.equal(normalizeGlob(glob), glob.replace(" ", "%20"));
  for (const bad of ["/list?sort=*", "#top", "**/../x"]) assert.equal(normalizeGlob(bad), null, bad);
});

test("예외: 규칙과 경로가 서로 걸릴 수 없으면 받지 않는다", () => {
  assert.equal(canMatch("sitemap_size_drop", "@site"), true);
  assert.equal(canMatch("sitemap_size_drop", "**"), true);
  assert.equal(canMatch("robots_txt_no_sitemap", "/"), false);
  assert.equal(canMatch("sitemap_size_drop", "/a"), false);
  assert.equal(canMatch("title_missing", "@site"), false);
  assert.equal(canMatch("title_missing", "/a/**"), true);
  assert.equal(canMatch("*", "@site"), true);
  assert.equal(canMatch("*", "/a"), true);
});

test("예외: * 는 한 칸, ** 는 아래 전부", () => {
  assert.equal(matcher("/a/**")("/a/b/c"), true);
  assert.equal(matcher("/a/**")("/a"), false);
  assert.equal(matcher("/a/**")("/faq"), false);
  assert.equal(matcher("/a/*")("/a/b"), true);
  assert.equal(matcher("/a/*")("/a/b/c"), false);
  assert.equal(matcher("**")("@site"), true);
  assert.equal(matcher("**")("/any/deep"), true);
  assert.equal(matcher("@site")("/site"), false);
  assert.equal(matcher("/a.b?page=2")("/a.b?page=2"), true);
  assert.equal(matcher("/a.b")("/aXb"), false);
  assert.equal(matcher(normalizeGlob("/가이드/*")!)("/%EA%B0%80%EC%9D%B4%EB%93%9C/1"), true);
});

test("문제 없는 사이트에서는 아무것도 걸리지 않는다", () => {
  const r = judge(site());
  assert.deepEqual(r.findings, []);
  assert.deepEqual(skippedOf(r), ["sitemap_size_drop"]);
  assert.deepEqual(r.summary.notes, []);
  assert.equal(r.summary.sitemap, 33);
  assert.equal(r.summary.crawled, 33);
});

// 규칙마다 걸리는 입력. 걸리지 않는 쪽은 위의 빈 결과와 아래 경계 테스트가 맡는다.
const x = (f: Partial<HygieneFacts>) => () => judge(site([page("/x", { facts: f })]));
const homeOf = facts("/");
const members = (n: number, typed: number) =>
  range(n).map((i) => page(`/t/${i}`, { facts: { ldTypes: i < typed ? ["Product"] : [] } }));
const FIRES: Record<HygieneRule, [scope: string, run: () => Result]> = {
  sitemap_size_drop: ["@site", () => judge(site(), { baseline: baseline([], { sitemap: 100, sitemapTop: { m0: 60, old: 40 } }) })],
  robots_txt_no_sitemap: ["@site", () => judge(site(), { crawl: crawl({ robots: { kind: "ok", body: `Sitemap: ${BASE}.evil.test/sitemap.xml` } }) })],
  sitemap_url_not_200: ["/x", () => judge(site([page("/x", { statusCode: 404 })]))],
  sitemap_url_redirect: ["/x", () => judge(site([page("/x", { statusCode: 301, redirectUrl: `${BASE}/y` })]))],
  sitemap_url_disallowed: ["/api/x", () => judge(site([page("/api/x")]))],
  noindex_in_sitemap: ["/x", x({ noindex: true, robots: "noindex" })],
  sitemap_lastmod_missing: ["/x", () => judge(site([page("/x", { lastmod: "언젠가" })]))],
  sitemap_lastmod_future: ["/x", () => judge(site([page("/x", { lastmod: "2027-01-01" })]))],
  sitemap_missing_for_linked: ["/x", () => judge(site([linking("/m2", "/x"), page("/x", { pass: 2, lastmod: null })]))],
  orphan_no_inbound: ["/x", () => judge(site([page("/x", { facts: { links: ["/x"] } })], { facts: { links: FILLER } }))],
  link_target_broken: ["/x", () => judge(site([linking("/m2", "/x"), page("/x", { pass: 2, statusCode: 404 })]))],
  link_target_redirect: ["/x", () => judge(site([linking("/m2", "/x"), page("/x", { pass: 2, statusCode: 308 })]))],
  title_missing: ["/x", x({ title: "" })],
  title_default_fallback: ["/x", x({ title: homeOf.title })],
  desc_missing: ["/x", x({ description: "" })],
  desc_default_fallback: ["/x", x({ description: homeOf.description })],
  title_duplicate: ["/x", x({ title: facts("/m2").title })],
  desc_duplicate: ["/x", x({ description: facts("/m2").description })],
  title_width_long: ["/x", x({ title: "a".repeat(61) })],
  title_width_short: ["/x", x({ title: "a".repeat(15) })],
  desc_width_long: ["/x", x({ description: "a".repeat(161) })],
  desc_width_short: ["/x", x({ description: "a".repeat(49) })],
  canonical_missing: ["/x", x({ canonical: "" })],
  canonical_not_self: ["/x", x({ canonical: `${BASE}/m2` })],
  canonical_bad_host: ["/x", x({ canonical: "https://voltphone.test/x" })],
  canonical_to_non200: ["/x", () => judge(site([page("/x", { facts: { canonical: "/gone" } }), page("/gone", { statusCode: 404 })]))],
  h1_missing: ["/x", x({ h1Count: 0 })],
  h1_multiple: ["/x", x({ h1Count: 2 })],
  html_lang_missing: ["/x", x({ lang: "en" })],
  og_title_missing: ["/x", x({ ogImage: "" })],
  og_fallback_on_content: ["/x", x({ ogTitle: homeOf.ogTitle })],
  og_image_broken: ["/x", () => judge(site([page("/x", { facts: { ogImage: "/x.png" } })]), { crawl: crawl({ images: { [`${BASE}/og.png`]: OK_IMAGE, "/x.png": { status: null, contentType: null, judged: true } } }) })],
  structured_data_missing: ["/t/9", () => judge(site(members(10, 9)))],
};
for (const rule of HYGIENE_RULES) {
  test(`규칙: ${rule}`, () => {
    const [scope, run] = FIRES[rule];
    const r = run();
    // 예외 입력 검사가 쓰는 범위 구분이 실제로 나오는 범위와 같아야 한다
    assert.equal(SITE_RULES.has(rule), scope === "@site");
    assert.ok(fired(r).includes(`${rule}#${scope}`), fired(r).join(" "));
    assert.ok(detailOf(r, `${rule}#${scope}`).length > 0);
  });
}

test("페이지 규칙은 200, HTML, 색인 허용, 목록 첫 장에만 적용한다", () => {
  const bad = { title: "", description: "", canonical: "", h1Count: 0, lang: "", ogTitle: "" };
  const content = (over: Over) => fired(judge(site([page("/x", { ...over, facts: { ...bad, ...over.facts } })]))).filter((id) => id.startsWith("title_"));
  assert.deepEqual(content({}), ["title_missing#/x"]);
  assert.deepEqual(content({ facts: { contentType: null } }), ["title_missing#/x"]);
  assert.deepEqual(content({ statusCode: 404 }), []);
  assert.deepEqual(content({ facts: { noindex: true } }), []);
  assert.deepEqual(content({ facts: { contentType: "application/pdf" } }), []);
  const paged = judge(site([linking("/m2", "/x?page=2"), page("/x?page=2", { pass: 2, facts: bad })]));
  assert.deepEqual(fired(paged), []);
});

test("경계: 사이트맵은 0.8 미만에서만 걸린다", () => {
  const at = (sitemap: number) => fired(judge(site(range(47).map((i) => page(`/n${i}`))), { baseline: baseline([], { sitemap }) }));
  assert.deepEqual(at(100), []); // 80 / 100
  assert.deepEqual(at(101), ["sitemap_size_drop#@site"]);
});

test("사이트맵 축소 내용에 첫 조각별 증감을 적는다", () => {
  const r = judge([page("/"), page("/tips/a")], { baseline: baseline([], { sitemap: 4, sitemapTop: { "/": 1, tips: 2, stores: 1 } }) });
  assert.equal(detailOf(r, "sitemap_size_drop#@site"), "사이트맵 주소 4 → 2 (-50.0%) · /: 1→1 · stores: 1→0 · tips: 2→1");
  assert.deepEqual(r.summary.sitemapTop, { "/": 1, tips: 1 });
});

test("경계: 폭은 걸리는 값과 풀리는 값이 다르다", () => {
  const cases: [HygieneRule, "title" | "description", fires: number, not: number, stays: number, clears: number][] = [
    ["title_width_long", "title", 61, 60, 57, 56],
    ["title_width_short", "title", 15, 16, 19, 20],
    ["desc_width_long", "description", 161, 160, 151, 150],
    ["desc_width_short", "description", 49, 50, 55, 56],
  ];
  for (const [rule, field, fires, not, stays, clears] of cases) {
    const id = `${rule}#/x`;
    const at = (n: number, base: Baseline | null) =>
      inState(judge(site([page("/x", { facts: { [field]: "a".repeat(n) } })]), { baseline: base }), "new", "open", "resolved");
    assert.deepEqual(at(fires, null), [id]);
    assert.deepEqual(at(not, null), []);
    assert.deepEqual(at(stays, null), []);
    assert.deepEqual(at(stays, baseline([id])), [id]);
    const cleared = judge(site([page("/x", { facts: { [field]: "a".repeat(clears) } })]), { baseline: baseline([id]) });
    assert.deepEqual(inState(cleared, "resolved"), [id]);
    assert.deepEqual(fired(cleared), []);
  }
});

test("경계: 수정일은 24시간을 넘어야 미래다", () => {
  const at = (lastmod: string | null) => fired(judge(site([page("/x", { lastmod })])));
  assert.deepEqual(at("2026-12-22T00:00:00Z"), []);
  assert.deepEqual(at("2026-12-22T00:00:01Z"), ["sitemap_lastmod_future#/x"]);
  assert.deepEqual(at(null), ["sitemap_lastmod_missing#/x"]);
});

test("경계: 열린 페이지 30개, 틀 5쪽, 80%", () => {
  const sampled = ["title_duplicate", "desc_duplicate", "orphan_no_inbound", "structured_data_missing"];
  assert.deepEqual(skippedOf(judge([page("/"), ...FILLER.slice(0, 28).map((p) => page(p))])).filter((r) => sampled.includes(r)).sort(), sampled.toSorted());
  assert.deepEqual(skippedOf(judge([page("/"), ...FILLER.slice(0, 29).map((p) => page(p))])), ["sitemap_size_drop"]);

  const typed = (n: number, k: number) => fired(judge(site(members(n, k)))).length;
  assert.equal(typed(10, 8), 2); // 80%
  assert.equal(typed(14, 11), 0); // 78.6%
  // 형제가 8개 미만이면 접히지 않으므로, 9쪽 중 일부를 색인 제외로 바꿔 판정할 쪽 수를 줄인다.
  const eligible = (n: number) => fired(judge(site(members(9, n - 1).map((p, i) => (i < n ? p : { ...p, facts: { ...p.facts!, noindex: true } })))))
    .filter((id) => id.startsWith("structured"));
  assert.deepEqual(eligible(5), ["structured_data_missing#/t/4"]);
  assert.deepEqual(eligible(4), []);
});

test("첫 페이지: 제목 중복에는 세고 설명 중복에서는 뺀다. 판정할 수 없으면 세 규칙을 건너뛴다", () => {
  const copy = page("/x", { facts: { title: homeOf.title, description: homeOf.description } });
  assert.deepEqual(fired(judge(site([copy]))), [
    "desc_default_fallback#/x", "title_default_fallback#/x", "title_duplicate#/", "title_duplicate#/x",
  ]);
  const fallback = ["title_default_fallback", "desc_default_fallback", "og_fallback_on_content"];
  assert.deepEqual(skippedOf(judge(site([copy], { facts: { noindex: true } }))).filter((r) => fallback.includes(r)), fallback);
  // 첫 페이지가 / 가 아닌 사이트
  const ko = judge(site([page("/ko"), page("/x", { facts: { title: facts("/ko").title } })]), { homePath: "/ko/" });
  assert.ok(fired(ko).includes("title_default_fallback#/x"));
  assert.ok(!fired(ko).includes("title_default_fallback#/ko"));
});

test("canonical: 자기 자신이 아님과 열리지 않음은 함께, 다른 사이트면 둘 다 보지 않는다", () => {
  const at = (canonical: string, path = "/x") =>
    fired(judge(site([page(path, { facts: { canonical } }), page("/moved", { statusCode: 301 })]))).filter((id) => id.startsWith("canonical"));
  assert.deepEqual(at("/moved"), ["canonical_not_self#/x", "canonical_to_non200#/x"]);
  assert.deepEqual(at("http://acme.test/moved"), ["canonical_bad_host#/x"]);
  assert.deepEqual(at("https://ACME.test/x/?utm=1#top"), []);
  assert.deepEqual(at(`${BASE}/가`, "/%EA%B0%80"), []);
});

test("언어: 설정이 없으면 있는지만 본다", () => {
  const at = (lang: string, want: string | null) =>
    fired(judge(site([page("/x", { facts: { lang } })]), { crawl: crawl({ lang: want }) })).length;
  assert.equal(at("KO-kr", "ko"), 0);
  assert.equal(at("en", null), 0);
  assert.equal(at("", null), 1);
});

test("robots: 막힌 대상의 링크는 세지 않고, 못 읽었거나 비었으면 두 규칙을 건너뛴다", () => {
  assert.deepEqual(fired(judge(site([linking("/m2", "/api/x")]))), []);
  assert.equal(judge(site([linking("/m2", "/api/x")])).summary.uncrawledLinks, 0);
  // Disallow: /api/ 는 끝 슬래시까지 있어야 걸린다. 요청한 주소로 본다
  assert.ok(fired(judge(site([page("/api", { url: `${BASE}/api/` })]))).includes("sitemap_url_disallowed#/api"));
  assert.deepEqual(fired(judge(site([page("/api")]))), []);
  for (const robots of [{ kind: "missing", status: 404 }, { kind: "ok", body: " \n" }] as const) {
    const ids = ["robots_txt_no_sitemap#@site", "sitemap_url_disallowed#/m0"];
    const r = judge(site(), { crawl: crawl({ robots }), baseline: baseline(ids) });
    assert.deepEqual(inState(r, "carried"), ids);
    assert.deepEqual(inState(r, "resolved"), []);
  }
});

test("robots: * 만 막고 이 도구가 읽은 페이지로 가는 링크는 센다", () => {
  const robots = { kind: "ok", body: `User-agent: xeolens\nAllow: /\n\nUser-agent: *\nDisallow: /private/\n\nSitemap: ${BASE}/sitemap.xml\n` } as const;
  const run = (over: Over = {}) => fired(judge(site([page("/private/a", over)]), { crawl: crawl({ robots }) })).sort();
  assert.deepEqual(run(), ["sitemap_url_disallowed#/private/a"]);
  assert.deepEqual(run({ statusCode: 404, facts: null }), [
    "link_target_broken#/private/a", "sitemap_url_disallowed#/private/a", "sitemap_url_not_200#/private/a",
  ]);
});

test("응답을 못 받은 페이지는 문제로 세지 않고 이름을 남긴다", () => {
  const r = judge(site([lost("/dead"), lost("/busy", { statusCode: 429, error: "HTTP 429" }), page("/gone", { statusCode: 404 })]));
  assert.deepEqual(fired(r), ["link_target_broken#/gone", "sitemap_url_not_200#/gone"]);
  assert.deepEqual(r.summary.unjudgedPages, [{ path: "/busy", reason: "HTTP 429" }, { path: "/dead", reason: "연결 실패" }]);
  assert.equal(r.summary.unjudged, 2);
  assert.equal(r.summary.crawled, 34);
});

// 확인하지 못한 것이 해소로 바뀌면 안 된다.
const LINK_X = linking("/m2", "/x");
const CARRIED: Record<string, [id: string, run: (b: Baseline) => Result]> = {
  "응답을 못 받은 페이지": ["title_missing#/x", (b) => judge(site([lost("/x")]), { baseline: b })],
  "상태는 왔지만 본문이 잘린 페이지": ["title_missing#/x", (b) => judge(site([lost("/x", { statusCode: 200, error: "잘림" })]), { baseline: b })],
  "robots 로 읽지 않은 페이지": ["title_missing#/x", (b) => judge(site([blocked("/x")]), { baseline: b })],
  "링크를 건 유일한 페이지를 못 받음": ["link_target_broken#/x", (b) => judge(site([lost("/m2")]), { baseline: b })],
  "못 받은 페이지만 링크하던 2차 페이지의 내용": ["title_missing#/x", (b) => judge(site([lost("/m2")]), { baseline: b })],
  "못 받은 페이지만 링크하던 사이트맵 밖 페이지": ["sitemap_missing_for_linked#/x", (b) => judge(site([lost("/m2")]), { baseline: b })],
  "못 받은 페이지가 다른 링크 문제를 가릴 수 있음": ["link_target_redirect#/m3", (b) => judge(site([lost("/m2")]), { baseline: b })],
  "상한에 잘린 링크 대상": ["link_target_broken#/x", (b) => judge(site([LINK_X]), { baseline: b })],
  "중복 상대가 상한에 잘림": ["title_duplicate#/m3", (b) => judge(site([LINK_X]), { baseline: b })],
  "중복 상대를 못 받음": ["desc_duplicate#/m3", (b) => judge(site([lost("/m4")]), { baseline: b })],
  "실패로 틀이 줄어듦": ["structured_data_missing#/t/8", (b) => judge(site([...members(9, 8).slice(5), ...range(5).map((i) => lost(`/t/${i}`))]), { baseline: b })],
  "고아 판정의 링크 출처를 못 받음": ["orphan_no_inbound#/m3", (b) => judge(site([lost("/m4")]), { baseline: b })],
  "canonical 대상을 못 받음": ["canonical_to_non200#/x", (b) => judge(site([page("/x", { facts: { canonical: "/m4" } }), lost("/m4")]), { baseline: b })],
  "canonical 대상을 읽지 않음": ["canonical_to_non200#/x", (b) => judge(site([page("/x", { facts: { canonical: "/nowhere" } })]), { baseline: b })],
  "첫 페이지를 못 받음": ["title_default_fallback#/m3", (b) => judge(site([], { statusCode: null, error: "연결 실패", facts: null }), { baseline: b })],
  // 5xx·403 은 응답을 받았어도 내용과 링크를 본 것이 아니다
  "503 인 페이지의 내용": ["title_missing#/x", (b) => judge(site([page("/x", { statusCode: 503 })]), { baseline: b })],
  "403 인 페이지의 내용": ["desc_missing#/x", (b) => judge(site([page("/x", { statusCode: 403 })]), { baseline: b })],
  "링크를 건 유일한 페이지가 503": ["link_target_broken#/x", (b) => judge(site([page("/m2", { statusCode: 503 })]), { baseline: b })],
  "링크 출처가 503 이라 고아 판정을 못 함": ["orphan_no_inbound#/m3", (b) => judge(site([page("/m4", { statusCode: 503 })]), { baseline: b })],
  "중복 상대가 503": ["title_duplicate#/m3", (b) => judge(site([page("/m4", { statusCode: 503 })]), { baseline: b })],
  "noindex 가 누구에게 한 말인지 모름": ["title_missing#/x", (b) => judge(site([page("/x", { facts: { noindexUnclear: true } })]), { baseline: b })],
  "사이트맵 밖 페이지를 robots 가 새로 막음": ["title_missing#/api/x", (b) => judge(site([linking("/m2", "/api/x")]), { baseline: b })],
  "깨진 링크 대상을 robots 가 새로 막음": ["link_target_broken#/api/x", (b) => judge(site([linking("/m2", "/api/x")]), { baseline: b })],
  "끝 슬래시가 다른 주소를 못 받음": ["link_target_redirect#/x", (b) => judge(site([linking("/m2", "/x", "/x/"), page("/x", { pass: 2, facts: { alias: { statusCode: null, redirectUrl: null } } })]), { baseline: b })],
  "이미지가 429": ["og_image_broken#/m0", (b) => judge(site(), { baseline: b, crawl: crawl({ images: { [`${BASE}/og.png`]: { status: 429, contentType: null, judged: false } } }) })],
};
for (const [name, [id, run]] of Object.entries(CARRIED)) {
  test(`보류: ${name}`, () => {
    const r = run(baseline([id]));
    assert.deepEqual(inState(r, "carried"), [id]);
    assert.deepEqual(inState(r, "resolved"), []);
    assert.equal(r.findings.find((f) => f.state === "carried")!.detail, `지난 ${id}`);
    assert.equal(r.summary.carried, 1);
  });
}

test("해소: 고쳐졌거나 끝까지 읽었는데 사라진 것, 응답이 필요 없는 규칙", () => {
  const resolved = (pages: HygienePage[], ...ids: Ids) => {
    const r = judge(pages, { baseline: baseline(ids) });
    assert.deepEqual(inState(r, "resolved"), ids);
    assert.deepEqual(inState(r, "carried"), []);
  };
  resolved(site([page("/x")]), "title_missing#/x");
  resolved(site(), "link_target_broken#/removed", "title_missing#/removed");
  resolved(site([lost("/x")]), "sitemap_lastmod_missing#/x", "sitemap_url_disallowed#/x");
  // canonical 대상을 못 받아도 같은 페이지의 다른 규칙은 판정했다
  const r = judge(site([page("/x", { facts: { canonical: "/m4" } }), lost("/m4")]), { baseline: baseline(["canonical_to_non200#/x", "title_missing#/x"]) });
  assert.deepEqual(inState(r, "carried"), ["canonical_to_non200#/x"]);
  assert.deepEqual(inState(r, "resolved"), ["title_missing#/x"]);
  assert.ok(!fired(r).includes("canonical_to_non200#/x"));
});

test("목록 뒷장만 못 받았으면 고아와 중복 판정을 멈추지 않는다", () => {
  const r = judge(site([linking("/m2", "/m0?page=2"), lost("/m0?page=2", { pass: 2 })]), { baseline: baseline(["title_duplicate#/m1"]) });
  assert.deepEqual(skippedOf(r), []);
  assert.deepEqual(inState(r, "resolved"), ["title_duplicate#/m1"]);
});

test("비교: 지난 감사가 없으면 새 문제로 세지 않고, 있으면 새 것과 남은 것을 가른다", () => {
  const pages = site([page("/x", { facts: { title: "", description: "" } })]);
  const first = judge(pages).summary;
  assert.deepEqual([first.new, first.open, first.error], [0, 2, 2]);
  const r = judge(pages, { baseline: baseline(["title_missing#/x"]) });
  assert.deepEqual(inState(r, "new"), ["desc_missing#/x"]);
  assert.deepEqual(inState(r, "open"), ["title_missing#/x"]);
  // 지난 감사에 문제가 하나도 없었던 것은 첫 감사가 아니다
  assert.equal(judge(pages, { baseline: baseline([]) }).summary.new, 2);
});

test("해소: 404 와 리다이렉트는 페이지가 없어졌다는 답이고, 막힌 페이지는 사이트맵에 없어도 된다", () => {
  for (const statusCode of [404, 410, 301]) {
    assert.deepEqual(inState(judge(site([page("/x", { statusCode })]), { baseline: baseline(["title_missing#/x"]) }), "resolved"), ["title_missing#/x"]);
  }
  const r = judge(site([linking("/m2", "/api/x")]), { baseline: baseline(["sitemap_missing_for_linked#/api/x"]) });
  assert.deepEqual(inState(r, "resolved"), ["sitemap_missing_for_linked#/api/x"]);
});

test("5xx: 응답 문제로는 세고, 그 페이지만 링크하던 곳을 고아로 만들지 않는다", () => {
  const down = page("/m2", { statusCode: 503, facts: { links: [] } });
  const r = judge(site([down, page("/deep")], { facts: { links: [...FILLER, "/m2"] } }), { baseline: baseline([]) });
  assert.deepEqual(inState(r, "new"), ["link_target_broken#/m2", "sitemap_url_not_200#/m2"]);
  assert.ok(skippedOf(r).includes("orphan_no_inbound"));
  assert.deepEqual(r.summary.unjudgedPages, [{ path: "/m2", reason: "HTTP 503" }]);
});

test("비교: 지난 감사가 보지 못한 곳의 문제는 새로 생김으로 세지 않는다", () => {
  const dup = [page("/x", { facts: { title: "같은 제목입니다 여기" } }), page("/y", { facts: { title: "같은 제목입니다 여기" } })];
  const state = (pages: HygienePage[], before: Partial<Baseline>, id: string) =>
    judge(pages, { baseline: baseline([], before) }).findings.find((f) => `${f.rule}#${f.scope}` === id)?.state;
  const noTitle = (over: Over = {}) => page("/x", { ...over, facts: { title: "" } });
  const via = (over: Over = {}) => [linking("/m2", "/x"), noTitle({ pass: 2, ...over })];
  const closed: Partial<Baseline> = { crawl: crawl({ robots: { kind: "ok", body: "User-agent: *\nDisallow: /x" } }) };
  const cases: [string, HygienePage[], Partial<Baseline>, HygieneState][] = [
    ["title_missing#/x", [noTitle()], { read: ["/x"] }, "new"],
    ["title_missing#/x", [noTitle()], { unread: ["/x"] }, "open"],
    ["title_missing#/x", [noTitle()], { unread: ["/m3"], uncrawled: ["/x"] }, "new"], // 사이트맵에 새로 실린 페이지
    ["title_missing#/x", via(), { read: ["/m2"] }, "new"],
    ["title_missing#/x", via(), { unread: ["/m2"] }, "open"],
    ["title_missing#/x", via(), { uncrawled: ["/x"] }, "open"],
    // 상한에 걸렸어도 그때 링크되지 않았던 대상이면 지난 감사가 놓친 것이 아니다
    ["title_missing#/x", via(), { read: ["/m2"], uncrawled: ["/zz"] }, "new"],
    ["title_missing#/x", via(), closed, "open"],
    ["link_target_broken#/x", via({ statusCode: 404 }), { read: ["/m2", "/x"] }, "new"],
    ["link_target_broken#/x", via({ statusCode: 404 }), { read: ["/x"], unread: ["/m2"] }, "open"],
    ["title_duplicate#/x", dup, { read: ["/x", "/y"] }, "new"],
    ["title_duplicate#/x", dup, { read: ["/x"], unread: ["/y"] }, "open"],
    ["title_duplicate#/x", dup, { read: ["/x", "/y"], skippedRules: ["title_duplicate"] }, "open"],
    ["structured_data_missing#/t/9", members(10, 9), { unread: ["/t/3"] }, "open"],
    ["canonical_to_non200#/x", [page("/x", { facts: { canonical: "/gone" } }), page("/gone", { statusCode: 404 })], { read: ["/x"] }, "open"],
    ["canonical_to_non200#/x", [page("/x", { facts: { canonical: "/gone" } }), page("/gone", { statusCode: 404 })], { read: ["/x", "/gone"] }, "new"],
    // robots.txt 가 없던 때에는 막힌 주소도 없었다
    ["sitemap_url_disallowed#/api/x", [page("/api/x")], { skippedRules: ["sitemap_url_disallowed"], unread: ["/api/x"] }, "new"],
  ];
  for (const [id, pages, before, expected] of cases) assert.equal(state(site(pages), before, id), expected, `${id} ${JSON.stringify(before)}`);
  const r = judge(site([noTitle()]), { baseline: baseline([], { unread: ["/x"] }) });
  assert.equal(r.summary.new, 0);
  assert.match(r.summary.notes.join(), /새로 생김으로 세지 않은 문제 1개/);
});

test("비교: 사이트맵이 잇달아 줄면 그때마다 새 문제다", () => {
  const r = judge(site(), { baseline: baseline(["sitemap_size_drop#@site"], { sitemap: 100 }) });
  assert.deepEqual(inState(r, "new"), ["sitemap_size_drop#@site"]);
});

test("공유 이미지: 걸려 있던 이미지는 그 페이지를 못 읽어도 다른 페이지로 옮겨 새 문제가 되지 않는다", () => {
  const url = `${BASE}/broken.png`;
  const images = { [`${BASE}/og.png`]: OK_IMAGE, [url]: { status: 404, contentType: "text/html", judged: true } };
  const using = (path: string, over: Over = {}) => page(path, { ...over, facts: { ogImage: url } });
  const first = judge(site([using("/x1"), using("/x2")]), { crawl: crawl({ images }) });
  assert.deepEqual(fired(first), ["og_image_broken#/x1"]);
  const before = baseline([], { findings: first.findings, crawl: crawl({ images }), read: ["/x1", "/x2"] });
  const og = (pages: HygienePage[]) =>
    judge(site(pages), { crawl: crawl({ images }), baseline: before }).findings.filter((f) => f.rule === "og_image_broken").map((f) => [f.scope, f.state]);
  assert.deepEqual(og([lost("/x1"), using("/x2")]), [["/x1", "open"]]);
  assert.deepEqual(og([using("/x0"), using("/x1"), using("/x2")]), [["/x1", "open"]]);
  // 그 페이지가 이미지를 바꿨으면 그 페이지에서는 풀렸고, 남은 페이지의 문제는 새로 생긴 것이 아니다
  assert.deepEqual(og([page("/x1"), using("/x2")]), [["/x1", "resolved"], ["/x2", "open"]]);
  // 지난번에 확인하지 못한 이미지
  const unknown = { ...before, findings: [], crawl: crawl({ images: { ...images, [url]: { status: 429, contentType: null, judged: false } } }) };
  assert.deepEqual(inState(judge(site([using("/x1")]), { crawl: crawl({ images }), baseline: unknown }), "open"), ["og_image_broken#/x1"]);
});

test("링크: 다른 모양의 주소가 넘기면 링크 문제로 세고, 페이지 내용은 열리는 쪽으로 본다", () => {
  const alias = { statusCode: 308, redirectUrl: `${BASE}/z/` };
  const r = judge(site([linking("/m2", "/z", "/z/"), page("/z", { pass: 2, url: `${BASE}/z/`, facts: { description: "", alias } })]), { baseline: baseline(["desc_missing#/z"]) });
  assert.deepEqual(inState(r, "open"), ["desc_missing#/z"]);
  assert.deepEqual(inState(r, "resolved"), []);
  assert.match(detailOf(r, "link_target_redirect#/z"), /→ 308 .*\/z\/$/);
});

/** 이 감사를 다음 감사의 비교 대상으로 바꾼다. run.ts 의 loadBaseline 과 같은 모양 */
const asBaseline = (r: Result, pages: HygienePage[], over: Partial<Baseline> = {}): Baseline => {
  const visible = r.findings.filter((f) => ["new", "open", "carried"].includes(f.state));
  const missed = pages.filter(unread);
  const { sitemap, sitemapTop, lostPages, lostSources } = r.summary;
  const uncrawled = cutLinks(pages.filter((p) => p.pass === 1).flatMap((p) => p.facts?.links ?? []), pages.map((p) => p.path), (over.crawl ?? crawl()).robots);
  return baseline([], {
    findings: visible, sitemap, sitemapTop, uncrawled, lostPages, lostSources, skippedRules: skippedOf(r),
    hidden: r.findings.filter((f) => f.state.endsWith("suppressed")),
    read: pages.filter((p) => !unread(p)).map((p) => p.path), unread: missed.map((p) => p.path), linksOnly: missed.filter(linksRead).map((p) => p.path),
    ...formsBefore(pages),
    ...over,
  });
};
/** 앞선 감사들에서 마지막으로 읽은 기록을 찾는다. run.ts 의 loadBaseline 과 같은 순서 */
const recall = (past: HygienePage[][], now: HygienePage[], robots = crawl().robots) => {
  const found = new Map<string, HygienePage | null>();
  for (let ask = toRecall(now, allowedBy(robots), found); ask.length; ask = toRecall(now, allowedBy(robots), found)) {
    for (const path of ask) found.set(path, past.toReversed().flat().find((p) => p.path === path && linksRead(p)) ?? null);
  }
  return [...found.values()].filter((p) => p !== null);
};
/** 감사를 차례로 돌린다. 앞 감사가 다음 감사의 비교 대상이다 */
const weeks = (runs: HygienePage[][], over: Partial<HygieneInput>[] = []) => {
  const results: Result[] = [];
  for (const [i, pages] of runs.entries()) {
    results.push(judge(pages, { ...over[i], baseline: i ? asBaseline(results[i - 1]!, runs[i - 1]!, {
      crawl: over[i - 1]?.crawl ?? crawl(), recalled: recall(runs.slice(0, i), pages, over[i]?.crawl?.robots),
    }) : null }));
  }
  return results;
};
const stateOf = (r: Result, id: string) => r.findings.find((f) => `${f.rule}#${f.scope}` === id)?.state;

const SAME = { title: "같은 제목입니다 여기" };
const DUP = ["title_duplicate#/x", "title_duplicate#/y"];
const dupes = [page("/x", { facts: SAME }), page("/y", { facts: SAME })];
const fixed = [page("/x"), page("/y")];

test("해소: 늘 못 읽는 페이지는 고친 문제를 붙잡지 않는다", () => {
  for (const statusCode of [401, 403, 405, 503]) {
    const locked = [linking("/m2", "/locked"), page("/locked", { pass: 2, statusCode })];
    const [, second] = weeks([site([...dupes, ...locked]), site([...fixed, ...locked])]);
    assert.deepEqual(inState(second!, "resolved"), DUP, `${statusCode}`);
    assert.deepEqual(inState(second!, "carried"), [], `${statusCode}`);
  }
  // 사이트맵 페이지가 늘 막혀 있어도, 읽은 페이지에서 링크를 지웠으면 풀렸고 고아 규칙도 다시 돈다
  const closed = page("/closed", { statusCode: 403 });
  const gone = [linking("/m2", "/gone"), page("/gone", { pass: 2, statusCode: 404 })];
  const runs = weeks([site([closed, ...gone]), site([closed]), site([closed, page("/lonely")], { facts: { links: [...FILLER, "/closed"] } })]);
  assert.deepEqual(inState(runs[1]!, "resolved"), ["link_target_broken#/gone"]);
  assert.ok(skippedOf(runs[0]!).includes("orphan_no_inbound"));
  assert.ok(!skippedOf(runs[1]!).includes("orphan_no_inbound"));
  assert.match(detailOf(runs[2]!, "orphan_no_inbound#/lonely"), /못 읽은 사이트맵 페이지 1개의 링크는 모름/);
  // 늘 응답이 없는 페이지도 중복 규칙을 계속 끄지 않는다
  const dead = [linking("/m2", "/dead"), lost("/dead", { pass: 2 })];
  assert.deepEqual(inState(weeks([site([...dupes, ...dead]), site([...dupes, ...dead]), site([...fixed, ...dead])])[2]!, "resolved"), DUP);
});

test("해소: 링크를 읽은 페이지는 noindex 를 몰라도 링크 규칙을 붙잡지 않는다", () => {
  const unclear = (...links: string[]) => page("/n", { facts: { noindexUnclear: true, links } });
  const gone = page("/gone", { pass: 2, statusCode: 404 });
  const [, second] = weeks([site([...dupes, unclear("/gone"), gone]), site([...fixed, unclear()])]);
  assert.deepEqual(inState(second!, "resolved"), ["link_target_broken#/gone", ...DUP]);
  assert.ok(!skippedOf(second!).includes("orphan_no_inbound"));
  // 그 페이지가 이번에는 링크까지 못 읽게 됐으면 붙잡는다
  const [, down] = weeks([site([unclear("/gone"), gone]), site([page("/n", { statusCode: 503 })])]);
  assert.deepEqual(inState(down!, "carried"), ["link_target_broken#/gone"]);
});

test("보류: 읽던 페이지를 여러 번 잇달아 못 읽어도 해소로 바뀌지 않고, 그 뒤에 본 문제는 붙잡지 않는다", () => {
  const down = page("/y", { statusCode: 503 });
  const [, second, third, back] = weeks([site(dupes), site([dupes[0]!, down]), site([dupes[0]!, down]), site(dupes)]);
  assert.deepEqual(inState(second!, "carried"), DUP);
  assert.deepEqual(inState(third!, "carried"), DUP);
  assert.deepEqual(inState(back!, "open"), DUP);
  assert.deepEqual(inState(back!, "new"), []);
  // /z 를 못 읽게 된 뒤에도 보이던 중복은 /z 와 상관없다
  const z = page("/z", { statusCode: 403 });
  const runs = weeks([site([...dupes, page("/z")]), site([...dupes, z]), site([...fixed, z])]);
  assert.deepEqual(inState(runs[2]!, "resolved"), DUP);
  // 링크를 건 유일한 페이지도 같다
  const gone = [linking("/m2", "/gone"), page("/gone", { pass: 2, statusCode: 404 })];
  const m2 = page("/m2", { statusCode: 503 });
  const links = weeks([site(gone), site([m2]), site([m2]), site(gone)]);
  assert.deepEqual(links.map((r) => stateOf(r, "link_target_broken#/gone")), ["open", "carried", "carried", "open"]);
  assert.ok(links.slice(1, 3).every((r) => skippedOf(r).includes("orphan_no_inbound")));
});

test("해소: 사이트맵에서 뺀 주소는 응답을 몰라도 사이트맵 문제가 풀린 것이다", () => {
  const ids = ["noindex_in_sitemap", "orphan_no_inbound", "sitemap_url_not_200", "sitemap_url_redirect"];
  const forbidden = crawl({ robots: { kind: "ok", body: `${ROBOTS}\nUser-agent: *\nDisallow: /x` } });
  const link = linking("/m2", "/x");
  const cases: [HygienePage[], Partial<HygieneInput>][] = [
    [site([link, page("/x", { pass: 2, statusCode: 403 })]), {}],
    [site([link]), { crawl: forbidden }],
    [site([link]), {}], // 상한에 잘림
    [site([link, lost("/m4"), lost("/x", { pass: 2 })]), {}],
  ];
  for (const [pages, over] of cases) {
    const r = judge(pages, { ...over, baseline: baseline(ids.map((rule) => `${rule}#/x`)) });
    assert.deepEqual(inState(r, "resolved"), ids.map((rule) => `${rule}#/x`));
    assert.deepEqual(inState(r, "carried"), []);
  }
  // 아직 사이트맵에 있으면 붙잡는다
  assert.deepEqual(inState(judge(site([lost("/x")]), { baseline: baseline(["sitemap_url_not_200#/x"]) }), "carried"), ["sitemap_url_not_200#/x"]);
  // 거꾸로, 사이트맵에 넣은 페이지는 못 읽었어도 "사이트맵에 없음"이 풀렸다
  assert.deepEqual(inState(judge(site([page("/x", { statusCode: 403 })]), { baseline: baseline(["sitemap_missing_for_linked#/x"]) }), "resolved"), ["sitemap_missing_for_linked#/x"]);
});

test("첫 페이지를 못 읽으면 첫 페이지 설명을 쓰는 페이지를 설명 중복으로 세지 않는다", () => {
  const copies = [page("/x", { facts: { description: homeOf.description } }), page("/y", { facts: { description: homeOf.description } })];
  for (const down of [{ statusCode: 503 }, { statusCode: 403 }, { statusCode: null, skippedByRobots: true, facts: null }]) {
    const runs = weeks([site(copies), site(copies, down), site(copies)]);
    assert.deepEqual(runs.flatMap((r) => r.findings.filter((f) => f.rule === "desc_duplicate")), []);
    assert.equal(stateOf(runs[1]!, "desc_default_fallback#/x"), "carried");
    assert.equal(stateOf(runs[2]!, "desc_default_fallback#/x"), "open");
  }
  // 늘 색인 제외인 첫 페이지는 읽은 것이라 규칙을 끄지 않는다
  assert.ok(!skippedOf(judge(site([], { facts: { noindex: true } }))).includes("desc_duplicate"));
});

test("구조화 데이터: 유형이 없는 페이지를 놓쳐 비율이 올라도 그대로인 페이지를 새 문제로 세지 않는다", () => {
  const all = members(10, 7);
  const some = (over: Over) => all.map((p, i) => (i < 8 ? p : page(p.path, { facts: null, ...over })));
  for (const down of [some({ statusCode: 503 }), some({ statusCode: null, error: "연결 실패" })]) {
    const runs = weeks([site(all), site(down), site(down), site(all)]);
    assert.deepEqual(runs.flatMap((r) => inState(r, "new", "open", "resolved")).filter((id) => id.startsWith("structured")), []);
  }
  // 첫 감사부터 못 읽던 페이지가 섞인 틀은 새로 생겼다고 말하지 않는다
  const runs = weeks([site(some({ statusCode: 403 })), site(some({ statusCode: 403 }))]);
  assert.deepEqual(inState(runs[1]!, "new"), []);
  assert.deepEqual(inState(runs[1]!, "open").filter((id) => id.startsWith("structured")), ["structured_data_missing#/t/7"]);
});

const GONE = page("/gone", { pass: 2, statusCode: 404 });
const DEEP = page("/deep", { pass: 2, facts: { description: "" } });
const VIA_S = ["desc_missing#/deep", "link_target_broken#/gone", "sitemap_missing_for_linked#/deep"];

test("비교: 지난번에 열렸던 링크 대상이 망가지면, 링크를 건 다른 페이지를 못 읽었어도 새 문제다", () => {
  const nav = (over: Over, m5: Over = {}) => site([linking("/m2", "/nav"), page("/m5", { ...m5, facts: { links: ["/nav"], ...m5.facts } }), page("/nav", { pass: 2, ...over })]);
  const down = { statusCode: 503, facts: { links: [] } };
  assert.equal(stateOf(weeks([nav({}, down), nav({ statusCode: 404 })])[1]!, "link_target_broken#/nav"), "new");
  // 링크는 읽었으니 noindex 를 모르는 페이지가 링크를 걸고 있어도 가려지지 않는다
  const unclear = { facts: { noindexUnclear: true as const } };
  const added = site([linking("/m2"), page("/m5", { facts: { noindexUnclear: true } })]);
  assert.equal(stateOf(weeks([added, nav({ statusCode: 404 }, unclear)])[1]!, "link_target_broken#/nav"), "new");
  // 지난번에 대상도 못 봤으면 여전히 알 수 없다
  const hidden = site([linking("/m2"), page("/m5", down)]);
  assert.equal(stateOf(weeks([hidden, nav({ statusCode: 404 })])[1]!, "link_target_broken#/nav"), "open");
  // 사이트맵 페이지는 링크에 적힌 다른 모양을 묻지 않으므로, 그 모양이 언제부터 안 열렸는지 모른다
  const slash = (over: Partial<HygieneFacts>) => site([linking("/m2", "/nav/"), page("/nav", { facts: over })]);
  assert.equal(stateOf(weeks([slash({}), slash({ alias: { statusCode: 308, redirectUrl: null } })])[1]!, "link_target_redirect#/nav"), "open");
});

test("비교: 사이트맵 밖 페이지를 사이트맵에 넣으면, 거기서 처음 드러난 묵은 문제를 새로 생김으로 세지 않는다", () => {
  const before = site([linking("/m2", "/s"), page("/s", { pass: 2, facts: { unfollowed: ["/gone/", "/deep"] } })]);
  const [first, second] = weeks([before, site([linking("/m2", "/s"), linking("/s", "/gone/", "/deep"), GONE, DEEP])]);
  assert.deepEqual(inState(first!, "open"), ["sitemap_missing_for_linked#/s"]);
  assert.deepEqual(inState(second!, "new"), []);
  assert.deepEqual(inState(second!, "open"), VIA_S);
  // 그 사이 새로 건 링크는 새 문제다
  const linked = weeks([before, site([linking("/m2", "/s"), linking("/s", "/gone", "/deep", "/other"), GONE, DEEP, page("/other", { pass: 2, statusCode: 404 })])]);
  assert.deepEqual(inState(linked[1]!, "new"), ["link_target_broken#/other"]);
  // 사이트맵에 넣어서 생긴 문제도 새 문제다
  const listed = weeks([before, site([linking("/m2", "/s", "/deep"), page("/s"), page("/deep", { facts: { noindex: true } })])]);
  assert.deepEqual(inState(listed[1]!, "new"), ["noindex_in_sitemap#/deep"]);
});

test("보류: 링크를 건 페이지가 사이트맵에서 빠져도 그 링크가 남아 있으면 해소가 아니다", () => {
  const dup = { title: "같은 제목입니다 여기" };
  const y = page("/y", { facts: dup });
  const deep = page("/deep", { pass: 2, facts: { description: "", ...dup } });
  const listed = site([linking("/m2", "/s"), linking("/s", "/gone", "/deep"), GONE, deep, y]);
  const out = (over: Over = {}) => site([linking("/m2", "/s"), page("/s", { pass: 2, facts: { unfollowed: ["/gone", "/deep"] }, ...over }), y]);
  const held = ["desc_missing#/deep", "link_target_broken#/gone", "sitemap_missing_for_linked#/deep", "title_duplicate#/deep", "title_duplicate#/y"];
  const runs = weeks([listed, out(), out(), out({ statusCode: 503, facts: {} }), out({ statusCode: 503, facts: {} }), listed]);
  assert.deepEqual(inState(runs[0]!, "open"), held);
  for (const r of runs.slice(1, 5)) {
    assert.deepEqual(inState(r, "carried").filter((id) => !id.endsWith("#/s")), held);
    assert.deepEqual(inState(r, "resolved"), []);
  }
  assert.deepEqual(inState(runs[5]!, "new"), []);
  // 링크를 지웠으면 해소다
  const [, fixed] = weeks([listed, site([linking("/m2", "/s"), page("/s", { pass: 2 }), y])]);
  assert.deepEqual(inState(fixed!, "resolved"), held);
  // 대상이 사이트맵에 있어 응답을 받았으면 그 답을 따른다
  const target = (statusCode: number) => page("/gone", { statusCode });
  const state = (statusCode: number) =>
    stateOf(weeks([site([linking("/m2", "/s"), linking("/s", "/gone"), target(404)], { facts: { links: FILLER } }), site([linking("/m2", "/s"), page("/s", { pass: 2, facts: { unfollowed: ["/gone"] } }), target(statusCode)], { facts: { links: FILLER } })])[1]!, "link_target_broken#/gone");
  assert.deepEqual([state(404), state(200)], ["carried", "resolved"]);
});

test("보류: 여러 번 못 읽은 페이지가 함께 가졌던 문제는 다른 쪽만 고쳐도 해소가 아니다", () => {
  const links = (path: string, over: Over = {}) => page(path, { ...over, facts: { links: ["/gone"] } });
  const down = (path: string) => page(path, { statusCode: 503 });
  const both = site([links("/m2"), links("/m3"), GONE]);
  const runs = weeks([both, site([down("/m2"), links("/m3"), GONE]), site([down("/m2")]), site([links("/m2"), GONE])]);
  assert.deepEqual(runs.map((r) => stateOf(r, "link_target_broken#/gone")), ["open", "open", "carried", "open"]);
  // 읽던 때에 그 링크가 없던 페이지는 상관없다
  const other = weeks([site([links("/m3"), GONE]), site([down("/m2"), links("/m3"), GONE]), site([down("/m2")])]);
  assert.equal(stateOf(other[2]!, "link_target_broken#/gone"), "resolved");

  for (const field of ["title", "description"] as const) {
    const rule = field === "title" ? "title_duplicate" : "desc_duplicate";
    const same = (path: string) => page(path, { facts: { [field]: `Acme shares this text between a few pages${" and more".repeat(field === "title" ? 0 : 3)}` } });
    const [xs, y, z] = ["/x", "/y", "/z"].map(same) as [HygienePage, HygienePage, HygienePage];
    const dup = weeks([site([xs, y, z]), site([xs, y, down("/z")]), site([xs, page("/y"), down("/z")]), site([xs, page("/y"), z])]);
    assert.deepEqual(dup.map((r) => stateOf(r, `${rule}#/x`)), ["open", "open", "carried", "open"]);
    assert.equal(stateOf(dup[2]!, `${rule}#/y`), "resolved");
  }
});

test("보류: 여러 번 못 읽은 페이지 때문에 틀의 기대값이 사라져도 구조화 데이터 문제는 해소가 아니다", () => {
  const all = members(10, 9);
  const down = all.map((p, i) => (i ? p : page(p.path, { statusCode: 503 })));
  const less = down.map((p, i) => (i === 1 ? page(p.path, { facts: { ldTypes: [] } }) : p));
  assert.deepEqual(weeks([site(all), site(down), site(less)]).map((r) => stateOf(r, "structured_data_missing#/t/9")), ["open", "open", "carried"]);
});

test("끝 슬래시: 사이트맵 주소의 응답은 사이트맵 문제로만 세고, 내용과 링크는 열리는 주소로 본다", () => {
  const z = (facts: Partial<HygieneFacts>) => site([linking("/m2", "/z/"), page("/z", { url: `${BASE}/z/`, facts: { description: "", links: ["/gone"], ...facts } }), GONE], { facts: { links: FILLER } });
  const listed = { path: "/z", statusCode: 308, redirectUrl: `${BASE}/z/` };
  const old = site([linking("/m2", "/z"), page("/z", { facts: { description: "", links: ["/gone"] } }), GONE], { facts: { links: FILLER } });
  const runs = weeks([old, z({ listed }), z({})]);
  assert.deepEqual(inState(runs[1]!, "new"), ["sitemap_url_redirect#/z"]);
  assert.deepEqual(inState(runs[1]!, "open"), ["desc_missing#/z", "link_target_broken#/gone"]);
  assert.deepEqual(inState(runs[2]!, "resolved"), ["sitemap_url_redirect#/z"]);
  assert.deepEqual(inState(runs[2]!, "new"), []);
  // 다른 모양을 못 읽었어도 사이트맵 주소의 응답은 받았다
  const lostForm = page("/z", { url: `${BASE}/z/`, statusCode: null, error: "연결 실패", facts: { listed, alias: listed } });
  const [, r] = weeks([old, site([linking("/m2", "/z"), lostForm])]);
  assert.deepEqual(inState(r!, "new"), ["link_target_redirect#/z", "sitemap_url_redirect#/z"]);
  assert.deepEqual(inState(r!, "carried"), ["desc_missing#/z", "link_target_broken#/gone"]);
  // robots.txt 도 사이트맵에 적힌 주소로 본다
  const closed = crawl({ robots: { kind: "ok", body: `${ROBOTS}\nUser-agent: *\nDisallow: /z/` } });
  assert.ok(!fired(judge(z({ listed }), { crawl: closed })).includes("sitemap_url_disallowed#/z"));
});

test("링크: 지난번에 응답을 못 받은 다른 모양의 주소는 새 문제가 아니고, 못 받은 것은 메모에 남긴다", () => {
  const z = (statusCode: number | null) =>
    site([linking("/m2", "/z", "/z/"), page("/z", { pass: 2, facts: { alias: { statusCode, redirectUrl: null } } })]);
  const [first, second] = weeks([z(null), z(308)]);
  assert.match(first!.summary.notes.join(), /끝 슬래시만 다른 주소를 못 읽어 .* 1개/);
  assert.equal(stateOf(second!, "link_target_redirect#/z"), "open");
  assert.equal(second!.summary.new, 0);
  assert.equal(stateOf(weeks([site([linking("/m2", "/z"), page("/z", { pass: 2 })]), z(308)])[1]!, "link_target_redirect#/z"), "new");
});

test("링크: robots.txt 가 다른 모양의 주소를 막으면 페이지 내용은 보류하고, 받은 응답은 링크 문제로 센다", () => {
  const before = site([linking("/m2", "/z", "/z/"), page("/z", { pass: 2, facts: { description: "", alias: { statusCode: 308, redirectUrl: null } } })]);
  const now = site([linking("/m2", "/z", "/z/"), page("/z", { pass: 2, statusCode: 308, skippedByRobots: true })]);
  const [, r] = weeks([before, now], [{}, { crawl: crawl({ robots: { kind: "ok", body: `${ROBOTS}\nUser-agent: *\nDisallow: /z/` } }) }]);
  assert.deepEqual(inState(r!, "resolved"), []);
  assert.deepEqual(inState(r!, "carried"), ["desc_missing#/z", "sitemap_missing_for_linked#/z"]);
  assert.deepEqual(inState(r!, "open"), ["link_target_redirect#/z"]);
  assert.equal(r!.summary.unjudged, 1);
});

test("공유 이미지: 예외로 숨긴 이미지는 그 페이지를 한 번 못 읽어도 다른 페이지로 옮겨 다시 뜨지 않는다", () => {
  const url = `${BASE}/broken.png`;
  const images = crawl({ images: { [`${BASE}/og.png`]: OK_IMAGE, [url]: { status: 404, contentType: "text/html", judged: true } } });
  const [x1, x2] = ["/x1", "/x2"].map((p) => page(p, { facts: { ogImage: url } }));
  const both = site([x1!, x2!]);
  const hide = { crawl: images, exceptions: [ex(1, "og_image_broken", "/x1")] };
  const runs = weeks([both, both, site([lost("/x1"), x2!]), both, both], [{ crawl: images }, hide, hide, hide, hide]);
  assert.deepEqual(runs.map((r) => r.findings.filter((f) => f.rule === "og_image_broken").map((f) => `${f.scope} ${f.state}`)), [
    ["/x1 open"], ["/x1 newly_suppressed"], ["/x1 suppressed"], ["/x1 suppressed"], ["/x1 suppressed"],
  ]);
});

test("해소: 응답 규칙은 5xx·403·204 나 noindex 를 모르는 응답으로도 판정한다", () => {
  const moved = page("/x", { statusCode: 301, redirectUrl: `${BASE}/y`, facts: { links: [] } });
  const REDIRECT = ["link_target_redirect#/x", "sitemap_url_redirect#/x"];
  for (const statusCode of [503, 403]) {
    const [, down] = weeks([site([moved]), site([page("/x", { statusCode, facts: { links: [] } })])]);
    assert.deepEqual(inState(down!, "resolved"), REDIRECT, `${statusCode}`);
    assert.deepEqual(inState(down!, "new"), ["link_target_broken#/x", "sitemap_url_not_200#/x"], `${statusCode}`);
  }
  const [, empty] = weeks([site([moved]), site([page("/x", { statusCode: 204, facts: { links: [] } })])]);
  assert.deepEqual(inState(empty!, "resolved"), REDIRECT);
  assert.equal(empty!.summary.unjudged, 0, "204 는 내용이 없다는 답이다");
  const unclear = page("/x", { facts: { noindexUnclear: true } });
  assert.deepEqual(inState(weeks([site([moved]), site([unclear])])[1]!, "resolved"), REDIRECT);
  const gone = page("/x", { statusCode: 404, facts: { links: [] } });
  assert.deepEqual(inState(weeks([site([gone]), site([unclear])])[1]!, "resolved"), ["link_target_broken#/x", "sitemap_url_not_200#/x"]);
});

test("비교: 응답 규칙은 지난번에 5xx·403 이나 noindex 를 모르는 응답을 받았으면 새로 생김이다", () => {
  const moved = page("/x", { statusCode: 301, redirectUrl: `${BASE}/y`, facts: { links: [] } });
  const gone = page("/x", { statusCode: 410, facts: { links: [] } });
  const unclear = page("/x", { facts: { noindexUnclear: true } });
  for (const before of [503, 403].map((statusCode) => page("/x", { statusCode, facts: { links: [] } }))) {
    assert.deepEqual(inState(weeks([site([before]), site([moved])])[1]!, "new"), ["link_target_redirect#/x", "sitemap_url_redirect#/x"], `${before.statusCode}`);
  }
  assert.deepEqual(inState(weeks([site([unclear]), site([moved])])[1]!, "new"), ["link_target_redirect#/x", "sitemap_url_redirect#/x"]);
  assert.deepEqual(inState(weeks([site([unclear]), site([gone])])[1]!, "new"), ["link_target_broken#/x", "sitemap_url_not_200#/x"]);
  // 응답을 못 받았으면 그때 이미 리다이렉트였을 수 있다.
  const failed = page("/x", { statusCode: null, error: "연결 실패", facts: null });
  assert.deepEqual(inState(weeks([site([failed]), site([moved])])[1]!, "open"), ["link_target_redirect#/x", "sitemap_url_redirect#/x"]);
});

test("noindex 만 모르는 첫 페이지는 설명 중복을 끄지 않고, 그 설명과 같은 페이지만 보류한다", () => {
  const same = { description: "볼트폰 요금제 두 페이지가 함께 쓰는 설명입니다 길게 적어 둡니다" };
  const copies = [page("/c1", { facts: { description: homeOf.description } }), page("/c2", { facts: { description: homeOf.description } })];
  const pages = site([page("/p01", { facts: same }), page("/p02", { facts: same }), ...copies], { facts: { noindexUnclear: true } });
  const r = judge(pages, { baseline: baseline(["desc_duplicate#/c1"]) });
  assert.ok(!skippedOf(r).includes("desc_duplicate"));
  assert.deepEqual(inState(r, "new").filter((id) => id.startsWith("desc_duplicate")), ["desc_duplicate#/p01", "desc_duplicate#/p02"]);
  assert.deepEqual(inState(r, "carried"), ["desc_duplicate#/c1"]);
});

test("예외: 숨긴 동안에도 폭 규칙이 걸려 있던 것을 기억해, 아직 풀리지 않은 폭을 놓치지 않는다", () => {
  const titled = (n: number) => site([page("/x", { facts: { title: "x".repeat(n) } })]);
  const hide = { exceptions: [ex(1, "title_width_long", "/x")] };
  const runs = weeks([titled(62), titled(62), titled(58), titled(58)], [{}, hide, hide, {}]);
  assert.deepEqual(runs.map((r) => stateOf(r, "title_width_long#/x")), ["open", "newly_suppressed", "suppressed", "new"]);
  assert.deepEqual(runs[2]!.summary.exceptionHits, [{ id: 1, hits: 1 }]);
});

test("예외: 숨긴 문제를 확인하지 못한 주에도 넘겨, 예외를 끈 뒤 보류로 남고 폭과 이미지 위치도 잊지 않는다", () => {
  const down = page("/x", { statusCode: 503, facts: null });
  const hideDesc = { exceptions: [ex(1, "desc_missing", "/x")] };
  const noDesc = site([page("/x", { facts: { description: "" } })]);
  const desc = weeks([noDesc, noDesc, site([down]), site([down]), noDesc], [{}, hideDesc, hideDesc, {}, {}]);
  assert.deepEqual(desc.map((r) => stateOf(r, "desc_missing#/x")), ["open", "newly_suppressed", "suppressed", "carried", "open"]);
  assert.deepEqual(desc[2]!.summary.exceptionHits, [{ id: 1, hits: 1 }]);

  const titled = (n: number) => site([page("/x", { facts: { title: "x".repeat(n) } })]);
  const hideTitle = { exceptions: [ex(1, "title_width_long", "/x")] };
  const width = weeks([titled(62), titled(62), site([down]), titled(58)], [{}, hideTitle, hideTitle, {}]);
  // 지난주에 못 읽은 페이지라 새로 생김이 아니라 남아 있음이다
  assert.deepEqual(width.map((r) => stateOf(r, "title_width_long#/x")), ["open", "newly_suppressed", "suppressed", "open"]);

  const url = `${BASE}/broken.png`;
  const probe = (status: number, judged = true) => crawl({ images: { [`${BASE}/og.png`]: OK_IMAGE, [url]: { status, contentType: "text/html", judged } } });
  const [x1, x2] = ["/x1", "/x2"].map((p) => page(p, { facts: { ogImage: url } }));
  const both = site([x1!, x2!]);
  const hide = (c: HygieneCrawl) => ({ crawl: c, exceptions: [ex(1, "og_image_broken", "/x1")] });
  const og = weeks([both, both, both, site([lost("/x1"), x2!]), both], [{ crawl: probe(404) }, hide(probe(404)), hide(probe(429, false)), hide(probe(404)), hide(probe(404))]);
  assert.deepEqual(og.map((r) => r.findings.filter((f) => f.rule === "og_image_broken").map((f) => `${f.scope} ${f.state}`)), [
    ["/x1 open"], ["/x1 newly_suppressed"], ["/x1 suppressed"], ["/x1 suppressed"], ["/x1 suppressed"],
  ]);
});

test("비교: 상한에 걸린 감사 뒤에도, 그때 링크되지 않았던 대상의 문제는 새로 생김이다", () => {
  const home = (...extra: string[]) => ({ facts: { links: [...FILLER, ...extra] } });
  const before = site([], home("/cut"));
  const now = site([page("/cut", { pass: 2, facts: { title: "" } }), page("/fresh", { pass: 2, statusCode: 404, facts: null }), page("/plain", { pass: 2 })], home("/cut", "/fresh", "/plain"));
  const [first, r] = weeks([before, now]);
  assert.equal(first!.summary.uncrawledLinks, 1);
  assert.deepEqual(inState(r!, "new"), ["link_target_broken#/fresh", "sitemap_missing_for_linked#/plain"]);
  // 지난번에 링크됐지만 읽지 않은 대상은 그때 이미 있었을 수 있다
  assert.deepEqual(inState(r!, "open"), ["sitemap_missing_for_linked#/cut", "title_missing#/cut"]);
});

test("비교: 사이트맵이 줄어든 사실은 다음 감사에서 해소로 세지 않는다", () => {
  assert.deepEqual(judge(site(), { baseline: baseline(["sitemap_size_drop#@site"]) }).findings, []);
});

test("예외: 먼저 맞은 것이 가져가고, 새로 숨긴 것과 계속 숨긴 것을 가른다", () => {
  const pages = site([page("/x", { facts: { title: "", description: "" } })]);
  const exceptions = [ex(1, "title_missing", "/x"), ex(2, "*", "/x"), ex(3, "h1_missing", "**")];
  const r = judge(pages, { exceptions, baseline: baseline(["title_missing#/x"]) });
  assert.deepEqual(inState(r, "newly_suppressed"), ["title_missing#/x"]);
  assert.deepEqual(inState(r, "suppressed"), ["desc_missing#/x"]);
  assert.deepEqual(r.summary.exceptionHits, [{ id: 1, hits: 1 }, { id: 2, hits: 1 }, { id: 3, hits: 0 }]);
  assert.deepEqual([r.summary.error, r.summary.suppressed, r.summary.newlySuppressed, r.summary.resolved], [0, 2, 1, 0]);
});

test("예외: 기한 날까지 적용되고, 지나면 다시 새 문제로 뜬다", () => {
  const at = (until: string) =>
    judge(site([page("/x", { facts: { title: "" } })]), { baseline: baseline([]), exceptions: [ex(1, "*", "**", until)] });
  assert.equal(at("2026-12-22").summary.suppressed, 1);
  assert.equal(at("2026-12-21").summary.suppressed, 1);
  assert.deepEqual(inState(at("2026-12-20"), "new"), ["title_missing#/x"]);
  assert.deepEqual(at("2026-12-20").summary.exceptionHits, []);
});

test("예외: 보류할 문제에 걸리면 새로 숨긴 것이고, 효과 없는 예외가 아니다", () => {
  const r = judge(site([lost("/x")]), { baseline: baseline(["title_missing#/x"]), exceptions: [ex(7, "title_missing", "/x")] });
  assert.deepEqual(inState(r, "newly_suppressed"), ["title_missing#/x"]);
  assert.deepEqual(inState(r, "carried"), []);
  assert.deepEqual(r.summary.exceptionHits, [{ id: 7, hits: 1 }]);
});

test("같은 입력이면 같은 결과, 순서와 저장 왕복에도 흔들리지 않는다", () => {
  const pages = site([
    ...members(10, 9), lost("/dead"), LINK_X, page("/y", { facts: { title: "", ogImage: "/y.png" } }),
    // 묶을 때 이름이 겹치는 가지
    ...range(9).flatMap((i) => [page(`/s/r${i}/d`), page(`/s/r${i}/d/${i % 2 ? "a" : "b"}`), page(`/s/r${i}/d/a/${i}`)]),
  ]);
  const over = { baseline: baseline(["title_missing#/dead", "h1_missing#/y"]) };
  const a = judge(pages, over);
  assert.deepEqual(judge(pages, over), a);
  assert.deepEqual(judge(pages.toReversed(), over), a);
  assert.deepEqual(judge(JSON.parse(JSON.stringify(pages)), over), a);
});

test("내용은 경로를 읽을 수 있게 풀고 500자로 자른다", () => {
  const path = "/%EA%B0%80%EC%9D%B4%EB%93%9C";
  const r = judge(site([linking(path, "/x"), page("/x", { pass: 2, statusCode: 404 }), page("/y", { facts: { ogTitle: homeOf.ogTitle } })]));
  assert.equal(detailOf(r, "link_target_broken#/x"), "1개 페이지가 링크 (예: /가이드) → 404");
  const long = "가".repeat(600);
  assert.equal(detailOf(judge(site([page("/x", { facts: { ogTitle: long } })], { facts: { ogTitle: long } })), "og_fallback_on_content#/x").length, 500);
});

test("확인하지 못한 것을 메모로 남긴다", () => {
  const r = judge(site([LINK_X, page("/y", { facts: { canonical: "/nowhere", ogImage: "/y.png" } })]), { crawl: crawl({ offHost: 1, merged: 2, tooLong: 3 }) });
  assert.equal(r.summary.uncrawledLinks, 1);
  assert.equal(r.summary.notes.length, 6);
});

const out = (rule: HygieneRule, severity: HygieneFindingOut["severity"], template: string, n: number): HygieneFindingOut[] =>
  range(n).map((i) => ({ rule, severity, template, scope: `${template}/${i}`, state: "open", detail: `d${i}` }));

test("줄: 10건부터 묶고, 오류를 먼저 보인다", () => {
  const list = [...out("h1_multiple", "info", "/a", 1), ...out("title_missing", "error", "/b", 10), ...out("desc_missing", "error", "/c", 9)];
  const lines = toLines(list, false);
  assert.deepEqual(lines.map((l) => [l.rule, l.count]), [...range(9).map(() => ["desc_missing", 1]), ["title_missing", 10], ["h1_multiple", 1]]);
  assert.deepEqual(lines[9], { rule: "title_missing", severity: "error", template: "/b", count: 10, paths: ["/b/0", "/b/1", "/b/2"], detail: null });
  assert.deepEqual(lines[0], { rule: "desc_missing", severity: "error", template: null, count: 1, paths: ["/c/0"], detail: "d0" });
  assert.equal(toLines(list, true).length, 20);
});

test("미리보기: 틀마다 한 장, 40장까지, 첫 페이지와 같은 카드를 따로 모은다", () => {
  const same = { ogTitle: homeOf.ogTitle };
  const pages = [
    page("/"), ...range(45).map((i) => page(`/p${i}`)), ...members(9, 9),
    page("/hidden", { facts: { ...same, noindex: true } }), page("/copy", { facts: same }), page("/gone", { statusCode: 404, facts: same }),
  ];
  const images = { [`${BASE}/og.png`]: OK_IMAGE };
  const p = buildPreview(1, BASE, "/", pages, images);
  assert.equal(p.cards.length, 40);
  assert.equal(p.cards[0]!.path, "/");
  assert.equal(p.truncated, 8); // 첫 페이지 1, /p* 45, /copy, /t/* = 48
  assert.equal(p.skippedTemplates, 2);
  assert.ok(!p.cards.some((c) => c.path === "/hidden"));
  assert.deepEqual(p.sameAsHome.map((c) => c.path), ["/copy", "/hidden"]);
  assert.equal(p.sameAsHomeTotal, 2);

  // 다른 쪽이 틀을 대표해도 첫 페이지는 들어간다
  const deep = buildPreview(1, BASE, "/t/5", [
    ...members(9, 9), page("/a", { facts: { ogImage: "" } }), page("/b", { facts: { ogImage: "/b.png" } }), page("/c", { facts: { ogImage: "/c.png" } }),
  ], { ...images, "/b.png": { status: 404, contentType: null, judged: true } });
  assert.deepEqual(deep.cards.map((c) => [c.path, c.members, c.image]), [
    ["/t/5", 9, "ok"], ["/a", 1, "missing"], ["/b", 1, "broken"], ["/c", 1, "unknown"], ["/t/0", 9, "ok"],
  ]);

  // 첫 페이지가 / 가 아니고 스스로 틀을 대표해도 상한에 잘리지 않는다
  const late = buildPreview(1, BASE, "/z", [...range(45).map((i) => page(`/p${i}`)), page("/z")], images);
  assert.deepEqual([late.cards[0]!.path, late.cards.length, late.truncated], ["/z", 40, 6]);
});
