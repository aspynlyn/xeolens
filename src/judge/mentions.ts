// 브랜드 언급 판정. DESIGN.md 4절.
// LLM 을 쓰지 않는다. 같은 답변이면 언제 돌려도 결과가 같아야 한다.

export type BrandAliases = { brandId: number; aliases: readonly string[] };
export type Mention = { brandId: number; firstOffset: number; rank: number };

/**
 * 비교용 정규화: NFKC(전각 → 반각), 소문자, 연속 공백을 한 칸으로.
 * 첫 등장 위치는 이 정규화된 글 기준이다.
 */
export function normalizeText(s: string): string {
  return s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
}

const ASCII_WORD = /^[a-z0-9]$/;

// 영문·숫자로 된 별칭은 단어 경계를 본다("lg" 가 "blog" 안에서 잡히지 않게).
// 한글 별칭은 조사가 바로 붙으므로("에이크미에서") 경계를 보지 않는다.
function boundaryOk(text: string, start: number, end: number, alias: string): boolean {
  const first = alias[0] ?? "";
  const last = alias[alias.length - 1] ?? "";
  if (ASCII_WORD.test(first) && start > 0 && ASCII_WORD.test(text[start - 1] ?? "")) return false;
  if (ASCII_WORD.test(last) && end < text.length && ASCII_WORD.test(text[end] ?? "")) return false;
  return true;
}

type Hit = { brandId: number; start: number; end: number };

/**
 * 답변에서 브랜드 언급을 찾는다.
 * 별칭끼리 겹치면(예: "성지" 와 "성지나라") 더 긴 쪽이 그 자리를 가져간다.
 * 순위는 첫 등장 위치 순으로 1, 2, 3...
 */
export function findMentions(answer: string, brands: readonly BrandAliases[]): Mention[] {
  const text = normalizeText(answer);
  const hits: Hit[] = [];

  for (const brand of brands) {
    for (const raw of brand.aliases) {
      const alias = normalizeText(raw).trim();
      if (!alias) continue;
      let from = 0;
      for (;;) {
        const start = text.indexOf(alias, from);
        if (start < 0) break;
        const end = start + alias.length;
        if (boundaryOk(text, start, end, alias)) hits.push({ brandId: brand.brandId, start, end });
        from = start + 1;
      }
    }
  }

  // 앞에서부터, 같은 자리면 긴 것 먼저. 동률은 brandId 로 끊어 결과를 고정한다.
  hits.sort((a, b) => a.start - b.start || b.end - a.end || a.brandId - b.brandId);

  const firstOffset = new Map<number, number>();
  let coveredUntil = -1;
  for (const h of hits) {
    if (h.start < coveredUntil) continue;
    coveredUntil = h.end;
    if (!firstOffset.has(h.brandId)) firstOffset.set(h.brandId, h.start);
  }

  return [...firstOffset.entries()]
    .sort((a, b) => a[1] - b[1] || a[0] - b[0])
    .map(([brandId, offset], i) => ({ brandId, firstOffset: offset, rank: i + 1 }));
}
