// 웹사이트 첫 페이지에서 제목, 설명, 대제목만 읽는다. 질문 제안의 근거로만 쓴다.
import type { SiteInfo } from "./types";

const MAX_BYTES = 1_000_000;
const TIMEOUT_MS = 10_000;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** 글자가 될 수 없는 번호는 버린다. 0 과 서로게이트는 Postgres jsonb 도 받지 않는다 */
const codePoint = (n: number) => (n === 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff) ? "" : String.fromCodePoint(n));

export function decode(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n: string) => codePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => codePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m);
}

export const clean = (s: string) => decode(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

function metaContent(html: string, name: string): string | null {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = /\b(?:name|property)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    if (key !== name) continue;
    const content = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (content) return clean(content) || null;
  }
  return null;
}

export function extractSiteInfo(url: string, html: string): SiteInfo {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const headings: string[] = [];
  for (const m of html.matchAll(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/gi)) {
    const h = clean(m[1] ?? "");
    if (h && !headings.includes(h)) headings.push(h.slice(0, 120));
    if (headings.length >= 8) break;
  }
  return {
    url,
    title: title ? clean(title) || null : null,
    description: metaContent(html, "description") ?? metaContent(html, "og:description"),
    headings,
  };
}

/** http(s) 주소만 받는다. 못 읽으면 이유와 함께 던진다. */
export async function readSite(input: string): Promise<SiteInfo> {
  const url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("http(s) 주소만 읽습니다.");
  const res = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "user-agent": "xeolens (+self-hosted)", accept: "text/html" },
  });
  if (!res.ok) throw new Error(`웹사이트 응답 ${res.status}`);
  const reader = res.body?.getReader();
  if (!reader) throw new Error("웹사이트 본문이 비었습니다.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      break;
    }
  }
  const html = new TextDecoder().decode(Buffer.concat(chunks));
  return extractSiteInfo(res.url || url.toString(), html);
}
