import { deleteDomainLabel, upsertDomainLabel } from "@/admin/brands";
import { asObject, optOneOf } from "@/admin/validate";
import { DOMAIN_TYPES } from "@/db/schema";
import { BadRequest } from "@/metrics/filter";
import { api, jsonBody } from "@/metrics/http";

export const dynamic = "force-dynamic";

async function domainOf(ctx: { params: Promise<Record<string, string>> }) {
  const d = decodeURIComponent((await ctx.params).domain ?? "").trim();
  if (!d || d.length > 253) throw new BadRequest("도메인이 올바르지 않습니다.");
  return d;
}

// { type }
export const PUT = api(
  async (req, ctx) => {
    const domain = await domainOf(ctx);
    const type = optOneOf(asObject(await jsonBody(req)), "type", DOMAIN_TYPES);
    if (!type) throw new BadRequest(`type 이 필요합니다(${DOMAIN_TYPES.join(", ")}).`);
    return upsertDomainLabel(domain, type);
  },
  { write: true },
);

export const DELETE = api(
  async (_req, ctx) => ((await deleteDomainLabel(await domainOf(ctx))) ? { deleted: true } : null),
  { write: true },
);
