import { parseFilter } from "@/metrics/filter";
import { api, searchParams } from "@/metrics/http";
import { getOverview } from "@/metrics/queries";

export const dynamic = "force-dynamic";
export const GET = api(async (req) => getOverview(parseFilter(searchParams(req))));
