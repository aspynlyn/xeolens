// xeolens /api/v1 응답 타입. 이 파일이 정본이고 서버도 여기서 가져다 쓴다.
// 바꿀 때는 필드 추가만 한다. 빼거나 뜻을 바꾸려면 v2 를 연다.
// 계산할 표본이 없으면 값은 null 이다(0 이 아니다).
// 다른 패키지를 가져오지 않는다(타입만 담은 독립 패키지).

export type Platform = "chatgpt" | "gemini" | "perplexity" | "claude";

export type Period = { siteId: number; from: string; to: string; platform: Platform | null };

export type Sample = {
  /** 성공한 답변 수(지표의 분모) */
  answers: number;
  /** 호출이 실패한 답변 수. 0 보다 크면 그 기간 값은 불완전하다 */
  failed: number;
  /** answers 가 기준(30) 미만이라 값이 크게 흔들릴 수 있다. DESIGN.md 5절 */
  lowSample: boolean;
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
  /** 추적 중인 브랜드(자사·경쟁사)별 값. 노출률 높은 순 */
  brands: BrandRow[];
  /** 직전 같은 길이 기간 대비 노출률 변화. 변화 폭(절댓값)이 큰 순, 비교할 수 없는 줄은 뒤 */
  changes: { prompts: ExposureChange[]; platforms: ExposureChange[]; brands: ExposureChange[] };
};

/** 기간 비교 한 줄. 노출률은 질문·플랫폼 줄이면 우리 브랜드, 브랜드 줄이면 그 브랜드 기준 */
export type ExposureChange = {
  /** 질문 id, 플랫폼 이름, 브랜드 id 를 문자열로 */
  id: string;
  label: string;
  exposure: number | null;
  previousExposure: number | null;
  /** exposure - previousExposure. 한쪽이 null 이면 null */
  delta: number | null;
  answers: number;
  previousAnswers: number;
  /** 두 기간 중 하나라도 표본이 기준 미만 */
  lowSample: boolean;
};

export type BrandRow = {
  id: number;
  name: string;
  isOwn: boolean;
  /** 그 브랜드가 언급된 답변 수(한 답변에서 브랜드는 한 번만 센다) */
  mentions: number;
  /** 그 브랜드가 언급된 답변 / 성공 답변 */
  exposure: number | null;
  /** 그 브랜드 언급 수 / 추적 중인 모든 브랜드 언급 수 */
  mentionShare: number | null;
  /** 그 브랜드가 언급된 답변에서의 순위 평균 */
  avgRank: number | null;
  /** 이 기간에 답변이 있는 플랫폼마다. answers 는 그 플랫폼 성공 답변 수 */
  byPlatform: { platform: Platform; answers: number; exposure: number | null }[];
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
  /** 출처에 경쟁사 사이트는 나왔지만 우리 사이트는 한 번도 나오지 않은 질문 */
  competitorOnlyPrompts: { id: number; text: string; competitorCitations: number }[];
  /** 직전 같은 길이 기간 대비 URL 별 인용 수 변화. 수가 같은 URL 은 빠진다. URL 은 저장된 그대로 비교한다 */
  urlShifts: { previousPeriod: Period; rows: UrlShift[]; total: number };
};

/** previousCitations 가 0 이면 이번에 처음, citations 가 0 이면 이번에 사라진 출처. 변화 폭 큰 순 최대 100줄 */
export type UrlShift = { url: string; domain: string; type: string; citations: number; previousCitations: number };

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
  /** 그 사이트만 물었으면 사이트 id, 켜진 사이트 전부면 null */
  siteId: number | null;
  trigger: "schedule" | "manual";
  status: "queued" | "running" | "ok" | "partial" | "failed";
  startedAt: string;
  finishedAt: string | null;
  plannedCalls: number;
  doneCalls: number;
  error: string | null;
};

// ---------- 설정 쓰기 API ----------

export type PromptOut = {
  id: number;
  siteId: number;
  text: string;
  tags: string[];
  active: boolean;
  source: "manual" | "template" | "generated";
  createdAt: string;
};

export type SiteOut = {
  id: number;
  name: string;
  /** 대표 주소. 질문 추천이 읽는 곳 */
  url: string | null;
  active: boolean;
};

