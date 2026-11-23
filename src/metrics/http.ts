// /api/v1 공통: Bearer 토큰 확인, 오류를 JSON 으로.
import { timingSafeEqual } from "node:crypto";
import { BadRequest } from "./filter";

function tokenOk(header: string | null, expected: string): boolean {
  const m = /^Bearer (.+)$/.exec(header ?? "");
  if (!m?.[1]) return false;
  const a = Buffer.from(m[1]);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function api(handler: (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<unknown>) {
  return async (req: Request, ctx: { params: Promise<Record<string, string>> }) => {
    const expected = process.env.API_TOKEN;
    if (!expected) return Response.json({ error: "API_TOKEN 이 설정되지 않아 API 를 열지 않았습니다." }, { status: 503 });
    if (!tokenOk(req.headers.get("authorization"), expected)) {
      return Response.json({ error: "인증 실패" }, { status: 401, headers: { "www-authenticate": "Bearer" } });
    }
    try {
      const body = await handler(req, ctx);
      if (body === null) return Response.json({ error: "없음" }, { status: 404 });
      return Response.json(body);
    } catch (err) {
      if (err instanceof BadRequest) return Response.json({ error: err.message }, { status: 400 });
      // 경로만 남기고 쿼리는 찍지 않는다.
      console.error(`[api] ${new URL(req.url).pathname} 실패:`, err instanceof Error ? err.message : err);
      return Response.json({ error: "서버 오류" }, { status: 500 });
    }
  };
}

export const searchParams = (req: Request) => new URL(req.url).searchParams;
