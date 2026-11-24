import { idParam } from "@/admin/validate";
import { getAuditReport, latestAuditId } from "@/geo/queries";
import { api } from "@/metrics/http";

export const dynamic = "force-dynamic";

// 진단 결과. id 대신 latest 를 주면 가장 최근에 끝난 진단. 없으면 404.
export const GET = api(async (_req, ctx) => {
  const raw = (await ctx.params).id;
  const id = raw === "latest" ? await latestAuditId() : idParam(raw);
  return id === null ? null : getAuditReport(id);
});
