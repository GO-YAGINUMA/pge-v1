/**
 * 滞留アラートの判定（2026-12-29 決定：営業日で数える）。
 *
 *   最終更新から 5営業日以上たった            → 🟡 鈍化（slowing）
 *   期限を過ぎた、または 7営業日以上たった     → 🔴 頓挫リスク（stalled）
 *
 * 完了・保留のものは判定しない（保留は人が意図して止めているため）。
 * 親プロジェクトのアラートは、自分自身と、配下の終わっていないタスクのうち、いちばん悪いもの。
 */
import { businessDaysBetween, toDateOnly } from "@/lib/business-days";
import type { Initiative, InitiativeTask, WorkStatus } from "@/lib/types";

export type StallLevel = "ok" | "slowing" | "stalled";

export const SLOWING_DAYS = 5;
export const STALLED_DAYS = 7;

export const STALL_LABEL: Record<StallLevel, string> = {
  ok: "順調",
  slowing: "鈍化",
  stalled: "頓挫リスク",
};

export interface Stall {
  level: StallLevel;
  /** 最終更新からの営業日 */
  idle_days: number;
  overdue: boolean;
  /** 画面に出す理由。例: "5営業日停滞" "期限超過（3/10）" */
  reason: string;
}

const RANK: Record<StallLevel, number> = { ok: 0, slowing: 1, stalled: 2 };

export function worse(a: StallLevel, b: StallLevel): StallLevel {
  return RANK[a] >= RANK[b] ? a : b;
}

function isJudged(status: WorkStatus): boolean {
  return status !== "done" && status !== "on_hold";
}

/** 1件（プロジェクトかタスク）の判定 */
export function stallOf(
  item: { status: WorkStatus; updated_at: string; due: string | null },
  today: string,
): Stall {
  if (!isJudged(item.status)) return { level: "ok", idle_days: 0, overdue: false, reason: "" };
  const idle = businessDaysBetween(toDateOnly(item.updated_at), today);
  const overdue = item.due !== null && item.due < today;
  if (overdue) {
    return { level: "stalled", idle_days: idle, overdue, reason: `期限超過（${Number(item.due!.slice(5, 7))}/${Number(item.due!.slice(8, 10))}）` };
  }
  if (idle >= STALLED_DAYS) return { level: "stalled", idle_days: idle, overdue, reason: `${idle}営業日放置` };
  if (idle >= SLOWING_DAYS) return { level: "slowing", idle_days: idle, overdue, reason: `${idle}営業日停滞` };
  return { level: "ok", idle_days: idle, overdue, reason: "" };
}

export function taskStall(task: InitiativeTask, today: string): Stall {
  return stallOf({ status: task.status, updated_at: task.updated_at, due: task.due_date }, today);
}

export interface InitiativeStall extends Stall {
  /** 自分自身の判定 */
  own: Stall;
  /** アラートが出ているタスクの数 */
  alerting_tasks: number;
}

export function initiativeStall(
  initiative: Initiative,
  tasks: readonly InitiativeTask[],
  today: string,
): InitiativeStall {
  const own = stallOf({ status: initiative.status, updated_at: initiative.updated_at, due: initiative.end_date }, today);
  let worst: Stall = own;
  let alerting = 0;
  // 完了・保留のプロジェクトは、配下のタスクも見ない
  if (isJudged(initiative.status)) {
    for (const t of tasks) {
      if (t.initiative_id !== initiative.initiative_id) continue;
      const s = taskStall(t, today);
      if (s.level === "ok") continue;
      alerting++;
      if (RANK[s.level] > RANK[worst.level]) worst = { ...s, reason: `タスク「${t.title}」${s.reason}` };
    }
  }
  return { ...worst, own, alerting_tasks: alerting };
}
