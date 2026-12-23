// 화면 목록은 DESIGN.md 9절을 따른다. 사이드바에서 묶음별로 보여준다.
// 질문 추천(/start)은 질문 관리 화면에서 들어간다.
export const SCREEN_GROUPS = [
  {
    label: "답변 지표",
    screens: [
      { href: "/", label: "브랜드 개요" },
      { href: "/by-prompt", label: "질문별" },
      { href: "/citations", label: "인용 출처" },
      { href: "/tags", label: "태그별 비교" },
    ],
  },
  {
    label: "사이트",
    screens: [
      { href: "/site", label: "사이트 진단" },
      { href: "/hygiene", label: "위생 감사" },
      { href: "/preview", label: "공유 미리보기" },
    ],
  },
  {
    label: "운영",
    screens: [
      { href: "/runs", label: "실행 기록" },
      { href: "/prompts", label: "질문 관리", also: ["/start"] },
      { href: "/setup", label: "설정" },
    ],
  },
] as const;
