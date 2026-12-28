// 위생 감사에 쓸 페이지 사실. 네트워크 없이 계산만 한다.
import { clean } from "../../suggest/site";
import { collectTypes, splitDirectives } from "../extract";
import { tagsOf, type Tag } from "./html";
import type { HygieneFacts } from "./types";
import { toPath } from "./url";

/** 페이지일 수 없는 주소. next.js, robots.txt 처럼 끝나는 문서 페이지가 있어 글로 된 형식은 넣지 않는다 */
const ASSET_RE =
  /(^\/_next\/|\.(ico|png|jpe?g|gif|svg|webp|avif|woff2?|ttf|otf|eot|webmanifest|pdf|mp4|webm)($|\?))/i;

/** 헤더가 없으면 HTML 로 본다 */
export const isHtml = (contentType: string | null) => !contentType || contentType.toLowerCase().includes("html");

function linksOf(tags: readonly Tag[], pageUrl: string, base: string, inSitemap: (path: string) => boolean, onLink: (path: string, search: string) => void): string[] {
  const out = new Set<string>();
  for (const { name, attrs } of tags) {
    const href = name === "a" ? attrs.get("href")?.trim() : undefined;
    if (href === undefined || /^(#|mailto:|tel:|javascript:)/i.test(href)) continue;
    const path = toPath(href, pageUrl, base);
    if (!path || (ASSET_RE.test(path) && !inSitemap(path))) continue;
    out.add(path);
    onLink(path, new URL(href, pageUrl).search);
  }
  return [...out].sort();
}

/** 지시어를 쉼표 말고 빈칸이나 ; 로 나눠 적은 곳도 있다 */
const saysNoindex = (directive: string) => /(^|[\s;])(noindex|none)($|[\s;])/.test(directive);

/**
 * fetch 는 X-Robots-Tag 헤더 여러 개를 쉼표로 이어 준다. "bingbot: nofollow, noindex" 의 noindex 는 bingbot 에게 한 말일 수도,
 * 이름 없는 둘째 헤더일 수도 있어 어느 쪽으로도 단정하지 않는다(null).
 */
function noindexOf(directives: readonly string[], xRobotsTag: string | null): boolean | null {
  const mine = directives.some((d) => {
    const [, agent, rest] = /^([a-z0-9_-]+): (.*)$/.exec(d) ?? [];
    return (!agent || agent === "googlebot") && saysNoindex(rest ?? d);
  });
  if (mine) return true;
  return xRobotsTag?.split(",").some((part) => !part.includes(":") && saysNoindex(part.toLowerCase())) ? null : false;
}

function ldTypesOf(tags: readonly Tag[]): string[] {
  const types = new Set<string>();
  for (const { name, attrs, text } of tags) {
    if (name !== "script" || !/^\s*application\/ld\+json/i.test(attrs.get("type") ?? "")) continue;
    try {
      collectTypes(JSON.parse(text), types, { found: false });
    } catch {
      // 깨진 JSON 은 유형이 없는 것으로 본다. 깨졌다는 사실은 사이트 진단이 알린다.
    }
  }
  return [...types].sort();
}

export function extractHygieneFacts(
  pageUrl: string,
  html: string,
  headers: { contentType: string | null; xRobotsTag: string | null },
  base: string,
  withLinks: boolean,
  /** 사이트맵에 있는 주소로 가는 링크는 파일처럼 생겨도 센다 */
  inSitemap: (path: string) => boolean = () => false,
  /** links 에 담는 경로에서는 쿼리를 떼므로, 링크에 적힌 쿼리는 이리로 알린다 */
  onLink: (path: string, search: string) => void = () => {},
): HygieneFacts {
  const body = isHtml(headers.contentType) ? html : "";
  const all = tagsOf(body);
  const tags = all.filter((t) => !t.veiled);
  const metas = tags.filter((t) => t.name === "meta");
  const meta = (key: string, ...by: string[]) => {
    for (const attr of by) {
      for (const { attrs } of metas) {
        if (attrs.get(attr)?.trim().toLowerCase() !== key) continue;
        const value = (attrs.get("content") ?? "").replace(/\s+/g, " ").trim();
        if (value) return value;
      }
    }
    return "";
  };
  const directives = [
    ...splitDirectives(headers.xRobotsTag ?? ""),
    ...metas.flatMap(({ attrs }) => {
      const name = attrs.get("name")?.trim().toLowerCase();
      const content = attrs.get("content") ?? "";
      return name === "robots" ? splitDirectives(content) : name === "googlebot" ? splitDirectives(content, "googlebot") : [];
    }),
  ];
  const noindex = noindexOf(directives, headers.xRobotsTag);

  return {
    contentType: headers.contentType,
    title: clean(tags.find((t) => t.name === "title")?.text ?? ""),
    description: meta("description", "name"),
    canonical:
      tags
        .filter((t) => t.name === "link" && t.attrs.get("rel")?.toLowerCase().split(/\s+/).includes("canonical"))
        .map((t) => t.attrs.get("href")?.trim())
        .find(Boolean) ?? "",
    ogTitle: meta("og:title", "property", "name"),
    ogDescription: meta("og:description", "property", "name"),
    ogImage: meta("og:image", "property", "name"),
    noindex: noindex === true,
    ...(noindex === null && { noindexUnclear: true as const }),
    robots: directives.join(", "),
    h1Count: tags.filter((t) => t.name === "h1").length,
    lang: tags.find((t) => t.name === "html")?.attrs.get("lang")?.trim() ?? "",
    ldTypes: ldTypesOf(tags),
    links: withLinks ? linksOf(all, pageUrl, base, inSitemap, onLink) : [],
  };
}
