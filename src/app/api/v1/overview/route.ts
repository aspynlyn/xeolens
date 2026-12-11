import { siteFilter } from "@/admin/sites";
import { api, searchParams } from "@/metrics/http";
import { getOverview } from "@/metrics/queries";

export const dynamic = "force-dynamic";
export const GET = api(async (req) => getOverview(await siteFilter(searchParams(req))));
