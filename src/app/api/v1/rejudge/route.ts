import { rejudge } from "@/admin/rejudge";
import { resolveSiteId } from "@/admin/sites";
import { api, searchParams } from "@/metrics/http";

export const dynamic = "force-dynamic";

// 별칭을 바꾼 뒤 지난 답변에도 반영한다. ?site= 를 주면 그 사이트 답변만, 안 주면 전체.
export const POST = api(async (req) => {
  const site = searchParams(req).get("site");
  return rejudge(site ? await resolveSiteId(site) : undefined);
}, { write: true });
