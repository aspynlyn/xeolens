// /api/v1 응답 타입. 4단계에서 @xeolens/types 패키지로 낸다.
// 바꿀 때는 필드 추가만 한다. 빼거나 뜻을 바꾸려면 v2 를 연다.
// 계산할 표본이 없으면 값은 null 이다(0 이 아니다).

import type { Platform } from "../db/schema";

export type Period = { from: string; to: string; platform: Platform | null };

export type Sample = {
  /** 성공한 답변 수(지표의 분모) */
  answers: number;
  /** 호출이 실패한 답변 수. 0 보다 크면 그 기간 값은 불완전하다 */
  failed: number;
};

export type Metrics = {
  /** 우리 브랜드가 언급된 답변 / 성공 답변 */
  exposure: number | null;
  /** 우리 브랜드 언급 수 / 추적 중인 모든 브랜드 언급 수 */
  mentionShare: number | null;
  /** 우리 브랜드가 언급된 답변에서의 순위 평균 */
  avgRank: number | null;
  /** 자사 도메인 인용 / 전체 인용 */
  ownCitationShare: number | null;
};

export type Overview = {
  period: Period;
  sample: Sample;
  metrics: Metrics;
  previous: { period: Period; sample: Sample; metrics: Metrics };
  byPlatform: { platform: Platform; sample: Sample; metrics: Metrics }[];
  /** 날짜별(주 시작일) 노출률 추이 */
  trend: { weekStart: string; answers: number; exposure: number | null }[];
};

export type PromptRow = {
  id: number;
  text: string;
  tags: string[];
  active: boolean;
  sample: Sample;
  exposure: number | null;
  citations: number;
  byPlatform: { platform: Platform; answers: number; exposure: number | null }[];
  /** 그 질문 답변들에서 언급이 가장 많은 브랜드. 동률이면 첫 등장이 빠른 쪽 */
  topBrand: { id: number; name: string; isOwn: boolean; mentions: number } | null;
};

export type AnswerDetail = {
  id: number;
  runId: number;
  platform: Platform;
  model: string;
  sampleNo: number;
  createdAt: string;
  text: string | null;
  error: string | null;
  mentions: { brandId: number; brandName: string; isOwn: boolean; rank: number }[];
  citations: { position: number; url: string; domain: string; title: string | null; type: string }[];
};

export type PromptDetail = { prompt: PromptRow; answers: AnswerDetail[] };

export type CitationsReport = {
  period: Period;
  totalCitations: number;
  domains: { domain: string; type: string; brandId: number | null; citations: number; answers: number }[];
  byType: { type: string; citations: number; share: number }[];
  /** 경쟁사 도메인은 인용됐는데 자사 도메인은 한 번도 없는 질문 */
  competitorOnlyPrompts: { id: number; text: string; competitorCitations: number }[];
};

export type TagRow = {
  tag: string;
  prompts: number;
  sample: Sample;
  exposure: number | null;
  ownCitationShare: number | null;
  /** 기준선(전체 값) 대비 사분면. 값이 없으면 null */
  quadrant: "strong" | "mentioned_not_cited" | "cited_not_mentioned" | "weak" | null;
};

export type TagsReport = {
  period: Period;
  baseline: { exposure: number | null; ownCitationShare: number | null };
  tags: TagRow[];
};

export type RunRow = {
  id: number;
  trigger: "schedule" | "manual";
  status: "queued" | "running" | "ok" | "partial" | "failed";
  startedAt: string;
  finishedAt: string | null;
  plannedCalls: number;
  doneCalls: number;
  error: string | null;
};
