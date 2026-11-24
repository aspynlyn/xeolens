// 후보 거르기. DESIGN.md 4-1절의 규칙을 코드로 강제한다.
import { normalizeText } from "../judge/mentions";
import type { Candidate } from "./types";

export type Dropped = { text: string; reason: string };

const key = (s: string) => normalizeText(s).replace(/[\s?.!,]/g, "");

function mentionsAny(text: string, aliases: readonly string[]): string | null {
  const t = normalizeText(text);
  for (const a of aliases) {
    const n = normalizeText(a).trim();
    if (n && t.includes(n)) return a;
  }
  return null;
}

export function filterCandidates(
  candidates: readonly Candidate[],
  rules: { ownAliases: readonly string[]; competitorAliases: readonly string[]; existing: readonly string[] },
  limit = 40,
): { kept: Candidate[]; dropped: Dropped[] } {
  const seen = new Set(rules.existing.map(key));
  const kept: Candidate[] = [];
  const dropped: Dropped[] = [];
  for (const c of candidates) {
    const text = c.text.trim().replace(/\s+/g, " ");
    if (text.length < 4 || text.length > 200) {
      dropped.push({ text, reason: "길이가 맞지 않음" });
      continue;
    }
    const own = mentionsAny(text, rules.ownAliases);
    if (own) {
      dropped.push({ text, reason: `우리 브랜드 이름(${own})이 들어 있음` });
      continue;
    }
    const comp = mentionsAny(text, rules.competitorAliases);
    if (comp && c.kind !== "compare") {
      dropped.push({ text, reason: `비교형이 아닌데 경쟁사 이름(${comp})이 들어 있음` });
      continue;
    }
    const k = key(text);
    if (seen.has(k)) {
      dropped.push({ text, reason: "이미 있는 질문" });
      continue;
    }
    if (kept.length >= limit) {
      dropped.push({ text, reason: `최대 ${limit}개` });
      continue;
    }
    seen.add(k);
    kept.push({ ...c, text, tags: [...new Set(c.tags.map((t) => t.trim()).filter(Boolean))].slice(0, 2) });
  }
  return { kept, dropped };
}
