// 위생 감사의 수집: 사이트맵 전체(1차)와 거기서 링크한 사이트맵 밖 페이지(2차)를 읽는다. DESIGN.md 4-4절.
// - 한 번에 하나씩, delayMs 간격으로 읽는다. robots.txt 가 이 도구를 막은 페이지는 읽지 않는다.
// - 반쪽 크롤이 문제를 "해소"로 만들지 않게, 사이트맵을 다 못 읽었거나 실패가 많으면 멈춘다.
import { fetchRobots, isOwn } from "../audit";
import { fetchText, TIMED_OUT, type Fetched } from "../fetch";
import { isAllowed, parseRobots, SELF_AGENT, type RobotsFetch } from "../robots";
import { extractHygieneFacts, isHtml } from "./extract";
import { probeImage } from "./images";
import { hidesContent, isContent, unread } from "./rules";
import { parseEntries } from "./sitemap";
import type { HygieneCrawl, HygieneFacts, HygienePage } from "./types";
import { keyOf, showPath, toPath } from "./url";

const TIMEOUT_MS = 45_000;
/** 페이지가 많은 사이트는 사이트맵을 그때그때 만드느라 늦게 답한다 */
const SITEMAP_TIMEOUT_MS = 90_000;
const PAGE_MAX_BYTES = 10_000_000;
const SITEMAP_MAX_BYTES = 50_000_000;
const MAX_SITEMAPS = 500;
/** 경로가 표의 키라 btree 한계를 넘으면 저장할 수 없다 */
const MAX_PATH = 2000;
/** 응답 없는 이미지 한 장에 HEAD·GET 90초가 든다. 한 호스트에서 이만큼 실패하면 나머지는 묻지 않는다 */
const MAX_IMAGE_FAILURES = 4;

/** 감사를 멈춘 이유. 화면과 알림에 그대로 나가므로 주소의 쿼리나 내부 오류를 넣지 않는다 */
export class HygieneAbort extends Error {}

type Wait = (ms: number) => Promise<void>;
const sleep: Wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** 재시도까지 포함해 요청 사이를 늘 delayMs 이상 띄운다 */
export const spaced = (delayMs: number, wait: Wait = sleep): Wait => (ms) => wait(Math.max(ms, delayMs));

/** 200 이 아닌 까닭 */
const failure = (r: Fetched) => (r.status ? `HTTP ${r.status}` : r.error === TIMED_OUT ? TIMED_OUT : "연결 실패");

const withoutQuery = (path: string) => path.split("?")[0]!;
const byKey = (a: [string, unknown], b: [string, unknown]) => (a[0] < b[0] ? -1 : 1);

async function loadRobots(origin: string, wait: Wait): Promise<RobotsFetch> {
  let robots = await fetchRobots(origin);
  if (robots.kind === "unreachable") {
    await wait(3000);
    robots = await fetchRobots(origin);
  }
  for (const seconds of [30, 60]) {
    if (robots.kind !== "missing" || robots.status !== 429) break;
    await wait(seconds * 1000);
    robots = await fetchRobots(origin);
  }
  // 429 는 robots.txt 가 없다는 답이 아니다. 없는 것으로 치면 막아 둔 페이지를 읽게 된다.
  if (robots.kind === "unreachable" || (robots.kind === "missing" && robots.status === 429)) throw new HygieneAbort(`robots.txt 를 읽지 못했습니다(${robots.status ? `HTTP ${robots.status}` : "응답 없음"}).`);
  if (robots.kind !== "ok") return robots;
  // 우리 경로는 퍼센트 인코딩돼 있어, 한글 그대로 적은 규칙도 같은 모양으로 맞춰야 걸린다(RFC 9309).
  const body = robots.body.replace(/[^\x00-\x7f]+/g, encodeURIComponent).replace(/%[0-9a-f]{2}/gi, (m) => m.toUpperCase());
  return { kind: "ok", body };
}

