/**
 * 保存先とのやりとり（画面側）。読み書きはこのファイルだけで行う。
 * データは Supabase にあり、サーバーの /api/data を通して読み書きする（鍵はサーバーだけが持つ）。
 * メモの窓の状態だけは、PC ごとにブラウザ（localStorage）へ残す。
 */
import type { ChangeLog } from "@/lib/change-log";
import { wholeData, type ChangeSet } from "@/lib/changes";
import { isValidDate, nowJst } from "@/lib/dates";
import { DEFAULT_REASONS } from "@/lib/reasons";
import { toStallRule } from "@/lib/stagnation";
import { SyncError, type Transport } from "@/lib/sync";
import { SCHEMA_VERSION, WORK_STATUSES, type PgeData } from "@/lib/types";
import type { WinRect } from "@/lib/window-rect";

async function request<T>(init?: RequestInit, url = "/api/data"): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000), ...init });
  } catch {
    throw new SyncError("インターネットにつながっていないか、サーバーから返事がありません", "network");
  }
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) {
    throw new SyncError(body?.error ?? `サーバーでエラーが起きました（${res.status}）`, res.status === 400 || res.status === 409 ? "refused" : "server");
  }
  return body;
}

const post = async (changes: ChangeSet & { replace?: boolean; expect_empty?: boolean }) =>
  (await request<{ saved_at: string }>({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(changes) })).saved_at;

export const remote: Transport = {
  load: async () => (await request<{ data: PgeData }>()).data,
  save: post,
  replace: (data, expectEmpty) => post({ ...wholeData(data), replace: true, expect_empty: expectEmpty }),
};

/** 変更ログ（新しい順）。initiativeId を渡すと、そのプロジェクトと中のタスクだけ */
export function loadLogs(q: { initiativeId?: string; before?: number; limit: number }): Promise<{ logs: ChangeLog[]; more: boolean }> {
  const p = new URLSearchParams({ limit: String(q.limit) });
  if (q.initiativeId) p.set("initiative", q.initiativeId);
  if (q.before) p.set("before", String(q.before));
  return request(undefined, `/api/logs?${p}`);
}

/** 変更ログに理由を付ける。reason が null なら外す */
export async function saveReason(log_ids: number[], reason: string | null, note: string): Promise<void> {
  await request({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ log_ids, reason, note }) }, "/api/logs");
}

/** Supabase へ移す前に、このブラウザへ保存していたデータ。予備として残してあり、読むだけで書き換えない */
export function loadBrowserData(): PgeData | null {
  try {
    const parsed = parseImport(window.localStorage.getItem("pge-app:data:v1") ?? "");
    return parsed.ok ? parsed.data : null;
  } catch {
    return null;
  }
}

/** 書き出し用の JSON（見やすく整形） */
export function exportJson(data: PgeData): string {
  return JSON.stringify({ ...data, saved_at: nowJst() }, null, 2);
}

export type ImportResult = { ok: true; data: PgeData } | { ok: false; error: string };

const isStr = (v: unknown): v is string => typeof v === "string";
const isArr = Array.isArray;

