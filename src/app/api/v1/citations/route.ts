import { siteFilter } from "@/admin/sites";
import { api, searchParams } from "@/metrics/http";
import { getCitationsReport } from "@/metrics/queries";

export const dynamic = "force-dynamic";
export const GET = api(async (req) => getCitationsReport(await siteFilter(searchParams(req))));
