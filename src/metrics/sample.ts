// 표본 경고 기준. DESIGN.md 5절.
// 노출률 같은 비율은 표본이 30 일 때 95% 신뢰구간 반폭이 최대 약 ±18%p(1.96 x √(0.25/30))다.
// 그보다 적으면 직전 기간과 10~20%p 차이도 우연과 구분하기 어려워 경고를 붙인다.
export const MIN_SAMPLE = 30;

export const isLowSample = (answers: number) => answers < MIN_SAMPLE;
