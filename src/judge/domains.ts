// 인용 도메인 정규화와 분류. DESIGN.md 4절.

/** URL 에서 호스트를 뽑아 소문자로, 앞의 www. 와 끝의 점을 뗀다. URL 이 아니면 null. */
export function domainOf(url: string): string | null {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  host = host.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("www.")) host = host.slice(4);
  return host || null;
}

/** 브랜드 설정의 도메인 값도 같은 규칙으로 맞춘다("https://www.Example.com/" → "example.com"). */
export function normalizeDomain(input: string): string {
  const s = input.trim();
  return domainOf(s.includes("://") ? s : `https://${s}`) ?? s.toLowerCase();
}

/** domain 이 base 와 같거나 그 하위 도메인이면 true. */
export function domainMatches(domain: string, base: string): boolean {
  return domain === base || domain.endsWith(`.${base}`);
}

export type BrandDomains = { brandId: number; isOwn: boolean; domains: readonly string[] };
export type DomainType = "own" | "competitor" | "media" | "social" | "commerce" | "other";

/**
 * 도메인 유형. 자사·경쟁사는 브랜드 설정이 이기고, 그다음 domain_labels, 없으면 other.
 * 여러 브랜드에 걸리면 가장 구체적인(긴) 도메인을 가진 브랜드를 고른다.
 */
export function classifyDomain(
  domain: string,
  brands: readonly BrandDomains[],
  labels: ReadonlyMap<string, Exclude<DomainType, "own" | "competitor">>,
): { type: DomainType; brandId: number | null } {
  let best: { brand: BrandDomains; len: number } | null = null;
  for (const brand of brands) {
    for (const d of brand.domains) {
      const base = normalizeDomain(d);
      if (domainMatches(domain, base) && (!best || base.length > best.len)) {
        best = { brand, len: base.length };
      }
    }
  }
  if (best) return { type: best.brand.isOwn ? "own" : "competitor", brandId: best.brand.brandId };

  // 라벨도 하위 도메인까지 본다(m.blog.naver.com → blog.naver.com → naver.com).
  const parts = domain.split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    const t = labels.get(parts.slice(i).join("."));
    if (t) return { type: t, brandId: null };
  }
  return { type: "other", brandId: null };
}
