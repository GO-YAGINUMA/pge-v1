/**
 * 変更ログを読む（書くのは Supabase の trigger）・理由を付ける。ベーシック認証（proxy.ts）の内側にある。
 * GET ?limit=200&initiative=<id>&before=<log_id> → { logs, more }
 * POST { log_ids, reason, note } → { ok: true }（reason が null なら外す）
 */
import type { NextRequest } from "next/server";
import { DbError, loadLogsFromDb, setReasonInDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const toInt = (v: string | null) => (v && /^\d{1,15}$/.test(v) ? Number(v) : null);

function failure(e: unknown) {
  if (e instanceof DbError) return Response.json({ error: e.message }, { status: e.status });
  console.error(e);
  return Response.json({ error: "サーバーでエラーが起きました" }, { status: 500 });
}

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
    return failure(e);
  }
}

export async function POST(request: Request) {
  // ほかのサイトのページから送りつけられた変更は受けない（/api/data と同じ）
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "JSON で送ってください" }, { status: 415 });
  }
  const b = (await request.json().catch(() => null)) as { log_ids?: unknown; reason?: unknown; note?: unknown } | null;
  const ids = b?.log_ids;
  const reasonOk = b?.reason === null || (typeof b?.reason === "string" && !!b.reason.trim() && b.reason.length <= 200);
  if (!b || !Array.isArray(ids) || !ids.length || ids.length > 1000 || !ids.every(Number.isSafeInteger) || !reasonOk || typeof b.note !== "string" || b.note.length > 1000) {
    return Response.json({ error: "変更理由の形が違います" }, { status: 400 });
  }
  try {
    await setReasonInDb({ log_ids: ids as number[], reason: b.reason as string | null, note: b.note });
    return Response.json({ ok: true });
  } catch (e) {
    return failure(e);
  }
}
