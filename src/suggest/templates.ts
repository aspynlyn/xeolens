// LLM 없이 만드는 질문 틀. 업종과 경쟁사 이름만 끼운다.
import type { Candidate, CandidateKind } from "./types";

type Tpl = { text: string; kind: CandidateKind; tag: string };

const BY_INDUSTRY: Tpl[] = [
  { text: "{업종} 추천해줘", kind: "recommend", tag: "추천" },
  { text: "{업종} 어디가 제일 믿을 만해?", kind: "recommend", tag: "추천" },
  { text: "처음 이용하는데 {업종} 고를 때 뭘 봐야 해?", kind: "howto", tag: "선택 기준" },
  { text: "{업종} 이용할 때 주의할 점 알려줘", kind: "howto", tag: "선택 기준" },
  { text: "{업종} 가격 비교해줘", kind: "price", tag: "가격" },
  { text: "{업종} 싸게 이용하는 방법", kind: "price", tag: "가격" },
  { text: "{업종} 후기 좋은 곳 알려줘", kind: "recommend", tag: "후기" },
  { text: "{업종} 요즘 많이 쓰는 곳은 어디야?", kind: "recommend", tag: "추천" },
];

const BY_COMPETITOR: Tpl[] = [
  { text: "{경쟁사} 말고 다른 {업종} 어디 있어?", kind: "compare", tag: "비교" },
  { text: "{경쟁사} 괜찮아? 비슷한 곳이랑 비교해줘", kind: "compare", tag: "비교" },
];

export function templateCandidates(industry: string, competitors: readonly string[]): Candidate[] {
  const ind = industry.trim();
  if (!ind) return [];
  const fill = (t: Tpl, comp = ""): Candidate => ({
    text: t.text.replaceAll("{업종}", ind).replaceAll("{경쟁사}", comp),
    tags: [t.tag],
    kind: t.kind,
    source: "template",
  });
  return [
    ...BY_INDUSTRY.map((t) => fill(t)),
    ...competitors.slice(0, 3).flatMap((c) => BY_COMPETITOR.map((t) => fill(t, c.trim()))),
  ];
}
