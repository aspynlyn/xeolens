// 위생 감사의 수집과 판정이 주고받는 모양. DESIGN.md 4-4절.
import type { HygieneRule, HygieneState, HygieneSummary } from "../../metrics/types";
import type { RobotsFetch } from "../robots";

export type HygieneFacts = {
  contentType: string | null;
  /** 없으면 빈 문자열. 엔티티를 풀고 공백을 정리한 값 */
  title: string; description: string; canonical: string;
  ogTitle: string; ogDescription: string; ogImage: string;
  noindex: boolean;
  /** noindex 가 검색엔진 모두에게 한 말인지 헤더만으로 알 수 없다 */
  noindexUnclear?: true;
  robots: string;
  h1Count: number;
  lang: string;
  ldTypes: string[];
  /** 1차 페이지의 내부 링크(쿼리를 뗀 경로, 끝 슬래시 그대로). 2차는 빈 배열 */
  links: string[];
  /** 2차 페이지의 내부 링크. 따라가지 않으며, 이번에 못 본 대상을 가리는 데만 쓴다 */
  unfollowed?: string[];
  /** 끝 슬래시만 다른 주소도 링크돼 있는데 그쪽은 열리지 않을 때, 그 응답. 못 받았으면 statusCode 가 null */
  alias?: Pick<HygienePage, "statusCode" | "redirectUrl">;
  /** 사이트맵에 적힌 모양이 아니라 끝 슬래시만 다른 주소의 내용을 보았을 때, 사이트맵에 적힌 쪽의 응답 */
  listed?: Pick<HygienePage, "path" | "statusCode" | "redirectUrl">;
};
export type HygienePage = {
  path: string; url: string; pass: 1 | 2; lastmod: string | null;
  statusCode: number | null; redirectUrl: string | null;
  /** null 이 아니면 응답을 못 받은 것이다 */
  error: string | null;
  /** 주소 모양 하나만 막혔으면 statusCode 에 다른 모양의 응답이 남는다 */
  skippedByRobots: boolean;
  /** 응답을 받았으면 HTML 이 아니어도 있다. 못 받았거나 읽지 않았으면 null. 다만 다른 모양의 응답(alias, listed)은 받았으면 그것을 담는다 */
  facts: HygieneFacts | null;
};
export type ImageProbe = {
  status: number | null; contentType: string | null;
  /** false 면 판정하지 않는다(429, 내부 주소, 응답 없는 호스트의 나머지 이미지) */
  judged: boolean;
};
export type HygieneCrawl = {
  robots: RobotsFetch;
  lang: string | null;
  images: Record<string, ImageProbe>;
  /** 다른 호스트라 뺀 사이트맵 주소 수 */
  offHost: number;
  /** 쿼리만 달라 한 경로로 합친 사이트맵 주소 수 */
  merged: number;
  tooLong: number;
};
export type ExceptionRule = { id: number; rule: HygieneRule | "*"; path: string; until: string | null };
export type Baseline = {
  /** 그때 걸려 있던 것(new, open, carried) */
  findings: { rule: HygieneRule; scope: string; template: string; state: HygieneState; detail: string | null }[];
  /** 예외로 숨긴 것. 확인하지 못한 것을 넘기고, 공유 이미지가 걸린 위치와 폭 규칙이 걸려 있었는지를 기억하는 데 쓴다 */
  hidden: Baseline["findings"];
  sitemap: number;
  sitemapTop: Record<string, number>;
  /** 아래는 지난 감사가 확인하지 못한 것을 "새로 생김"으로 세지 않으려고 본다 */
  skippedRules: HygieneRule[];
  /** 1차 페이지가 링크했지만 상한 때문에 읽지 않은 대상(judge.ts 의 cutLinks) */
  uncrawled: string[];
  crawl: HygieneCrawl;
  /** 내용까지 읽은 페이지와 읽지 못한 페이지의 경로 */
  read: string[];
  unread: string[];
  /** unread 가운데 링크는 읽은 페이지 */
  linksOnly: string[];
  /** 읽은 페이지 가운데 끝 슬래시만 다른 주소의 응답은 못 받았거나 묻지 않은 것 */
  unreadForms: string[];
  /** 열렸던 주소(url). 내용을 판정하지 못한 페이지도 든다 */
  opened: string[];
  /** 응답 상태를 받은 경로. 5xx·403 이나 noindex 를 몰라 내용을 못 읽은 페이지도 든다 */
  answered: string[];
  /** 2차 페이지가 링크한 경로. 그때는 따라가지 않았다 */
  unfollowed: string[];
  /** 이번에 못 본 페이지를 그때까지 마지막으로 읽었을 때의 기록(recall.ts) */
  recalled: HygienePage[];
  /** 요약의 같은 이름 */
  lostPages: string[];
  lostSources: string[];
};
export type HygieneInput = {
  base: string; homePath: string; startedAt: Date;
  /** YYYY-MM-DD, 프로세스 TZ */
  runDate: string;
  crawl: HygieneCrawl;
  pages: HygienePage[];
  baseline: Baseline | null;
  /** 켜진 것만, id 순 */
  exceptions: ExceptionRule[];
};
export type JudgedFinding = {
  rule: HygieneRule; scope: string; template: string; state: HygieneState; detail: string | null;
};
export type HygieneResult = { findings: JudgedFinding[]; summary: HygieneSummary };
