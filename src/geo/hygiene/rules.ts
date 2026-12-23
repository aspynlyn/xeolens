// 위생 감사의 규칙과 기준. 기준을 바꾸면 HYGIENE_RULES_VERSION 을 올린다. DESIGN.md 4-4절.
import type { HygieneRule, HygieneSeverity } from "../../metrics/types";
import type { HygienePage, ImageProbe } from "./types";
import { isPaginated } from "./url";

export const HYGIENE_RULES_VERSION = 1;

export const HYGIENE_SEVERITY: Record<HygieneRule, HygieneSeverity> = {
  sitemap_size_drop: "error",
  robots_txt_no_sitemap: "error",
  sitemap_url_not_200: "error",
  sitemap_url_redirect: "error",
  sitemap_url_disallowed: "error",
  noindex_in_sitemap: "error",
  sitemap_lastmod_missing: "warn",
  sitemap_lastmod_future: "warn",
  sitemap_missing_for_linked: "warn",
  orphan_no_inbound: "error",
  link_target_broken: "error",
  link_target_redirect: "warn",
  title_missing: "error",
  title_default_fallback: "error",
  desc_missing: "error",
  desc_default_fallback: "warn",
  title_duplicate: "warn",
  desc_duplicate: "warn",
  title_width_long: "info",
  title_width_short: "warn",
  desc_width_long: "info",
  desc_width_short: "warn",
  canonical_missing: "error",
  canonical_not_self: "error",
  canonical_bad_host: "error",
  canonical_to_non200: "error",
  h1_missing: "warn",
  h1_multiple: "info",
  html_lang_missing: "warn",
  og_title_missing: "warn",
  og_fallback_on_content: "warn",
  og_image_broken: "error",
  structured_data_missing: "info",
};
export const HYGIENE_RULES = Object.keys(HYGIENE_SEVERITY) as HygieneRule[];

const WIDE_RANGES = [
  [0x1100, 0x115f], [0x2e80, 0x303e], [0x3041, 0x33ff], [0x3400, 0x4dbf],
  [0x4e00, 0x9fff], [0xa000, 0xa4cf], [0xa960, 0xa97f], [0xac00, 0xd7a3],
  [0xf900, 0xfaff], [0xfe10, 0xfe19], [0xfe30, 0xfe6f], [0xff00, 0xff60],
  [0xffe0, 0xffe6], [0x1f300, 0x1f64f], [0x1f900, 0x1f9ff], [0x20000, 0x3fffd],
] as const;

/** 검색 결과에 보이는 폭. 한글·한자·이모지는 2, 나머지는 1 */
export function width(s: string): number {
  let w = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    w += WIDE_RANGES.some(([a, b]) => cp >= a && cp <= b) ? 2 : 1;
  }
  return w;
}

/** 응답을 못 받았거나 robots.txt 때문에 읽지 않아 상태도 모른다 */
export const unjudged = (p: HygienePage) => p.error !== null || p.skippedByRobots;

/** 이 상태로는 페이지가 원래 어떤지 알 수 없다. 5xx·403 등은 장애나 차단이고, 204·404·410·3xx 는 내용이 없거나 페이지가 없거나 옮겼다는 답이다 */
export const hidesContent = (status: number) =>
  status !== 200 && status !== 204 && status !== 404 && status !== 410 && !(status >= 300 && status < 400);

/** 페이지 내용을 보지 못한 이유. 봤으면 null */
export function unreadReason(p: HygienePage): string | null {
  if (p.error !== null) return p.error;
  if (p.skippedByRobots) return "robots.txt 가 이 도구를 막아 읽지 않음";
  if (p.statusCode !== null && hidesContent(p.statusCode)) return `HTTP ${p.statusCode}`;
  return p.facts?.noindexUnclear ? "X-Robots-Tag 의 noindex 가 어느 검색엔진에 한 말인지 알 수 없음" : null;
}
export const unread = (p: HygienePage) => unreadReason(p) !== null;

/** 내부 링크까지 읽었다. noindex 를 알 수 없는 페이지도 본문과 링크는 읽은 것이다 */
export const linksRead = (p: HygienePage) => !unjudged(p) && p.statusCode !== null && !hidesContent(p.statusCode);

export const is200 = (p: HygienePage) => p.statusCode === 200 && !unread(p);

/** 제목·설명 같은 내용을 볼 페이지 */
export function isContent(p: HygienePage): boolean {
  if (!is200(p) || !p.facts || p.facts.noindex || isPaginated(p.path)) return false;
  // 헤더가 없으면 HTML 로 본다.
  return !p.facts.contentType || /html/i.test(p.facts.contentType);
}

export function imageState(probe: ImageProbe | undefined): "ok" | "broken" | "unknown" {
  if (!probe?.judged) return "unknown";
  return probe.status === 200 && /^image\//i.test(probe.contentType ?? "") ? "ok" : "broken";
}
