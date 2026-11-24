import { listDomainLabels } from "@/admin/brands";
import { api } from "@/metrics/http";

export const dynamic = "force-dynamic";

export const GET = api(async () => ({ domainLabels: await listDomainLabels() }));
