/**
 * 「今日」の画面の計算（純粋な関数）。終わるまで翌日に持ち越し、終えたものはその日のうちだけ出す。
 */
import { businessDaysBetween, toDateOnly } from "@/lib/business-days";
import type { Initiative, InitiativeTask, PgeData, Todo } from "@/lib/types";

/** 期限がこの営業日数以内なら「期限が近い」に出す */
export const SOON_DAYS = 3;

export interface TodayItem {
  todo: Todo;
  task: InitiativeTask | null;
  initiative: Initiative | null;
  title: string;
  done: boolean;
  /** 入れてから何日目か（営業日で数える。入れた日が1） */
  day: number;
}

export function todayItems(data: PgeData, today: string): TodayItem[] {
  return data.todos
    .filter((t) => t.member_id === data.me_member_id)
    .sort((a, b) => a.sort_order - b.sort_order)
    .flatMap((todo): TodayItem[] => {
      const task = todo.task_id ? (data.initiative_tasks.find((t) => t.task_id === todo.task_id) ?? null) : null;
      if (todo.task_id && !task) return [];
      const done = task ? task.status === "done" : todo.done_on !== null;
      // 終えた日を控えていない子タスク（Vol.18 までに完了にしたもの）は、最終更新日で見る
      const doneOn = todo.done_on ?? (task && toDateOnly(task.updated_at));
      if (done && doneOn !== today) return [];
      return [
        {
          todo,
          task,
          initiative: task ? (data.initiatives.find((i) => i.initiative_id === task.initiative_id) ?? null) : null,
          title: task ? task.title : todo.title,
          done,
          day: businessDaysBetween(todo.added_on, today) + 1,
        },
      ];
    });
}

export interface Candidate {
  task: InitiativeTask;
  initiative: Initiative;
}
export type CandidateGroup = "overdue" | "soon" | "active" | "later";
export const CANDIDATE_LABEL: Record<CandidateGroup, string> = {
  overdue: "期限を過ぎている",
  soon: "期限が近い（3営業日以内）",
  active: "進行中・開始日が来ている",
  later: "これから",
};

/** まだ「今日」に入れていない子タスクを、急ぐ順の4つに分ける。完了・保留は出さない */
export function candidates(data: PgeData, today: string, mineOnly: boolean): Record<CandidateGroup, Candidate[]> {
  const out: Record<CandidateGroup, Candidate[]> = { overdue: [], soon: [], active: [], later: [] };
  const taken = new Set(todayItems(data, today).map((i) => i.todo.task_id));
  const open = (s: string) => s !== "done" && s !== "on_hold";
  for (const task of data.initiative_tasks) {
    if (!open(task.status) || taken.has(task.task_id)) continue;
    if (mineOnly && task.ball_holder_id !== data.me_member_id) continue;
    const initiative = data.initiatives.find((i) => i.initiative_id === task.initiative_id);
    if (!initiative || !open(initiative.status)) continue;
    const due = task.due_date;
    const group: CandidateGroup =
      due && due < today ? "overdue"
      : due && businessDaysBetween(today, due) <= SOON_DAYS ? "soon"
      : task.status !== "not_started" || (task.start_date && task.start_date <= today) ? "active"
      : "later";
    out[group].push({ task, initiative });
  }
  const key = (c: Candidate) => c.task.due_date ?? c.task.start_date ?? "9999";
  for (const g of Object.values(out)) g.sort((a, b) => key(a).localeCompare(key(b)) || a.task.sort_order - b.task.sort_order);
  return out;
}

/** 動いているのに、子タスクが1つもないプロジェクト（選ぶものが無いので知らせる） */
export function withoutTasks(data: PgeData, today: string): Initiative[] {
  const has = new Set(data.initiative_tasks.map((t) => t.initiative_id));
  return data.initiatives.filter((i) => !has.has(i.initiative_id) && i.status !== "done" && i.status !== "on_hold" && (i.status !== "not_started" || i.start_date <= today));
}
