# xeolens

AI 답변 엔진(ChatGPT·Gemini·Perplexity·Claude)이 우리 브랜드를 얼마나 언급하고, 어느 사이트를 출처로 인용하는지 정기적으로 재는 셀프호스팅 도구.

Self-hosted tracker for how often AI answer engines mention your brand and which sites they cite.

- 등록한 질문을 각 플랫폼 공식 API 에 웹 검색을 켠 채로 묻고, 답변 원문과 인용 출처를 쌓는다.
- 브랜드 언급·순위·인용 도메인을 규칙으로 판정한다. 같은 답변이면 언제 다시 계산해도 같은 숫자가 나온다.
- 노출률, 언급 점유율, 평균 언급 순위, 자사 인용 비중을 기간·플랫폼별로 보여 준다.
- 사이트 진단: 자사 사이트를 읽어 AI 검색 크롤러가 들어올 수 있는지, 인용을 막는 설정은 없는지, 자바스크립트 없이 본문이 읽히는지 등을 규칙으로 판정한다. AI 가 인용한 자사 페이지를 먼저 본다.
- 위생 감사: 사이트맵 전체를 읽어 제목·링크·대표 주소·공유 정보의 문제를 찾고, 지난 감사 이후 새로 생긴 것을 알려 준다.
- 데이터는 내 Postgres 에 남고, API 로 다른 시스템에 붙일 수 있다.

> 같은 질문을 API 로 물었을 때의 노출을 잰다. 사람이 앱에서 받는 답과는 다를 수 있으니 숫자는 근사치로 본다.

![브랜드 개요: 지표 카드와 플랫폼별, 브랜드별 노출률](docs/images/overview.png)

| 질문별 | 인용 출처 |
|---|---|
| ![질문 x 플랫폼 노출률과 1위 브랜드](docs/images/by-prompt.png) | ![유형별 인용 비중과 도메인 순위](docs/images/citations.png) |

화면의 브랜드, 질문, 도메인은 모두 가상 데이터다.

## 빠른 시작

필요한 것: Docker, 플랫폼 API 키 하나 이상(OpenAI, Gemini, Perplexity, Anthropic 중).

```bash
git clone https://github.com/aspynlyn/xeolens.git
cd xeolens
cp .env.example .env
```

`.env` 에서 최소한 이것만 채운다.

```bash
APP_SECRET=     # openssl rand -base64 32 (32자 이상)
API_TOKEN=      # openssl rand -hex 24  (API 를 쓰지 않으면 비워도 된다)
GEMINI_API_KEY= # 가진 키만. 화면에서 넣어도 된다
```

```bash
docker compose up -d
```