/** 5xx·무응답은 한 번, 429 는 두 번까지 기다렸다 다시 요청한다 */
async function get(url: string, wait: Wait, redirect: "follow" | "manual", accept = "text/html,application/xhtml+xml", maxBytes = PAGE_MAX_BYTES, timeoutMs = TIMEOUT_MS): Promise<Fetched> {
  // */* 가 없으면 피드나 JSON 주소가 406 을 돌려주는 서버가 있다. 브라우저도 붙여 보낸다.
  const request = () => fetchText(url, `${accept},*/*;q=0.8`, maxBytes, { redirect, timeoutMs, declaredCharset: true });
  let r = await request();
  if (r.status === null || r.status >= 500) {
    await wait(3000);
    r = await request();
  }
  for (const floor of [30, 60]) {
    if (r.status !== 429) break;
    const asked = /^\d+$/.test(r.retryAfter ?? "") ? Number(r.retryAfter) : 0;
    await wait((asked > floor && asked <= 120 ? asked : floor) * 1000);
    r = await request();
  }
  return r;
}

/** 시작 주소를 따라가 실제 사이트 주소(origin)와 첫 페이지의 비교 키를 정한다 */
export async function resolveBase(start: string, own: readonly string[], wait: Wait): Promise<{ base: string; homePath: string }> {
  let url = URL.parse(start);
  if (!url || !/^https?:$/.test(url.protocol) || !isOwn(own, start)) throw new HygieneAbort("대표 주소가 자사 도메인의 http(s) 주소가 아닙니다.");
  // 막힌 첫 페이지는 읽지 않는다. 리다이렉트를 알 수 없으니 적힌 주소를 그대로 쓴다.
  const robots = await loadRobots(url.origin, wait);
  await wait(0);
  if (isAllowed(robots, SELF_AGENT, url.pathname + url.search)) {
    const r = await get(url.href, wait, "follow");
    await wait(0);
    if (r.status === null || r.status === 429 || r.status >= 500) {
      throw new HygieneAbort(`첫 페이지를 읽지 못했습니다(${failure(r)}).`);
    }
    url = new URL(r.finalUrl ?? url.href);
    if (!isOwn(own, url.href)) throw new HygieneAbort("대표 주소가 자사 도메인 밖으로 넘어갑니다.");
  }
  return { base: url.origin, homePath: keyOf(toPath(url.href, url.href, url.origin)!) };
}

type Entry = { path: string; lastmod: string | null; search: string };

async function loadSitemap(base: string, robots: RobotsFetch, maxPages: number, wait: Wait) {
  const declared = robots.kind === "ok" ? parseRobots(robots.body).sitemaps : [];
  const own = declared.map((s) => URL.parse(s, base)).filter((u): u is URL => u?.origin === base);
  const queue = own.length ? own.map((u) => u.href) : [`${base}/sitemap.xml`];
  const visited = new Set<string>();
  const entries = new Map<string, Entry>();
  const tooLong = new Set<string>();
  let offHost = 0;
  let merged = 0;

  for (let url = queue.shift(); url; url = queue.shift()) {
    if (visited.has(url)) continue;
    if (visited.size >= MAX_SITEMAPS) throw new HygieneAbort(`사이트맵 파일이 ${MAX_SITEMAPS}개를 넘습니다.`);
    visited.add(url);
    const name = showPath(new URL(url).pathname);
    const r = await get(url, wait, "follow", "application/xml,text/xml", SITEMAP_MAX_BYTES, SITEMAP_TIMEOUT_MS);
    await wait(0);
    if (r.status !== 200) throw new HygieneAbort(`사이트맵을 읽지 못했습니다: ${name} (${failure(r)})`);
    if (r.truncated) throw new HygieneAbort(`사이트맵이 50MB 를 넘습니다: ${name}`);
    const parsed = parseEntries(r.body ?? "");
    if (parsed.kind === "cut") throw new HygieneAbort(`사이트맵이 중간에 끊겨 있습니다: ${name}`);
    if (!parsed.kind) throw new HygieneAbort(`사이트맵 형식이 아닙니다: ${name}`);
    for (const { loc, lastmod } of parsed.entries) {
      const u = URL.parse(loc, url);
      if (u?.origin !== base) {
        offHost++;
        continue;
      }
      u.hash = "";
      if (parsed.kind === "index") {
        queue.push(u.href);
        continue;
      }
      const path = toPath(u.href, url, base)!;
      const key = keyOf(path);
      const first = entries.get(key);
      if (path.length > MAX_PATH) tooLong.add(path);
      else if (!first) entries.set(key, { path, lastmod, search: u.search });
      else if (first.search !== u.search) merged++;
    }
    // 어차피 멈출 감사라 남은 파일은 받지 않는다. 다 담으면 아주 큰 사이트에서 메모리가 모자란다.
    if (entries.size > maxPages) {
      throw new HygieneAbort(`사이트맵 페이지 ${entries.size}개${queue.length ? " 이상이" : "가"} 상한 ${maxPages}개를 넘습니다(AUDIT_HYGIENE_MAX_PAGES).`);
    }
  }
  return { entries, offHost, merged, tooLong };
}

