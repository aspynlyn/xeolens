import { createSite, listSites } from "@/admin/sites";
import { asObject, optString, reqString } from "@/admin/validate";
import { api, Created, jsonBody } from "@/metrics/http";

export const dynamic = "force-dynamic";

// 사이트 목록. 꺼진 사이트도 온다(active=false).
export const GET = api(async () => ({ sites: await listSites() }));

// { name, url? }
export const POST = api(
  async (req) => {
    const o = asObject(await jsonBody(req));
    return new Created(await createSite({ name: reqString(o, "name", 100), url: optString(o, "url", 500) }));
  },
  { write: true },
);
