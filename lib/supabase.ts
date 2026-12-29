/**
 * Supabase とのやりとり（サーバーだけで使う。app/api/data/route.ts から呼ぶ）。
 * 秘密の鍵はここでしか読まない。画面のファイルからは読み込まないこと。
 */
import type { ChangeLog } from "@/lib/change-log";
import type { ChangeSet } from "@/lib/changes";
import { nowJst } from "@/lib/dates";
import { toStallRule } from "@/lib/stagnation";
import { SCHEMA_VERSION, type PgeData } from "@/lib/types";

/** 画面にそのまま出せる日本語のエラー */
export class DbError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function config() {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key) {
    throw new DbError("保存先が未設定です。Vercel の Environment Variables に SUPABASE_URL と SUPABASE_SECRET_KEY を入れて、Redeploy してください", 503);
  }
  if (key.startsWith("sb_publishable_")) {
    throw new DbError("SUPABASE_SECRET_KEY に公開用の鍵（sb_publishable_）が入っています。秘密の鍵（sb_secret_）に入れ替えて、Redeploy してください", 503);
  }
  return { url, key };
}

async function rpc(name: string, body: unknown): Promise<unknown> {
  const { url, key } = config();
  let res: Response;
  try {
    res = await fetch(`${url}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        apikey: key,
        // 新しい形の鍵（sb_secret_）は apikey だけで送る。以前の形（JWT）は Authorization も要る
        ...(key.startsWith("eyJ") ? { authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new DbError("保存先（Supabase）につながりません。しばらく使っていないときは、Supabase で一時停止になっていないか確かめてください", 503);
  }
  if (res.ok) return res.json();

  const err = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
  console.error("supabase", name, res.status, err.code, err.message);
  if (err.message === "pge_not_empty") throw new DbError("保存先には、もうデータが入っています。読み直してください", 409);
  if (err.code === "PGRST202") throw new DbError("保存先の準備がまだです。Supabase の SQL Editor で supabase/schema.sql を実行してください", 503);
  if (err.code === "23503") throw new DbError("ほかの PC で消された（または使われている）項目に関わる変更です", 409);
  if (err.code?.startsWith("22") || err.code?.startsWith("23")) throw new DbError(`保存できない値が入っています（${err.code}）`, 400);
  if (res.status === 401 || res.status === 403) throw new DbError("保存先の鍵が違います。Vercel の SUPABASE_SECRET_KEY を確かめてください", 503);
  throw new DbError(`保存先でエラーが起きました（${res.status}）`, 503);
}

/** 保存先の日時（UTC）を、画面で使う日本時間の文字列にそろえる */
const toJst = (s: string) => nowJst(new Date(s));

export async function loadFromDb(): Promise<PgeData> {
  const d = (await rpc("pge_load", {})) as Omit<PgeData, "schema_version">;
  // 「今日」や変更理由の保存先がまだ無い版だと、書いても黙って捨てられる。読めない扱いにして気づけるようにする
  if (!d.todos || !d.reasons) throw new DbError("保存先の準備がまだです。Supabase の SQL Editor で supabase/schema.sql を実行してください", 503);
  const stamp = <T extends { created_at: string; updated_at: string }>(r: T): T => ({ ...r, created_at: toJst(r.created_at), updated_at: toJst(r.updated_at) });
  const cats = new Set(d.categories.map((c) => c.category_id));
  return {
    schema_version: SCHEMA_VERSION,
    categories: d.categories,
    lanes: d.lanes,
    members: d.members,
    initiatives: d.initiatives.map((i) => ({ ...stamp(i), collaborator_category_ids: i.collaborator_category_ids.filter((c) => cats.has(c)) })),
    initiative_tasks: d.initiative_tasks.map(stamp),
    milestones: d.milestones.map(stamp),
    todos: d.todos.map(stamp),
    reasons: d.reasons,
    me_member_id: d.me_member_id,
    stall_rule: toStallRule(d.stall_rule),
    saved_at: toJst(d.saved_at),
  };
}

export async function applyToDb(changes: ChangeSet & { replace?: boolean; expect_empty?: boolean }): Promise<string> {
  return toJst((await rpc("pge_apply", { p_changes: changes })) as string);
}

/** 変更ログ（新しい順）。1件多く読んで、続きがあるかを確かめる */
export async function loadLogsFromDb(q: { initiative_id: string | null; before: number | null; limit: number }): Promise<{ logs: ChangeLog[]; more: boolean }> {
  const rows = (await rpc("pge_logs", { p_initiative_id: q.initiative_id, p_before: q.before, p_limit: q.limit + 1 })) as ChangeLog[];
  return { logs: rows.slice(0, q.limit).map((l) => ({ ...l, at: toJst(l.at) })), more: rows.length > q.limit };
}

/** 変更ログに理由を付ける。reason が null なら外す */
export async function setReasonInDb(q: { log_ids: number[]; reason: string | null; note: string }): Promise<void> {
  await rpc("pge_set_reason", { p_log_ids: q.log_ids, p_reason: q.reason, p_note: q.note });
}
