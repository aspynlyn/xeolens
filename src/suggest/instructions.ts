// LLM 에게 주는 기본 지시문. 설정(settings 의 suggest.instructions)에서 바꿀 수 있다.
// 회사 정보와 규칙은 아래 buildRequest 가 뒤에 붙인다.
export const DEFAULT_INSTRUCTIONS = `너는 AI 검색 노출을 재기 위한 질문 목록을 만든다.
실제 소비자가 ChatGPT·Gemini·Perplexity 같은 AI 에게 물을 법한 질문을 한국어로 쓴다.

- 질문은 구체적이고 짧게, 한 문장으로 쓴다.
- 여러 종류를 섞는다: 추천(recommend), 비교(compare), 방법(howto), 가격(price), 기타(other).
- 같은 뜻을 말만 바꿔 반복하지 않는다.
- 업종과 웹사이트 내용에서 드러나는 실제 서비스 범위 안에서만 만든다.`;
