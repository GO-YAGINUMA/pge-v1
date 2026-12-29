/**
 * 変更ログを読む（書くのは Supabase の trigger）。ベーシック認証（proxy.ts）の内側にある。
 * GET ?limit=200&initiative=<id>&before=<log_id> → { logs, more }
 */
import type { NextRequest } from "next/server";
import { DbError, loadLogsFromDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const toInt = (v: string | null) => (v && /^\d{1,15}$/.test(v) ? Number(v) : null);

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  try {
    const result = await loadLogsFromDb({
      initiative_id: q.get("initiative"),
      before: toInt(q.get("before")),
      limit: Math.min(Math.max(toInt(q.get("limit")) ?? 200, 1), 1000),
    });
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof DbError) return Response.json({ error: e.message }, { status: e.status });
    console.error(e);
    return Response.json({ error: "サーバーでエラーが起きました" }, { status: 500 });
  }
}
