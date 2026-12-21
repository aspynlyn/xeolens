// 사이트 진단 판정(GEO, SEO). 읽어 둔 사실(facts)만으로 계산한다. 같은 사실이면 언제 다시 계산해도 같은 결과가 나온다.
// 기준은 DESIGN.md 4-2절. 기준을 바꾸면 RULES_VERSION 을 올린다.
import type { FindingResult } from "../db/schema";
import type { PageFacts } from "./extract";
import { AI_CRAWLERS, isAllowed, type RobotsFetch } from "./robots";

export const RULES_VERSION = 2;

export const GEO_CHECKS = [
  "robots_txt",
  "llms_txt",
  "page_fetch",
  "ai_crawler_access",
  "snippet_controls",
  "server_text",
  "structured_data",
  "content_dates",
  "heading_structure",
] as const;
/** GEO 통과율과 섞지 않고 따로 센다 */
export const SEO_CHECKS = ["seo_title", "seo_description", "seo_h1", "seo_canonical", "seo_internal_links"] as const;
export const CHECKS = [...GEO_CHECKS, ...SEO_CHECKS] as const;
export type CheckId = (typeof CHECKS)[number];

export const TEXT_PASS = 400;
export const TEXT_WARN = 100;
/** 이 글자 수 이상인 페이지만 제목 구조를 본다 */
export const LONG_PAGE = 1000;

export type SiteFacts = {
  host: string;
  origin: string;
  robots: RobotsFetch;
  /** null 이면 확인 못 함 */
  llmsTxt: boolean | null;
};

export type AuditPageInput = {
  url: string;
  finalUrl: string | null;
  statusCode: number | null;
  error: string | null;
  /** 이 도구 자신을 robots.txt 가 막아 읽지 않았으면 true */
  skippedByRobots: boolean;
  facts: PageFacts | null;
};

export type Finding = { check: CheckId; result: FindingResult; detail: Record<string, unknown> | null };

export function judgeSite(site: SiteFacts): Finding[] {
  const out: Finding[] = [];
  const r = site.robots;
  if (r.kind === "ok") out.push({ check: "robots_txt", result: "pass", detail: null });
  else if (r.kind === "missing") out.push({ check: "robots_txt", result: "info", detail: { status: r.status, note: "없음: 모두 허용으로 본다" } });
  else out.push({ check: "robots_txt", result: "fail", detail: { status: r.status, note: "읽을 수 없음: 크롤러는 모두 막힌 것으로 본다" } });
  out.push({ check: "llms_txt", result: "info", detail: { present: site.llmsTxt } });
  return out;
}

const SNIPPET_BLOCKERS = ["noindex", "none", "nosnippet", "max-snippet:0"];

/** 모든 크롤러 대상이거나 구글 대상인 지시어만 본다(다른 크롤러 이름이 붙은 건 그 크롤러 몫). */
function directivesIn(f: PageFacts, names: readonly string[]): string[] {
  const relevant = f.robotsDirectives.filter((d) => !d.includes(": ") || d.startsWith("googlebot: "));
  return relevant.filter((d) => names.includes(d.replace(/^googlebot: /, "")));
}

function pathOf(url: string): string {
  const u = new URL(url);
  return u.pathname + u.search;
}

export function judgePage(page: AuditPageInput, site: SiteFacts): Finding[] {
  const out: Finding[] = [];
  const target = page.finalUrl ?? page.url;

  // 크롤러 허용은 robots.txt 만 보면 되므로 읽지 못한 페이지도 판정한다.
  const access = AI_CRAWLERS.map((c) => ({ ...c, allowed: isAllowed(site.robots, c.agent, pathOf(target)) }));
  const blocked = access.filter((c) => !c.allowed).map(({ agent, platform, role }) => ({ agent, platform, role }));
  const accessResult: FindingResult = blocked.some((b) => b.role === "search")
    ? "fail"
    : blocked.some((b) => b.role === "user")
      ? "warn"
      : "pass";

  if (page.skippedByRobots) {
    out.push({ check: "page_fetch", result: "info", detail: { note: "robots.txt 가 이 도구를 막아 읽지 않음" } });
    out.push({ check: "ai_crawler_access", result: accessResult, detail: { blocked } });
    return out;
  }
  if (page.error || page.statusCode !== 200 || !page.facts) {
    out.push({ check: "page_fetch", result: "fail", detail: { status: page.statusCode, error: page.error } });
    return out;
  }
  const f = page.facts;
  if (!f.contentType?.includes("html")) {
    out.push({ check: "page_fetch", result: "info", detail: { contentType: f.contentType, note: "HTML 이 아니라 보지 않음" } });
    return out;
  }
  out.push({ check: "page_fetch", result: "pass", detail: null });
  out.push({ check: "ai_crawler_access", result: accessResult, detail: { blocked } });

  const blockers = directivesIn(f, SNIPPET_BLOCKERS);
  out.push({ check: "snippet_controls", result: blockers.length ? "fail" : "pass", detail: blockers.length ? { directives: blockers } : null });

  out.push({
    check: "server_text",
    result: f.textLength >= TEXT_PASS ? "pass" : f.textLength >= TEXT_WARN ? "warn" : "fail",
    detail: { textLength: f.textLength, appShell: f.appShell },
  });

  out.push({
    check: "structured_data",
    result: f.jsonLd.blocks === 0 ? "warn" : f.jsonLd.errors > 0 ? "fail" : "pass",
    detail: { blocks: f.jsonLd.blocks, errors: f.jsonLd.errors, types: f.jsonLd.types },
  });

  out.push({ check: "content_dates", result: f.jsonLd.hasDates || f.metaDates ? "pass" : "warn", detail: null });

  if (f.textLength >= LONG_PAGE) {
    out.push({
      check: "heading_structure",
      result: f.h2Count + f.h3Count > 0 ? "pass" : "warn",
      detail: { h2: f.h2Count, h3: f.h3Count },
    });
  }
  return out;
}

