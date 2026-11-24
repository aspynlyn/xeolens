// 정기 실행을 지금 넣을지 정한다. DB 없이 계산만 한다.
//
// - hour 가 없으면: 마지막 정기 실행 시작부터 intervalHours 가 지나면 넣는다.
// - hour 가 있으면: 간격을 일 단위로 올림해서(최소 1일) 그만큼 날짜가 바뀌었고,
//   지금이 그날 hour 시 이후이면 넣는다. 그 시각에 worker 가 꺼져 있었으면 켜진 뒤 바로 넣는다.
//   날짜와 시각은 timeZone(기본은 프로세스의 TZ) 기준이다.

export type Schedule = {
  /** 0 이면 끈다 */
  intervalHours: number;
  /** 0~23. null 이면 시각을 따지지 않는다 */
  hour: number | null;
};

const DAY_MS = 24 * 3600_000;

function localParts(d: Date, timeZone?: string): { day: number; hour: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  // 그 지역 날짜를 일 번호로 바꿔 날짜 차이를 센다.
  const day = Math.round(Date.UTC(get("year"), get("month") - 1, get("day")) / DAY_MS);
  return { day, hour: get("hour") };
}

export function isScheduleDue(s: Schedule, last: Date | null, now: Date, timeZone?: string): boolean {
  if (s.intervalHours <= 0) return false;
  if (s.hour === null) return !last || now.getTime() - last.getTime() >= s.intervalHours * 3600_000;

  const today = localParts(now, timeZone);
  if (today.hour < s.hour) return false;
  if (!last) return true;
  const days = Math.max(1, Math.ceil(s.intervalHours / 24));
  return today.day - localParts(last, timeZone).day >= days;
}
