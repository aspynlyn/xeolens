// 위생 감사 판정. 저장한 사실만으로 계산하므로 같은 입력이면 언제 다시 계산해도 결과가 같다.
// 확인하지 못한 것을 해소로 세지 않는 것이 핵심이다. DESIGN.md 4-4절.
import type { HygieneRule, HygieneSeverity } from "../../metrics/types";
import { isAllowed, parseRobots } from "../robots";
import { matcher } from "./exceptions";
import { allowedBy, linksElsewhere } from "./recall";
import { HYGIENE_RULES, HYGIENE_SEVERITY, imageState, is200, isContent, linksRead, unjudged, unread, unreadReason, width } from "./rules";
import { buildTemplateIndex } from "./template";
import type { RobotsFetch } from "../robots";
import type { Baseline, HygieneFacts, HygieneInput, HygienePage, HygieneResult, JudgedFinding } from "./types";
import { isPaginated, keyOf, showPath, toPath } from "./url";

const SITE = "@site";
const DAY_MS = 24 * 3600 * 1000;
const MIN_PAGES = 30;
const MIN_MEMBERS = 5;
const MAX_UNJUDGED = 100;

/** 페이지 응답 없이 사이트맵과 robots.txt 만으로 판정하는 규칙 */
const FETCH_FREE = new Set<HygieneRule>(["sitemap_url_disallowed", "sitemap_lastmod_missing", "sitemap_lastmod_future"]);
/** 사이트맵에 있는 페이지에만 걸리는 규칙. 사이트맵은 늘 끝까지 읽으므로, 거기서 빠진 주소는 응답을 몰라도 풀린 것이다 */
const SITEMAP_ONLY = new Set<HygieneRule>([
  ...FETCH_FREE, "sitemap_url_not_200", "sitemap_url_redirect", "noindex_in_sitemap", "orphan_no_inbound",
]);
/** 링크를 건 페이지를 못 읽으면 풀렸는지 알 수 없는 규칙 */
const LINK_RULES = new Set<HygieneRule>(["link_target_broken", "link_target_redirect", "sitemap_missing_for_linked"]);
/** 응답 상태만으로 정하는 규칙. 내용을 못 읽었어도 상태를 받았으면 판정한 것이다 */
const RESPONSE_RULES = new Set<HygieneRule>(["sitemap_url_not_200", "sitemap_url_redirect", "link_target_broken", "link_target_redirect"]);
/** 다른 페이지와 견주는 규칙 */
const GROUP_RULES = new Set<HygieneRule>(["title_duplicate", "desc_duplicate", "structured_data_missing"]);
/** 지난번에 건너뛰었어도 이번에 걸리면 새로 생긴 것이다. robots.txt 가 없던 때에는 막힌 주소도 없었다 */
const NEW_AFTER_SKIP = new Set<HygieneRule>(["sitemap_size_drop", "robots_txt_no_sitemap", "sitemap_url_disallowed"]);

/** fire 를 넘으면 걸리고, 한번 걸리면 clear 안으로 들어와야 풀린다. 경계에서 매번 생겼다 사라지지 않게 한다 */
const WIDTHS = [
  { rule: "title_width_long", field: "title", long: true, fire: 60, clear: 56 },
  { rule: "title_width_short", field: "title", long: false, fire: 16, clear: 20 },
  { rule: "desc_width_long", field: "description", long: true, fire: 160, clear: 150 },
  { rule: "desc_width_short", field: "description", long: false, fire: 50, clear: 56 },
] as const;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const clip = (s: string, n: number) => Array.from(s).slice(0, n).join("");
const idOf = (rule: HygieneRule, scope: string) => `${rule}#${scope}`;
/** 정렬된 경로 앞 3개 */
const sample = (paths: readonly string[]) => paths.slice(0, 3).map(showPath).join(", ");
type Answer = Pick<HygienePage, "statusCode" | "redirectUrl">;
const redirected = (p: Answer) => p.statusCode !== null && p.statusCode >= 300 && p.statusCode < 400;
const opened = (p: Answer) => p.statusCode !== null && p.statusCode >= 200 && p.statusCode < 300;
/** 이 응답을 주는 주소를 링크했을 때 걸리는 규칙 */
const linkRule = (p: Answer) => (redirected(p) ? "link_target_redirect" : opened(p) ? null : "link_target_broken");
/** 내용 페이지였거나, noindex 를 몰라 그럴 수 있었던 페이지 */
const maybeContent = (p: HygienePage) => isContent(p.facts?.noindexUnclear ? { ...p, facts: { ...p.facts, noindexUnclear: undefined } } : p);

