// 자사 사이트를 읽는 HTTP 호출. 크기와 시간을 묶고, 실패는 이유와 함께 돌려준다(던지지 않는다).

export const AUDIT_USER_AGENT = "xeolens (+self-hosted; GEO audit)";
const TIMEOUT_MS = 10_000;

export type Fetched = {
  status: number | null;
  finalUrl: string | null;
  contentType: string | null;
  xRobotsTag: string | null;
  body: string | null;
  error: string | null;
};

export async function fetchText(url: string, accept: string, maxBytes: number): Promise<Fetched> {
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": AUDIT_USER_AGENT, accept },
    });
    const base = {
      status: res.status,
      finalUrl: res.url || url,
      contentType: res.headers.get("content-type"),
      xRobotsTag: res.headers.get("x-robots-tag"),
    };
    const reader = res.body?.getReader();
    if (!reader) return { ...base, body: "", error: null };
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      size += value.length;
      if (size > maxBytes) {
        await reader.cancel();
        break;
      }
    }
    return { ...base, body: new TextDecoder().decode(Buffer.concat(chunks)), error: null };
  } catch (err) {
    const msg = err instanceof Error ? (err.name === "TimeoutError" ? "시간 초과" : err.message) : String(err);
    return { status: null, finalUrl: null, contentType: null, xRobotsTag: null, body: null, error: msg.slice(0, 300) };
  }
}
