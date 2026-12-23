// 자사 사이트를 읽는 HTTP 호출. 크기와 시간을 묶고, 실패는 이유와 함께 돌려준다(던지지 않는다).
import { tagsOf } from "./hygiene/html";

export const AUDIT_USER_AGENT = "xeolens (+self-hosted; GEO audit)";
const TIMEOUT_MS = 10_000;
export const TIMED_OUT = "시간 초과";

export type Fetched = {
  status: number | null;
  finalUrl: string | null;
  contentType: string | null;
  xRobotsTag: string | null;
  body: string | null;
  error: string | null;
  location: string | null;
  retryAfter: string | null;
  /** 본문이 maxBytes 를 넘어 잘렸다 */
  truncated: boolean;
};

const charsetIn = (contentType: string | null | undefined) => /charset\s*=\s*["']?([^\s"';]+)/i.exec(contentType ?? "")?.[1];

/** 이름이 없거나 모르는 문자셋이면 null */
function decoderOf(label: string | undefined): TextDecoder | null {
  try {
    return label ? new TextDecoder(label) : null;
  } catch {
    return null;
  }
}

/** 문서 앞 end 바이트, 또는 body 가 시작하기 전의 meta 가 적은 문자셋. 주석과 다른 속성 값에 든 것은 세지 않는다 */
function metaDecoder(body: Buffer, end?: number): TextDecoder | null {
  let head = body.toString("latin1", 0, end);
  const comment = head.lastIndexOf("<!--");
  if (comment >= 0 && !/-->|(?<!^<!)--!>/.test(head.slice(comment))) head = head.slice(0, comment);
  for (const { name, attrs, veiled } of tagsOf(head)) {
    if (name === "body" && end === undefined) break;
    if (name !== "meta" || veiled) continue;
    const declared = attrs.get("http-equiv")?.trim().toLowerCase() === "content-type" ? charsetIn(attrs.get("content")) : undefined;
    const decoder = decoderOf(attrs.get("charset")?.trim() || declared);
    if (decoder) return decoder;
  }
  return null;
}

const BOMS = [["utf-8", [0xef, 0xbb, 0xbf]], ["utf-16be", [0xfe, 0xff]], ["utf-16le", [0xff, 0xfe]]] as const;

/** BOM, 헤더, 없거나 모르는 이름(MS949 등)이면 meta 가 적은 문자셋, 그것도 없으면 UTF-8 */
function decoderFor(contentType: string | null, body: Buffer): TextDecoder {
  // HTML 표준은 BOM 을 헤더보다 먼저 따른다. 기본 문자셋을 안 바꾼 서버가 UTF-8 문서에 다른 이름을 붙여 보내는 일이 흔하다.
  const bom = BOMS.find(([, bytes]) => bytes.every((b, i) => body[i] === b));
  if (bom) return new TextDecoder(bom[0]);
  const header = decoderOf(charsetIn(contentType));
  if (header) return header;
  // 브라우저는 앞 1024바이트에서 못 찾으면, head 를 읽다 만난 meta 로 다시 푼다.
  const meta = metaDecoder(body, 1024) ?? metaDecoder(body);
  // meta 를 ASCII 로 읽어 냈으니 UTF-16 일 수 없다. HTML 표준도 이때 UTF-8 로 읽는다.
  return meta && !meta.encoding.startsWith("utf-16") ? meta : new TextDecoder();
}

export async function fetchText(
  url: string,
  accept: string,
  maxBytes: number,
  opts: {
    redirect?: "follow" | "manual";
    timeoutMs?: number;
    method?: "GET" | "HEAD";
    headers?: Record<string, string>;
    /** 문서가 적은 문자셋으로 푼다. 사이트 진단은 통과율이 달라지지 않게 켜지 않는다 */
    declaredCharset?: boolean;
  } = {},
): Promise<Fetched> {
  try {
    const res = await fetch(url, {
      method: opts.method ?? "GET",
      redirect: opts.redirect ?? "follow",
      signal: AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS),
      headers: { "user-agent": AUDIT_USER_AGENT, accept, ...opts.headers },
    });
    const location = res.headers.get("location");
    const base = {
      status: res.status,
      finalUrl: res.url || url,
      contentType: res.headers.get("content-type"),
      xRobotsTag: res.headers.get("x-robots-tag"),
      // 헤더 값은 바이트를 latin1 로 푼 것이라, 한글을 그대로 적은 주소가 깨진다. fetch 가 스스로 따라갈 때처럼 UTF-8 로 되돌린다.
      location: location && Buffer.from(location, "latin1").toString(),
      retryAfter: res.headers.get("retry-after"),
    };
    const reader = res.body?.getReader();
    if (!reader) return { ...base, body: "", error: null, truncated: false };
    const chunks: Uint8Array[] = [];
    let size = 0;
    let truncated = false;
    for (;;) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      size += value.length;
      if (size > maxBytes) {
        truncated = true;
        await reader.cancel();
        break;
      }
    }
    const bytes = Buffer.concat(chunks);
    const decoder = opts.declaredCharset ? decoderFor(base.contentType, bytes) : new TextDecoder();
    // NUL 은 Postgres jsonb 가 받지 않는다.
    return { ...base, body: decoder.decode(bytes).replaceAll("\0", ""), error: null, truncated };
  } catch (err) {
    const msg = err instanceof Error ? (err.name === "TimeoutError" ? TIMED_OUT : err.message) : String(err);
    return {
      status: null, finalUrl: null, contentType: null, xRobotsTag: null, body: null, error: msg.slice(0, 300),
      location: null, retryAfter: null, truncated: false,
    };
  }
}