/** 지난 감사가 주소의 모양(끝 슬래시)마다 무엇을 보았는지. 페이지 목록에는 1차 링크가 없어도 된다 */
export const formsBefore = (pages: readonly HygienePage[]): Pick<Baseline, "opened" | "answered" | "unfollowed" | "unreadForms"> => ({
  opened: pages.filter((p) => opened(p) && !p.skippedByRobots).map((p) => p.url),
  answered: pages.filter((p) => !unjudged(p) && p.statusCode !== null).map((p) => p.path),
  unfollowed: [...new Set(pages.filter(linksRead).flatMap((p) => (p.facts?.unfollowed ?? []).map(keyOf)))],
  unreadForms: pages
    // 사이트맵에 적힌 모양이 열리면 링크에 적힌 다른 모양은 묻지 않는다.
    .filter((p) => !unread(p) && (p.facts?.alias ? p.facts.alias.statusCode === null : p.pass === 1 && opened(p) && !p.facts?.listed))
    .map((p) => p.path),
});

/** 1차 페이지가 링크했지만 상한 때문에 읽지 않은 대상. links 는 그 감사 1차 페이지의 링크 전부, paths 는 읽은 경로 */
export function cutLinks(links: Iterable<string>, paths: Iterable<string>, robots: RobotsFetch): string[] {
  const allowed = allowedBy(robots);
  const read = new Set(paths);
  return [...new Set([...links].filter(allowed).map(keyOf))].filter((p) => !read.has(p)).sort();
}

function topCounts(paths: readonly string[]): Record<string, number> {
  const groups = Map.groupBy(paths, (p) => p.split("/")[1] || "/");
  return Object.fromEntries([...groups].map(([k, v]) => [k, v.length]));
}

function topDelta(before: Record<string, number>, now: Record<string, number>): string {
  const b = new Map(Object.entries(before));
  const n = new Map(Object.entries(now));
  return [...new Set([...b.keys(), ...n.keys()])]
    .sort()
    .map((k) => `${showPath(k)}: ${b.get(k) ?? 0}→${n.get(k) ?? 0}`)
    .join(" · ");
}

