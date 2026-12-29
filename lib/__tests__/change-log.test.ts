import { describe, expect, it } from "vitest";
import { describeLog, groupLogs, hideCascaded, logInTab, type ChangeLog } from "@/lib/change-log";
import { CATEGORY, ME, buildSeed } from "@/lib/seed";

const data = buildSeed("2026-12-29T10:00:00+09:00");
let seq = 100;
const log = (p: Partial<ChangeLog>): ChangeLog => ({
  log_id: seq--, at: "2026-12-29T14:05:00+09:00", action: "update", table_name: "initiatives", row_id: "ini_maestro_beta", title: "ベータ版",
  initiative_id: "ini_maestro_beta", initiative_title: "ベータ版", category_id: CATEGORY.maestro, before: null, after: null, names: {}, reason: null, reason_note: null, ...p,
});

describe("変更ログ", () => {
  it("変わった項目を、前 → 後の言葉にする", () => {
    const t = describeLog(log({ before: { end_date: "2027-03-10", status: "not_started", ball_holder_id: null }, after: { end_date: "2027-03-20", status: "in_progress", ball_holder_id: ME }, names: { [ME]: "八木沼" } }));
    expect(t.fields).toEqual([
      { label: "状態", before: "未着手", after: "進行中" },
      { label: "期限", before: "3/10", after: "3/20" },
      { label: "ボール保持者", before: "未設定", after: "八木沼" },
    ]);
  });
  it("年をまたぐ日付は年も出す", () => {
    expect(describeLog(log({ before: { start_date: "2026-12-28" }, after: { start_date: "2027-01-05" } })).fields[0]).toMatchObject({ before: "2026/12/28", after: "2027/01/05" });
  });
  it("タスクの追加は、どのタスクかと中身を出す", () => {
    const t = describeLog(log({ action: "insert", table_name: "initiative_tasks", title: "画面設計", after: { title: "画面設計", status: "not_started", due_date: "2027-01-08" } }));
    expect(t.target).toBe("タスク「画面設計」");
    expect(t.event).toBe("追加（状態 未着手・期限 1/8）");
  });
  it("プロジェクトごとにまとめ、属さないものは分ける。消したプロジェクトは記録した名前で出す", () => {
    const g = groupLogs([
      log({}),
      log({ table_name: "milestones", initiative_id: null, initiative_title: null }),
      log({ table_name: "initiative_tasks" }),
      log({ initiative_id: "gone", initiative_title: "消した案件" }),
      log({ table_name: "members", initiative_id: null, initiative_title: null }),
    ], data);
    expect(g.map((x) => [x.title, x.logs.length, x.deleted])).toEqual([
      ["年明け開発実装・ベータ版構築", 2, false], ["消した案件", 1, true], ["マイルストーン", 1, false], ["設定（カテゴリー・レーン・メンバー・判定ルール・変更理由）", 1, false],
    ]);
  });
  it("プロジェクトと一緒に消えたタスクは省き、別のときに消したタスクは残す", () => {
    const out = hideCascaded([
      log({ action: "delete" }),
      log({ action: "delete", table_name: "initiative_tasks" }),
      log({ action: "delete", table_name: "initiative_tasks", at: "2026-12-28T09:00:00+09:00" }),
    ]);
    expect(out).toHaveLength(2);
  });
  it("カテゴリーのタブでは、連携先のプロジェクトも出す", () => {
    const l = log({ initiative_id: "ini_cashier_poc_list", category_id: CATEGORY.cashier });
    expect(logInTab(l, data, CATEGORY.maestro)).toBe(true);
    expect(logInTab(l, data, CATEGORY.corporate)).toBe(false);
  });
});
