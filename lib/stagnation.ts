/**
 * 滞留アラートの判定（2026-12-29 決定：営業日で数える）。日数と期限超過の扱いは、設定で変えられる（Vol.15）。
 *
 *   最終更新から slowing_days（はじめは5）営業日以上たった → 🟡 鈍化（slowing）
 *   stalled_days（はじめは7）営業日以上たった              → 🔴 頓挫リスク（stalled）
 *   期限を過ぎた → overdue_level（はじめは🔴。🟡にする・使わない も選べる）
 *
 * 開始日が来るまでは数えない。開始日が最終更新より後なら、開始日から数える（プロジェクトもタスクも同じ）。
 *
 * 完了・保留のものは判定しない（保留は人が意図して止めているため）。
 * 親プロジェクトのアラートは、自分自身と、配下の終わっていないタスクのうち、いちばん悪いもの。
 */
import { businessDaysBetween, toDateOnly } from "@/lib/business-days";
import type { Initiative, InitiativeTask, OverdueLevel, StallRule, WorkStatus } from "@/lib/types";

export type StallLevel = "ok" | "slowing" | "stalled";

export const DEFAULT_STALL_RULE: StallRule = { slowing_days: 5, stalled_days: 7, overdue_level: "stalled" };

export const OVERDUE_LEVELS: readonly OverdueLevel[] = ["stalled", "slowing", "none"];

/** 使える組み合わせか。だめなら理由を返す */
export function stallRuleError(r: StallRule): string | null {
  if (![r.slowing_days, r.stalled_days].every((n) => Number.isInteger(n))) return "日数は整数で入れてください";
  if (r.slowing_days < 1 || r.slowing_days > 60) return "鈍化の日数は 1〜60 で入れてください";
  if (r.stalled_days > 90) return "頓挫リスクの日数は 90 までで入れてください";
  if (r.stalled_days <= r.slowing_days) return "頓挫リスクの日数は、鈍化より大きくしてください";
  if (!OVERDUE_LEVELS.includes(r.overdue_level)) return "期限を過ぎたときの扱いを選んでください";
  return null;
}

/** 保存先や控えの JSON から来た値を確かめる。無い・使えないときは、はじめのルールにする */
export function toStallRule(v: unknown): StallRule {
  if (!v || typeof v !== "object") return DEFAULT_STALL_RULE;
  const { slowing_days, stalled_days, overdue_level } = v as StallRule;
  const r = { slowing_days, stalled_days, overdue_level };
  return stallRuleError(r) ? DEFAULT_STALL_RULE : r;
}

/** 画面の説明文。設定した日数に合わせる */
export function ruleText(r: StallRule): { slowing: string; stalled: string } {
  return {
    slowing: `最終更新から${r.slowing_days}営業日以上${r.overdue_level === "slowing" ? "か期限超過" : ""}`,
    stalled: `${r.overdue_level === "stalled" ? "期限超過か" : ""}${r.stalled_days}営業日以上`,
  };
}

export const STALL_LABEL: Record<StallLevel, string> = {
  ok: "順調",
  slowing: "鈍化",
  stalled: "頓挫リスク",
};

export const OVERDUE_LABEL: Record<OverdueLevel, string> = {
  stalled: "🔴 頓挫リスクにする",
  slowing: "🟡 鈍化にする",
  none: "判定に使わない",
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
  item: { status: WorkStatus; updated_at: string; start?: string | null; due: string | null },
  today: string,
  rule: StallRule = DEFAULT_STALL_RULE,
): Stall {
  if (!isJudged(item.status)) return { level: "ok", idle_days: 0, overdue: false, reason: "" };
  const updated = toDateOnly(item.updated_at);
  const idle = businessDaysBetween(item.start && item.start > updated ? item.start : updated, today);
  const overdue = item.due !== null && item.due < today && rule.overdue_level !== "none";
  // 期限超過を🟡にしていても、日数で🔴になるものは🔴のまま
  if (overdue && (rule.overdue_level === "stalled" || idle < rule.stalled_days)) {
    return { level: rule.overdue_level as StallLevel, idle_days: idle, overdue, reason: `期限超過（${Number(item.due!.slice(5, 7))}/${Number(item.due!.slice(8, 10))}）` };
  }
  if (idle >= rule.stalled_days) return { level: "stalled", idle_days: idle, overdue, reason: `${idle}営業日放置` };
  if (idle >= rule.slowing_days) return { level: "slowing", idle_days: idle, overdue, reason: `${idle}営業日停滞` };
  return { level: "ok", idle_days: idle, overdue, reason: "" };
}

export function taskStall(task: InitiativeTask, today: string, rule: StallRule): Stall {
  return stallOf({ status: task.status, updated_at: task.updated_at, start: task.start_date, due: task.due_date }, today, rule);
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
  rule: StallRule,
): InitiativeStall {
  const own = stallOf({ status: initiative.status, updated_at: initiative.updated_at, start: initiative.start_date, due: initiative.end_date }, today, rule);
  let worst: Stall = own;
  let alerting = 0;
  // 完了・保留のプロジェクトは、配下のタスクも見ない
  if (isJudged(initiative.status)) {
    for (const t of tasks) {
      if (t.initiative_id !== initiative.initiative_id) continue;
      const s = taskStall(t, today, rule);
      if (s.level === "ok") continue;
      alerting++;
      if (RANK[s.level] > RANK[worst.level]) worst = { ...s, reason: `タスク「${t.title}」${s.reason}` };
    }
  }
  return { ...worst, own, alerting_tasks: alerting };
}
