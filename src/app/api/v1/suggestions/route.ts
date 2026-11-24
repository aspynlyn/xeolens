import { buildSuggestions } from "@/admin/suggest";
import { asObject, optOneOf, optString, optStringArray, reqString } from "@/admin/validate";
import { api, jsonBody } from "@/metrics/http";

export const dynamic = "force-dynamic";

// { companyName, industry, website?, competitors?, method?: "llm" | "template" }
// 후보만 돌려주고 저장하지 않는다. 고른 것은 POST /api/v1/prompts 로 저장한다.
export const POST = api(
  async (req) => {
    const o = asObject(await jsonBody(req));
    return buildSuggestions({
      companyName: reqString(o, "companyName", 100),
      industry: reqString(o, "industry", 100),
      website: optString(o, "website", 300) || undefined,
      competitors: optStringArray(o, "competitors", 20),
      method: optOneOf(o, "method", ["llm", "template"] as const),
    });
  },
  { write: true },
);
