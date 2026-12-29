/**
 * 「NEW」の目印（Vol.16）。追加から NEW_DAYS 営業日たつまで出す。
 * 対象はプロジェクト・子タスク・マイルストーン。保存はせず、追加した日時（created_at）から毎回決める。
 */
import { businessDaysBetween } from "@/lib/business-days";
import type { WorkStatus } from "@/lib/types";

export const NEW_DAYS = 3;

/** この日時より前に追加したものには付けない（この機能を本番に入れた日時） */
export const NEW_SINCE = "2026-12-29T15:49:00+09:00";

export function isNew(item: { created_at: string; status?: WorkStatus }, today: string): boolean {
  if (item.status === "done") return false;
  if (!(Date.parse(item.created_at) >= Date.parse(NEW_SINCE))) return false;
  return businessDaysBetween(item.created_at, today) < NEW_DAYS;
}
