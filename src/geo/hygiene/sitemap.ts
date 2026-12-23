import { decode } from "../../suggest/site";

const text = (block: string, tag: string) => {
  const raw = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "i").exec(block)?.[1] ?? "";
  return decode(raw.replace(/<!\[CDATA\[|\]\]>/g, "").trim());
};

/** 사이트맵 한 파일. kind 가 null 이면 사이트맵이 아니고(오류 페이지, 압축 파일 등), cut 이면 닫는 태그가 없어 뒤가 잘린 것이다 */
export function parseEntries(xml: string): { kind: "index" | "urlset" | "cut" | null; entries: { loc: string; lastmod: string | null }[] } {
  const s = xml.replace(/<!--[\s\S]*?-->/g, "");
  const kind = /<sitemapindex\b/i.test(s) ? "index" : /<urlset\b/i.test(s) ? "urlset" : null;
  if (!kind) return { kind, entries: [] };
  const root = kind === "index" ? "sitemapindex" : "urlset";
  if (!new RegExp(`</${root}\\s*>|<${root}\\b[^>]*/>`, "i").test(s)) return { kind: "cut", entries: [] };
  const blocks = s.matchAll(kind === "index" ? /<sitemap\b[^>]*>([\s\S]*?)<\/sitemap>/gi : /<url\b[^>]*>([\s\S]*?)<\/url>/gi);
  const entries = [...blocks].map((m) => ({ loc: text(m[1]!, "loc"), lastmod: text(m[1]!, "lastmod") || null }));
  return { kind, entries: entries.filter((e) => e.loc) };
}
