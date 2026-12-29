import { expect, it } from "vitest";
import { addMember, addTask, addTodo, deleteMember, deleteTask, removeTodo, toggleTodo, updateTask } from "@/lib/ops";
import { buildSeed } from "@/lib/seed";
import { candidates, todayItems } from "@/lib/today";

const D12 = "2027-01-12T09:00:00+09:00"; // 火
const D13 = "2027-01-13T09:00:00+09:00";
const base = () => {
  let d = buildSeed(D12);
  d = addTask(d, "ini_maestro_beta", "期限切れ", D12, { due_date: "2027-01-08" }, "t1");
  d = addTask(d, "ini_maestro_beta", "期限が近い", D12, { due_date: "2027-01-15" }, "t2");
  return addTask(d, "ini_maestro_beta", "先の話", D12, { start_date: "2027-02-01", due_date: "2027-02-10" }, "t3");
};

it("急ぐ順に候補を分け、入れたものは候補から外す", () => {
  const ids = (g: { task: { task_id: string } }[]) => g.map((c) => c.task.task_id);
  let d = base();
  const c = candidates(d, "2027-01-12", true);
  expect([ids(c.overdue), ids(c.soon), ids(c.active), ids(c.later)]).toEqual([["t1"], ["t2"], [], ["t3"]]);
  d = addTodo(d, { task_id: "t1" }, D12);
  expect(candidates(d, "2027-01-12", true).overdue).toEqual([]);
});

it("終わるまで持ち越し、終えた次の日には出さない", () => {
  let d = addTodo(addTodo(base(), { task_id: "t1" }, D12, "a"), { title: "返信" }, D12, "b");
  expect(todayItems(d, "2027-01-13").map((i) => i.day)).toEqual([2, 2]);
  // 週末をはさんでも営業日で数える（1/12 から 1/18 は 5日目）
  expect(todayItems(d, "2027-01-18")[0].day).toBe(5);
  d = toggleTodo(toggleTodo(d, "a", D13), "b", D13);
  expect(d.initiative_tasks.find((t) => t.task_id === "t1")?.status).toBe("done");
  expect(todayItems(d, "2027-01-13").every((i) => i.done)).toBe(true);
  expect(todayItems(d, "2027-01-14")).toEqual([]);
});

it("外しても子タスクは残り、子タスクを消すと今日からも消える", () => {
  const d = addTodo(base(), { task_id: "t1" }, D12, "a");
  expect(removeTodo(d, "a").initiative_tasks).toHaveLength(3);
  expect(deleteTask(d, "t1", D13).todos).toEqual([]);
  expect(todayItems(updateTask(d, "t1", { status: "done" }, D12), "2027-01-12")[0].done).toBe(true);
});

it("メンバーを消すと、その人の「今日」だけ消える", () => {
  const me = addTodo(base(), { title: "自分の用事" }, D12, "a");
  const d = addTodo({ ...addMember(me, "佐藤", "", "m9"), me_member_id: "m9" }, { title: "佐藤の用事" }, D12, "b");
  expect(deleteMember({ ...d, me_member_id: me.me_member_id }, "m9").todos.map((t) => t.todo_id)).toEqual(["a"]);
});

it("完了にした子タスクを後の日に直しても、「終わったもの」にまた出ない", () => {
  let d = toggleTodo(addTodo(base(), { task_id: "t1" }, D12, "a"), "a", D12);
  d = updateTask(d, "t1", { title: "名前を直した" }, D13);
  expect(todayItems(d, "2027-01-13")).toEqual([]);
  // 戻せばまた出て、終え直した日の分になる
  d = updateTask(d, "t1", { status: "in_progress" }, D13);
  expect(todayItems(d, "2027-01-13")[0].done).toBe(false);
  d = updateTask(d, "t1", { status: "done" }, D13);
  expect(todayItems(d, "2027-01-13")[0].done).toBe(true);
});

it("終えた日を控えていない前からの分も、直したときにまた出ない", () => {
  let d = toggleTodo(addTodo(base(), { task_id: "t1" }, D12, "a"), "a", D12);
  d = { ...d, todos: d.todos.map((t) => ({ ...t, done_on: null })) };
  expect(todayItems(d, "2027-01-12")).toHaveLength(1);
  expect(todayItems(updateTask(d, "t1", { title: "直した" }, D13), "2027-01-13")).toEqual([]);
});