export async function crawlSite(o: {
  base: string;
  lang: string | null;
  maxPages: number;
  delayMs: number;
  save: (page: HygienePage) => Promise<void>;
  /** 테스트용 */
  wait?: Wait;
}): Promise<HygieneCrawl> {
  const { base, maxPages, save } = o;
  const wait = spaced(o.delayMs, o.wait);

  const robots = await loadRobots(base, wait);
  await wait(0);
  const { entries, offHost, merged, tooLong } = await loadSitemap(base, robots, maxPages, wait);
  if (entries.size === 0) throw new HygieneAbort("사이트맵에 이 사이트의 페이지가 없습니다.");

  /** 비교 키 → 링크에 적힌 경로들(끝 슬래시만 다르다) */
  const linked = new Map<string, Set<string>>();
  const images = new Set<string>();
  /** 링크에 적힌 경로 → 요청할 때 붙일 쿼리. 쿼리 없는 링크가 있으면 빈 문자열이고, 여럿이면 글자 순서로 앞선 것. robots.txt 가 막은 것은 다른 것이 없을 때만 */
  const queries = new Map<string, string>();
  const noteQuery = (path: string, search: string) => {
    const known = queries.get(path);
    const open = (q: string) => isAllowed(robots, SELF_AGENT, path + q);
    if (known === undefined || (open(search) === open(known) ? search < known : open(search))) queries.set(path, search);
  };
  /** 비교는 쿼리를 뗀 경로로 하지만 요청은 적힌 주소 그대로 한다. 쿼리가 있어야만 열리는 페이지가 있다 */
  const asWritten = (path: string) => {
    if (path.includes("?")) return path;
    const entry = entries.get(keyOf(path));
    return path + (entry?.path === path ? entry.search : (queries.get(path) ?? ""));
  };

  async function read(path: string, pass: 1 | 2, lastmod: string | null): Promise<HygienePage> {
    const url = base + path;
    const page: HygienePage = {
      path: keyOf(path), url, pass, lastmod, statusCode: null, redirectUrl: null, error: null, skippedByRobots: false, facts: null,
    };
    const written = asWritten(path);
    if (!isAllowed(robots, SELF_AGENT, written)) return { ...page, skippedByRobots: true };
    const r = await get(base + written, wait, "manual");
    await wait(0);
    page.statusCode = r.status;
    if (r.status !== null && r.status >= 300 && r.status < 400 && r.location) page.redirectUrl = URL.parse(r.location, url)?.href ?? null;
    if (r.status === null) page.error = r.error ?? "연결 실패";
    else if (r.status === 429) page.error = "HTTP 429";
    else if (r.truncated && isHtml(r.contentType)) page.error = "본문이 10MB 를 넘어 잘림";
    else {
      try {
        page.facts = extractHygieneFacts(url, r.body ?? "", { contentType: r.contentType, xRobotsTag: r.xRobotsTag }, base, !hidesContent(r.status), (to) => entries.has(keyOf(to)), pass === 1 ? noteQuery : undefined);
        // 2차 페이지의 링크는 따라가지 않는다. 그 대상을 이번에 못 봤다는 것만 판정이 알 수 있게 적어 둔다.
        if (pass === 2) page.facts = { ...page.facts, links: [], unfollowed: page.facts.links };
      } catch {
        page.error = "본문 해석 실패";
      }
    }
    return page;
  }

  function collect(page: HygienePage, facts: HygieneFacts) {
    facts.links = facts.links.filter((path) => {
      if (path.length <= MAX_PATH) return true;
      tooLong.add(path);
      return false;
    });
    for (const path of facts.links) {
      const key = keyOf(path);
      if (key !== page.path) linked.set(key, (linked.get(key) ?? new Set()).add(path));
    }
    if (facts.ogImage && isContent(page)) images.add(facts.ogImage);
  }

  /** 끝 슬래시만 다른 주소들은 한 페이지다. blocked: robots.txt 가 * 에게 막아 읽지 않은 모양이 있다 */
  type Forms = { read: HygienePage[]; blocked: boolean };
  const pathOf = (p: HygienePage) => p.url.slice(base.length);
  const openOf = (f: Forms) => f.read.find((p) => p.statusCode === 200 && p.facts);
  const allowed = (path: string) => isAllowed(robots, "*", withoutQuery(path));

  /** 아직 안 읽은 모양을 읽는다. 다른 모양으로 넘기면 페이지가 옮긴 것이 아니므로 그쪽도 읽는다 */
  async function readForms(f: Forms, paths: string[], pass: 1 | 2, lastmod: string | null) {
    const queue = [...paths];
    for (const path of queue) {
      if (f.read.some((p) => pathOf(p) === path)) continue;
      const page = await read(path, pass, lastmod);
      f.read.push(page);
      const next = page.redirectUrl && toPath(page.redirectUrl, page.redirectUrl, base);
      // 끝 슬래시만 다른 모양은 없는 것과 하나 붙은 것뿐이다. 슬래시를 계속 붙이는 리다이렉트를 끝없이 따라가지 않는다.
      if (!next || keyOf(next) !== page.path || next.split("?")[0]!.endsWith("//")) continue;
      if (allowed(next)) {
        noteQuery(next, new URL(page.redirectUrl!).search);
        queue.push(next);
      } else f.blocked = true;
    }
  }

  /**
   * 여러 모양 가운데 열리는 쪽의 내용을 본다. 열리는 쪽이 없는데 못 읽은 모양이 있으면 페이지를 못 읽은 것이다.
   * 넘기거나 없는 쪽만 보면 멀쩡한 페이지의 지난 문제가 풀린 것처럼 보인다.
   */
  function settle(f: Forms, pass: 1 | 2): HygienePage {
    const first = f.read[0]!;
    const open = openOf(f);
    const page = open ?? f.read.find(unread) ?? { ...first, skippedByRobots: f.blocked };
    const links = linked.get(page.path);
    const isLinked = (p: HygienePage) => links?.has(pathOf(p)) ?? false;
    const others = f.read.filter((p) => pathOf(p) !== pathOf(page));
    // 링크에 적힌 모양 가운데 열리지 않는 것. 고른 모양 자신이 그것이면 따로 적지 않는다.
    const bad = open || !isLinked(page) ? others.find((p) => isLinked(p) && (p.statusCode !== 200 || p.error !== null)) : undefined;
    const alias = bad && { statusCode: bad.error === null ? bad.statusCode : null, redirectUrl: bad.redirectUrl };
    const listed = pass === 1 && (others.includes(first) || f.blocked) && { path: pathOf(first), statusCode: first.statusCode, redirectUrl: first.redirectUrl };
    if (!alias && !listed) return page;
    // 고른 모양을 못 읽었으면 사실이 없다. 받은 답을 적을 자리만 빌린다.
    return { ...page, facts: { ...(page.facts ?? { ...first.facts!, links: [], unfollowed: [] }), ...(alias && { alias }), ...(listed && { listed }) } };
  }

  /** 페이지 하나를 다 읽을 때마다 부른다. 실패가 많으면 감사를 멈춘다 */
  const failureLimit = (pass: 1 | 2, total: number) => {
    const limit = Math.max(3, Math.floor(total * 0.02));
    const failed = new Set<Forms>();
    return (f: Forms) => {
      if (f.read.some((p) => p.error !== null)) failed.add(f);
      if (failed.size > limit) throw new HygieneAbort(`${pass}차 페이지 ${total}개 중 ${failed.size}개가 응답하지 않아 멈췄습니다.`);
    };
  };

  /** 사이트맵에 적힌 모양이 열리지 않은 페이지. 링크에 적힌 다른 모양은 1차를 다 읽어야 안다 */
  const pending: Forms[] = [];
  const check1 = failureLimit(1, entries.size);
  for (const [, e] of [...entries].sort(byKey)) {
    const f: Forms = { read: [], blocked: false };
    await readForms(f, [e.path], 1, e.lastmod);
    const first = f.read[0]!;
    const page = openOf(f) ?? first;
    if (page.facts) collect(page, page.facts);
    if (first.statusCode === 200 || first.error !== null || first.skippedByRobots) await save(first);
    else pending.push(f);
    check1(f);
  }
  // 새로 읽은 페이지의 링크가 앞서 지나간 페이지의 다른 모양을 알려 줄 수 있어, 더 읽을 것이 없을 때까지 돈다.
  for (let more = true; more; ) {
    more = false;
    for (const f of pending) {
      const { path, lastmod } = f.read[0]!;
      const tried = new Set(f.read.map(pathOf));
      const rest = openOf(f) ? [] : [...(linked.get(path) ?? [])].filter((p) => !tried.has(p) && allowed(p)).sort();
      if (rest.length === 0) continue;
      more = true;
      await readForms(f, rest, 1, lastmod);
      const open = openOf(f);
      if (open) collect(open, open.facts!);
      check1(f);
    }
  }
  for (const f of pending) await save(settle(f, 1));

  const targets = [...linked]
    .filter(([key]) => !entries.has(key))
    .sort(byKey)
    .map(([, all]) => ({ all, paths: [...all].filter(allowed).sort() }))
    .filter((t) => t.paths.length > 0)
    .slice(0, maxPages - entries.size);
  const check2 = failureLimit(2, targets.length);
  for (const { all, paths } of targets) {
    const f: Forms = { read: [], blocked: paths.length < all.size };
    await readForms(f, paths, 2, null);
    const page = settle(f, 2);
    if (page.facts?.ogImage && isContent(page)) images.add(page.facts.ogImage);
    await save(page);
    check2(f);
  }

  const probes: HygieneCrawl["images"] = {};
  const failures = new Map<string, number>();
  for (const url of [...images].sort()) {
    // 호스트가 없는 주소는 요청 없이 끝나므로 세지 않는다.
    const host = URL.parse(url)?.host;
    const failed = (host && failures.get(host)) || 0;
    if (failed >= MAX_IMAGE_FAILURES) {
      probes[url] = { status: null, contentType: null, judged: false };
      continue;
    }
    const probe = await probeImage(url, base, () => wait(0));
    probes[url] = probe;
    if (host && probe.judged && probe.status === null) failures.set(host, failed + 1);
    await wait(0);
  }
  return { robots, lang: o.lang, images: probes, offHost, merged, tooLong: tooLong.size };
}
