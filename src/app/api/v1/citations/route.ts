import { parseFilter } from "@/metrics/filter";
import { api, searchParams } from "@/metrics/http";
import { getCitationsReport } from "@/metrics/queries";

export const dynamic = "force-dynamic";
export const GET = api(async (req) => getCitationsReport(parseFilter(searchParams(req))));
