/**
 * 保存先（Phase 0 は localStorage）。読み書きはこのファイルだけで行う。
 * Supabase に移すときは load / save をこのファイルの中で差し替える（画面は触らない）。
 */
import { isValidDate, nowJst } from "@/lib/dates";
import { buildSeed } from "@/lib/seed";
import { SCHEMA_VERSION, WORK_STATUSES, type PgeData } from "@/lib/types";
import type { WinRect } from "@/lib/window-rect";

export const STORAGE_KEY = "pge-app:data:v1";

export function loadData(): PgeData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = parseImport(raw);
      if (parsed.ok) return parsed.data;
    }
  } catch {
    // 読めないときは初期データで始める
  }
  return buildSeed(nowJst());
}

export function saveData(data: PgeData): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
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
  }
  for (const m of data.milestones) {
    if (!catIds.has(m.category_id) || !isValidDate(m.date)) return { ok: false, error: `マイルストーン「${m.title}」の形が違います` };
  }
  return { ok: true, data: { ...data, me_member_id: data.me_member_id ?? null } };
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
