# xeolens 설계 v1

AI 답변 엔진(ChatGPT·Gemini·Perplexity·Claude)이 우리 브랜드를 얼마나 언급하고, 어느 사이트를 인용하는지 정기적으로 재는 셀프호스팅 오픈소스 도구.

- 상태: v1 기능 완료, 공개 준비 (2026-11-24)
- 이름 `xeolens`: xEO(SEO·GEO·AEO 등 모든 *EO) + lens.
- 라이선스: MIT

## 0. 배경

- 목표 사용감: `docker compose up` 하면 뜨고, 브라우저에서 API 키를 넣으면 분석이 나온다.
- SEO 지표는 어느 도구나 비슷하다. 이 도구는 AI 답변 추적과, 그 답변에 우리 사이트가 인용될 수 있는지 보는 사이트 진단에 집중한다. SEO 는 페이지에서 규칙으로 바로 알 수 있는 항목만 본다.
- 셀프호스팅이라 답변 원문과 지표가 내 DB 에 남는다. 판정 규칙과 계산식은 공개돼 있다.

## 1. 원칙

- 다른 서비스의 화면·API 를 긁거나 역설계하지 않는다. 다른 제품의 문구, 화면 디자인, 수치, 결과물을 코드·문서·시드 데이터에 넣지 않는다.
- 지표 정의, 계산식, 화면 구성, 문구는 모두 새로 만든다.
- 실제 회사의 질문·경쟁사·수집 결과를 레포에 넣지 않는다. 예시는 가상의 이름을 쓴다.

## 2. 범위

### v1에 넣는 것
- 등록한 질문을 3개 플랫폼 API에 정기적으로 묻고 답변을 저장
- 답변에서 브랜드 언급과 인용 출처 추출
- 지표 계산(SQL 뷰)과 HTTP API(읽기 + 설정 쓰기)
- 단순한 자체 UI: 설정, 질문 관리, 브랜드 개요, 질문별, 인용 출처, 태그별 비교, 실행 기록
- 질문 제안: 회사 정보로 추적할 질문 후보를 만들어 주고, 사람이 골라 저장(4-1절)
- 사이트 진단: 자사 사이트를 읽어 AI 검색이 읽고 인용할 수 있는지 규칙으로 판정(4-2절)
- 위생 감사: 사이트맵 전체를 읽어 제목·링크·대표 주소·공유 정보의 문제를 찾고, 지난 감사 이후 새로 생긴 것을 가려냄(4-4절)
- 사이트: 같은 회사의 웹사이트 여러 개(소비자용, 창업 문의 등)를 한 설치에서 따로 잰다(4-3절)

### v1에서 빼는 것
- 키워드 순위와 백링크. 전문 도구가 이미 하는 일이다. (SEO 검사를 전부 뺀다던 2026-11-24 결정을 2026-12-21 에 바꿨다. 진단이 읽는 페이지의 기본 항목은 4-2절, 제목·설명 길이와 사이트맵 전수 검사는 4-4절에 넣는다)
- 검색 실적(서치콘솔 등의 클릭·검색어·색인) 수집
- LLM 이 써 주는 개선 제안
- pgvector, 임베딩 (v2 후보: 비슷한 질문 묶어 태그 추천, 같은 질문의 답변 변화량, 경쟁사 인용 페이지와 비슷한 우리 페이지 찾기). 답변 원문을 다 저장하므로 나중에 채워 넣을 수 있다.
- 구글 AI 개요, 네이버 AI 브리핑 수집. 공식 API 가 없어 외부 SERP API 나 직접 크롤링이 필요하다. 지원 업체·가격·약관을 조사한 뒤 v2 에서 다시 본다(2026-11-23 보류).
- 다른 DB(SQLite·MySQL) 지원
- MCP 서버(v2 후보): 이미 띄운 xeolens 에 AI 가 붙어 "이번 주 노출률", "우리 사이트가 출처에 없는 질문" 같은 걸 대화로 묻게 한다. `/api/v1` 를 감싸기만 하면 된다.
- 다중 사용자, 로그인 (v1은 단일 워크스페이스, API는 토큰). 사이트별 접근 권한도 없다
- 사이트끼리 나란히 비교하는 화면, 사이트별로 다른 표본 수·실행 일정(2026-12-11 보류)

## 3. 수집

공식 API만 쓴다. 웹 검색(그라운딩)을 켠 상태로 묻는다.

| 플랫폼 | 호출 | 인용을 얻는 곳 | 기본 모델 |
|---|---|---|---|
| ChatGPT | `POST /v1/responses` + `{"type":"web_search"}` | `output[].content[].annotations` 의 `url_citation` | `gpt-6-luna` |
| Gemini | `generateContent` + `{"google_search":{}}` | `groundingMetadata.groundingChunks[].web`. 주소가 리다이렉트 URL 이라 실제 URL 로 풀어서 저장(못 풀면 원래 주소 그대로) | `gemini-3.5-flash-lite` |
| Perplexity | `POST /v1/agent` + `{"type":"web_search"}`, `effort` | 본문 표시 `[1]`·`[web:1]` 가 가리키는 `search_results`. 검색만 하고 인용 안 한 결과는 넣지 않는다 | effort `fast` |
| Claude | `POST /v1/messages` + `{"type":"web_search_20250305","max_uses":5}`, effort `low`. 첫 요청은 `tool_choice` 로 검색을 한 번 시킨다(자동이면 Haiku 가 검색 없이 답해 인용이 빈다, 2026-12-07 확인). `pause_turn` 이면 받은 내용을 돌려보내 최대 3번 이어 받는다. `refusal` 은 실패로 남긴다 | 마지막 검색 결과 뒤 `text` 블록의 `citations` 중 `web_search_result_location`. 검색 결과 목록만 있고 인용 안 한 곳은 넣지 않는다 | `claude-haiku-5-5` |

- 필드와 모델은 2026-11-23 공식 문서로 확인했다(Claude 는 2026-12-01). Perplexity 는 Sonar Chat Completions 지원이 2026-09-27 끝나 Agent API 로 바꿨다.
- Perplexity 는 `PERPLEXITY_API=chat` 이면 Sonar 채팅(`POST /chat/completions`, 기본 모델 `sonar`)으로 묻는다. 채팅만 받는 게이트웨이(Bifrost)를 거칠 때 쓴다. 인용은 본문 `[n]` 이 가리키는 `search_results` 의 n 번째(없으면 `citations` 의 n 번째)만 남긴다. Agent API 와 같은 기준이다. 2026-12-01 라우터로 확인했고, 채팅 방식 지원이 끝났다던 앞의 메모와 달리 지금도 출처까지 온다.
- Claude 웹 검색은 기본 도구(`web_search_20250305`)를 쓴다. 모든 모델·플랫폼에서 되고, 동적 필터링 판처럼 코드 실행을 거치지 않는다.
- 모델은 환경 변수(`OPENAI_MODEL` 등) > 설정(`model.<플랫폼>`) > 기본값 순으로 정한다.
- 일시 오류(429, 5xx, 네트워크)는 한 번 더 시도한다. 호출 하나의 제한 시간은 120초.
- `*_BASE_URL` 로 주소를 바꿀 수 있다(프록시, 개발용 `scripts/fake-ai-server.ts`).
- AI 게이트웨이: `AI_GATEWAY_URL` 을 주면 그 플랫폼들(`AI_GATEWAY_PLATFORMS`, 기본 전부)은 진짜 키 대신 `AI_GATEWAY_TOKEN` 을 보내고 게이트웨이 주소로 부른다. 키를 한곳(게이트웨이)에 모아 두고 여러 도구가 같이 쓰게 하려는 것이다.
  - 저장된 키·`*_API_KEY` 는 쓰지 않는다. 진짜 키가 게이트웨이로 흘러가지 않게 한다.
  - 게이트웨이는 원래 API 를 그대로 넘겨야 한다. 응답 형식을 바꾸면 인용을 못 뽑는다.
  - 플랫폼별 `*_BASE_URL` 이 게이트웨이 주소보다 우선한다(게이트웨이가 경로를 나눌 때).
  - 토큰 없이 URL 만 주거나 모르는 플랫폼을 적으면 설정을 읽을 때 오류로 멈춘다.
  - `AI_GATEWAY_TOKEN_HEADER` 를 주면 토큰을 플랫폼 기본 헤더 대신 그 헤더 하나로 보낸다(예: Bifrost 의 `x-bf-vk`). 헤더 이름에 쓸 수 없는 글자가 있으면 멈춘다.
  - 환경 변수로만 정한다. 화면은 켜짐 여부와 플랫폼별로 실제 부르는 주소만 보여준다. v1 화면에는 로그인이 없어서, 화면에서 주소를 바꿀 수 있으면 토큰과 질문을 아무 서버로나 보내게 만들 수 있다(2026-11-27 결정).

