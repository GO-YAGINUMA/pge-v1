import { expect, test } from "vitest";
import type { ChangeLog } from "@/lib/change-log";
import { mergeLogs, needsReason, nextAsk } from "@/lib/reasons";

let id = 0;
const log = (row_id: string, before: object | null, after: object | null, over: Partial<ChangeLog> = {}): ChangeLog => ({
  log_id: ++id, at: "2026-12-29T17:00:00+09:00", action: "update", table_name: "initiatives", row_id, title: row_id,
  initiative_id: row_id, initiative_title: row_id, category_id: null, before: before as never, after: after as never, names: {}, reason: null, reason_note: null, ...over,
});

test("日付の変更・保留・削除だけで聞く", () => {
  expect(needsReason(log("a", { end_date: "2027-01-31" }, { end_date: "2027-02-15" }))).toBe(true);
  expect(needsReason(log("a", { date: "2027-01-31" }, { date: "2027-02-15" }, { table_name: "milestones" }))).toBe(true);
  expect(needsReason(log("a", { due_date: "2027-01-31" }, { due_date: null }, { table_name: "initiative_tasks" }))).toBe(true);
  expect(needsReason(log("a", { status: "in_progress" }, { status: "on_hold" }))).toBe(true);
  expect(needsReason(log("a", { title: "x" }, null, { action: "delete" }))).toBe(true);
  // 聞かないもの
  expect(needsReason(log("a", { due_date: null }, { due_date: "2027-01-31" }, { table_name: "initiative_tasks" }))).toBe(false);
  expect(needsReason(log("a", { status: "on_hold" }, { status: "in_progress" }))).toBe(false);
  expect(needsReason(log("a", { ball_holder_id: "x" }, { ball_holder_id: "y" }))).toBe(false);
  expect(needsReason(log("a", null, { start_date: "2027-01-01" }, { action: "insert" }))).toBe(false);
  expect(needsReason(log("a", { name: "x" }, null, { action: "delete", table_name: "members" }))).toBe(false);
});

test("同じ1件を続けて変えたらまとめ、元に戻したら聞くのをやめる", () => {
  const a1 = log("a", { end_date: "2027-01-31" }, { end_date: "2027-02-10" });
  const a2 = log("a", { end_date: "2027-02-10" }, { end_date: "2027-02-15" });
  const asked = nextAsk(nextAsk([], [a1]), [a2]);
  expect(asked.map((l) => l.log_id)).toEqual([a1.log_id, a2.log_id]);
  expect(mergeLogs(asked)[0]).toMatchObject({ before: { end_date: "2027-01-31" }, after: { end_date: "2027-02-15" } });
  expect(nextAsk(asked, [log("a", { end_date: "2027-02-15" }, { end_date: "2027-01-31" })])).toEqual([]);
  // 保留にしてすぐ戻した
  const h = nextAsk([], [log("b", { status: "in_progress" }, { status: "on_hold" })]);
  expect(nextAsk(h, [log("b", { status: "on_hold" }, { status: "in_progress" })])).toEqual([]);
});

test("別の件の計画を変えたら新しいほうを聞き、関係のない変更ではそのまま残す", () => {
  const cur = nextAsk([], [log("a", { end_date: "2027-01-31" }, { end_date: "2027-02-10" })]);
  const c = log("c", { start_date: "2027-01-01" }, { start_date: "2027-01-05" });
  expect(nextAsk(cur, [c])).toEqual([c]);
  expect(nextAsk(cur, [log("c", { title: "x" }, { title: "y" })])).toEqual(cur);
});