처음에는 이미지를 직접 빌드해서 몇 분 걸린다. 미리 빌드한 이미지를 쓰려면 `.env` 에 `XEOLENS_IMAGE=ghcr.io/aspynlyn/xeolens:<버전>` 을 넣고 이렇게 띄운다. 버전은 [Releases](https://github.com/aspynlyn/xeolens/releases) 의 태그(앞의 v 를 뺀 것)나 `latest`.

```bash
docker compose pull web worker && docker compose up -d --no-build
```

http://localhost:3000 을 열고 **질문 관리 → 질문 추천받기**에서 회사 이름·웹사이트·업종·경쟁사를 넣는다. 추천 질문이 나오면 골라 저장하고, **실행 기록**에서 지금 실행을 누른다. 그다음부터는 worker 가 주 1회 알아서 수집한다.

설치 확인. `{"ok":true,"db":"ok"}` 가 나오면 된다.

```bash
curl -s http://localhost:3000/api/health
```

## AI 에이전트에게 맡길 때

코딩 에이전트에게 이 레포 링크를 주고 설치를 맡겨도 된다. 에이전트는 아래 순서대로 하면 된다.

1. 사람에게 물어서 받는 것
   - 플랫폼 API 키: `OPENAI_API_KEY`, `GEMINI_API_KEY`, `PERPLEXITY_API_KEY`, `ANTHROPIC_API_KEY` 중 가진 것. 키는 채팅에 붙이지 말고 사람이 `.env` 에 직접 넣게 한다.
   - 포트: 3000 이 이미 쓰이고 있으면 다른 포트
   - 외부 Postgres 를 쓸지(쓰면 `DATABASE_URL`)
2. 에이전트가 만드는 것(macOS·Linux 공통)

   ```bash
   git clone https://github.com/aspynlyn/xeolens.git && cd xeolens
   cp .env.example .env
   sed -i.bak \
     -e "s|^APP_SECRET=.*|APP_SECRET=$(openssl rand -hex 32)|" \
     -e "s|^API_TOKEN=.*|API_TOKEN=$(openssl rand -hex 24)|" \
     -e "s|^API_WRITE_TOKEN=.*|API_WRITE_TOKEN=$(openssl rand -hex 24)|" \
     .env && rm .env.bak
   ```

3. 띄우기: `docker compose up -d` (외부 Postgres 면 `docker compose up -d --no-deps web worker`). 포트를 바꿨으면 `PORT=<포트> docker compose up -d`.
4. 확인: `curl -s http://localhost:<포트>/api/health` 가 `{"ok":true,"db":"ok"}` 인지 본다. 아니면 `docker compose logs web worker` 로 원인을 확인한다. 흔한 원인은 포트 충돌과 `APP_SECRET` 누락이다.
5. 사람에게 넘길 것: 브라우저 주소(`http://localhost:<포트>/start`)와 다음 할 일(질문 추천에서 회사 정보 입력 → 질문 고르기 → 실행 기록에서 지금 실행).

주의

- `.env` 는 커밋하지 않는다(이미 `.gitignore` 에 있다). 키·토큰 값을 로그나 채팅에 찍지 않는다.
- 화면에는 로그인이 없다. 공개 서버에 띄울 때는 앞단 인증이나 사내망 뒤에 둔다.
- 쓰기만 할 거면 fork 하지 말고 clone 하면 된다.

## 화면

| 화면 | 내용 |
|---|---|
| 질문 추천 | 회사 정보로 추적할 질문을 추천받아 골라 저장. 질문 관리에서 들어간다 |
| 브랜드 개요 | 지표 카드(직전 같은 기간과 비교), 플랫폼별 표, 브랜드 × 플랫폼 노출률, 주간 노출률, 직전 기간 대비 노출률 변화(질문·플랫폼·브랜드) |
| 질문별 | 질문 x 플랫폼 노출률, 1위 브랜드. 누르면 답변 원문·언급 순위·인용 목록 |
| 인용 출처 | 유형별 비중, 우리 사이트가 출처에 없는 질문, 도메인 순위, URL 별 인용 수 변화 |
| 태그별 비교 | 태그별 노출률과 자사 인용 비중을 네 칸에 나눠 봄 |
| 사이트 진단 | 통과율(직전 진단과 비교), AI 크롤러 허용표, AI 가 인용한 페이지의 문제, 검사별·페이지별 결과, 지금 진단 |
| 위생 감사 | 지난 감사 이후 새로 생긴 문제와 해소된 문제, 남아 있는 문제, 확인하지 못한 것, 예외, 감사 이력 |
| 공유 미리보기 | 페이지 틀마다 한 장씩 검색 결과와 공유 카드 모양으로 봄 |
| 실행 기록 | 상태, 실패 이유, 지금 실행 |
| 질문 관리·설정 | 질문 켜기/끄기, API 키, 표본 수, 주기와 시각, 사이트, 브랜드, 인용 사이트 분류 |

### 사이트

같은 회사의 웹사이트가 여럿이면(예: 소비자용, 창업 문의) 설정 화면에서 사이트를 더한다. 브랜드, 질문, 사이트 진단은 사이트마다 따로 두고, 지표도 사이트 안에서만 센다. 답변은 그 질문이 속한 사이트의 브랜드로만 판정하므로, 다른 사이트의 경쟁사나 자사 도메인이 섞이지 않는다. 사이드바 맨 위에서 사이트를 고른다(사이트가 하나여도 늘 보인다). 정기 실행은 켜진 사이트를 한 번에 묻고, 실행 기록 화면에서는 고른 사이트만 바로 돌릴 수도 있다.

## 지표

모두 기간과 플랫폼으로 거를 수 있다. 통합 값은 플랫폼별 값의 평균이 아니라 모든 답변을 합쳐 계산한다. 분모가 0 이면 값은 없음(–)이고 0 과 구분한다.

| 지표 | 정의 |
|---|---|
| 노출률 | 우리 브랜드가 언급된 답변 수 / 성공한 답변 수 |
| 언급 점유율 | 우리 브랜드 언급 수 / 추적 중인 모든 브랜드 언급 수 |
| 평균 언급 순위 | 우리 브랜드가 언급된 답변에서 몇 번째로 나왔는지의 평균 |
| 자사 인용 비중 | 자사 도메인 인용 수 / 전체 인용 수 |
| 우리 사이트가 출처에 없는 질문 | 기간 안 답변 출처에 경쟁사 도메인은 있지만 자사 도메인은 한 건도 없는 질문 |
| 브랜드 × 플랫폼 노출률 | 브랜드마다 플랫폼별·전체 노출률, 언급 점유율, 평균 언급 순위 |
| URL 별 인용 수 변화 | 직전 같은 길이 기간 대비 URL 마다 인용 수가 어떻게 바뀌었는지(처음·사라짐 포함) |
| 태그 사분면 | 태그별 (노출률, 자사 인용 비중)을 전체 값 기준으로 네 칸에 나눔 |

성공 답변이 30개 미만인 값은 표본 수 앞에 주황 점을 찍고 흐리게 보여준다. 표본이 이보다 적으면 10~20%p 차이도 우연일 수 있다.

판정 규칙

- 언급: 브랜드마다 등록한 별칭을 문자열로 찾는다. 전각·대소문자·공백은 맞춘 뒤 비교한다. 영문 별칭은 단어 경계를 보고, 한글 별칭은 조사가 붙어도 잡는다. 별칭이 겹치면 긴 쪽이 이긴다.
- 순위: 한 답변 안에서 처음 나온 위치 순서.
- 인용: URL 에서 도메인을 뽑아 `www.` 를 뗀다. 하위 도메인은 상위 도메인 브랜드로 묶는다. 한 답변 안에서 같은 URL 은 한 번만 센다.
- 인용 사이트 분류(도메인 유형): 브랜드 도메인이면 자사·경쟁사, 아니면 도메인 유형 목록(뉴스·위키, 블로그·커뮤니티, 쇼핑몰, 기본 목록 포함)으로, 없으면 기타.
- 별칭을 바꾼 뒤 지난 답변에도 반영하려면 다시 판정을 돌린다(`pnpm cli rejudge` 또는 `POST /api/v1/rejudge`).

## 사이트 진단

AI 답변이 우리 사이트를 인용하려면 크롤러가 페이지를 읽을 수 있어야 한다. 자사 브랜드 도메인(하위 도메인 포함) 안의 페이지만 읽고, LLM 없이 규칙으로 판정한다.

- 읽는 순서: AI 답변에 인용된 자사 페이지 → 첫 페이지 → 사이트맵 → 페이지 안 링크. 기본 50쪽, 0.5초 간격으로 하나씩.
- robots.txt 가 이 도구(`xeolens`)를 막은 페이지는 읽지 않는다. 자바스크립트는 돌리지 않는다.
- 정기 실행과 같은 주기로 돌고, 화면의 "지금 진단"이나 API 로 바로 돌릴 수 있다.

| 검사 | 판정 |
|---|---|
| AI 크롤러 허용 | robots.txt 해석. 답변용 검색 크롤러(OAI-SearchBot, Googlebot, PerplexityBot, Claude-SearchBot)가 막히면 실패, 사용자 요청용(ChatGPT-User, Perplexity-User, Claude-User)은 경고. 학습용(GPTBot, Google-Extended, ClaudeBot)은 보여만 준다 |
| 인용 차단 지시어 | meta robots·X-Robots-Tag 의 noindex, nosnippet, max-snippet:0 이면 실패 |
| JS 없이 읽히는 본문 | 받은 HTML 본문 400자 이상 통과, 100자 미만 실패 |
| 구조화 데이터 | JSON-LD 없으면 경고, 깨졌으면 실패 |
| 날짜 정보 | 발행일·수정일이 기계가 읽는 형태로 없으면 경고 |
| 제목 구조 | 본문 1000자 이상인데 H2·H3 가 없으면 경고 |
| 페이지 응답, robots.txt | 못 읽으면 실패. robots.txt 가 서버 오류면 크롤러는 사이트 전체가 막힌 것으로 본다 |
| llms.txt | 있는지만 표시 |

같은 페이지에서 SEO 기본 항목도 본다. 통과율은 위 검사와 섞지 않고 따로 낸다.

| SEO 검사 | 판정 |
|---|---|
| 페이지 제목 | 없으면 실패, 다른 페이지와 같으면 경고 |
| 페이지 설명 | 없거나 다른 페이지와 같으면 경고 |
| H1 | 없으면 경고 |
| 대표 주소(canonical) | 없거나 다른 호스트를 가리키면 경고, 잘못됐거나 열리지 않는 페이지를 가리키면 실패 |
| 내부 링크 | 읽은 페이지 가운데 404·410 으로 가는 링크가 있으면 실패 |

통과율은 통과 / (통과 + 경고 + 실패)다. 중복과 깨진 링크는 이번 진단에서 읽은 페이지 안에서만 찾는다. 키워드 순위와 백링크는 보지 않는다. 기준 전체는 [DESIGN.md](DESIGN.md) 4-2절.

## 위생 감사

사이트 진단이 끝나면 이어서 돈다. 사이트맵의 모든 페이지와 거기서 링크한 내부 페이지를 읽어, 지난 감사 이후 **새로 생긴 문제**를 먼저 보여준다. LLM 없이 규칙 33개로 판정하고, 사이트 진단의 통과율에는 넣지 않는다.

| 묶음 | 보는 것 |
|---|---|
| 사이트맵·robots.txt | 열리지 않거나 넘어가거나 막힌 주소, 수정일, 사이트맵에 빠진 페이지, 갑자기 줄어든 페이지 수 |
| 링크 | 깨진 내부 링크, 다른 곳으로 넘어가는 링크, 들어오는 링크가 없는 페이지 |
| 제목·설명 | 없음, 첫 페이지와 같음, 다른 페이지와 같음, 너무 길거나 짧음 |
| 대표 주소 | 없음, 다른 사이트나 다른 페이지, 열리지 않는 페이지 |
| 그 밖 | H1, 페이지 언어, 공유 제목·이미지, 같은 틀의 다른 페이지에는 있는 구조화 데이터 |

- 처음 도는 감사는 비교할 것이 없어 기준으로만 삼는다. 다음 감사부터 새로 생김·해소를 가른다.
- 이번에 확인하지 못한 페이지(응답 없음, 5xx·403 등)의 지난 문제는 해소로 세지 않고 "보류"로 남긴다. 지난 감사가 보지 못한 곳에서 나온 문제는 "새로 생김"이 아니라 "남아 있음"으로 센다. 사이트맵을 못 읽거나 응답 없는 페이지가 많으면 감사를 실패로 닫고, 다음 비교에도 쓰지 않는다.
- 설정 화면의 사이트에 **대표 주소**와 **페이지 언어**(예: `ko`)를 넣는다. 대표 주소를 비우면 첫 자사 도메인을 `https` 로 읽고, 언어를 비우면 `html lang` 이 있는지만 본다. 대표 주소의 도메인이나 http/https 가 바뀌면 다음 감사는 지난 결과와 비교하지 않는다.
- 의도한 문제는 화면의 예외에 규칙·경로·이유·기한을 넣어 숨긴다. 경로에 페이지 주소를 그대로 붙여 넣어도 된다(# 뒤와 `?page=N` 이 아닌 쿼리는 뗀다). 사이트 전체 문제(사이트맵 축소, robots.txt 의 Sitemap 줄 없음)는 경로를 `@site` 로 적는다. 지난 기한은 받지 않는다.
- **기본으로 켜져 있고** 한 번에 2000쪽까지 읽는다. `AUDIT_DELAY_MS` 간격으로 하나씩 읽으므로 800쪽이면 15분쯤 걸린다(어림). 그동안 질문 실행은 기다린다. 끄려면 web 과 worker 둘 다에 `AUDIT_HYGIENE_MAX_PAGES=0` 을 준다(compose 는 `.env` 에 넣으면 된다).
- **공유 미리보기** 화면은 저장된 감사에서 페이지 틀마다 한 장씩 뽑아 검색 결과와 메신저 공유 카드 모양으로 보여준다.
- `AUDIT_WEBHOOK_URL` 을 주면 감사가 끝날 때마다 요약을 보낸다. 질문 실행이 끝날 때도 사이트별 지표와 지난 실행 대비 변화를 같은 주소로 보낸다(Slack Incoming Webhook 형식). `PUBLIC_URL` 을 같이 주면 리포트 링크가 붙는다. 보내기 전에 worker 가 꺼지면 다음에 켜질 때 보낸다.

## 비용

1회 실행 API 호출 수 = 켜진 질문 수(켜진 사이트 전부) x 키가 있는 플랫폼 수 x 표본 수(기본 3)

예: 질문 30개 x 플랫폼 4곳 x 표본 3 = 실행 1번에 360회, 주 1회면 한 달에 약 1,560회.

- 같은 질문도 매번 답이 달라서 표본을 여러 번 뜬다. 비용을 줄이려면 표본 수를 줄인다(설정 화면, `SAMPLES_PER_PROMPT`).
- 호출마다 모델 토큰 요금과 웹 검색(그라운딩) 도구 요금이 따로 붙는다. 검색 결과도 입력 토큰으로 세므로, 웹 검색을 켠 호출은 입력 토큰이 수천~수만 개가 된다. 요금은 바뀌므로 각 공식 요금 페이지를 확인한다.
- 설정 화면에 1회 실행 호출 수가 미리 나온다. 사이트가 여럿이면 사이트별 호출 수도 같이 나온다.
- 질문 추천은 추천받을 때 AI 를 한 번 부른다. 웹 검색은 쓰지 않는다.

## 설정

| 환경 변수 | 설명 |
|---|---|
| `DATABASE_URL` | 외부 Postgres 주소. 비우면 compose 내장 db 를 쓴다 |
| `APP_SECRET` | 화면에서 저장하는 API 키를 암호화하는 키(AES-256-GCM). 32자 이상 |
| `API_TOKEN` | API 읽기 토큰 |
| `API_WRITE_TOKEN` | API 읽기·쓰기 토큰 |
| `OPENAI_API_KEY`, `GEMINI_API_KEY`, `PERPLEXITY_API_KEY`, `ANTHROPIC_API_KEY` | 플랫폼 키. 화면에서 넣어도 된다. 환경 변수가 우선 |
| `OPENAI_MODEL`, `GEMINI_MODEL`, `PERPLEXITY_MODEL`, `ANTHROPIC_MODEL` | 모델(Perplexity 는 effort). 비우면 기본값 |
| `AI_GATEWAY_URL`, `AI_GATEWAY_TOKEN` | AI 게이트웨이를 거쳐 부를 때. 아래 "AI 게이트웨이" 참고 |
| `AI_GATEWAY_PLATFORMS` | 게이트웨이로 보낼 플랫폼(`chatgpt,gemini,perplexity,claude` 중). 비우면 전부 |
| `AI_GATEWAY_TOKEN_HEADER` | 게이트웨이 토큰을 실을 헤더 이름(예: `x-bf-vk`). 비우면 플랫폼 기본 헤더 |
| `PERPLEXITY_API` | Perplexity 호출 방식. `agent`(기본, Agent API) 또는 `chat`(Sonar 채팅, 기본 모델 `sonar`). 채팅만 받는 게이트웨이를 거칠 때 `chat` |
| `AUDIT_MAX_PAGES` | 사이트 진단 한 번에 읽을 최대 페이지 수. 기본 50 |
| `AUDIT_DELAY_MS` | 사이트 진단에서 요청 사이 간격(ms). 기본 500 |
| `AUDIT_START_URLS` | 사이트 진단 시작 주소(쉼표로 여럿). 첫 페이지가 루트가 아닐 때. 자사 도메인이어야 한다 |
| `AUDIT_HYGIENE_MAX_PAGES` | 위생 감사 한 번에 읽을 최대 페이지 수. 기본 2000. 사이트맵이 이보다 크면 감사를 멈춘다. 0 이면 끈다 |
| `AUDIT_WEBHOOK_URL` | 질문 실행과 위생 감사 결과를 보낼 웹훅 주소(Slack Incoming Webhook 형식). 비우면 보내지 않는다. 모든 사이트가 같이 쓴다 |
| `PUBLIC_URL` | 이 도구를 여는 주소(예: `https://xeolens.acme.test`). 알림에 링크를 넣을 때 쓴다 |
| `SAMPLES_PER_PROMPT` | 질문 x 플랫폼마다 몇 번 물을지. 기본 3 |
| `SCHEDULE_INTERVAL_HOURS` | 정기 실행 간격(시간). 기본 168(주 1회). 0 이면 끈다 |
| `SCHEDULE_HOUR` | 정기 실행 시각(0~23). 주면 간격을 일 단위로 올려 그날 그 시각 이후에 돈다. 그 시각에 꺼져 있었으면 켜진 뒤 바로 돈다. 비우면 시각 상관없음 |
| `TZ` | `SCHEDULE_HOUR` 를 셀 시간대. 기본 UTC. 예: `Asia/Seoul` |
| `DB_POOL_MAX` | 프로세스 하나(web, worker 각각)가 여는 최대 DB 연결 수. 기본 10 |
| `DB_PGBOUNCER` | `true` 면 pgbouncer transaction 모드에 맞춘다(prepared statement·세션 잠금 안 씀) |
| `MIGRATE_ON_START` | `false` 면 web·worker 가 뜰 때 마이그레이션을 건너뛴다. 기본 켬 |
| `PORT` | 호스트 쪽 포트. 기본 3000 |
| `TZ` | 날짜 필터의 기준 시간대 |

외부 Postgres 를 쓸 때는 `.env` 에 `DATABASE_URL` 을 넣고 내장 db 없이 띄운다. 확장 없이 기본 Postgres 로 돈다. 마이그레이션은 컨테이너가 시작할 때 적용된다.

```bash
docker compose up -d --no-deps web worker
```

### AI 게이트웨이

플랫폼 키를 이 도구에 두지 않고, 키를 모아 둔 게이트웨이(사내 프록시 등)를 거쳐 부를 수 있다.

```bash
AI_GATEWAY_URL=https://ai-gateway.internal
AI_GATEWAY_TOKEN=...            # 게이트웨이가 받는 토큰
# AI_GATEWAY_PLATFORMS=chatgpt,gemini   # 일부만 보낼 때
```

- 게이트웨이로 보내는 플랫폼은 진짜 키 대신 `AI_GATEWAY_TOKEN` 을 보낸다. 저장된 키나 `*_API_KEY` 는 쓰지 않는다.
- 게이트웨이는 각 플랫폼의 **원래 API 를 그대로** 받아 넘겨야 한다. 이 도구는 원래 응답에서 인용 링크를 뽑기 때문에, 응답을 다른 형식으로 바꾸면 인용이 빠진다.

| 플랫폼 | 이 도구가 부르는 곳 | 토큰이 실리는 헤더 |
|---|---|---|
| ChatGPT | `{URL}/v1/responses` | `Authorization: Bearer` |
| Gemini | `{URL}/v1beta/models/{모델}:generateContent` | `x-goog-api-key` |
| Perplexity | `{URL}/v1/agent` | `Authorization: Bearer` |
| Claude | `{URL}/v1/messages` (`anthropic-version` 헤더 함께) | `x-api-key` |

- 게이트웨이가 토큰을 다른 헤더로 받으면 `AI_GATEWAY_TOKEN_HEADER` 로 헤더 이름을 준다. 그러면 위 기본 헤더 대신 그 헤더 하나로 토큰을 보낸다.
- 게이트웨이가 플랫폼마다 경로를 나눠 받으면 `OPENAI_BASE_URL` 처럼 플랫폼별 주소를 같이 준다(`ANTHROPIC_BASE_URL` 포함). 그쪽이 우선한다.
- 예: Bifrost 는 `AI_GATEWAY_TOKEN_HEADER=x-bf-vk`, `OPENAI_BASE_URL={URL}/openai`, `GEMINI_BASE_URL={URL}/genai`, `ANTHROPIC_BASE_URL={URL}/anthropic` 로 원래 API 모양 그대로 넘긴다. Perplexity Agent API 는 받지 않으므로 `PERPLEXITY_API=chat`, `PERPLEXITY_BASE_URL={URL}/v1`, `PERPLEXITY_MODEL=perplexity/sonar` 로 채팅 방식을 쓴다(그때 부르는 곳은 `{PERPLEXITY_BASE_URL}/chat/completions`).
- 설정은 환경 변수로만 한다. 설정 화면에는 켜짐 여부와 플랫폼별로 실제 부르는 주소만 보이고, 키 출처가 "AI 게이트웨이"로 바뀌며 그 플랫폼의 키 칸은 막힌다.

### 운영 DB 에 붙일 때

이미 운영 중인 Postgres 에 데이터베이스 하나를 더 만들어 붙이는 경우.

- 전용 데이터베이스와 전용 계정을 만들고, 계정에 연결 상한을 건다. xeolens 는 연결이 많이 필요 없다. `DB_POOL_MAX=2` 정도면 web·worker 합쳐 4개로 충분하다.
- pgbouncer 를 거친다면 `DB_PGBOUNCER=true`. transaction 모드에서도 돈다.
- 유닉스 소켓으로 붙을 때 주소는 `postgresql://<계정>@/<DB>?host=<소켓 폴더>&port=<포트>` 형식.
- 마이그레이션을 배포 때 한 번만 돌리려면 web·worker 에 `MIGRATE_ON_START=false` 를 주고, 같은 이미지를 `migrate` 역할로 먼저 실행한다(Kubernetes 라면 Job).

이미지의 역할은 첫 인자로 고른다.

| 역할 | 하는 일 |
|---|---|
| `web` (기본) | 화면 + API |
| `worker` | 정기 수집. 하나만 띄운다 |
| `migrate` | 마이그레이션만 적용하고 끝 |

```bash
docker run --rm --env-file .env ghcr.io/aspynlyn/xeolens:<버전> migrate
```

## API

다른 시스템은 DB 를 직접 읽지 말고 이 API 로 숫자를 가져가고 설정을 바꾼다. 자체 화면 없이 API 만으로 보기와 설정을 다 할 수 있다.

- 인증: `Authorization: Bearer <토큰>`. 읽기 토큰은 GET 만, 쓰기 토큰은 전부.
- 응답 타입: [`@xeolens/types`](packages/types)
- `/api/v1` 안에서는 필드 추가만 한다. 빼거나 뜻을 바꿀 때는 v2 를 연다.

읽기

| 요청 | 내용 |
|---|---|
| `GET /api/v1/overview` | 지표, 직전 기간, 플랫폼별, 주간 추이, 브랜드별(`brands`), 직전 기간 대비 변화(`changes`) |
| `GET /api/v1/prompts`, `/prompts/:id` | 질문별 지표, 질문 상세(답변·언급·인용) |
| `GET /api/v1/citations` | 도메인 순위, 유형별 비중, 우리 사이트가 출처에 없는 질문, URL 별 인용 수 변화 |
| `GET /api/v1/tags` | 태그별 비교(사분면) |
| `GET /api/v1/runs?limit=` | 실행 기록 |
| `GET /api/v1/site-audits?limit=` | 사이트 진단 이력 |
| `GET /api/v1/site-audits/latest`, `/site-audits/:id` | 사이트 진단 결과(GEO·SEO 통과율, 크롤러별, 검사별, 페이지별) |
| `GET /api/v1/hygiene-runs?limit=` | 위생 감사 이력 |
| `GET /api/v1/hygiene-runs/latest`, `/hygiene-runs/:id` | 위생 감사 결과. id 는 진단 id. latest 는 실패한 감사도 포함하고, 그때 `summary` 는 null |
| `GET /api/v1/hygiene-runs/latest/preview`, `/hygiene-runs/:id/preview` | 공유 미리보기. 판정이 끝난 감사만 |
| `GET /api/v1/hygiene-exceptions` | 위생 감사 예외 |
| `GET /api/v1/sites`, `/sites/:id` | 사이트 목록과 하나 |
| `GET /api/v1/brands`, `/domain-labels`, `/settings` | 설정 상태(API 키 값은 내보내지 않음) |

지표 요청 공통 쿼리: `site`, `from`, `to`(YYYY-MM-DD, `to` 포함), `platform`. 기본은 최근 7일. 응답의 `period.siteId` 가 어느 사이트 숫자인지 알려 준다.

`site` 는 사이트 id 다. 켜진 사이트가 하나면 생략해도 그 사이트로 보고, 둘 이상이면 빠뜨렸을 때 400 을 준다(엉뚱한 사이트 숫자가 나가지 않게). `/brands`, `/runs`, `/site-audits`, `/hygiene-runs` 도 `?site=` 로 거를 수 있고, `/prompts/:id` 는 질문의 사이트를 쓴다.

쓰기

사이트에 딸린 쓰기(질문, 브랜드, 실행, 진단, 다시 판정)도 `site` 를 받는다. 켜진 사이트가 하나면 생략할 수 있다.

| 요청 | 본문 |
|---|---|
| `POST /api/v1/sites` | `{ "name", "url"?, "lang"? }` |
| `PATCH /api/v1/sites/:id` | `{ "name"?, "url"?, "lang"?, "active"? }` 지우지 않고 끈다 |
| `POST /api/v1/prompts` | `{ "site"?, "prompts": [{ "text", "tags"?, "source"? }] }` 같은 사이트에 이미 있는 질문은 건너뛴다 |
| `PATCH /api/v1/prompts/:id` | `{ "tags"?, "active"? }` 문구는 바꾸지 않는다(끄고 새로 만든다) |
| `POST /api/v1/brands` | `{ "site"?, "name", "isOwn"?, "aliases"?, "domains"? }` |
| `PATCH /api/v1/brands/:id` | `{ "name"?, "isOwn"?, "aliases"?, "domains"?, "active"? }` |
| `PUT`·`DELETE /api/v1/domain-labels/:domain` | `{ "type": "media" \| "social" \| "commerce" \| "other" }` |
| `PATCH /api/v1/settings` | `{ "samplesPerPrompt"?, "scheduleIntervalHours"?, "scheduleHour"?, "models"?, "suggestInstructions"? }` null 은 기본값 |
| `POST /api/v1/suggestions` | `{ "companyName", "industry", "website"?, "competitors"?, "method"? }` 후보만 돌려준다 |
| `POST /api/v1/runs` | 실행 요청. `?site=` 면 그 사이트만, 없으면 켜진 사이트 전부. 외부 cron 은 `?trigger=schedule` |
| `POST /api/v1/rejudge` | 저장된 답변 다시 판정. `?site=` 면 그 사이트만 |
| `POST /api/v1/site-audits` | 사이트 진단 요청. 끝나면 위생 감사가 이어서 돈다. 사이트는 `?site=`. 외부 cron 은 `?trigger=schedule` |
| `POST /api/v1/hygiene-exceptions` | `{ "site"?, "rule", "path", "reason", "until"? }` 다음 감사부터 적용 |
| `PATCH /api/v1/hygiene-exceptions/:id` | `{ "active"?, "reason"?, "until"? }` 규칙과 경로는 바꾸지 않는다(끄고 새로 만든다) |

API 키는 API 로 받지 않는다. 환경 변수(운영은 시크릿 관리 도구)나 자체 화면에서만 넣는다. 위생 감사 웹훅 주소는 환경 변수로만 넣는다.

외부 cron(예: Kubernetes CronJob)으로 돌리려면 `SCHEDULE_INTERVAL_HOURS=0` 으로 내부 예약을 끄고 `POST /api/v1/runs?trigger=schedule` 을 부른다.

## 한계

- API 답변은 사람이 앱에서 받는 답변과 같지 않다. 앱의 개인화, 로그인 상태, 지역에 따라 달라질 수 있다.
- 같은 질문도 매번 답이 다르다. 표본 수가 적으면 숫자가 많이 흔들린다. 화면과 API 는 표본 수와 실패 수를 같이 보여 준다.
- 언급 판정은 별칭 문자열 매칭이라 등록하지 않은 표기(띄어쓰기 변형, 오타)는 놓친다. 별칭을 보태고 다시 판정한다.
- Gemini 출처 주소는 구글 리다이렉트 주소라 실제 주소로 풀어서 저장한다. 풀지 못하면 리다이렉트 주소가 그대로 남는다.
- 구글 AI 개요, 네이버 AI 브리핑 등 공식 API 가 없는 곳은 수집하지 않는다.
- 사이트 진단은 서버가 준 HTML 만 본다. 자바스크립트로 그리는 내용은 본문으로 세지 않는다(AI 크롤러 대부분과 같다). 크롤러가 실제로 들어왔는지(서버 로그)는 보지 않는다.
- 위생 감사는 쿼리로 페이지를 가르는 사이트(`/view?id=1`)를 한 페이지로 보고 그중 한 주소만 요청한다(`?page=N` 만 구분). 압축된 사이트맵(`.xml.gz`)은 읽지 못해 실패로 남긴다. robots.txt 가 계속 막거나 늘 상한 밖인 페이지의 지난 문제는 예외를 넣을 때까지 보류로 남는다. 읽히던 페이지가 로그인 필요(401·403) 등으로 바뀌면, 그 무렵 보류된 중복·링크 문제도 그 페이지가 다시 열리거나 사이트에서 빠질 때까지 남는다.
- Perplexity·Claude 수집기는 공식 문서(2026-11~12)를 따라 만들었고, ChatGPT·Gemini 수집기는 실제 키로 확인했다. 문제를 찾으면 이슈로 알려 주면 좋겠다.
- 화면에는 로그인이 없다. 키·브랜드·질문을 바꿀 수 있으므로 공개망에 그대로 열지 말고 사내망, VPN, 앞단 인증 뒤에 둔다.

## 개발

```bash
pnpm install
pnpm test          # 단위 테스트
pnpm typecheck
pnpm dev:direct    # 플랫폼 키로 직접 부른다
pnpm dev:gateway   # AI 게이트웨이를 거쳐 부른다(AI_GATEWAY_URL, AI_GATEWAY_TOKEN 필요)
```

- 둘 다 web 과 worker 를 개발 모드로 함께 띄우고, 마이그레이션을 먼저 돌린다. Ctrl+C 로 같이 내린다.
- `DATABASE_URL` 이 없으면 compose 의 db 를 `127.0.0.1:5433`(`DEV_DB_PORT` 로 바꿈)에 띄워 붙는다. 있으면 그 DB 에 붙는다.
- `dev:direct` 는 `.env` 에 게이트웨이 설정이 같이 있어도 무시한다. 한 `.env` 로 두 모드를 오갈 수 있다.
- `docker compose up` 으로 web·worker 가 이미 떠 있으면 내리고 쓴다. 같은 DB 에 worker 가 둘이 된다.
- 하나씩 띄우려면 `pnpm dev`, `pnpm worker`(둘 다 `DATABASE_URL` 필요).

- 키 없이 수집 흐름을 돌려 보려면 가짜 API 서버를 띄우고 `OPENAI_BASE_URL` 등을 그 주소로 준다: `pnpm tsx scripts/fake-ai-server.ts`
- 통합 테스트: 빈 DB 를 `DATABASE_URL` 로 주고 `pnpm build && pnpm test:integration`. 마이그레이션, 가짜 AI 서버로 수집 1회, API 응답, 가짜 사이트로 사이트 진단과 위생 감사까지 확인한다. CI 는 이것과 함께 마이그레이션 누락 검사, 이미지 빌드 후 `/api/health` 확인을 돌린다.
- 테이블은 Drizzle 스키마에서 `pnpm db:generate` 로, 지표 뷰는 `drizzle-kit generate --custom` 으로 만든 SQL 마이그레이션에 직접 쓴다.
- 스택: Next.js, TypeScript, Drizzle, Postgres. 이미지 하나에 역할 둘(web, worker).

## 라이선스

[MIT](LICENSE)