- **근사치라는 점을 화면에 쓴다.** API 답변은 사람이 앱에서 받는 답변과 같지 않다. 이 도구가 재는 건 "같은 질문을 API로 했을 때의 노출"이다.
- **표본**: 같은 질문도 매번 답이 다르다. 실행 한 번에 질문 x 플랫폼마다 N번(기본 3) 묻는다. 지표 옆에 표본 수를 같이 보여준다.
- **실패는 드러나게**: 호출이 실패하면 `answers.error` 에 남기고, 그 실행을 `partial`/`failed` 로 표시한다. 빠진 값을 0으로 채우지 않는다(null + 불완전 표시).
- **비용 미리보기**: 설정 화면에 "1회 실행 = API 호출 몇 번"(질문 수 x 플랫폼 수 x N)을 보여준다.
- **주기**: 기본 주 1회(`SCHEDULE_INTERVAL_HOURS`, 0 이면 끔). `SCHEDULE_HOUR`(0~23, `TZ` 기준)를 주면 간격을 일 단위로 올려 그날 그 시각 이후에 넣는다. 사람이 안 쓰는 새벽에 돌려 배포와 겹치지 않게 하려는 것이다. 마지막 실행과 날짜가 며칠 바뀌었는지로 세므로, 지난번이 늦게 돌았어도 다음은 다시 정한 시각으로 돌아온다. 켜진 질문이 없으면 정기 실행을 넣지 않는다(막 설치한 상태에서 실패 기록이 쌓이지 않게). 수동 실행 버튼도 둔다.
- **실행 큐**: 실행 요청은 `runs` 에 `queued` 로 들어가고, worker 가 하나씩 가져가 처리한다. 정기 실행, 수동 버튼, 외부 cron(`POST /api/v1/runs`, 3단계) 모두 같은 길을 탄다. worker 가 죽어 `running` 으로 남은 실행은 다음 시작 때 `failed` 로 닫는다.
- **알림**: `AUDIT_WEBHOOK_URL` 을 주면 실행이 끝날 때마다(실패 포함) 사이트별 지표를 한 글로 보낸다. 같은 방식(정기·수동)·같은 대상으로 답변을 받은 바로 앞 실행과 견준다. 기간이 아니라 실행 하나의 값이라 개요 화면의 7일 값과 다를 수 있다. 보내기 전에 worker 가 죽었을 때와 못 보냈을 때의 처리는 위생 감사 알림(4-4절)과 같고, 실행 기록 화면에 남는다. 오류 문구에는 답변 원문이 든 쿼리 인자를 넣지 않는다.
- **다시 판정**: 별칭을 고친 뒤 `pnpm cli rejudge` 로 저장된 답변 전체의 언급을 다시 계산한다.

## 4. 판정 규칙 (결정적)

같은 답변이면 언제 다시 돌려도 결과가 같아야 한다. 그래서 언급 판정에 LLM 을 쓰지 않는다.

- **브랜드 언급**: 브랜드별 별칭 목록으로 문자열 매칭. 대소문자·공백·전각 문자는 정규화한 뒤 비교한다.
- **첫 등장 위치**: 정규화한 답변 안에서 그 브랜드 별칭이 처음 나온 글자 위치.
- **경계**: 영문·숫자 별칭은 단어 경계를 본다("lg" 가 "blog" 에서 안 잡히게). 한글 별칭은 조사가 붙으므로 경계를 보지 않는다.
- **겹침**: 별칭끼리 겹치면 더 긴 쪽이 그 자리를 가져간다.
- **순위**: 한 답변 안에서 언급된 브랜드를 첫 등장 위치 순으로 1, 2, 3...
- **인용 중복**: 한 답변 안에서 같은 URL 은 한 번만 센다(처음 나온 자리). 플랫폼이 같은 출처를 여러 번 돌려줘도 인용 수가 부풀지 않게 한다.
- **인용 도메인**: URL 에서 호스트를 뽑고 `www.` 를 떼어 정규화. 브랜드의 도메인 목록과 맞으면 그 브랜드로 묶는다.
- **도메인 유형**(화면 이름: 인용 사이트 분류): 자사 / 경쟁사 / 매체(뉴스·위키) / 소셜(블로그·커뮤니티) / 커머스(쇼핑몰) / 기타. 자사·경쟁사는 브랜드 설정에서, 나머지는 `domain_labels`(사용자 지정 + 기본 목록)에서 정한다.

## 4-1. 질문 제안 (화면 이름: 질문 추천)

처음 쓰는 사람이 질문을 수십 개 직접 쓰지 않아도 결과를 보게 한다. 판정과 달리 여기서는 LLM 을 쓴다. 저장 전에 사람이 고르므로 지표의 결정성과 부딪치지 않는다.

- 입력: 회사 이름, 웹사이트, 업종, 경쟁사(직접 입력). 회사·경쟁사는 브랜드로 저장된다.
- 근거: 웹사이트 첫 페이지에서 제목, 설명(meta description), 대제목만 읽는다. 읽은 내용은 화면에 그대로 보여준다.
- 만드는 방법 두 가지
  - 틀(템플릿): 키 없이 업종·경쟁사 이름을 끼워 만든다. LLM 을 안 쓰거나 실패했을 때만 쓴다(업종 이름에 따라 문장이 어색할 수 있다).
  - LLM: 키가 있는 플랫폼 하나로 한 번 묻는다(웹 검색 없이). 지시문은 레포에 공개하고 설정에서 바꿀 수 있다.
- 거르는 규칙(코드로 강제)
  - 우리 브랜드 별칭이 들어간 질문은 버린다. 이름을 넣고 물으면 노출률이 부푼다.
  - 경쟁사 이름은 비교형 질문에서만 허용한다.
  - 이미 있는 질문과 같으면(정규화 비교) 버린다.
- 태그는 질문마다 1~2개, 전체에서 소수로 모이게 한다(태그 사분면이 읽히도록).
- 후보는 체크해서 고친 뒤 저장한다. 저장 전에는 아무것도 들어가지 않는다.
- 저장한 질문은 출처(`manual`·`template`·`generated`)를 남긴다.

## 4-2. 사이트 진단 (결정적)

AI 답변 엔진이 자사 페이지를 읽고 인용할 수 있는지 본다. LLM 을 쓰지 않는다. 페이지에서 뽑은 사실(`audit_pages.facts`)과 판정(`audit_findings`)을 나눠 저장해서, 기준을 바꾸면 다시 읽지 않고 재판정한다(`pnpm cli rejudge-geo <id>`, 판은 `site_audits.rules_version`).

읽는 범위와 순서
- 켜진 자사 브랜드의 도메인(하위 도메인 포함) 안에서만 읽는다. 리다이렉트로 밖에 닿으면 그 페이지는 읽지 않는다.
- AI 답변에 인용된 자사 페이지(많이 인용된 순, 최대 절반) → 첫 페이지(`AUDIT_START_URLS` 로 바꿀 수 있음) → 사이트맵(robots.txt 의 Sitemap, 없으면 /sitemap.xml, index 는 5개까지) → 읽으며 찾은 같은 사이트 링크. 합쳐서 `AUDIT_MAX_PAGES`(기본 50)까지.
- 한 번에 하나씩, `AUDIT_DELAY_MS`(기본 500) 간격. robots.txt 가 이 도구(`xeolens`, 없으면 `*`)를 막은 페이지는 읽지 않고 그렇게 기록한다.
- 서버가 준 HTML 만 본다. 자바스크립트는 돌리지 않는다(AI 크롤러 대부분이 그렇다). 이미지·PDF 등은 건너뛴다.
- 정기 실행과 같은 주기로 돌고(자사 도메인이 있을 때), `pnpm cli audit` 이나 API 로도 넣는다.