/** 取り込む JSON を確かめる。形が合わないものは取り込まない（いまのデータは消さない） */
export function parseImport(text: string): ImportResult {
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch {
    return { ok: false, error: "JSON として読めません" };
  }
  if (!obj || typeof obj !== "object") return { ok: false, error: "中身が空です" };
  const d = obj as Record<string, unknown>;
  if (d.schema_version !== SCHEMA_VERSION) return { ok: false, error: `schema_version が ${SCHEMA_VERSION} ではありません` };
  for (const key of ["categories", "lanes", "members", "initiatives", "initiative_tasks", "milestones"]) {
    if (!isArr(d[key])) return { ok: false, error: `${key} がありません` };
  }
  const data = d as unknown as PgeData;
  const catIds = new Set(data.categories.map((c) => c.category_id));
  const laneIds = new Set(data.lanes.map((l) => l.lane_id));
  const iniIds = new Set(data.initiatives.map((i) => i.initiative_id));
  if (data.categories.length === 0) return { ok: false, error: "カテゴリーが1つもありません" };
  for (const c of data.categories) {
    if (!isStr(c.category_id) || !isStr(c.name)) return { ok: false, error: "カテゴリーの形が違います" };
  }
  for (const l of data.lanes) {
    if (!isStr(l.lane_id) || !catIds.has(l.category_id)) return { ok: false, error: `レーン「${l.name}」のカテゴリーがありません` };
  }
  for (const i of data.initiatives) {
    if (!isStr(i.initiative_id) || !isStr(i.title)) return { ok: false, error: "プロジェクトの形が違います" };
    if (!catIds.has(i.lead_category_id)) return { ok: false, error: `「${i.title}」の主幹カテゴリーがありません` };
    if (!laneIds.has(i.lane_id)) return { ok: false, error: `「${i.title}」のレーンがありません` };
    if (!isValidDate(i.start_date) || !isValidDate(i.end_date)) return { ok: false, error: `「${i.title}」の日付が違います` };
    if (!WORK_STATUSES.includes(i.status)) return { ok: false, error: `「${i.title}」の状態が違います` };
    if (!isArr(i.collaborator_category_ids)) i.collaborator_category_ids = [];
  }
  for (const t of data.initiative_tasks) {
    if (!iniIds.has(t.initiative_id)) return { ok: false, error: `タスク「${t.title}」の親プロジェクトがありません` };
    if (!WORK_STATUSES.includes(t.status)) return { ok: false, error: `タスク「${t.title}」の状態が違います` };
    // Vol.14 までの控えには開始日がない
    t.start_date ??= null;
    if (t.start_date !== null && !isValidDate(t.start_date)) return { ok: false, error: `タスク「${t.title}」の開始日が違います` };
  }
  for (const m of data.milestones) {
    if (!catIds.has(m.category_id) || !isValidDate(m.date)) return { ok: false, error: `マイルストーン「${m.title}」の形が違います` };
  }
  // Vol.16 までの控えには「今日」がない
  const taskIds = new Set(data.initiative_tasks.map((t) => t.task_id));
  const todos = (isArr(data.todos) ? data.todos : []).filter((t) => isStr(t.todo_id) && isValidDate(t.added_on) && (!t.task_id || taskIds.has(t.task_id)));
  // Vol.17 までの控えには変更理由の選択肢がない
  const reasons = isArr(data.reasons) ? data.reasons.filter((r) => isStr(r.reason_id) && isStr(r.name)) : [...DEFAULT_REASONS];
  return { ok: true, data: { ...data, todos, reasons, me_member_id: data.me_member_id ?? null, stall_rule: toStallRule(data.stall_rule) } };
}

// ─── メモの窓（書きかけのメモと、窓の位置・大きさ） ─────────────────────────────
// 使う人ごとの画面の状態なので、JSON の書き出し・取り込みには入れない

export const MEMO_STORAGE_KEY = "pge-app:memo:v1";

export interface MemoWindowState {
  open: boolean;
  minimized: boolean;
  /** null は初めて（右下に出す） */
  rect: WinRect | null;
}
interface MemoSaved extends MemoWindowState {
  text: string;
}

export function loadMemo(): MemoSaved {
  const empty: MemoSaved = { open: false, minimized: false, rect: null, text: "" };
  try {
    const o = JSON.parse(window.localStorage.getItem(MEMO_STORAGE_KEY) ?? "null") as Partial<MemoSaved> | null;
    if (!o || typeof o !== "object") return empty;
    const r = o.rect;
    const rectOk = !!r && [r.x, r.y, r.w, r.h].every((n) => Number.isFinite(n));
    return { open: o.open === true, minimized: o.minimized === true, rect: rectOk ? r : null, text: isStr(o.text) ? o.text : "" };
  } catch {
    return empty;
  }
}

export function saveMemo(patch: Partial<MemoSaved>): void {
  try {
    window.localStorage.setItem(MEMO_STORAGE_KEY, JSON.stringify({ ...loadMemo(), ...patch }));
  } catch {
    // 保存できなくても、開いている間は使える
  }
}
