import { rejudgeAll } from "@/admin/rejudge";
import { api } from "@/metrics/http";

export const dynamic = "force-dynamic";

// 별칭을 바꾼 뒤 지난 답변에도 반영한다.
export const POST = api(async () => rejudgeAll(), { write: true });