robots.txt 는 RFC 9309 대로 해석한다. 이름이 맞는 그룹을 합치고 없으면 `*`, 가장 긴 규칙이 이기고 같으면 allow, 4xx 면 모두 허용, 5xx·연결 실패면 모두 막힘.

AI 크롤러(`src/geo/robots.ts`): 역할에 따라 무게가 다르다.

| 역할 | 크롤러 | 막혔을 때 |
|---|---|---|
| search: 답변에 인용할 색인 | OAI-SearchBot, Googlebot, PerplexityBot, Claude-SearchBot | 실패 |
| user: 물었을 때 그 자리에서 읽음 | ChatGPT-User, Perplexity-User, Claude-User | 경고 |
| training: 모델 학습 | GPTBot, Google-Extended, ClaudeBot | 판정 없이 보여만 준다(막는 것도 정당한 선택) |

검사(`src/geo/checks.ts`). 결과는 pass·warn·fail·info.

| 검사 | 단위 | 기준 |
|---|---|---|
| `robots_txt` | 사이트 | 읽힘 pass, 4xx info(모두 허용), 5xx·실패 fail |
| `llms_txt` | 사이트 | 있는지만 info. 점수에 넣지 않는다 |
| `page_fetch` | 페이지 | 200 HTML pass. 그 밖의 응답·연결 실패 fail(나머지 검사 안 함). robots 로 건너뜀·HTML 아님 info |
| `ai_crawler_access` | 페이지 | 위 표. robots 로 건너뛴 페이지도 판정한다 |
| `snippet_controls` | 페이지 | meta robots·googlebot·X-Robots-Tag 에 noindex, none, nosnippet, max-snippet:0 이 있으면 fail |
| `server_text` | 페이지 | 본문(script·style 등 뺌) 400자 이상 pass, 100자 이상 warn, 그 밖 fail. 빈 앱 뿌리면 detail 에 표시 |
| `structured_data` | 페이지 | JSON-LD 없음 warn, 깨진 블록 있음 fail, 그 밖 pass. 종류를 detail 에 |
| `content_dates` | 페이지 | JSON-LD datePublished·dateModified, article:*_time 등 meta, `<time datetime>` 중 하나면 pass, 없으면 warn |
| `heading_structure` | 페이지 | 본문 1000자 이상인 페이지만. H2·H3 가 있으면 pass, 없으면 warn |

SEO 기본 검사. 같은 페이지에서 뽑은 사실로 판정하고, 통과율은 GEO 와 섞지 않고 따로 낸다(섞으면 사이트가 그대로여도 점수가 바뀌어 지난 진단과 비교할 수 없다). 200 HTML 이 아닌 페이지와 noindex 페이지는 보지 않는다. 이 검사가 생기기 전 진단은 사실이 없어 재판정해도 null 이다.

| 검사 | 기준 |
|---|---|
| `seo_title` | 없음 fail, 다른 페이지와 같음 warn |
| `seo_description` | 없음 warn, 다른 페이지와 같음 warn |
| `seo_h1` | 하나도 없음 warn |
| `seo_canonical` | 자기 자신 pass. 없음·다른 호스트 warn. 주소가 여러 개이거나 잘못됨, 4xx·5xx 페이지를 가리킴 fail. 같은 호스트의 다른 페이지 info |
| `seo_internal_links` | 이번 진단이 읽은 페이지로 가는 링크만 본다. 404·410 이 있으면 fail. 확인한 링크가 없으면 판정하지 않는다 |

- 중복은 이번 진단에서 읽은 페이지끼리만 견준다. 다른 주소를 대표로 지정한 변형 페이지는 뺀다.
- canonical 은 HTML 의 link 태그만 본다. HTTP Link 헤더로 준 것은 보지 못한다.

- 진단 상태: 읽은 페이지가 없으면 failed, 연결 실패가 있으면 partial, 그 밖 ok. 페이지가 404·500 인 건 진단 실패가 아니라 그 페이지의 `page_fetch` fail 이다.

## 4-3. 사이트

같은 회사라도 도메인과 손님이 다른 웹사이트가 여럿일 수 있다(소비자용, 가이드, 창업 문의 등). 질문, 경쟁사, 자사 도메인이 사이트마다 다르므로 한 묶음으로 세면 숫자가 섞인다. 그래서 한 설치 안에 사이트를 여러 개 둔다(2026-12-11 결정). 회사마다 설치를 하나씩 띄우는 것보다 주소·로그인·DB 가 하나라 운영이 쉽다.

- 사이트마다 따로: 브랜드(자사·경쟁사, 별칭, 도메인), 질문, 사이트 진단. 같은 이름의 브랜드(예: 우리 회사)도 사이트마다 한 줄씩 둔다.
- 다 같이: API 키, 모델, 표본 수, 실행 일정, 질문 추천 지시문, 인용 사이트 분류(`domain_labels`).
- 판정: 답변은 그 질문이 속한 사이트의 브랜드로만 판정한다. 다른 사이트의 경쟁사가 답변에 나와도 세지 않고, 다른 사이트의 자사 도메인이 인용돼도 자사로 보지 않는다.
- 지표: 늘 한 사이트 안에서만 센다.
- 실행: 정기 실행은 켜진 사이트의 켜진 질문을 한 번에 묻는다. 수동 실행은 사이트 하나만 고를 수 있다(새 사이트 질문만 바로 돌려 볼 때 비용을 아낀다). 사이트 진단은 사이트마다 따로 넣는다.
- 고르기: API 는 `site`(사이트 id)를 받는다. 안 주면 켜진 사이트가 하나일 때만 그 사이트로 보고, 둘 이상이면 400 이다. 엉뚱한 사이트 숫자가 조용히 나가는 것을 막는다. 사이트가 하나인 설치는 지금까지와 똑같이 쓴다.
- 사이트는 지우지 않고 끈다. 끈 사이트는 정기 실행에서 빠지고 지난 숫자는 남는다.
- 사이트 칸이 생기기 전 데이터는 마이그레이션이 만든 첫 사이트(이름·주소는 자사 브랜드에서)로 옮긴다.

## 4-4. 위생 감사 (결정적)

사이트맵의 모든 페이지를 읽어 제목·설명·대표 주소·링크·공유 정보의 문제를 찾고, 지난 감사와 견줘 새로 생긴 것을 가려낸다. 사이트 진단(4-2절)은 "AI 가 읽고 인용할 수 있나"를 표본으로 재고, 이 감사는 "지난번 이후 망가진 페이지가 있나"를 전수로 본다(2026-12-21 추가). LLM 을 쓰지 않는다.

- 사이트 진단 한 번(`site_audits`)에 이어서 도는 둘째 단계다. 버튼, 정기 실행, API 요청, 이력 번호가 같다. 진단 결과가 먼저 나오고, 감사가 실패해도 진단 상태는 그대로다. `hygiene_runs` 줄은 진단보다 먼저 만들어, 둘 사이에 worker 가 죽어도 다음 시작 때 실패로 닫고 알린다.
- 표를 따로 둔다. 통과율에는 넣지 않는다. 섞으면 지난 진단과 비교할 수 없다.
- 진단처럼 사실(`hygiene_pages.facts`, `hygiene_runs.crawl`)과 판정(`hygiene_findings`)을 나눠 저장한다. `pnpm cli rejudge-geo <id>` 가 둘 다 다시 판정한다. 비교 대상은 그때 저장한 감사 그대로 쓰고, 예외는 지금 켜진 것을 쓴다.

### 읽는 범위와 순서

