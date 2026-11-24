// 화면 목록은 DESIGN.md 9절을 따른다.
export const SCREENS = [
  { href: "/", label: "개요" },
  { href: "/by-prompt", label: "질문별" },
  { href: "/citations", label: "인용" },
  { href: "/tags", label: "태그 사분면" },
  { href: "/site", label: "GEO 진단" },
  { href: "/runs", label: "실행 이력" },
  { href: "/prompts", label: "질문 관리" },
  { href: "/setup", label: "설정" },
  { href: "/start", label: "처음 설정" },
] as const;