export type BrandOut = {
  id: number;
  siteId: number;
  name: string;
  isOwn: boolean;
  aliases: string[];
  domains: string[];
  active: boolean;
};

export type DomainLabelOut = { domain: string; type: "media" | "social" | "commerce" | "other" };

export type SettingsOut = {
  /** 화면·API 로 키를 저장할 수 있는지(APP_SECRET 이 있는지) */
  appSecretOk: boolean;
  platforms: {
    platform: Platform;
    /** 키를 어디서 읽는지. 키 값은 내보내지 않는다 */
    /** gateway: AI 게이트웨이가 키를 들고 있고 이 도구는 게이트웨이 토큰만 보낸다 */
    keySource: "env" | "saved" | "gateway" | "none";
    model: string;
    modelSource: "env" | "saved" | "default";
  }[];
  samplesPerPrompt: number;
  scheduleIntervalHours: number;
  /** 정기 실행 시각(0~23). null 이면 간격만 본다 */
  scheduleHour: number | null;
  /** 시각을 셀 때 쓰는 시간대(worker 의 TZ 와 같게 둔다) */
  scheduleTimeZone: string;
  /** 환경 변수가 정해서 API 로 바꿔도 적용되지 않는 값 */
  envOverrides: { samplesPerPrompt: boolean; scheduleIntervalHours: boolean; scheduleHour: boolean };
  /** 질문 제안 지시문. null 이면 기본값을 쓴다 */
  suggestInstructions: string | null;
  defaultSuggestInstructions: string;
};

export type SuggestionsOut = {
  site: { url: string; title: string | null; description: string | null; headings: string[] } | null;
  /** 실제로 쓴 LLM. 쓰지 않았으면 null */
  usedPlatform: string | null;
  notes: string[];
  candidates: { text: string; tags: string[]; kind: string; source: "template" | "generated" }[];
  dropped: { text: string; reason: string }[];
};

// ---------- 사이트 진단 (DESIGN.md 4-2절) ----------

export type FindingResult = "pass" | "warn" | "fail" | "info";
export type GeoCheck =
  | "robots_txt"
  | "llms_txt"
  | "page_fetch"
  | "ai_crawler_access"
  | "snippet_controls"
  | "server_text"
  | "structured_data"
  | "content_dates"
  | "heading_structure";
export type SeoCheck = "seo_title" | "seo_description" | "seo_h1" | "seo_canonical" | "seo_internal_links";
export type AuditCheck = GeoCheck | SeoCheck;

export type AuditRow = {
  id: number;
  siteId: number;
  trigger: "schedule" | "manual";
  status: "queued" | "running" | "ok" | "partial" | "failed";
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
  rulesVersion: number;
  plannedPages: number;
  donePages: number;
};

export type AuditFindingOut = { check: AuditCheck; result: FindingResult; detail: Record<string, unknown> | null };

export type AuditPageOut = {
  id: number;
  url: string;
  finalUrl: string | null;
  statusCode: number | null;
  error: string | null;
  /** AI 답변에 인용된 적이 있는 페이지 */
  cited: boolean;
  /** robots.txt 가 이 도구를 막아 읽지 않음 */
  skipped: boolean;
  findings: AuditFindingOut[];
};

export type AuditReport = {
  audit: AuditRow;
  /** GEO 검사의 통과 / (통과 + 경고 + 실패). info 는 뺀다. 판정이 없으면 null */
  passRate: number | null;
  counts: Record<FindingResult, number>;
  /** SEO 기본 검사. 위 passRate·counts 와 섞지 않는다. SEO 검사가 없던 진단이면 passRate 가 null */
  seo: { passRate: number | null; counts: Record<FindingResult, number> };
  /** 직전에 끝난 진단(같은 규칙 판 기준이 아닐 수 있다) */
  previous: { id: number; passRate: number | null; seoPassRate: number | null } | null;
  checks: { check: AuditCheck; pass: number; warn: number; fail: number; info: number; passRate: number | null }[];
  /** 크롤러마다 막힌 페이지 수(ai_crawler_access 를 판정한 페이지 기준) */
  crawlers: { agent: string; platform: Platform; role: "search" | "user" | "training"; pages: number; blocked: number }[];
  sites: { host: string; findings: AuditFindingOut[] }[];
  pages: AuditPageOut[];
};