- 감사할 주소: 사이트의 대표 주소(`sites.url`), 없으면 첫 자사 도메인(먼저 등록한 브랜드의 것). 리다이렉트를 따라간 origin 하나만 본다. 자사 도메인이 아니면 멈춘다.
- 1차: 사이트맵의 모든 페이지. robots.txt 의 Sitemap 줄(같은 origin), 없으면 /sitemap.xml. index 는 끝까지 따라간다. 2차: 1차 페이지가 링크했지만 사이트맵에 없는 내부 페이지(robots.txt 의 `*` 가 막은 곳은 따라가지 않는다). 다만 `*` 가 막아도 이 도구 몫 규칙이 허용해 1차에서 읽은 페이지로 가는 링크는 고아·링크 규칙에 센다. 이미지·글꼴·PDF·동영상처럼 페이지일 수 없는 주소로 가는 링크는 세지 않는다. 다만 사이트맵에 있는 주소면 센다. `next.js`, `robots.txt` 처럼 끝나는 문서 페이지가 있어 글로 된 형식(js, txt, xml 등)은 페이지로 본다.
- 2차 페이지의 링크는 따라가지 않는다. 대신 무엇을 링크했는지 적어 두어, 그 페이지를 사이트맵에 넣었을 때 거기서 처음 드러난 묵은 문제를 새로 생김으로 세지 않는다.
- 합쳐서 `AUDIT_HYGIENE_MAX_PAGES`(기본 2000)까지. 0 이면 감사를 끈다. 사이트맵만으로 넘으면 그 자리에서 멈추고 남은 사이트맵은 받지 않는다. 잘린 사이트맵으로는 판정할 수 없다.
- 한 번에 하나씩, `AUDIT_DELAY_MS` 간격. 다시 묻기, 시작 주소 확인, 공유 이미지의 리다이렉트와 GET 다시 묻기도 이 간격을 지킨다. 페이지는 45초, 사이트맵은 그때그때 만드는 사이트가 있어 90초까지 기다린다. robots.txt 가 이 도구를 막은 페이지는 읽지 않고 "판정 못 함"으로 남긴다. 리다이렉트는 따라가지 않고 응답 그대로 적는다. 끝 슬래시만 바꾸는 리다이렉트만 예외다(아래). 그것도 슬래시가 없는 모양과 하나 붙은 모양까지만 따라간다. 슬래시를 계속 붙이는 잘못된 설정에서 한 페이지를 수천 번 묻지 않게 한다.
- 5xx·무응답은 한 번, 429 는 두 번까지 기다렸다 다시 요청한다. 끝까지 응답을 못 받은 페이지가 3개와 2% 중 큰 쪽을 넘으면 멈춘다(1차와 2차를 따로 센다).
- robots.txt 가 5xx·연결 실패이거나 끝까지 429 이거나, 사이트맵을 하나라도 못 읽거나(닫는 태그 없이 끊긴 것 포함), 사이트맵에 페이지가 없으면 멈춘다.
- 비교 키는 끝 슬래시를 뗀 경로다. 쿼리는 `?page=N` 만 남긴다. 요청은 쿼리까지 적힌 그대로 한다. 쿼리를 떼면 쿼리가 있어야 열리는 멀쩡한 페이지가 404·3xx 로 걸린다. 한 경로에 쿼리가 여럿이면 하나만 요청한다: 사이트맵에 적힌 것(여럿이면 첫 번째), 사이트맵에 없으면 쿼리 없는 링크, 그것도 없으면 글자 순서로 앞선 것. 링크에 적힌 쿼리는 robots.txt 가 이 도구에 허용한 것을 먼저 고른다. 고른 주소가 막혀 있으면 읽지 않고 "판정 못 함"으로 남긴다. 한 페이지가 끝 슬래시만 다른 두 주소로 링크돼 있거나, 한 주소가 끝 슬래시만 다른 주소로 넘기면 그쪽도 요청해, 열리는 쪽의 내용과 링크를 본다. 링크에 적힌 모양이 열리지 않으면 그 응답을 링크 규칙에 쓴다. 사이트맵 주소가 열리지 않으면 그 응답은 사이트맵 규칙(`sitemap_url_*`)에만 쓴다. 넘긴 쪽을 읽지 않고 3xx 를 "페이지가 옮겼다"로 보면, 그대로인 페이지의 문제가 해소로 보였다가 사이트맵을 고치면 새로 생김으로 돌아온다. 열리는 쪽이 없는데 한쪽을 못 읽었으면(robots.txt 가 막은 것 포함) 그 페이지는 못 읽은 것이다.
- 태그는 앞에서부터 차례로 읽는다(`src/geo/hygiene/html.ts`). 사이트 진단의 정규식 추출은 통과율이 달라지지 않게 그대로 두었다. 그래서 `<svg-icon>` 같은 요소가 있는 페이지는 두 결과가 다를 수 있다. noscript·svg 안의 제목·메타·h1 은 세지 않지만 링크는 센다. 받은 HTML 에 있는 링크라 빼면 대체 링크로만 닿는 페이지가 고아로 잘못 걸린다. 문서가 적은 문자셋(EUC-KR 등)으로 푸는 것도 위생 감사만 한다. HTML 표준대로 BOM 이 있으면 헤더보다 BOM 을 따른다. 헤더에 문자셋이 없거나 모르는 이름(`MS949` 등)이면 HTML 표준대로 meta 를 따른다. 앞 1024바이트에 meta 가 없으면 브라우저처럼 body 가 시작하기 전의 meta 를 따른다. meta 에 UTF-16 이라고 적힌 문서는 HTML 표준대로 UTF-8 로 읽는다. 주석은 `-->` 와 `--!>` 어느 쪽으로도 닫힌다.
- noindex 는 모두에게 또는 googlebot 에게 준 것만 센다. X-Robots-Tag 헤더가 여러 개면 `fetch` 가 쉼표로 이어 주므로 `bingbot: nofollow, noindex` 의 noindex 가 누구에게 한 말인지 알 수 없다. 이런 페이지는 "판정 못 함"으로 둔다.
- og:image 는 열리는지만 확인한다. 주소가 페이지 내용에서 오므로 내부망 주소로는 요청하지 않는다(사이트 자신의 origin 은 예외). 확인할 때 이름 풀이와 요청이 따로라 DNS rebinding 까지 막지는 못한다. 한 호스트에서 응답 없는 이미지가 4장 나오면 그 호스트의 나머지는 묻지 않고 확인하지 못한 것으로 둔다. 한 장에 90초까지 걸려서 다 물으면 worker 가 몇 시간씩 묶인다.

상태: 멈추면 failed, 판정 못 한 페이지나 상한 때문에 읽지 않은 링크가 있으면 partial, 그 밖 ok.

### 규칙

"내용 페이지"는 200, HTML, noindex 아님, `?page=N` 아님을 모두 만족하는 페이지다. 표시폭은 한글 등 넓은 글자를 2, 나머지를 1 로 센다.

| 규칙 | 등급 | 조건 |
|---|---|---|
| `sitemap_size_drop` | 오류 | 사이트맵 페이지 수가 비교 대상의 80% 미만 |
| `robots_txt_no_sitemap` | 오류 | robots.txt 에 이 origin 의 Sitemap 줄이 없음 |
| `sitemap_url_not_200` | 오류 | 사이트맵 페이지의 응답이 2xx·3xx 가 아님 |
| `sitemap_url_redirect` | 오류 | 사이트맵 페이지가 3xx |
| `sitemap_url_disallowed` | 오류 | 사이트맵 페이지를 robots.txt 의 `*` 그룹이 막음 |
| `noindex_in_sitemap` | 오류 | 사이트맵 페이지가 200 인데 noindex |
| `sitemap_lastmod_missing` | 경고 | lastmod 가 없거나 날짜가 아님 |
| `sitemap_lastmod_future` | 경고 | lastmod 가 감사 시작보다 24시간 넘게 미래 |
| `sitemap_missing_for_linked` | 경고 | 링크된 내용 페이지가 사이트맵에 없음(`*` 가 막은 것은 뺌) |
| `orphan_no_inbound` | 오류 | 색인되는 사이트맵 페이지로 오는 다른 사이트맵 페이지의 링크가 0. 늘 못 읽는 사이트맵 페이지가 있으면 그 수를 내용에 적음 |
| `link_target_broken` | 오류 | 내부 링크 대상의 응답이 2xx·3xx 가 아님. 대상마다 한 건 |
| `link_target_redirect` | 경고 | 내부 링크 대상이 3xx. 대상마다 한 건 |
| `title_missing`, `desc_missing` | 오류 | 비었음 |
| `title_default_fallback` | 오류 | 첫 페이지 제목과 같음 |
| `desc_default_fallback` | 경고 | 첫 페이지 설명과 같음 |
| `title_duplicate`, `desc_duplicate` | 경고 | 내용 페이지 둘 이상이 같은 값을 씀. 설명은 첫 페이지와 같은 것을 뺌 |
| `title_width_long` | 참고 | 표시폭 60 초과. 한번 걸리면 56 이하여야 풀림 |
| `title_width_short` | 경고 | 16 미만. 20 이상이어야 풀림 |
| `desc_width_long` | 참고 | 160 초과. 150 이하여야 풀림 |
| `desc_width_short` | 경고 | 50 미만. 56 이상이어야 풀림 |
| `canonical_missing` | 오류 | 없음 |
| `canonical_bad_host` | 오류 | 다른 origin 이거나 잘못된 주소. 이때 아래 둘은 보지 않음 |
| `canonical_not_self` | 오류 | 같은 origin 의 다른 페이지 |
| `canonical_to_non200` | 오류 | 가리키는 페이지의 응답이 200 이 아님 |
| `h1_missing` / `h1_multiple` | 경고 / 참고 | 0개 / 2개 이상 |
| `html_lang_missing` | 경고 | html lang 이 비었거나, 사이트 언어(`sites.lang`)로 시작하지 않음. 사이트 언어를 비우면 있는지만 봄 |
| `og_title_missing` | 경고 | og:title 이나 og:image 가 비었음 |
| `og_fallback_on_content` | 경고 | og:title 이 첫 페이지와 같음 |
| `og_image_broken` | 오류 | 이미지 응답이 200 이 아니거나 이미지 형식이 아님. 이미지마다 한 건 |
| `structured_data_missing` | 참고 | 같은 틀(5쪽 이상)의 80% 이상에 있는 JSON-LD 종류가 없음. 읽다가 못 읽게 된 페이지는 그 종류가 없는 것으로 침 |

