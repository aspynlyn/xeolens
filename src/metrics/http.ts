// /api/v1 공통: 토큰 확인(읽기·쓰기), 본문 읽기, 오류를 JSON 으로.
import { timingSafeEqual } from "node:crypto";
import { BadRequest } from "./filter";

type Ctx = { params: Promise<Record<string, string>> };
type Handler = (req: Request, ctx: Ctx) => Promise<unknown>;

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** 요청 토큰이 어느 권한인지. 맞는 토큰이 없으면 null. */
function roleOf(header: string | null): "read" | "write" | null {
  const token = /^Bearer (.+)$/.exec(header ?? "")?.[1];
  if (!token) return null;
  const write = process.env.API_WRITE_TOKEN;
  const read = process.env.API_TOKEN;
  if (write && same(token, write)) return "write";
  if (read && same(token, read)) return "read";
  return null;
}

/** 빈 객체·배열도 그대로 돌려준다. null 이면 404. 쓰기 요청은 created 로 201 을 줄 수 있다. */
export class Created {
  constructor(readonly body: unknown) {}
}

export function api(handler: Handler, opts: { write?: boolean } = {}) {
  return async (req: Request, ctx: Ctx) => {
    if (!process.env.API_TOKEN && !process.env.API_WRITE_TOKEN) {
      return Response.json({ error: "API_TOKEN 이 설정되지 않아 API 를 열지 않았습니다." }, { status: 503 });
    }
    const role = roleOf(req.headers.get("authorization"));
    if (!role) return Response.json({ error: "인증 실패" }, { status: 401, headers: { "www-authenticate": "Bearer" } });
    if (opts.write && role !== "write") {
      return Response.json({ error: "쓰기 토큰(API_WRITE_TOKEN)이 필요합니다." }, { status: 403 });
    }
    try {
      const body = await handler(req, ctx);
      if (body === null) return Response.json({ error: "없음" }, { status: 404 });
      if (body instanceof Created) return Response.json(body.body, { status: 201 });
      return Response.json(body);
    } catch (err) {
      if (err instanceof BadRequest) return Response.json({ error: err.message }, { status: 400 });
      // 경로만 남기고 쿼리·본문은 찍지 않는다.
      console.error(`[api] ${req.method} ${new URL(req.url).pathname} 실패:`, err instanceof Error ? err.message : err);
      return Response.json({ error: "서버 오류" }, { status: 500 });
    }
  };
}

export const searchParams = (req: Request) => new URL(req.url).searchParams;

/** JSON 본문. 크기는 256KB 까지. */
export async function jsonBody(req: Request): Promise<unknown> {
  const text = await req.text();
  if (text.length > 256_000) throw new BadRequest("본문이 너무 큽니다.");
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new BadRequest("본문이 올바른 JSON 이 아닙니다.");
  }
}
