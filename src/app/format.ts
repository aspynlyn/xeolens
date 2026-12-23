// 화면 표시 도우미. 값이 없으면 "–" 로 보여 0 과 구분한다.
import type { HygieneRule, HygieneSeverity } from "@/metrics/types";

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
  claude: "Claude",
};

export const TYPE_LABEL: Record<string, string> = {
  own: "자사",
  competitor: "경쟁사",
  media: "뉴스·위키",
  social: "블로그·커뮤니티",
  commerce: "쇼핑몰",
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

// 사이트 진단(DESIGN.md 4-2절)
export const CHECK_LABEL: Record<string, string> = {
  robots_txt: "robots.txt",
  llms_txt: "llms.txt",
  page_fetch: "페이지 응답",
  ai_crawler_access: "AI 크롤러 허용",
  snippet_controls: "인용 차단 지시어",
  server_text: "JS 없이 읽히는 본문",
  structured_data: "구조화 데이터",
  content_dates: "날짜 정보",
  heading_structure: "제목 구조",
  seo_title: "페이지 제목",
  seo_description: "페이지 설명",
  seo_h1: "H1",
  seo_canonical: "대표 주소(canonical)",
  seo_internal_links: "내부 링크",
};

export const CHECK_HELP: Record<string, string> = {
  robots_txt: "서버 오류로 못 읽으면 크롤러는 사이트 전체가 막힌 것으로 봅니다",
  llms_txt: "있는지만 보여줍니다. 통과율에 넣지 않습니다",
  page_fetch: "200 으로 HTML 을 돌려주는지",
  ai_crawler_access: "답변용 검색 크롤러가 막히면 실패, 사용자 요청용이 막히면 경고. 학습용은 판정하지 않습니다",
  snippet_controls: "noindex, nosnippet, max-snippet:0 이 있으면 답변에 인용될 수 없습니다",
  server_text: "자바스크립트를 돌리지 않고 받은 HTML 의 본문 글자 수. 400자 이상 통과, 100자 미만 실패",
  structured_data: "JSON-LD 가 없으면 경고, 깨진 블록이 있으면 실패",
  content_dates: "발행일·수정일이 기계가 읽는 형태로 있는지",
  heading_structure: "본문 1000자 이상인 페이지에 H2·H3 가 있는지",
  seo_title: "<title> 이 없으면 실패, 다른 페이지와 같으면 경고",
  seo_description: "meta description 이 없거나 다른 페이지와 같으면 경고",
  seo_h1: "H1 이 하나도 없으면 경고",
  seo_canonical: "없거나 다른 호스트를 가리키면 경고, 잘못된 주소거나 열리지 않는 페이지를 가리키면 실패",
  seo_internal_links: "이번 진단에서 읽은 페이지로 가는 링크만 봅니다. 404·410 으로 가는 링크가 있으면 실패",
};

export const RESULT_LABEL: Record<string, string> = { pass: "통과", warn: "경고", fail: "실패", info: "참고" };

export const CRAWLER_ROLE_LABEL: Record<string, string> = { search: "답변용 검색", user: "사용자 요청", training: "학습" };

// 위생 감사(DESIGN.md 4-4절). 규칙이 늘면 빠진 이름이 타입 오류로 드러난다.
export const HYGIENE_LABEL: Record<HygieneRule, string> = {
  sitemap_size_drop: "사이트맵이 크게 줄어듦",
  robots_txt_no_sitemap: "robots.txt 에 사이트맵 없음",
  sitemap_url_not_200: "사이트맵 주소가 열리지 않음",
  sitemap_url_redirect: "사이트맵 주소가 다른 곳으로 넘어감",
  sitemap_url_disallowed: "robots.txt 가 막은 주소가 사이트맵에 있음",
  noindex_in_sitemap: "색인 제외 페이지가 사이트맵에 있음",
  sitemap_lastmod_missing: "사이트맵 수정일 없음",
  sitemap_lastmod_future: "사이트맵 수정일이 미래",
  sitemap_missing_for_linked: "사이트맵에 빠진 페이지",
  orphan_no_inbound: "들어오는 링크 없음",
  link_target_broken: "깨진 내부 링크",
  link_target_redirect: "다른 곳으로 넘어가는 내부 링크",
  title_missing: "제목 없음",
  title_default_fallback: "첫 페이지 제목 그대로",
  desc_missing: "설명 없음",
  desc_default_fallback: "첫 페이지 설명 그대로",
  title_duplicate: "제목이 다른 페이지와 같음",
  desc_duplicate: "설명이 다른 페이지와 같음",
  title_width_long: "제목이 김",
  title_width_short: "제목이 짧음",
  desc_width_long: "설명이 김",
  desc_width_short: "설명이 짧음",
  canonical_missing: "대표 주소 없음",
  canonical_not_self: "대표 주소가 다른 페이지",
  canonical_bad_host: "대표 주소가 다른 사이트",
  canonical_to_non200: "대표 주소가 열리지 않음",
  h1_missing: "H1 없음",
  h1_multiple: "H1 여러 개",
  html_lang_missing: "페이지 언어 표시 문제",
  og_title_missing: "공유 제목·이미지 없음",
  og_fallback_on_content: "첫 페이지 공유 제목 그대로",
  og_image_broken: "공유 이미지가 열리지 않음",
  structured_data_missing: "같은 틀에 있는 구조화 데이터 없음",
};

export const SEVERITY_LABEL: Record<HygieneSeverity, string> = { error: "오류", warn: "경고", info: "참고" };
export const SEVERITY_CLASS: Record<HygieneSeverity, string> = { error: "r-fail", warn: "r-warn", info: "r-info" };