- 제목부터 구조화 데이터까지는 내용 페이지만 본다.
- 틀은 경로 모양으로 묶는다. 같은 자리에 형제가 8개 이상이면 그 자리를 변수로 본다(첫 칸은 묶지 않는다).
- 기준은 `src/geo/hygiene/rules.ts`, `judge.ts` 에 있고 판은 `hygiene_runs.rules_version` 이다.

### 지난 감사와 비교

- 비교 대상: 같은 사이트, 같은 origin 의 ok·partial 감사 가운데 48시간 넘게 앞선 가장 최근 것. 없으면 가장 오래된 것. 고치고 바로 다시 돌려도 "새로 생김"이 묻히지 않는다. 정기 감사는 앞 정기 감사가 48시간 안이어도 그것과 견준다. 매일 돌 때 48시간만 보면 하루씩 건너 두 줄로 갈라져, 같은 변화를 이틀 잇달아 새로 생김으로 알리고 전날 알린 문제가 보류 없이 빠진다. 실패한 감사는 비교 대상이 되지 않는다.
- 상태: `new`(새로 생김), `open`(남아 있음), `resolved`(해소), `carried`(보류), `suppressed`(예외로 숨김), `newly_suppressed`(지난번엔 보였는데 예외로 숨김). 첫 감사는 모두 `open` 이다.
- **확인하지 못한 것을 해소로 세지 않는다.** 아래 경우 사라진 문제는 `carried` 로 넘기고 다음 감사가 이어받는다.
  - 그 페이지를 못 받았거나, robots 로 읽지 않았거나(링크된 사이트맵 밖 페이지를 `*` 가 새로 막은 것 포함), 상한 때문에 읽지 않음
  - 응답이 5xx·403 등이라 내용과 링크를 보지 못함. 응답 규칙(`sitemap_url_not_200`, `sitemap_url_redirect`, `link_target_broken`, `link_target_redirect`)은 받은 응답으로 판정하므로 걸리거나 풀리지만, 그 페이지의 다른 문제가 풀린 것은 아니다. noindex 를 몰라 내용을 판정 못 한 페이지도 응답 규칙은 같다. 204·404·410·3xx 는 내용이 없거나 페이지가 없거나 옮겼다는 답이라 해소로 센다
  - 대표 주소가 가리키는 페이지나 공유 이미지를 확인하지 못함(429, 내부망 주소 포함)
  - 규칙을 건너뜀: 첫 페이지를 판정할 수 없음(첫 페이지와 견주는 규칙. 못 읽었으면 `desc_duplicate` 도. noindex 만 모르면 첫 페이지 설명과 같은 페이지의 `desc_duplicate` 만 보류), 200 페이지가 30개 미만이거나 못 받은 페이지가 있음(중복·고아 규칙. 구조화 데이터는 30개 기준만), robots.txt 가 없음(robots 규칙)
  - 이번에 못 읽었거나 사이트맵에서 빠져 링크를 따라가지 않은 페이지가, 마지막으로 읽혔을 때 그 문제의 링크 출처나 중복 상대였음. 그 기록은 지난 감사들에서 찾는다. 다른 쪽만 고쳐도 해소가 아니다
  - 사이트맵 페이지를 못 읽어 링크 출처가 빠짐(고아·링크 규칙), 상한 때문에 읽지 않았거나 내용을 못 본 페이지가 있음(중복·구조화 데이터 규칙)
