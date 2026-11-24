// GEO 판정. 읽어 둔 사실(facts)만으로 계산한다. 같은 사실이면 언제 다시 계산해도 같은 결과가 나온다.
// 기준은 DESIGN.md 4-2절. 기준을 바꾸면 RULES_VERSION 을 올린다.
import type { FindingResult } from "../db/schema";
import type { PageFacts } from "./extract";
import { AI_CRAWLERS, isAllowed, type RobotsFetch } from "./robots";

export const RULES_VERSION = 1;

export const CHECKS = [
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

  // 모든 크롤러 대상이거나 구글 대상인 지시어만 본다(다른 크롤러 이름이 붙은 건 그 크롤러 몫).
  const relevant = f.robotsDirectives.filter((d) => !d.includes(": ") || d.startsWith("googlebot: "));
  const blockers = relevant.filter((d) => SNIPPET_BLOCKERS.includes(d.replace(/^googlebot: /, "")));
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
