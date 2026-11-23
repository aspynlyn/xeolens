import { parseFilter } from "@/metrics/filter";
import { api, searchParams } from "@/metrics/http";
import { getPromptRows, periodOf } from "@/metrics/queries";

export const dynamic = "force-dynamic";
export const GET = api(async (req) => {
  const f = parseFilter(searchParams(req));
  return { period: periodOf(f), prompts: await getPromptRows(f) };
});