- 바로 위 항목과 "못 받은 페이지가 있음"은 **전에 읽다가 못 읽게 된 페이지**(와 이번에 처음 보는 페이지)만 센다. 로그인이 필요해 늘 401 인 페이지까지 세면 고친 문제가 영영 해소되지 않는다. 읽던 페이지를 잇달아 못 읽는 동안에는 `summary.lostPages`, `lostSources` 로 기억해, 그 전부터 보류하던 문제를 계속 보류한다. 그래서 읽던 페이지가 그대로 막혀 버리면 그 무렵 보류된 문제는 그 페이지가 다시 열리거나 사이트에서 빠지거나 예외를 넣을 때까지 남고, 사이트맵 페이지면 고아 규칙도 그동안 건너뛴다.
- 사이트맵에 있는 페이지에만 걸리는 규칙(`sitemap_url_*`, `sitemap_lastmod_*`, `noindex_in_sitemap`, `orphan_no_inbound`)은 주소를 사이트맵에서 빼면 응답을 몰라도 해소다. 사이트맵은 늘 끝까지 읽는다. 거꾸로 `sitemap_missing_for_linked` 는 사이트맵에 넣으면 해소다.
- **지난 감사가 보지 못한 것을 새로 생김으로 세지 않는다.** 지난 감사가 건너뛴 규칙이나 못 읽은 페이지(링크 출처, 중복 상대, 같은 틀의 페이지, 끝 슬래시만 다른 주소 포함)에서 나온 문제는 `open` 으로 두고, 몇 건인지 메모에 남긴다. 그 사이 정말 새로 생긴 문제가 섞여도 가려낼 수 없다. 응답 규칙은 지난 감사가 5xx·403 이나 noindex 를 모르는 응답이라도 상태를 받았으면 본 것으로 친다. 다만 지난번에 열렸던 링크 대상이 이제 안 열리면, 링크 출처를 다 못 읽었더라도 새로 생긴 문제다. 링크를 읽은 페이지(noindex 가 누구 것인지 몰라 내용만 판정 못 한 페이지 등)는 못 읽은 링크 출처로 세지 않는다. 지난 감사가 상한에 걸렸어도, 그때 사이트맵 페이지가 링크했는데 읽지 않은 대상만 못 본 페이지로 센다. 그때 아무도 링크하지 않던 사이트맵 밖 페이지의 문제는 새로 생김이다.
- robots.txt 가 이 도구에 계속 막아 둔 페이지는 링크 규칙을 붙잡지 않는다. 붙잡으면 그런 사이트에서는 링크 문제가 영영 해소되지 않는다. 대신 읽던 페이지가 새로 막히면, 그 페이지만 링크하던 대상의 문제가 해소로 보일 수 있다.
- 예외로 숨긴 문제도 확인하지 못한 주에는 넘긴다. 예외가 아직 맞으면 `suppressed`, 예외를 껐으면 `carried` 다. 버리면 예외를 끈 뒤 확인하지 못한 문제가 보고에서 빠진다.
- 폭 규칙이 한번 걸렸는지는 예외로 숨긴 동안에도 기억한다. 잊으면 아직 풀리는 폭에 들지 않은 문제가 숨긴 사이에 사라진다.
- `sitemap_size_drop` 은 한 번 일어난 일이라 다음 감사에서 안 보여도 해소로 세지 않고, 잇달아 줄면 그때마다 `new` 다.
- `og_image_broken` 은 이미지마다 한 건이고 위치는 그 이미지를 쓰는 첫 페이지다. 이미 걸려 있던 이미지는 그 페이지가 이미지를 바꾸기 전까지 위치를 옮기지 않는다. 예외로 숨긴 이미지도 같다.
- 예외: 사이트마다 규칙(또는 `*`), 경로, 이유, 기한을 둔다. 경로의 `*` 는 한 칸, `**` 는 아래 전부, 사이트 단위 문제는 `@site`. 지우지 않고 끈다. 페이지 주소를 그대로 붙여 넣어도 감사 범위와 같은 모양으로 다듬는다(# 뒤와 `?page=N` 이 아닌 쿼리는 떼고, 공백과 한글은 인코딩한다). 형식이 틀리거나 맞을 수 없는 쿼리 와일드카드(`?sort=*`)면 저장하지 않는다. 사이트 단위 규칙(`sitemap_size_drop`, `robots_txt_no_sitemap`)에 페이지 경로를, 페이지 규칙에 `@site` 를 짝지은 것과 기한이 이미 지난 것도 아무것도 숨길 수 없어 저장하지 않는다. 조용히 사이트 전체를 숨기거나 영구 예외가 되는 것을 막는다.

### 공유 미리보기

저장된 사실로 볼 때마다 만든다. 틀마다 내용 페이지 한 장(최대 40장)을 검색 결과와 공유 카드 모양으로 그리고, 첫 페이지와 같은 카드가 나오는 페이지를 따로 모은다. 이미지는 원래 주소에서 브라우저가 바로 읽는다.

### 알림

`AUDIT_WEBHOOK_URL` 을 주면 감사가 끝날 때마다(실패 포함) `{"text": "..."}` 를 한 번 POST 한다. Slack Incoming Webhook 과 같은 모양이다. 못 보내면 `notify_error` 에 남기고 화면에 띄운다. 감사를 끝낼 때 `notify_error` 에 "아직 보내지 않음"을 먼저 적고 보낸 뒤 지운다. 그 사이 worker 가 죽으면 다음 시작 때 보낸다. 웹훅이 받은 직후에 죽었으면 같은 알림이 한 번 더 갈 수 있다. 주소는 환경 변수로만 받는다. 화면에 로그인이 없어서, 화면이나 API 로 바꿀 수 있으면 결과를 아무 데로나 보내게 만들 수 있다. 설치 하나에 주소 하나를 모든 사이트가 같이 쓰고, 글에 사이트 이름이 들어간다.

## 5. 지표

모두 한 사이트 안에서 세고(4-3절), 기간과 플랫폼으로 거를 수 있다. "통합" 값은 플랫폼별 값의 평균이 아니라 모든 답변을 합쳐서 계산한다.

- 분모가 0 이면 값은 null(화면에는 "–")이다. 0 과 구분한다.
- 지표마다 표본(성공 답변 수)과 실패 수를 같이 낸다. 실패가 있으면 "불완전"으로 표시한다.
- 표본이 30 미만이면 화면은 표본 수("답변 N개") 앞에 주황 점을 찍고 그 표본으로 낸 표 값을 흐리게 한다(API 는 `sample.lowSample`). 비율은 표본 30 일 때 95% 신뢰구간 반폭이 최대 약 ±18%p 라, 그보다 적으면 직전 기간과 10~20%p 차이도 우연과 구분하기 어렵다. 기준값은 `src/metrics/sample.ts` 의 `MIN_SAMPLE` 하나다.
- 개요는 같은 길이의 직전 기간 값도 같이 낸다(예: 지난 7일 vs 그 전 7일).
- 기간 비교: 질문별·플랫폼별·브랜드별 노출률을 직전 기간과 맞대어, 변화 폭(절댓값)이 큰 순으로 낸다. 한쪽 기간에 답변이 없어 비교할 수 없는 줄은 뒤로 보낸다. 브랜드 줄의 노출률은 그 브랜드 기준이다.

| 지표 | 정의 |
|---|---|
| 노출률 | 우리 브랜드가 언급된 답변 수 / 전체 성공 답변 수 |
| 언급 점유율 | 우리 브랜드 언급 수 / 추적 중인 모든 브랜드 언급 수 |
| 평균 언급 순위 | 우리 브랜드가 언급된 답변에서의 순위 평균 |
| 자사 인용 비중 | 자사 도메인 인용 수 / 전체 인용 수 |
| 우리 사이트가 출처에 없는 질문 | 기간 안 답변 출처에 경쟁사 도메인은 있지만 자사 도메인은 한 건도 없는 질문 |
| URL 별 인용 수 변화 | 직전 같은 길이 기간과 이번 기간의 URL 별 인용 수를 맞대어, 수가 바뀐 URL 을 변화 폭 큰 순으로. 직전 0 이면 처음, 지금 0 이면 사라짐. URL 은 저장된 그대로 비교한다(추적용 쿼리가 달라도 다른 URL) |
| 태그 사분면 | 태그별 (노출률, 자사 인용 비중). 전체 값을 기준선으로 네 칸 |
| 질문별 1위 브랜드 | 그 질문 답변들에서 언급 수가 가장 많은 브랜드 |
| 브랜드 × 플랫폼 노출률 | 켜진 브랜드(자사·경쟁사)마다 플랫폼별·전체 노출률(그 브랜드가 언급된 답변 / 성공 답변), 언급 점유율, 평균 언급 순위. 전체 노출률 높은 순 |

## 6. 데이터 구조 (Postgres)

Postgres 만 지원한다. 확장 없이 기본 Postgres 로 돈다.

```
sites         id, name, url (대표 주소, 질문 추천이 읽고 위생 감사가 시작하는 곳), lang (html lang 과 견줄 언어, 선택), active bool, created_at
brands        id, site_id, name, is_own bool, aliases text[], domains text[], created_at
prompts       id, site_id, text, tags text[], active bool, source ('manual'|'template'|'generated'), created_at
runs          id, site_id (null 이면 켜진 사이트 전부), trigger ('schedule'|'manual'), status ('queued'|'running'|'ok'|'partial'|'failed'),
              started_at, finished_at, error, planned_calls int, done_calls int, notified_at, notify_error
answers       id, run_id, prompt_id, platform, model, sample_no,
              text, raw jsonb, error, latency_ms, created_at
mentions      answer_id, brand_id, first_offset int, rank int
citations     answer_id, url, domain, title, position int
domain_labels domain (pk), type
settings      key (pk), value, encrypted bool
site_audits   id, site_id, trigger, status, started_at, finished_at, error, rules_version int,
              site_facts jsonb (호스트별 robots.txt·llms.txt), planned_pages int, done_pages int
audit_pages   id, audit_id, url, final_url, status_code, error, facts jsonb, cited bool, fetched_at
audit_findings id, audit_id, page_id (사이트 단위면 null), host, check, result ('pass'|'warn'|'fail'|'info'), detail jsonb
hygiene_runs  audit_id (pk), status ('running'|'ok'|'partial'|'failed'), started_at, finished_at, error, base, home_path,
              baseline_audit_id, rules_version int, crawl jsonb (robots.txt·이미지 확인 등), summary jsonb, notified_at, notify_error
hygiene_pages audit_id, path (pk 둘), url, pass int, lastmod, status_code, redirect_url, error, skipped_by_robots bool, facts jsonb
hygiene_findings audit_id, rule, scope (경로나 @site, pk 셋), template, state, detail
hygiene_exceptions id, site_id, rule, path, reason, until date, active bool, created_at
```

- API 키는 `settings` 에 `APP_SECRET` 으로 암호화(AES-256-GCM)해 저장한다. 환경 변수로 주면 그쪽을 우선한다.
- 지표는 SQL 뷰로 둔다. 뷰마다 `site_id`(질문의 사이트)가 있고, 브랜드 도메인·언급은 같은 사이트 것만 붙인다. 뷰는 행 단위 판정까지만 하고, 기간·플랫폼 필터와 집계는 조회 쪽(`src/metrics/queries.ts`)에서 한다. API 와 UI 는 이 뷰만 읽는다.
  - `v_brand_domains`: 켜진 브랜드의 도메인을 정규화해 펼친 것
  - `v_citations`: 인용마다 유형(own/competitor/media/social/commerce/other)과 브랜드. 브랜드 도메인 > `domain_labels` > other, 하위 도메인 포함, 가장 긴 도메인이 이긴다
  - `v_mentions`: 언급마다 브랜드 이름·자사 여부. 꺼진 브랜드는 뺀다
  - `v_answer_flags`: 답변마다 성공 여부, 자사 언급 여부·순위, 언급 수, 인용 수(자사·경쟁사)
  - 함수 `xeolens_norm_domain`, `xeolens_domain_matches` (확장 아님, 일반 SQL 함수)
- `domain_labels` 에는 흔한 소셜·커머스·매체 도메인 기본 목록을 넣어 둔다. 사용자가 바꾸거나 더할 수 있다.
- 마이그레이션은 Drizzle 로 관리하고 컨테이너 시작 때 적용한다.
  - 왜 Drizzle: 별도 쿼리 엔진 없는 순수 TS 라 이미지가 작고, 스키마 파일에서 행 타입이 바로 나오며, 마이그레이션이 평범한 SQL 파일로 남는다.
  - 테이블은 Drizzle 스키마에서 `drizzle-kit generate` 로 만든다.
  - 뷰는 `drizzle-kit generate --custom` 으로 빈 마이그레이션을 만들고 `CREATE OR REPLACE VIEW` 를 손으로 쓴다. drizzle-kit 의 뷰 비교가 테이블만큼 믿을 만하지 않아서다. 마이그레이션 체인은 하나로 유지한다.
- 외래 키 삭제는 CASCADE 를 쓰지 않는다. 질문·브랜드는 지우지 않고 `active=false` 로 끈다(과거 지표가 바뀌지 않게).

## 7. API

다른 앱(예: 사내 어드민)이 DB 를 직접 읽지 않고 이 API 로 숫자를 가져가고 설정도 바꾸게 한다. 그래야 안쪽 표 구조를 바꿔도 밖이 안 깨진다. 자체 화면 없이 API 만으로 보기와 설정을 다 할 수 있다.

### 공통

- 버전: `/api/v1/...`. 응답 모양을 바꿀 땐 필드 추가만 하고, 빼거나 바꿀 땐 v2 를 연다.
- 토큰 두 개: `Authorization: Bearer <토큰>`
  - `API_TOKEN`: 읽기만
  - `API_WRITE_TOKEN`: 읽기 + 쓰기. 숫자만 가져가는 곳에는 읽기 토큰만 준다.
  - 둘 다 없으면 API 를 열지 않고 503. 쓰기 토큰이 없으면 쓰기 요청은 403.
- 쓰기 요청 본문은 JSON. 모양이 틀리면 400 과 어느 필드가 틀렸는지 돌려준다. 없는 대상은 404.
- 응답 타입은 `src/metrics/types.ts` 에 있고, 4단계에서 npm 패키지(`@xeolens/types`)로 낸다.
- 자체 UI 는 HTTP 를 거치지 않고 API 와 같은 함수(`src/metrics/queries.ts`, `src/admin/*`)를 직접 부른다. 숫자와 규칙이 늘 같다.

### 읽기 (읽기·쓰기 토큰 모두)

- `GET /api/v1/overview`(브랜드별 값 `brands`, 기간 비교 `changes` 포함), `/prompts`, `/prompts/:id`, `/citations`(URL 별 인용 수 변화 `urlShifts` 포함), `/tags`, `/runs?limit=`
- `GET /api/v1/site-audits?limit=`, `/site-audits/latest`, `/site-audits/:id`: 사이트 진단 이력과 결과(4-2절). latest 는 가장 최근에 끝난 진단, 없으면 404
- `GET /api/v1/hygiene-runs?limit=`, `/hygiene-runs/latest`, `/hygiene-runs/:id`: 위생 감사 이력과 결과(4-4절). id 는 진단 id. latest 는 실패한 감사도 포함한다. 실패한 감사는 `summary` 가 null
- `GET /api/v1/hygiene-runs/:id/preview`: 공유 미리보기. 여기서 latest 는 판정이 끝난 감사만 본다. 실패한 감사는 404
- `GET /api/v1/hygiene-exceptions`: 위생 감사 예외(꺼진 것 포함)
- `GET /api/v1/brands`, `/domain-labels`, `/settings`
- 지표 공통 쿼리: `site`, `from`, `to`(YYYY-MM-DD, `to` 포함, 서버 `TZ` 기준), `platform`. 기본은 최근 7일. 잘못된 값은 400. 응답의 `period.siteId` 로 어느 사이트 숫자인지 알 수 있다.
- `site` 는 켜진 사이트가 하나면 생략할 수 있고, 둘 이상이면 꼭 줘야 한다(4-3절). `/prompts/:id` 는 질문의 사이트를 쓴다.
- `GET /api/v1/sites`, `/sites/:id`: 사이트 목록과 하나. `/brands`, `/runs`, `/site-audits`, `/hygiene-runs` 는 `?site=` 로 거를 수 있다

### 쓰기 (쓰기 토큰만)

사이트에 딸린 것(질문, 브랜드, 실행, 진단, 다시 판정)은 본문의 `site` 나 쿼리 `?site=` 로 사이트를 준다. 켜진 사이트가 하나면 생략할 수 있다.

- 사이트
  - `POST /api/v1/sites` `{ "name", "url"?, "lang"? }`
  - `PATCH /api/v1/sites/:id` `{ "name"?, "url"?: "..." | null, "lang"?: "ko" | null, "active"? }`. 지우지 않고 끈다.

- 질문
  - `POST /api/v1/prompts` `{ "site"?, "prompts": [{ "text", "tags"?, "source"? }] }`: 여러 개 한 번에. 같은 사이트에 이미 있는 질문(정규화 비교)은 건너뛰고 응답에 알려준다.
  - `PATCH /api/v1/prompts/:id` `{ "tags"?, "active"? }`: 문구는 바꾸지 않는다(지난 답변과 뜻이 어긋나므로). 바꾸려면 끄고 새로 만든다.
- 브랜드
  - `POST /api/v1/brands` `{ "site"?, "name", "isOwn"?, "aliases"?, "domains"? }`
  - `PATCH /api/v1/brands/:id` `{ "name"?, "isOwn"?, "aliases"?, "domains"?, "active"? }`. 지우지 않고 끈다. 별칭을 바꾼 뒤 지난 답변에도 반영하려면 `POST /api/v1/rejudge`.
- 도메인 유형
  - `PUT /api/v1/domain-labels/:domain` `{ "type" }`, `DELETE /api/v1/domain-labels/:domain`
- 설정
  - `PATCH /api/v1/settings` `{ "samplesPerPrompt"?, "scheduleIntervalHours"?, "scheduleHour"?: 0~23 | null, "models"?: { "<플랫폼>": "모델" | null }, "suggestInstructions"?: "..." | null }`. `null` 은 기본값으로 되돌린다.
  - API 키는 API 로 받지 않는다. 환경 변수(운영은 K8s 시크릿)나 자체 화면에서만 넣는다. 키가 여러 시스템을 오가지 않게 하려는 것이다. 응답에는 키가 어디서 오는지만 나온다.
  - 위생 감사 웹훅 주소도 받지 않는다. 환경 변수로만 준다(4-4절). 이름에 webhook 이 든 필드는 무시하지 않고 400 으로 돌려준다.
- 질문 제안
  - `POST /api/v1/suggestions` `{ "companyName", "industry", "website"?, "competitors"?, "method"?: "llm" | "template" }`: 후보·근거·뺀 후보를 돌려줄 뿐 저장하지 않는다. 고른 것을 `POST /api/v1/prompts` 로 저장한다.
- 실행
  - `POST /api/v1/runs` (외부 cron 은 `?trigger=schedule`). `?site=` 를 주면 그 사이트 질문만, 안 주면 켜진 사이트 전부
  - `POST /api/v1/rejudge`: 저장된 답변의 언급을 지금 별칭으로 다시 판정. `?site=` 를 주면 그 사이트만
  - `POST /api/v1/site-audits`: 사이트 진단 요청 (외부 cron 은 `?trigger=schedule`). 사이트는 `?site=`. 끝나면 위생 감사가 이어서 돈다
- 위생 감사 예외
  - `POST /api/v1/hygiene-exceptions` `{ "site"?, "rule", "path", "reason", "until"?: "YYYY-MM-DD" | null }`: 다음 감사부터 적용
  - `PATCH /api/v1/hygiene-exceptions/:id` `{ "active"?, "reason"?, "until"? }`: 규칙과 경로는 바꾸지 않는다(끄고 새로 만든다)

## 8. 스택과 실행

- Next.js(App Router) + TypeScript strict + Drizzle + Postgres
- 이미지 하나, 역할 둘: `web`(화면 + API), `worker`(스케줄 수집)
- `docker compose up` 하면 `db`, `web`, `worker` 가 뜬다.
- `DATABASE_URL` 을 주면 내장 `db` 없이 외부 Postgres 에 붙는다. `docker compose up --no-deps web worker` 로 띄운다. (profile 로 `db` 를 끄면 `.env` 없이 `docker compose up` 했을 때 db 가 안 떠서 이 방식으로 바꿨다.)
- 마이그레이션은 web·worker 가 시작할 때마다 돌린다. advisory lock 으로 동시에 돌아도 한쪽만 적용한다. `MIGRATE_ON_START=false` 면 건너뛰고, 대신 `migrate` 역할로 한 번 돌린다(배포 전 Job).
- 이미지 하나에 역할 셋: `web`(기본), `worker`, `migrate`. 진입점 `scripts/entrypoint.sh` 가 첫 인자로 고른다.
- 운영 DB 에 붙일 때: `DB_POOL_MAX` 로 연결 수를 줄이고, pgbouncer transaction 모드면 `DB_PGBOUNCER=true`(prepared statement 끔, 세션 잠금 대신 한 곳에서만 마이그레이션).
- 포트는 `PORT`(호스트 쪽), 기본 3000. 컨테이너 안은 항상 3000.

환경 변수(초안): `DATABASE_URL`, `APP_SECRET`, `API_TOKEN`, `API_WRITE_TOKEN`, `PORT`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `PERPLEXITY_API_KEY`, `ANTHROPIC_API_KEY`(모두 선택, UI 로도 입력 가능), `AI_GATEWAY_URL`, `AI_GATEWAY_TOKEN`, `AI_GATEWAY_PLATFORMS`(게이트웨이를 쓸 때), `AUDIT_MAX_PAGES`, `AUDIT_DELAY_MS`, `AUDIT_START_URLS`(사이트 진단), `AUDIT_HYGIENE_MAX_PAGES`(위생 감사), `AUDIT_WEBHOOK_URL`, `PUBLIC_URL`(실행·위생 감사 알림)

- worker 는 한 번에 한 가지만 한다. 위생 감사가 도는 동안 넣은 질문 실행은 감사가 끝난 뒤 시작한다. 감사 중에 worker 가 다시 뜨면 이어 하지 않고 failed 로 닫고 알린다.
- 지난 감사의 페이지 사실은 지우지 않는다. 페이지가 많은 사이트는 DB 크기를 지켜본다.

- 개발 모드: `pnpm dev:direct`(플랫폼 키로 직접), `pnpm dev:gateway`(게이트웨이로). `scripts/dev.ts` 가 web·worker 를 함께 띄운다. `DATABASE_URL` 이 없으면 `compose.dev.yaml` 을 덧붙여 db 를 127.0.0.1 에만 열고 붙는다(기본 compose 는 db 포트를 열지 않는다).

## 9. 화면 (자체 UI)

1. 질문 추천: 회사 정보·경쟁사 입력 → 추천 질문 → 골라서 저장 (4-1절). 메뉴가 아니라 질문 관리에서 들어간다(2026-11-27, 설정과 헷갈려서). 키·브랜드 세부 조정은 설정 화면
2. 질문 관리: 추가·끄기, 태그
3. 브랜드 개요: 지표 카드, 플랫폼별 노출률, 브랜드 × 플랫폼 노출률, 주간 추이, 직전 기간 대비 변화(질문·플랫폼·브랜드별, 화면은 변화 큰 10개씩)
4. 질문별: 질문 x 플랫폼 노출률, 1위 브랜드, 인용 수. 누르면 답변 원문과 인용 목록
5. 인용: 유형별 비중, 우리 사이트가 출처에 없는 질문, 도메인 순위, URL 별 인용 수 변화
6. 태그별 비교(사분면)
7. 실행 기록: 상태, 오류, 다시 실행
8. 사이트 진단: 통과율과 직전 비교, AI 크롤러 허용표, AI 가 인용한 페이지의 문제, 검사별·페이지별 결과, 진단 이력(4-2절)
9. 위생 감사: 새로 생긴 문제, 해소, 남아 있는 문제, 보류, 확인하지 못한 것, 예외 관리, 감사 이력(4-4절). 기본은 판정이 끝난 가장 최근 감사이고, 더 새로운 감사가 실패했으면 위에 알린다
10. 공유 미리보기: 틀마다 한 장씩 검색 결과와 공유 카드(4-4절)

사이드바 맨 위에서 사이트를 고른다(사이트가 하나여도 늘 보인다). 브랜드 개요를 포함해 모든 지표 화면은 고른 사이트 하나만 센다. 고른 사이트는 주소(`?site=`)와 쿠키에 남아 다른 화면으로 가도 유지된다. 설정 화면에서 사이트를 더하고, 이름·대표 주소를 바꾸고, 끈다. 설정의 호출 수 안내는 사이트별과 합계를 함께 보여준다.

디자인은 새로 만든다. 다른 제품 화면을 참고 이미지로도 레포에 두지 않는다.

- v1 은 로그인이 없다. 화면에서 키·브랜드·질문을 바꿀 수 있으므로 공개망에 그대로 열지 않는다(사내망, VPN, 앞단 인증 뒤에 둔다).
- API 키는 화면에 다시 보여주지 않는다. 어디서 읽는지(환경 변수·저장됨·AI 게이트웨이·없음)만 보여준다.
- `APP_SECRET` 이 없거나 32자보다 짧으면 화면에서 키 저장을 막고 이유를 띄운다. 환경 변수로 준 키는 그대로 쓴다.

## 10. 진행 순서

단계마다 결과를 보여주고 승인받은 뒤 다음으로 간다. 커밋은 물어보고 한다.

1. 뼈대: package.json, compose, Dockerfile, Drizzle 스키마와 첫 마이그레이션, 빈 화면, `.env.example`
2. 수집기 3개 + worker + 실행 이력 + 판정 규칙(단위 테스트 포함)
3. 지표 뷰 + 읽기 API + 화면
4. README(설치·비용 안내·한계), LICENSE, 타입 패키지(`@xeolens/types`), GitHub 공개
   - README 에 AI 에이전트용 설치 순서와 설치 확인(`/api/health`)을 둔다. 링크를 받은 에이전트가 clone 후 그대로 따라 할 수 있게 한다.
   - GitHub 레포를 만든 뒤 GitHub Actions 로 태그마다 이미지를 GitHub Container Registry 에 올린다. 받은 사람이 빌드 없이 바로 띄울 수 있게 한다.

## 11. 다른 시스템에 붙이기

- 운영 DB 와 섞지 않는다. 이 도구 전용 DB(또는 전용 스키마)와 전용 롤을 만들어 `DATABASE_URL` 로 준다. 다른 서비스의 마이그레이션 체인과 섞지 않는다.
- 사내 어드민에서 보기·설정을 하려면 어드민 서버가 쓰기 토큰으로 `/api/v1` 를 부른다. 어드민이 이 도구의 DB 를 직접 읽지 않는다(표 구조가 바뀌어도 어드민이 깨지지 않게).
- 정기 실행을 외부 스케줄러(예: Kubernetes CronJob)로 돌리려면 `SCHEDULE_INTERVAL_HOURS=0` 으로 내부 예약을 끄고 `POST /api/v1/runs?trigger=schedule` 을 부른다.
- API 키는 환경 변수(운영은 시크릿 관리 도구)로 넣는다.

## 12. 열린 질문

- 없음