export function judgeHygiene(input: HygieneInput): HygieneResult {
  const { base, crawl, baseline } = input;
  const pages = [...input.pages].sort((a, b) => cmp(a.path, b.path));
  const byPath = new Map(pages.map((p) => [p.path, p]));
  const inSitemap = pages.filter((p) => p.pass === 1);
  const content = pages.filter(isContent);
  const templateOf = buildTemplateIndex(pages.map((p) => p.path));
  const previous = new Map(baseline?.findings.map((f) => [idOf(f.rule, f.scope), f]));
  // 예외로 숨긴 동안에도 폭 규칙이 걸려 있던 것을 기억한다. 잊으면 아직 기준 안쪽인 문제가 사라진다.
  const hiddenBefore = new Set(baseline?.hidden.map((f) => idOf(f.rule, f.scope)));
  const sitemapTop = topCounts(inSitemap.map((p) => p.path));
  const notes: string[] = [];

  // 끝 슬래시가 규칙에 걸리는지를 가르므로(Disallow: /api/) 비교 키가 아니라 요청한 경로로 본다.
  const allowed = allowedBy(crawl.robots);
  const requested = (p: HygienePage) => toPath(p.url, p.url, base) ?? p.path;
  /** 이번에 확인하지 못한 것. 규칙#경로 */
  const deferredIds = new Set<string>();

  // 내부 링크. 대상마다 링크를 건 다른 1차 페이지
  const inbound = new Map<string, Set<string>>();
  /** 링크에 적힌 대상 주소의 모양들 */
  const linkForms = new Map<string, Set<string>>();
  /** 링크는 있지만 robots.txt 가 막아 읽지 않은 대상 */
  const forbidden = new Set<string>();
  for (const p of inSitemap) {
    for (const link of p.facts?.links ?? []) {
      const to = keyOf(link);
      if (to === p.path) continue;
      // * 가 막아도 이 도구 몫 규칙이 허용해 사이트맵에서 읽은 페이지는 링크도 센다. 빼면 없는 고아가 생긴다.
      if (!allowed(link) && !byPath.has(to)) {
        forbidden.add(to);
        continue;
      }
      linkForms.set(to, (linkForms.get(to) ?? new Set()).add(link));
      const from = inbound.get(to);
      if (from) from.add(p.path);
      else inbound.set(to, new Set([p.path]));
    }
  }
  const uncrawled = new Set([...inbound.keys()].filter((to) => !byPath.has(to)));
  const recalled = baseline?.recalled ?? [];
  /** 아직 링크돼 있지만 따라가지 않은 대상. 요청하지 않았으니 여기 있던 문제가 풀렸는지 모른다 */
  const elsewhere = new Set<string>();
  for (const link of linksElsewhere(pages, recalled)) (allowed(link) ? elsewhere : forbidden).add(keyOf(link));

  // 건너뛰는 규칙: 판정하지 않고 지난 결과를 보류한다.
  const skipped = new Map<HygieneRule, string[]>();
  const skip = (rules: HygieneRule[], reason: string) => {
    for (const r of rules) skipped.set(r, [...(skipped.get(r) ?? []), reason]);
  };

  const readBefore = new Set(baseline?.read);
  const unreadBefore = new Set(baseline?.unread);
  const cutBefore = new Set(baseline?.uncrawled);
  /**
   * 이번에 못 읽은 페이지 가운데 지난 문제가 안 보이는 까닭이 될 수 있는 것. 전부터 못 읽던 페이지까지 세면 고친 문제가 영영 풀리지 않는다.
   * - shown: 지난 감사에서 눈으로 본 문제를 가릴 수 있는 것(그때 읽었거나, 이번에 처음 보는 페이지)
   * - all: 지난 감사도 보류한 문제를 가릴 수 있는 것. 한번 읽은 뒤로 지금까지 못 읽는 페이지(ever)를 더한다
   */
  const lostAmong = (paths: string[], before: ReadonlySet<string>, longLost: readonly string[] | undefined) => {
    const long = new Set(longLost);
    const seen = (p: string) => unreadBefore.has(p) || cutBefore.has(p);
    const fresh = (p: string) => !before.has(p) && !long.has(p) && !seen(p);
    const ever = paths.filter((p) => before.has(p) || long.has(p));
    return { ever, shown: paths.filter((p) => before.has(p) || fresh(p)), all: [...ever, ...paths.filter(fresh)] };
  };
  type Lost = ReturnType<typeof lostAmong>;
  const unreadSources = inSitemap.filter((p) => !linksRead(p));
  const lostSources = lostAmong(
    unreadSources.filter((p) => !p.skippedByRobots).map((p) => p.path),
    new Set([...readBefore, ...(baseline?.linksOnly ?? [])]),
    baseline?.lostSources,
  );
  const unreadPages = [...pages.filter(unread).map((p) => p.path), ...uncrawled].filter((p) => !isPaginated(p));
  const lostPages = lostAmong(unreadPages.filter((p) => !byPath.get(p)?.skippedByRobots), readBefore, baseline?.lostPages);

  const home = byPath.get(keyOf(input.homePath));
  const homeFacts = home && isContent(home) ? home.facts : null;
  if (!homeFacts) {
    skip(
      ["title_default_fallback", "desc_default_fallback", "og_fallback_on_content"],
      home ? "첫 페이지를 판정할 수 없음" : "첫 페이지가 읽은 페이지에 없음",
    );
  }
  const homeKey = keyOf(input.homePath);
  // noindex 만 모르는 첫 페이지는 설명을 읽었으니 규칙을 끄지 않는다. 그 설명과 같은 페이지만 아래에서 보류한다.
  if (home ? !linksRead(home) : uncrawled.has(homeKey) || elsewhere.has(homeKey) || forbidden.has(homeKey) || lostSources.all.length > 0) {
    skip(["desc_duplicate"], "첫 페이지를 못 읽어 첫 페이지 설명과 같은 것을 뺄 수 없음");
  }
  const count200 = pages.filter(is200).length;
  if (count200 < MIN_PAGES) {
    skip(
      ["title_duplicate", "desc_duplicate", "structured_data_missing", "orphan_no_inbound"],
      `열린 페이지가 ${count200}개(${MIN_PAGES}개 미만)`,
    );
  }
  if (lostSources.all.length > 0) skip(["orphan_no_inbound"], `사이트맵 페이지 ${lostSources.all.length}개를 못 읽음`);
  const unreceived = lostPages.all.filter((p) => (byPath.get(p)?.error ?? null) !== null).length;
  if (unreceived > 0) skip(["title_duplicate", "desc_duplicate"], `페이지 ${unreceived}개를 못 받음`);
  const robotsBody = crawl.robots.kind === "ok" ? crawl.robots.body : "";
  if (!robotsBody.trim()) skip(["robots_txt_no_sitemap", "sitemap_url_disallowed"], "robots.txt 가 없거나 비어 있음");
  if (!baseline || baseline.sitemap <= 0) skip(["sitemap_size_drop"], "비교할 지난 사이트맵 수가 없음");

  // 지난 감사가 보지 못한 곳에서 나온 문제는 새로 생겼다고 말할 수 없다.
  const formsUnreadBefore = new Set(baseline?.unreadForms);
  const skippedBefore = new Set(baseline?.skippedRules.filter((r) => !NEW_AFTER_SKIP.has(r)));
  const linksOnlyBefore = new Set(baseline?.linksOnly);
  const openedBefore = new Set(baseline?.opened);
  // 응답 규칙은 상태만 보면 되므로, 5xx·403 이나 noindex 를 몰라 내용을 못 읽었어도 상태를 받았으면 그때 없던 문제다.
  const answeredBefore = new Set(baseline?.answered);
  const unfollowedBefore = new Set(baseline?.unfollowed);
  const linksUnseenBefore = (path: string) =>
    !readBefore.has(path) && !linksOnlyBefore.has(path) && (unreadBefore.has(path) || unfollowedBefore.has(path));
  const unseenBefore = (path: string): boolean => {
    if (!baseline || readBefore.has(path)) return false;
    if (unreadBefore.has(path) || unfollowedBefore.has(path)) return true;
    const p = byPath.get(path);
    // 사이트맵은 늘 끝까지 읽으므로, 지난번에 없던 사이트맵 페이지는 새 페이지다.
    if (p?.pass !== 2) return false;
    // 상한에 걸린 감사라도 그때 링크되지 않았던 대상은 지난 감사가 놓친 것이 아니다.
    return (
      cutBefore.has(path) ||
      !isAllowed(baseline.crawl.robots, "*", requested(p).split("?")[0]!) ||
      [...(inbound.get(path) ?? [])].some(linksUnseenBefore)
    );
  };

  const found: { rule: HygieneRule; scope: string; detail: string; unsure: boolean }[] = [];
  /** unsure: 지난번에 이미 있던 문제인지 알 수 없다 */
  const unsureOf = (rule: HygieneRule, scope: string) =>
    SITEMAP_ONLY.has(rule)
      ? !FETCH_FREE.has(rule) && unreadBefore.has(scope) && !(RESPONSE_RULES.has(rule) && answeredBefore.has(scope))
      : unseenBefore(scope);
  const add = (rule: HygieneRule, scope: string, detail: string, unsure = unsureOf(rule, scope)) => {
    if (!skipped.has(rule)) found.push({ rule, scope, detail: clip(detail, 500), unsure: unsure || skippedBefore.has(rule) });
  };

  // 사이트 전체
  if (baseline && inSitemap.length / baseline.sitemap < 0.8) {
    const percent = ((inSitemap.length / baseline.sitemap - 1) * 100).toFixed(1);
    add(
      "sitemap_size_drop",
      SITE,
      `사이트맵 주소 ${baseline.sitemap} → ${inSitemap.length} (${percent}%) · ${topDelta(baseline.sitemapTop, sitemapTop)}`,
    );
  }
  const sitemapLines = parseRobots(robotsBody).sitemaps;
  if (!sitemapLines.some((s) => URL.canParse(s) && new URL(s).origin === base)) {
    add(
      "robots_txt_no_sitemap",
      SITE,
      `robots.txt 에 ${base} 의 Sitemap: 줄이 없다 (발견된 Sitemap 줄: ${sitemapLines.join(", ") || "없음"})`,
    );
  }

  // 사이트맵에 있는 페이지
  const blind = unreadSources.length ? ` (못 읽은 사이트맵 페이지 ${unreadSources.length}개의 링크는 모름)` : "";
  for (const p of inSitemap) {
    const lastmod = p.lastmod?.trim();
    const t = lastmod ? Date.parse(lastmod) : NaN;
    if (!lastmod) add("sitemap_lastmod_missing", p.path, "사이트맵에 lastmod 가 없다");
    else if (Number.isNaN(t)) add("sitemap_lastmod_missing", p.path, `lastmod 를 날짜로 못 읽었다: ${lastmod}`);
    else if (t - input.startedAt.getTime() > DAY_MS) {
      add("sitemap_lastmod_future", p.path, `lastmod 가 미래다: ${lastmod} (감사 시작 ${input.startedAt.toISOString()})`);
    }
    // 내용은 끝 슬래시만 다른 주소에서 보았어도, 사이트맵 주소의 문제는 사이트맵에 적힌 주소로 본다.
    const listed = p.facts?.listed;
    if (!allowed(listed?.path ?? requested(p))) add("sitemap_url_disallowed", p.path, "robots.txt 가 막는 경로가 사이트맵에 실려 있다");

    if (unjudged(p) && !listed) continue;
    const answer = listed ?? p;
    if (redirected(answer)) {
      add("sitemap_url_redirect", p.path, `사이트맵 주소가 ${answer.statusCode} 리다이렉트 → ${showPath(answer.redirectUrl ?? "(대상 모름)")}`);
    } else if (!opened(answer)) add("sitemap_url_not_200", p.path, `사이트맵 주소 응답이 ${answer.statusCode}`);
    if (!is200(p)) continue;
    if (p.facts?.noindex) add("noindex_in_sitemap", p.path, `사이트맵에 있는데 noindex (robots="${p.facts.robots}")`);
    else if (!inbound.has(p.path)) add("orphan_no_inbound", p.path, `사이트맵에 있으나 들어오는 내부 링크가 0${blind}`);
  }
  for (const p of content) {
    if (p.pass !== 1 && allowed(requested(p))) {
      add("sitemap_missing_for_linked", p.path, "색인할 수 있는 페이지인데 사이트맵에 없다");
    }
  }

  // 링크. 범위는 링크를 건 쪽이 아니라 대상이다.
  let formsUnread = 0;
  for (const [to, sources] of inbound) {
    const target = byPath.get(to);
    if (!target) continue;
    const alias = target.facts?.alias;
    // robots.txt 가 다른 모양의 주소만 막았으면 이 주소의 응답은 받은 것이다.
    if (!alias && (target.error !== null || (target.skippedByRobots && target.statusCode === null))) continue;
    const head = `${sources.size}개 페이지가 링크 (예: ${sample([...sources].sort())})`;
    const answer = alias ?? target;
    if (answer.statusCode === null) {
      formsUnread += 1;
      for (const r of ["link_target_broken", "link_target_redirect"] as const) deferredIds.add(idOf(r, to));
      continue;
    }
    const rule = linkRule(answer);
    if (!rule) continue;
    // 지난번에 열렸던 주소가 이제 안 열리면, 링크를 건 페이지를 다 못 읽었더라도 새로 생긴 문제다.
    const worked = [...linkForms.get(to)!].map((form) => base + form).filter((url) => !alias || url !== target.url);
    const unsure = !worked.some((url) => openedBefore.has(url)) &&
      (formsUnreadBefore.has(to) || unfollowedBefore.has(to) || (!answeredBefore.has(to) && unseenBefore(to)) || [...sources].some(linksUnseenBefore));
    const where = rule === "link_target_redirect" ? ` ${showPath(answer.redirectUrl ?? "")}` : "";
    add(rule, to, `${head} → ${answer.statusCode}${where}`.trim(), unsure);
  }

  // 페이지 내용
  const pathsBy = (field: "title" | "description" | "ogImage") => {
    const groups = Map.groupBy(content, (p) => p.facts![field]);
    groups.delete("");
    return new Map([...groups].map(([v, ps]) => [v, { paths: ps.map((p) => p.path), unsure: ps.some((p) => unseenBefore(p.path)) }]));
  };
  /** noindex 를 몰라 첫 페이지 설명을 뺄지 알 수 없을 때, 그 설명 */
  const unclearHomeDesc = home && !homeFacts && home.facts?.noindexUnclear && maybeContent(home) ? home.facts.description : null;
  const titles = pathsBy("title");
  const descriptions = pathsBy("description");

  // 같은 틀의 80% 이상이 가진 구조화 데이터 유형을 그 틀의 기대값으로 본다.
  // 이번에 놓친 페이지는 그 유형이 없는 것으로 친다. 빼면 그대로인 페이지의 비율이 올라 새 문제로 걸린다.
  const lostIn = Map.groupBy(lostPages.all, templateOf);
  const unreadIn = new Set(unreadPages.map(templateOf));
  const expectedTypes = new Map<string, { types: string[]; hidden: string[]; unsure: boolean }>();
  // 요청하지 못한 페이지는 마지막으로 본 그대로라고 친다.
  const unasked = Map.groupBy(recalled.filter((p) => !byPath.has(p.path) && maybeContent(p)), (p) => templateOf(p.path));
  for (const [template, members] of Map.groupBy(content, (p) => templateOf(p.path))) {
    const seenBefore = unasked.get(template) ?? [];
    const peers = [...members, ...seenBefore];
    const lost = lostIn.get(template)?.filter((path) => !seenBefore.some((p) => p.path === path)).length ?? 0;
    if (peers.length + lost < MIN_MEMBERS) continue;
    const freq = new Map<string, number>();
    for (const p of peers) for (const t of new Set(p.facts!.ldTypes)) freq.set(t, (freq.get(t) ?? 0) + 1);
    const size = peers.length + lost;
    const over = (extra: number) => [...freq].filter(([, n]) => (n + extra) / size >= 0.8).map(([t]) => t).sort();
    // hidden: 놓친 페이지가 그 유형을 가졌으면 기대값이 된다. 지난 문제가 안 보이는 까닭일 수 있다.
    expectedTypes.set(template, { types: peers.length < MIN_MEMBERS ? [] : over(0), hidden: over(lost), unsure: unreadIn.has(template) || members.some((p) => unseenBefore(p.path)) });
  }

  let canonicalUnjudged = 0;
  let canonicalUncrawled = 0;
  const judgeCanonical = (p: HygienePage, f: HygieneFacts) => {
    if (!f.canonical) return add("canonical_missing", p.path, "canonical 링크가 없다");
    const to = toPath(f.canonical, p.url, base);
    if (to === null) return add("canonical_bad_host", p.path, `canonical 이 다른 사이트를 가리킨다: ${f.canonical}`);
    const key = keyOf(to);
    if (key !== p.path) add("canonical_not_self", p.path, `canonical 이 자기 자신이 아니다 → ${showPath(key)}`);
    const target = byPath.get(key);
    if (!target || unjudged(target)) {
      if (target) canonicalUnjudged += 1;
      else canonicalUncrawled += 1;
      deferredIds.add(idOf("canonical_to_non200", p.path));
    } else if (target.statusCode !== 200) {
      const unsure = unseenBefore(p.path) || (readBefore.has(p.path) && !readBefore.has(key));
      add("canonical_to_non200", p.path, `canonical 대상 ${showPath(key)} 응답이 ${target.statusCode}`, unsure);
    }
  };

  for (const p of content) {
    const f = p.facts!;
    const inner = homeFacts && p !== home ? homeFacts : null;

    if (!f.title) add("title_missing", p.path, "<title> 이 비었다");
    else {
      if (f.title === inner?.title) add("title_default_fallback", p.path, `첫 페이지 제목이 그대로 나온다: "${f.title}"`);
      const { paths: same, unsure } = titles.get(f.title)!;
      if (same.length >= 2) add("title_duplicate", p.path, `같은 제목을 쓰는 페이지 ${same.length}개 (예: ${sample(same)})`, unsure);
    }

    if (!f.description) add("desc_missing", p.path, "meta description 이 비었다");
    else {
      if (f.description === inner?.description) add("desc_default_fallback", p.path, "첫 페이지 설명이 그대로 나온다");
      const { paths: same, unsure } = descriptions.get(f.description)!;
      if (same.length >= 2 && f.description === unclearHomeDesc) deferredIds.add(idOf("desc_duplicate", p.path));
      else if (same.length >= 2 && f.description !== homeFacts?.description) {
        add("desc_duplicate", p.path, `같은 설명을 쓰는 페이지 ${same.length}개 (예: ${sample(same)})`, unsure);
      }
    }

    for (const { rule, field, long, fire, clear } of WIDTHS) {
      const text = f[field];
      if (!text) continue;
      const w = width(text);
      const over = (limit: number) => (long ? w > limit : w < limit);
      const fires = over(fire);
      const id = idOf(rule, p.path);
      if (!fires && !((previous.has(id) || hiddenBefore.has(id)) && over(clear))) continue;
      const limit = `${fire} ${long ? "초과" : "미만"}${fires ? "" : `, ${clear} ${long ? "이하" : "이상"}여야 풀림`}`;
      add(rule, p.path, `표시폭 ${w} (기준 ${limit}): "${clip(text, 80)}"`);
    }

    judgeCanonical(p, f);

    if (f.h1Count === 0) add("h1_missing", p.path, "<h1> 이 없다");
    else if (f.h1Count >= 2) add("h1_multiple", p.path, `<h1> 이 ${f.h1Count}개`);

    if (!f.lang || !f.lang.toLowerCase().startsWith(crawl.lang?.toLowerCase() ?? "")) {
      add("html_lang_missing", p.path, `<html lang> 이 ${f.lang ? `"${f.lang}" (기대: ${crawl.lang})` : "비었다"}`);
    }

    const emptyOg = [!f.ogTitle && "og:title", !f.ogImage && "og:image"].filter(Boolean);
    if (emptyOg.length) add("og_title_missing", p.path, `비어 있음: ${emptyOg.join(", ")}`);
    if (f.ogTitle && f.ogTitle === inner?.ogTitle) {
      add("og_fallback_on_content", p.path, `첫 페이지 og:title 이 그대로 나온다: "${f.ogTitle}"`);
    }

    const expected = expectedTypes.get(templateOf(p.path));
    const missing = (types: readonly string[] = []) => types.filter((t) => !f.ldTypes.includes(t));
    const absent = missing(expected?.types);
    if (missing(expected?.hidden).length) deferredIds.add(idOf("structured_data_missing", p.path));
    if (absent.length) {
      add("structured_data_missing", p.path, `같은 틀 대부분에 있는 JSON-LD @type 이 없다: ${absent.join(", ")}`, expected?.unsure);
    }
  }

  // 공유 이미지. 이미지마다 한 건, 범위는 그 이미지를 쓰는 첫 경로. 이미 걸려 있던 이미지면 지난 범위를 지킨다.
  // shortcut: 지난 범위는 내용 끝의 주소로 찾는다. 내용이 500자에서 잘린 긴 주소는 못 찾아 첫 경로로 간다.
  const imageScope = (url: string, paths: readonly string[]) => {
    // 예외로 숨긴 것도 본다. 잊으면 한 번 못 읽은 뒤 위치가 옮겨 가 예외가 풀린다.
    const old = [...(baseline?.findings ?? []), ...(baseline?.hidden ?? [])].find((f) => f.rule === "og_image_broken" && f.detail?.endsWith(`개 페이지가 사용): ${url}`));
    const page = old && byPath.get(old.scope);
    // 이번에 못 읽은 페이지라도 이미지가 여전히 깨져 있으면 그 문제가 이어지는 것이다.
    return old && (paths.includes(old.scope) || (page ? unread(page) : uncrawled.has(old.scope) || elsewhere.has(old.scope))) ? old.scope : paths[0]!;
  };
  const probes = new Map(Object.entries(crawl.images));
  let imagesUnjudged = 0;
  const probedBefore = new Map(Object.entries(baseline?.crawl.images ?? {}));
  for (const [url, { paths, unsure }] of pathsBy("ogImage")) {
    const probe = probes.get(url);
    const state = imageState(probe);
    if (state === "unknown") {
      imagesUnjudged += 1;
      // 지난번 범위가 지금의 첫 경로와 다를 수 있어, 이 이미지를 쓰는 모든 페이지를 보류한다.
      for (const p of paths) deferredIds.add(idOf("og_image_broken", p));
    } else if (state === "broken") {
      add(
        "og_image_broken",
        imageScope(url, paths),
        `og:image 응답 ${probe?.status ?? "없음"}, 형식 ${probe?.contentType || "없음"} (${paths.length}개 페이지가 사용): ${url}`,
        probedBefore.has(url) ? imageState(probedBefore.get(url)) !== "ok" : unsure,
      );
    }
  }

  const note = (n: number, text: string) => {
    if (n > 0) notes.push(text);
  };
  note(crawl.offHost, `다른 호스트라 뺀 사이트맵 주소 ${crawl.offHost}개`);
  note(crawl.merged, `쿼리만 달라 한 경로로 합친 사이트맵 주소 ${crawl.merged}개`);
  note(crawl.tooLong, `너무 길어 읽지 않은 주소 ${crawl.tooLong}개`);
  note(uncrawled.size, `읽지 않은 내부 링크 대상 ${uncrawled.size}개`);
  note(formsUnread, `끝 슬래시만 다른 주소를 못 읽어 링크 판정을 보류한 대상 ${formsUnread}개`);
  note(canonicalUncrawled, `canonical 대상을 읽지 않아 판정 못 한 페이지 ${canonicalUncrawled}개`);
  note(canonicalUnjudged, `canonical 대상을 못 받아 판정 못 한 페이지 ${canonicalUnjudged}개`);
  note(imagesUnjudged, `확인하지 못한 공유 이미지 ${imagesUnjudged}개`);

  // 예외와 지난 감사 비교
  const exceptions = input.exceptions
    .filter((e) => e.until === null || e.until >= input.runDate)
    .map((e) => ({ id: e.id, rule: e.rule, matches: matcher(e.path), hits: 0 }));
  /** 먼저 맞은 예외 하나가 가져간다 */
  const except = (rule: HygieneRule, scope: string): boolean => {
    const hit = exceptions.find((e) => (e.rule === "*" || e.rule === rule) && e.matches(scope));
    if (hit) hit.hits += 1;
    return hit !== undefined;
  };
  // 못 본 페이지가 마지막으로 읽혔을 때 쓰던 값. 그대로라면 아직 중복이다.
  const unseen = recalled.filter((p) => maybeContent(p) && (!byPath.has(p.path) || unread(byPath.get(p.path)!)));
  const unseenValues = {
    title_duplicate: new Set(unseen.map((p) => p.facts!.title).filter(Boolean)),
    desc_duplicate: new Set(unseen.map((p) => p.facts!.description).filter((d) => d && d !== homeFacts?.description)),
  };
  const deferred = ({ rule, scope, state }: Baseline["findings"][number]): boolean => {
    const row = byPath.get(scope);
    if (SITEMAP_ONLY.has(rule) && row?.pass !== 1) return false;
    if (rule === "sitemap_missing_for_linked" && row?.pass === 1) return false;
    if (skipped.has(rule) || deferredIds.has(idOf(rule, scope))) return true;
    if (scope === SITE || FETCH_FREE.has(rule)) return false;
    const hidden = (lost: Lost) => (state === "carried" ? lost.all : lost.shown).length > 0;
    const sourceLost = hidden(lostSources);
    if (sourceLost && GROUP_RULES.has(rule)) return true;
    // 자기 자신으로 가는 링크는 세지 않으므로, 대상 자신을 못 읽은 것은 그 대상의 링크 문제를 가리지 않는다.
    if (LINK_RULES.has(rule) && (state === "carried" ? lostSources.all : lostSources.shown).some((p) => p !== scope)) return true;
    // 5xx·403 이나 noindex 를 모르는 페이지라도 받은 응답이 더는 그 규칙에 맞지 않으면 풀린 것이다.
    if (row && RESPONSE_RULES.has(rule)) {
      const answer = LINK_RULES.has(rule) ? row.facts?.alias ?? (row.error === null ? row : null) : row.facts?.listed ?? (unjudged(row) ? null : row);
      if (answer && answer.statusCode !== null && (!LINK_RULES.has(rule) || linkRule(answer) !== rule)) return false;
    }
    if (GROUP_RULES.has(rule) && hidden(lostPages)) return true;
    if (row && isContent(row)) {
      if (rule === "title_duplicate" && unseenValues[rule].has(row.facts!.title)) return true;
      if (rule === "desc_duplicate" && unseenValues[rule].has(row.facts!.description)) return true;
    }
    // 이번에는 따라가지 않은 링크만 남아 있어도, 대상이 여전히 그 상태면 풀린 것이 아니다.
    if (row && LINK_RULES.has(rule) && elsewhere.has(scope) && !inbound.has(scope) && linkRule(row.facts?.alias ?? row) === rule) return true;
    if (row) return unread(row);
    // 막힌 페이지는 사이트맵에 없어도 되므로 sitemap_missing_for_linked 는 풀린 것이 맞다.
    return sourceLost || uncrawled.has(scope) || elsewhere.has(scope) || (forbidden.has(scope) && rule !== "sitemap_missing_for_linked");
  };

  const findings: JudgedFinding[] = [];
  const now = new Set<string>();
  let suppressed = 0;
  let unsureCount = 0;
  for (const { unsure, ...f } of found) {
    const id = idOf(f.rule, f.scope);
    now.add(id);
    // 사이트맵 축소는 견줄 때마다 따로 일어난 일이라 지난번에 걸렸어도 새 문제다.
    const known = previous.has(id) && f.rule !== "sitemap_size_drop";
    const hidden = except(f.rule, f.scope);
    if (hidden) suppressed += 1;
    else if (baseline && !known && unsure) unsureCount += 1;
    findings.push({
      ...f,
      template: f.scope === SITE ? SITE : templateOf(f.scope),
      state: hidden ? (known ? "newly_suppressed" : "suppressed") : known || unsure || !baseline ? "open" : "new",
    });
  }
  // 예외로 숨긴 것도 확인하지 못했으면 넘긴다. 버리면 예외를 끈 뒤 그 문제가 빠지고, 폭과 이미지 위치의 기억도 끊긴다.
  for (const f of [...previous.values(), ...(baseline?.hidden ?? [])]) {
    // 줄어든 사실은 한 번 일어난 일이라, 다음 감사에서 안 보여도 고쳐진 것이 아니다.
    if (now.has(idOf(f.rule, f.scope)) || f.rule === "sitemap_size_drop") continue;
    const wasHidden = f.state.endsWith("suppressed");
    if (!deferred(f)) {
      if (!wasHidden) findings.push({ rule: f.rule, scope: f.scope, template: f.template, detail: f.detail, state: "resolved" });
      continue;
    }
    const hidden = except(f.rule, f.scope);
    if (hidden && wasHidden) suppressed += 1;
    const state = !hidden ? "carried" : wasHidden ? "suppressed" : "newly_suppressed";
    findings.push({ rule: f.rule, scope: f.scope, template: f.template, detail: f.detail, state });
  }
  note(unsureCount, `지난 감사 때 이미 있었을 수 있어 새로 생김으로 세지 않은 문제 ${unsureCount}개`);
  findings.sort((a, b) => cmp(a.rule, b.rule) || cmp(a.scope, b.scope));

  const count = (state: JudgedFinding["state"]) => findings.filter((f) => f.state === state).length;
  const severity = (s: HygieneSeverity) =>
    findings.filter((f) => (f.state === "new" || f.state === "open") && HYGIENE_SEVERITY[f.rule] === s).length;
  const missed = pages.filter(unread);

  return {
    findings,
    summary: {
      sitemap: inSitemap.length,
      sitemapTop,
      crawled: pages.length - missed.length,
      error: severity("error"), warn: severity("warn"), info: severity("info"),
      new: count("new"), open: count("open"), resolved: count("resolved"), carried: count("carried"),
      suppressed, newlySuppressed: count("newly_suppressed"),
      unjudged: missed.length,
      unjudgedPages: missed
        .slice(0, MAX_UNJUDGED)
        .map((p) => ({ path: p.path, reason: unreadReason(p)! })),
      lostPages: lostPages.ever,
      lostSources: lostSources.ever,
      uncrawledLinks: uncrawled.size,
      skippedRules: HYGIENE_RULES.flatMap((rule) => {
        const reasons = skipped.get(rule);
        return reasons ? [{ rule, reason: reasons.join(", ") }] : [];
      }),
      notes,
      exceptionHits: exceptions.map(({ id, hits }) => ({ id, hits })),
    },
  };
}
