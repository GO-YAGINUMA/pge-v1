/**
 * データの読み書き。ベーシック認証（proxy.ts）の内側にある。
 * GET  → { data }
 * POST { upserts, deletes, me_member_id?, stall_rule?, replace?, expect_empty? } → { saved_at }
 */
import type { ChangeSet } from "@/lib/changes";
import { DbError, applyToDb, loadFromDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

function failure(e: unknown) {
  if (e instanceof DbError) return Response.json({ error: e.message }, { status: e.status });
  console.error(e);
  return Response.json({ error: "サーバーでエラーが起きました" }, { status: 500 });
}

export async function GET() {
  try {
    return Response.json({ data: await loadFromDb() }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return failure(e);
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export async function POST(request: Request) {
  // ほかのサイトのページから送りつけられた変更は受けない（ベーシック認証は自動で付いてしまうため）
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "JSON で送ってください" }, { status: 415 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "JSON で送ってください" }, { status: 400 });
  }
  if (!isObj(body) || !isObj(body.upserts) || !isObj(body.deletes) || ![...Object.values(body.upserts), ...Object.values(body.deletes)].every(Array.isArray)) {
    return Response.json({ error: "変更の形が違います" }, { status: 400 });
  }
  try {
    return Response.json({ saved_at: await applyToDb(body as unknown as ChangeSet) });
  } catch (e) {
    return failure(e);
  }
}
