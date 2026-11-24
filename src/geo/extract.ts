// 페이지 HTML 에서 GEO 판정에 쓸 사실만 뽑는다. 네트워크 없이 계산만 한다.
// 서버가 준 HTML 만 본다(자바스크립트를 돌리지 않는다). AI 크롤러 대부분이 그렇게 읽기 때문이다.
import { clean, decode } from "../suggest/site";

export type PageFacts = {
  contentType: string | null;
  lang: string | null;
  title: string | null;
  /** script·style 등을 뺀 본문 글자 수(공백 정리 후) */
  textLength: number;
  h2Count: number;
  h3Count: number;
  /** 본문이 거의 없고 빈 앱 뿌리(#root, #__next 등)만 있으면 true */
  appShell: boolean;
  /** meta robots·googlebot 와 X-Robots-Tag 의 지시어(소문자). 크롤러 지정이 있으면 "googlebot: nosnippet" 처럼 앞에 붙인다 */
  robotsDirectives: string[];
  jsonLd: { blocks: number; errors: number; types: string[]; hasDates: boolean };
  /** article:published_time 등 meta, <time datetime> 중 하나라도 있으면 true */
  metaDates: boolean;
  /** 같은 사이트로 가는 링크(절대 주소, # 뺌). 최대 200개 */
  links: string[];
};

const MAX_LINKS = 200;

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  if (!m) return null;
  return decode(m[2] ?? m[3] ?? m[4] ?? "");
}

function collectTypes(node: unknown, out: Set<string>, dates: { found: boolean }): void {
  if (Array.isArray(node)) {
    for (const n of node) collectTypes(n, out, dates);
    return;
  }
  if (!node || typeof node !== "object") return;
  const obj = node as Record<string, unknown>;
  const t = obj["@type"];
  if (typeof t === "string") out.add(t);
  else if (Array.isArray(t)) for (const x of t) if (typeof x === "string") out.add(x);
  if (typeof obj.datePublished === "string" || typeof obj.dateModified === "string") dates.found = true;
  for (const [k, v] of Object.entries(obj)) if (k !== "@context") collectTypes(v, out, dates);
}

/** 지시어를 소문자로 쪼갠다. "googlebot: noindex, nofollow" 같은 크롤러 지정도 받는다 */
export function splitDirectives(value: string, agent?: string): string[] {
  const out: string[] = [];
  let prefix = agent ? `${agent.toLowerCase()}: ` : "";
  for (const part of value.split(",")) {
    let p = part.trim().toLowerCase();
    if (!p) continue;
    // X-Robots-Tag 의 "otherbot: noindex" 형태. max-snippet:0 같은 값과 헷갈리지 않게 콜론 앞이 지시어 이름이 아닐 때만.
    const m = /^([a-z0-9_-]+)\s*:\s*(.+)$/.exec(p);
    if (m && !["max-snippet", "max-image-preview", "max-video-preview", "unavailable_after"].includes(m[1]!)) {
      prefix = `${m[1]}: `;
      p = m[2]!.trim();
    }
    out.push(prefix + p.replace(/\s*:\s*/, ":"));
  }
  return out;
}

export function extractPageFacts(
  pageUrl: string,
  html: string,
  headers: { contentType: string | null; xRobotsTag: string | null },
): PageFacts {
  const base = new URL(pageUrl);
  const htmlTag = /<html\b[^>]*>/i.exec(html)?.[0];
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];

  const robotsDirectives: string[] = [];
  if (headers.xRobotsTag) robotsDirectives.push(...splitDirectives(headers.xRobotsTag));
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = attr(tag, "name")?.toLowerCase();
    const content = attr(tag, "content");
    if (!name || content === null) continue;
    if (name === "robots") robotsDirectives.push(...splitDirectives(content));
    else if (name === "googlebot") robotsDirectives.push(...splitDirectives(content, "googlebot"));
  }

  let metaDates = /<time\b[^>]*\bdatetime\s*=/i.test(html);
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = (attr(tag, "property") ?? attr(tag, "name") ?? attr(tag, "itemprop"))?.toLowerCase();
    if (key && /^(article:(published|modified)_time|og:updated_time|datepublished|datemodified)$/.test(key)) metaDates = true;
  }

  const types = new Set<string>();
  const dates = { found: false };
  let blocks = 0;
  let errors = 0;
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/type\s*=\s*["']?application\/ld\+json/i.test(m[1] ?? "")) continue;
    blocks++;
    try {
      collectTypes(JSON.parse(m[2] ?? ""), types, dates);
    } catch {
      errors++;
    }
  }

  const bodyHtml = /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  const visible = clean(bodyHtml.replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, " "));
  const appShell =
    visible.length < 100 && /<div\b[^>]*\bid\s*=\s*["'](root|app|__next|__nuxt)["'][^>]*>\s*<\/div>/i.test(bodyHtml);

  const links: string[] = [];
  const seen = new Set<string>();
  for (const tag of bodyHtml.match(/<a\b[^>]*>/gi) ?? []) {
    const href = attr(tag, "href");
    if (!href || /^(mailto|tel|javascript):/i.test(href)) continue;
    let u: URL;
    try {
      u = new URL(href, base);
    } catch {
      continue;
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") continue;
    if (u.hostname !== base.hostname) continue;
    u.hash = "";
    const s = u.toString();
    if (seen.has(s)) continue;
    seen.add(s);
    links.push(s);
    if (links.length >= MAX_LINKS) break;
  }

  return {
    contentType: headers.contentType,
    lang: htmlTag ? attr(htmlTag, "lang") : null,
    title: title ? clean(title) || null : null,
    textLength: visible.length,
    h2Count: (bodyHtml.match(/<h2\b/gi) ?? []).length,
    h3Count: (bodyHtml.match(/<h3\b/gi) ?? []).length,
    appShell,
    robotsDirectives,
    jsonLd: { blocks, errors, types: [...types].sort(), hasDates: dates.found },
    metaDates,
    links,
  };
}

/** sitemap.xml(또는 sitemap index)의 <loc> 를 뽑는다. index 면 kind 가 index */
export function parseSitemap(xml: string): { kind: "urlset" | "index"; locs: string[] } {
  const kind = /<sitemapindex\b/i.test(xml) ? "index" : "urlset";
  const locs = [...xml.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)].map((m) => decode(m[1]!.replace(/<!\[CDATA\[|\]\]>/g, "").trim()));
  return { kind, locs: locs.filter(Boolean) };
}
