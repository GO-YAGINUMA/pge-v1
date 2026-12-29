/**
 * データを書き換える操作（純粋な関数。新しい PgeData を返す）。
 * 画面からの変更はすべてここを通す。タスクを動かしたら親プロジェクトの最終更新日も進める（滞留が消える）。
 */
import type {
  Category,
  Initiative,
  InitiativeId,
  InitiativeTask,
  Lane,
  Member,
  Milestone,
  PgeData,
  TaskId,
  Todo,
  WorkStatus, Reason } from "@/lib/types";

export function newId(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replaceAll("-", "").slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rand}`;
}

function nextOrder(items: readonly { sort_order: number }[]): number {
  return items.reduce((m, i) => Math.max(m, i.sort_order), 0) + 1;
}

function touchInitiative(data: PgeData, id: InitiativeId, now: string): Initiative[] {
  return data.initiatives.map((i) => (i.initiative_id === id ? { ...i, updated_at: now } : i));
}

// ─── 親プロジェクト ─────────────────────────────

export type InitiativeDraft = Omit<Initiative, "initiative_id" | "created_at" | "updated_at" | "sort_order" | "phase">;

export function createInitiative(data: PgeData, draft: InitiativeDraft, now: string, id = newId("ini")): PgeData {
  const ini: Initiative = {
    ...draft,
    collaborator_category_ids: draft.collaborator_category_ids.filter((c) => c !== draft.lead_category_id),
    initiative_id: id,
    sort_order: nextOrder(data.initiatives),
    created_at: now,
    updated_at: now,
    phase: null,
  };
  return { ...data, initiatives: [...data.initiatives, ini] };
}

export function updateInitiative(data: PgeData, id: InitiativeId, patch: Partial<InitiativeDraft>, now: string): PgeData {
  return {
    ...data,
    initiatives: data.initiatives.map((i) => {
      if (i.initiative_id !== id) return i;
      const next = { ...i, ...patch, updated_at: now };
      next.collaborator_category_ids = next.collaborator_category_ids.filter((c) => c !== next.lead_category_id);
      if (next.end_date < next.start_date) next.end_date = next.start_date;
      return next;
    }),
  };
}

export function deleteInitiative(data: PgeData, id: InitiativeId): PgeData {
  return {
    ...data,
    initiatives: data.initiatives.filter((i) => i.initiative_id !== id),
    initiative_tasks: data.initiative_tasks.filter((t) => t.initiative_id !== id),
    todos: data.todos.filter((x) => !x.task_id || data.initiative_tasks.find((t) => t.task_id === x.task_id)?.initiative_id !== id),
  };
}

// ─── WBS 子タスク ─────────────────────────────

export function addTask(
  data: PgeData,
  initiativeId: InitiativeId,
  title: string,
  now: string,
  opts: { ball_holder_id?: string | null; start_date?: string | null; due_date?: string | null } = {},
  id = newId("task"),
): PgeData {
  const siblings = data.initiative_tasks.filter((t) => t.initiative_id === initiativeId);
  const parent = data.initiatives.find((i) => i.initiative_id === initiativeId);
  const task: InitiativeTask = {
    task_id: id,
    initiative_id: initiativeId,
    title,
    status: "not_started",
    // 書かなければ親と同じ人。null を渡すと未設定にする
    ball_holder_id: opts.ball_holder_id === undefined ? (parent?.ball_holder_id ?? null) : opts.ball_holder_id,
    start_date: opts.start_date ?? null,
    due_date: opts.due_date ?? null,
    sort_order: nextOrder(siblings),
    created_at: now,
    updated_at: now,
  };
  return { ...data, initiative_tasks: [...data.initiative_tasks, task], initiatives: touchInitiative(data, initiativeId, now) };
}

export function updateTask(
  data: PgeData,
  taskId: TaskId,
  patch: Partial<Pick<InitiativeTask, "title" | "status" | "ball_holder_id" | "start_date" | "due_date">>,
  now: string,
): PgeData {
  const task = data.initiative_tasks.find((t) => t.task_id === taskId);
  if (!task) return data;
  const done = (patch.status ?? task.status) === "done";
  // 終えた日は「今日」の側に控える。前から完了のもの（Vol.18 までの分）は、最終更新日が進む前の日付を使う
  const doneOn = (task.status === "done" ? task.updated_at : now).slice(0, 10);
  return {
    ...data,
    todos: data.todos.map((x) => {
      if (x.task_id !== taskId) return x;
      const done_on = done ? (x.done_on ?? doneOn) : null;
      return done_on === x.done_on ? x : { ...x, done_on, updated_at: now };
    }),
    initiative_tasks: data.initiative_tasks.map((t) => (t.task_id === taskId ? { ...t, ...patch, updated_at: now } : t)),
    initiatives: touchInitiative(data, task.initiative_id, now),
  };
}

export function toggleTaskDone(data: PgeData, taskId: TaskId, now: string): PgeData {
  const task = data.initiative_tasks.find((t) => t.task_id === taskId);
  if (!task) return data;
  const status: WorkStatus = task.status === "done" ? "in_progress" : "done";
  return updateTask(data, taskId, { status }, now);
}

export function deleteTask(data: PgeData, taskId: TaskId, now: string): PgeData {
  const task = data.initiative_tasks.find((t) => t.task_id === taskId);
  if (!task) return data;
  return {
    ...data,
    initiative_tasks: data.initiative_tasks.filter((t) => t.task_id !== taskId),
    todos: data.todos.filter((x) => x.task_id !== taskId),
    initiatives: touchInitiative(data, task.initiative_id, now),
  };
}

/** 並び順を1つ上（-1）か下（+1）へ */
export function moveTask(data: PgeData, taskId: TaskId, dir: -1 | 1, now: string): PgeData {
  const task = data.initiative_tasks.find((t) => t.task_id === taskId);
  if (!task) return data;
  const siblings = data.initiative_tasks
    .filter((t) => t.initiative_id === task.initiative_id)
    .sort((a, b) => a.sort_order - b.sort_order);
  const idx = siblings.findIndex((t) => t.task_id === taskId);
  const swap = siblings[idx + dir];
  if (!swap) return data;
  return {
    ...data,
    initiative_tasks: data.initiative_tasks.map((t) => {
      if (t.task_id === task.task_id) return { ...t, sort_order: swap.sort_order };
      if (t.task_id === swap.task_id) return { ...t, sort_order: task.sort_order };
      return t;
    }),
    initiatives: touchInitiative(data, task.initiative_id, now),
  };
}

export function tasksOf(data: PgeData, initiativeId: InitiativeId): InitiativeTask[] {
  return data.initiative_tasks
    .filter((t) => t.initiative_id === initiativeId)
    .sort((a, b) => a.sort_order - b.sort_order);
}

// ─── マイルストーン ─────────────────────────────

export type MilestoneDraft = Omit<Milestone, "milestone_id" | "created_at" | "updated_at">;

export function createMilestone(data: PgeData, draft: MilestoneDraft, now: string, id = newId("ms")): PgeData {
  return { ...data, milestones: [...data.milestones, { ...draft, milestone_id: id, created_at: now, updated_at: now }] };
}

export function updateMilestone(data: PgeData, id: string, patch: Partial<MilestoneDraft>, now: string): PgeData {
  return {
    ...data,
    milestones: data.milestones.map((m) => (m.milestone_id === id ? { ...m, ...patch, updated_at: now } : m)),
  };
}

export function deleteMilestone(data: PgeData, id: string): PgeData {
  return { ...data, milestones: data.milestones.filter((m) => m.milestone_id !== id) };
}

// ─── 今日（子タスクから選んだもの・書き足した用事） ─────────────────────────────

export function addTodo(data: PgeData, item: { task_id: TaskId } | { title: string }, now: string, id = newId("todo")): PgeData {
  const todo: Todo = {
    todo_id: id,
    member_id: data.me_member_id,
    task_id: "task_id" in item ? item.task_id : null,
    title: "title" in item ? item.title : "",
    added_on: now.slice(0, 10),
    done_on: null,
    sort_order: nextOrder(data.todos),
    created_at: now,
    updated_at: now,
  };
  return { ...data, todos: [...data.todos, todo] };
}

/** チェックを付ける・外す。子タスクのほうは、元の子タスクを完了にする（戻すと進行中） */
export function toggleTodo(data: PgeData, id: string, now: string): PgeData {
  const todo = data.todos.find((t) => t.todo_id === id);
  if (!todo) return data;
  if (todo.task_id) return toggleTaskDone(data, todo.task_id, now);
  return { ...data, todos: data.todos.map((t) => (t.todo_id === id ? { ...t, done_on: t.done_on ? null : now.slice(0, 10), updated_at: now } : t)) };
}

export function renameTodo(data: PgeData, id: string, title: string, now: string): PgeData {
  return { ...data, todos: data.todos.map((t) => (t.todo_id === id ? { ...t, title, updated_at: now } : t)) };
}

/** 今日から外す。子タスクは元のプロジェクトに残る。用事は消える */
export function removeTodo(data: PgeData, id: string): PgeData {
  return { ...data, todos: data.todos.filter((t) => t.todo_id !== id) };
}

// ─── マスター（カテゴリー・レーン・メンバー） ─────────────────────────────

export function addCategory(data: PgeData, name: string, short_name: string, color: string, id = newId("cat")): PgeData {
  const cat: Category = { category_id: id, name, short_name: short_name || name, color, sort_order: nextOrder(data.categories) };
  // 新しいカテゴリーには最初のレーンを1つ作っておく（プロジェクトはレーンに置くため）
  const lane: Lane = { lane_id: newId("lane"), category_id: id, name: "全般", code: "", sort_order: 1 };
  return { ...data, categories: [...data.categories, cat], lanes: [...data.lanes, lane] };
}

export function updateCategory(data: PgeData, id: string, patch: Partial<Omit<Category, "category_id">>): PgeData {
  return { ...data, categories: data.categories.map((c) => (c.category_id === id ? { ...c, ...patch } : c)) };
}

/** 使われているもの（プロジェクト・マイルストーン）があれば消せない。理由を返す */
export function categoryInUse(data: PgeData, id: string): string | null {
  const n =
    data.initiatives.filter((i) => i.lead_category_id === id || i.collaborator_category_ids.includes(id)).length +
    data.milestones.filter((m) => m.category_id === id).length;
  return n > 0 ? `プロジェクト・マイルストーンが ${n} 件あります` : null;
}

export function deleteCategory(data: PgeData, id: string): PgeData {
  if (categoryInUse(data, id)) return data;
  return {
    ...data,
    categories: data.categories.filter((c) => c.category_id !== id),
    lanes: data.lanes.filter((l) => l.category_id !== id),
  };
}

export function addLane(data: PgeData, categoryId: string, name: string, code = "", id = newId("lane")): PgeData {
  const siblings = data.lanes.filter((l) => l.category_id === categoryId);
  return { ...data, lanes: [...data.lanes, { lane_id: id, category_id: categoryId, name, code, sort_order: nextOrder(siblings) }] };
}

export function updateLane(data: PgeData, id: string, patch: Partial<Pick<Lane, "name" | "code">>): PgeData {
  return { ...data, lanes: data.lanes.map((l) => (l.lane_id === id ? { ...l, ...patch } : l)) };
}

export function moveLane(data: PgeData, id: string, dir: -1 | 1): PgeData {
  const lane = data.lanes.find((l) => l.lane_id === id);
  if (!lane) return data;
  const siblings = data.lanes.filter((l) => l.category_id === lane.category_id).sort((a, b) => a.sort_order - b.sort_order);
  const idx = siblings.findIndex((l) => l.lane_id === id);
  const swap = siblings[idx + dir];
  if (!swap) return data;
  return {
    ...data,
    lanes: data.lanes.map((l) => {
      if (l.lane_id === lane.lane_id) return { ...l, sort_order: swap.sort_order };
      if (l.lane_id === swap.lane_id) return { ...l, sort_order: lane.sort_order };
      return l;
    }),
  };
}

export function laneInUse(data: PgeData, id: string): string | null {
  const n = data.initiatives.filter((i) => i.lane_id === id).length + data.milestones.filter((m) => m.lane_id === id).length;
  if (n > 0) return `プロジェクト・マイルストーンが ${n} 件あります`;
  const lane = data.lanes.find((l) => l.lane_id === id);
  if (lane && data.lanes.filter((l) => l.category_id === lane.category_id).length <= 1) return "カテゴリーに最低1つのレーンが要ります";
  return null;
}

export function deleteLane(data: PgeData, id: string): PgeData {
  if (laneInUse(data, id)) return data;
  return { ...data, lanes: data.lanes.filter((l) => l.lane_id !== id) };
}

export function addMember(data: PgeData, name: string, affiliation = "", id = newId("member")): PgeData {
  return { ...data, members: [...data.members, { member_id: id, name, affiliation, sort_order: nextOrder(data.members) }] };
}

export function updateMember(data: PgeData, id: string, patch: Partial<Pick<Member, "name" | "affiliation">>): PgeData {
  return { ...data, members: data.members.map((m) => (m.member_id === id ? { ...m, ...patch } : m)) };
}

export function memberInUse(data: PgeData, id: string): string | null {
  const n =
    data.initiatives.filter((i) => i.ball_holder_id === id).length +
    data.initiative_tasks.filter((t) => t.ball_holder_id === id).length;
  if (n > 0) return `ボールを ${n} 件持っています`;
  if (data.me_member_id === id) return "「自分」に設定されています";
  return null;
}

export function deleteMember(data: PgeData, id: string): PgeData {
  if (memberInUse(data, id)) return data;
  // その人の「今日」も一緒に消す（保存先でも同じ）
  return { ...data, members: data.members.filter((m) => m.member_id !== id), todos: data.todos.filter((t) => t.member_id !== id) };
}

/** 名前でメンバーを探し、いなければ足す（ドロワーのプルダウンの「＋ 新しい人」用） */
export function ensureMember(data: PgeData, name: string): { data: PgeData; member_id: string } {
  const found = data.members.find((m) => m.name === name.trim());
  if (found) return { data, member_id: found.member_id };
  const id = newId("member");
  return { data: addMember(data, name.trim(), "", id), member_id: id };
}

// ─── 変更理由の選択肢 ─────────────────────────────

export const sortedReasons = (data: PgeData): Reason[] => [...data.reasons].sort((a, b) => a.sort_order - b.sort_order);

export function addReason(data: PgeData, name: string, id = newId("reason")): PgeData {
  return { ...data, reasons: [...data.reasons, { reason_id: id, name, has_note: false, sort_order: nextOrder(data.reasons) }] };
}

export function updateReason(data: PgeData, id: string, patch: Partial<Pick<Reason, "name" | "has_note">>): PgeData {
  return { ...data, reasons: data.reasons.map((r) => (r.reason_id === id ? { ...r, ...patch } : r)) };
}

export function moveReason(data: PgeData, id: string, dir: -1 | 1): PgeData {
  const list = sortedReasons(data);
  const idx = list.findIndex((r) => r.reason_id === id);
  const [a, b] = [list[idx], list[idx + dir]];
  if (!a || !b) return data;
  return {
    ...data,
    reasons: data.reasons.map((r) => (r === a ? { ...r, sort_order: b.sort_order } : r === b ? { ...r, sort_order: a.sort_order } : r)),
  };
}

/** 選択肢だけを消す。これまでに付けた理由は変更ログに残る */
export function deleteReason(data: PgeData, id: string): PgeData {
  return { ...data, reasons: data.reasons.filter((r) => r.reason_id !== id) };
}
