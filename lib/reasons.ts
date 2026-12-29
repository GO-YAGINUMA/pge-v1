/**
 * 変更理由：どの変更で聞くか・続けて変えた分のまとめ方。純粋な関数だけを置く。
 * 理由は変更ログの1行ごとに付ける（保存先は change_reasons）。選択肢は設定の画面で変えられる（reasons）。
 */
import type { ChangeLog } from "@/lib/change-log";
import type { Reason } from "@/lib/types";

/** はじめの選択肢（supabase/schema.sql の初期データと同じ） */
export const DEFAULT_REASONS: readonly Reason[] = [
  "優先順位が変わった",
  "前の作業が遅れている",
  "確認・承認を待っている",
  "社外（取引先・制作会社など）の都合",
  "人手・時間が足りない",
  "作業の範囲や内容が変わった",
  "見積もりが甘かった",
  "予定より早く進んだ",
  "その他",
].map((name, i, all) => ({ reason_id: `reason_${i + 1}`, name, has_note: i === all.length - 1, sort_order: i + 1 }));

const PLAN_TABLES = ["initiatives", "initiative_tasks", "milestones"];
const DATE_FIELDS = ["start_date", "end_date", "due_date", "date"];

/**
 * 計画が変わったときだけ聞く：日付の変更・「保留」への変更・削除。
 * 空いていた日付を初めて入れたときは、計画の変更ではないので聞かない。
 */
export function needsReason(log: Pick<ChangeLog, "action" | "table_name" | "before" | "after">): boolean {
  if (!PLAN_TABLES.includes(log.table_name)) return false;
  if (log.action === "delete") return true;
  if (log.action !== "update") return false;
  const { before, after } = log;
  return after?.status === "on_hold" || DATE_FIELDS.some((k) => !!after && k in after && !!before?.[k]);
}

const rowKey = (l: ChangeLog) => `${l.table_name} ${l.row_id}`;

/** 同じ1件を続けて変えた分を、最初の値 → 最後の値の1行にまとめる。元に戻った項目は外す */
export function mergeLogs(logs: readonly ChangeLog[]): ChangeLog[] {
  const merged = new Map<string, ChangeLog>();
  for (const l of [...logs].sort((a, b) => a.log_id - b.log_id)) {
    const prev = merged.get(rowKey(l));
    if (!prev || l.action !== "update") {
      merged.set(rowKey(l), l);
      continue;
    }
    const before = { ...l.before, ...prev.before };
    const after = { ...prev.after, ...l.after };
    for (const k of Object.keys(after)) {
      if (JSON.stringify(before[k]) === JSON.stringify(after[k])) {
        delete before[k];
        delete after[k];
      }
    }
    merged.set(rowKey(l), { ...l, before, after, names: { ...prev.names, ...l.names } });
  }
  return [...merged.values()];
}

/**
 * 画面の下で理由を聞く変更を決める。cur はいま聞いているもの、fresh は保存されたばかりのログ。
 * 同じ1件を続けて変えたらまとめ、元に戻したら聞くのをやめる。別の件を変えたら、新しいほうだけを聞く。
 */
export function nextAsk(cur: readonly ChangeLog[], fresh: readonly ChangeLog[]): ChangeLog[] {
  const keys = new Set(cur.map(rowKey));
  const pool = fresh.some((l) => keys.has(rowKey(l))) ? [...cur, ...fresh.filter((l) => keys.has(rowKey(l)) || needsReason(l))] : fresh.some(needsReason) ? fresh.filter(needsReason) : [...cur];
  const alive = new Set(mergeLogs(pool).filter(needsReason).map(rowKey));
  return pool.filter((l) => alive.has(rowKey(l)));
}