const MAX_LISTED = 5;

function canonicalOf(href: string, pageUrl: string): string | null {
  try {
    const u = new URL(href, pageUrl);
    if (!href || (u.protocol !== "http:" && u.protocol !== "https:")) return null;
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

/**
 * SEO 기본 검사. 제목·설명 중복과 깨진 링크는 페이지끼리 견줘야 해서 진단의 모든 페이지를 한 번에 받는다.
 * 결과는 pages 와 같은 순서다. 못 읽은 페이지, noindex 페이지, SEO 사실이 없는 옛 진단은 판정하지 않는다(빈 배열).
 */
export function judgeSeo(pages: readonly AuditPageInput[]): Finding[][] {
  const status = new Map<string, number>();
  for (const p of pages) {
    if (p.statusCode === null || p.error) continue;
    status.set(p.url, p.statusCode);
    if (p.finalUrl) status.set(p.finalUrl, p.statusCode);
  }

  const targets = pages.map((p) => {
    const f = p.facts;
    if (p.error || p.statusCode !== 200 || !f?.seo || !f.contentType?.includes("html")) return null;
    if (directivesIn(f, ["noindex", "none"]).length) return null;
    const url = p.finalUrl ?? p.url;
    const canonicals = [...new Set(f.seo.canonicals.map((c) => canonicalOf(c, url)))];
    const self = canonicalOf(url, url);
    // 다른 주소를 대표로 가리키는 변형 페이지는 제목·설명이 같은 게 정상이라 중복에서 뺀다.
    const representative = canonicals.every((c) => c === self);
    return { url, self, links: f.links, title: f.title, seo: f.seo, canonicals, representative };
  });

  const group = (pick: (t: NonNullable<(typeof targets)[number]>) => string | null) => {
    const m = new Map<string, string[]>();
    for (const t of targets) {
      const v = t?.representative ? pick(t) : null;
      if (t && v) m.set(v, [...(m.get(v) ?? []), t.url]);
    }
    return m;
  };
  const titles = group((t) => t.title);
  const descriptions = group((t) => t.seo.description);

  return targets.map((t) => {
    if (!t) return [];
    const out: Finding[] = [];
    const text = (check: CheckId, value: string | null, all: Map<string, string[]>, missing: FindingResult) => {
      const same = value && t.representative ? all.get(value)!.filter((u) => u !== t.url) : [];
      out.push({
        check,
        result: !value ? missing : same.length ? "warn" : "pass",
        detail: !value ? { missing: true } : same.length ? { duplicates: same.length, urls: same.slice(0, MAX_LISTED) } : null,
      });
    };
    text("seo_title", t.title, titles, "fail");
    text("seo_description", t.seo.description, descriptions, "warn");
    out.push({ check: "seo_h1", result: t.seo.h1Count > 0 ? "pass" : "warn", detail: { h1: t.seo.h1Count } });

    const canonical = (result: FindingResult, note: string | null) =>
      out.push({ check: "seo_canonical", result, detail: note ? { note, urls: t.seo.canonicals.slice(0, MAX_LISTED) } : null });
    const [target] = t.canonicals;
    if (target === undefined) canonical("warn", "없음");
    else if (t.canonicals.length > 1) canonical("fail", "서로 다른 주소가 여러 개");
    else if (target === null) canonical("fail", "주소 형식이 잘못됨");
    else if (target === t.self) canonical("pass", null);
    else if ((status.get(target) ?? 200) >= 400) canonical("fail", `가리키는 페이지 응답 ${status.get(target)}`);
    else if (new URL(target).hostname !== new URL(t.url).hostname) canonical("warn", "다른 호스트를 가리킴");
    else canonical("info", "다른 페이지를 대표로 지정");

    // 진단이 읽은 페이지로 가는 링크만 안다. 확인한 링크가 하나도 없으면 통과로 치지 않고 판정을 남기지 않는다.
    const checked = t.links.filter((l) => status.has(l));
    const broken = checked.filter((l) => status.get(l) === 404 || status.get(l) === 410);
    if (checked.length) {
      out.push({
        check: "seo_internal_links",
        result: broken.length ? "fail" : "pass",
        detail: { links: t.links.length, checked: checked.length, broken: broken.length, urls: broken.slice(0, MAX_LISTED) },
      });
    }
    return out;
  });
}
