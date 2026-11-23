// 화면 목록은 DESIGN.md 9절을 따른다.
export const SCREENS = [
  { href: "/", label: "개요", note: "지표 카드, 플랫폼별 노출률, 주간 추이" },
  { href: "/by-prompt", label: "질문별", note: "질문 x 플랫폼 노출률, 1위 브랜드, 인용 수" },
  { href: "/citations", label: "인용", note: "도메인 순위, 유형별 비중, 경쟁사만 인용된 질문" },
  { href: "/tags", label: "태그 사분면", note: "태그별 노출률과 자사 인용 비중" },
  { href: "/runs", label: "실행 이력", note: "상태, 오류, 다시 실행" },
  { href: "/prompts", label: "질문 관리", note: "질문 추가·끄기, 태그" },
  { href: "/setup", label: "설정", note: "API 키, 우리 브랜드·별칭·도메인, 경쟁사" },
] as const;

export type ScreenHref = (typeof SCREENS)[number]["href"];
