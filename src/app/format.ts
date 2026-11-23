// 화면 표시 도우미. 값이 없으면 "–" 로 보여 0 과 구분한다.
export const pct = (v: number | null | undefined) => (v === null || v === undefined ? "–" : `${(v * 100).toFixed(1)}%`);
export const num = (v: number | null | undefined, digits = 1) =>
  v === null || v === undefined ? "–" : v.toFixed(digits);

export function deltaPct(cur: number | null, prev: number | null): string | null {
  if (cur === null || prev === null) return null;
  const d = (cur - prev) * 100;
  if (Math.abs(d) < 0.05) return "변화 없음";
  return `${d > 0 ? "+" : ""}${d.toFixed(1)}%p`;
}

export const PLATFORM_LABEL: Record<string, string> = {
  chatgpt: "ChatGPT",
  gemini: "Gemini",
  perplexity: "Perplexity",
};

export const TYPE_LABEL: Record<string, string> = {
  own: "자사",
  competitor: "경쟁사",
  media: "매체",
  social: "소셜",
  commerce: "커머스",
  other: "기타",
};

export const STATUS_LABEL: Record<string, string> = {
  queued: "대기",
  running: "진행 중",
  ok: "완료",
  partial: "일부 실패",
  failed: "실패",
};

export const dateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" }) : "–";
