/**
 * 変更ログ（いつ・何を・どう変えたか）を画面の言葉にする。純粋な関数だけを置く。
 * 記録そのものは Supabase の trigger（supabase/schema.sql の pge_log_change）が自動で行う。
 */
import type { TableName } from "@/lib/changes";
import { fmtDate, fmtShort, isValidDate } from "@/lib/dates";
import { OVERDUE_LABEL } from "@/lib/stagnation";
import { WORK_STATUS_LABEL, type OverdueLevel, type PgeData, type WorkStatus } from "@/lib/types";
import { initiativeInTab, type TabId } from "@/lib/view";

type Row = Record<string, unknown>;

/** 変更ログの1行（`change_logs`） */
export interface ChangeLog {
  log_id: number;
  /** 日本時間 */
  at: string;
  action: "insert" | "update" | "delete" | "replace";
  table_name: TableName | "all" | "stall_rule";
  row_id: string | null;
  title: string;
  initiative_id: string | null;
  initiative_title: string | null;
  category_id: string | null;
  /** update は変わった列だけ、delete は消す前の行の全部 */
  before: Row | null;
  after: Row | null;
  /** before・after に出てくる ID の、そのときの名前 */
  names: Record<string, string>;
  /** 変更理由（付けていなければ null）と、添えた一言 */
  reason: string | null;
  reason_note: string | null;
}

const FIELD_LABEL: Record<string, string> = {
  title: "名前",
  name: "名前",
  status: "状態",
  start_date: "開始日",
  end_date: "期限",
  due_date: "期限",
  date: "日付",
  ball_holder_id: "ボール保持者",
  lead_category_id: "主幹カテゴリー",
  category_id: "カテゴリー",
  lane_id: "レーン",
  collaborator_category_ids: "連携タグ",
  description: "メモ",
  note: "メモ",
  short_name: "短い名前",
  color: "色",
  code: "記号",
  affiliation: "所属",
  initiative_id: "親プロジェクト",
  slowing_days: "🟡 鈍化",
  stalled_days: "🔴 頓挫リスク",
  overdue_level: "期限を過ぎたとき",
  has_note: "一言の欄",
};
const FIELD_ORDER = Object.keys(FIELD_LABEL);

/** 追加・削除のときに添える列（名前は見出しに出すので入れない） */
const SUMMARY_FIELDS = ["status", "start_date", "end_date", "due_date", "date", "ball_holder_id"];

const TABLE_LABEL: Record<TableName, string> = {
  initiatives: "プロジェクト",
  initiative_tasks: "タスク",
  milestones: "マイルストーン",
  /** 「今日」の出し入れは細かいので、変更ログには残さない（trigger を付けない） */
  todos: "今日",
  categories: "カテゴリー",
  lanes: "レーン",
  members: "メンバー",
  reasons: "変更理由の選択肢",
};

function valueText(key: string, v: unknown, names: Record<string, string>, long: boolean): string {
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0)) return key === "ball_holder_id" ? "未設定" : "なし";
  if (Array.isArray(v)) return v.map((x) => names[String(x)] ?? "（不明）").join("・");
  if (typeof v === "boolean") return v ? "あり" : "なし";
  const s = String(v);
  if (key === "slowing_days" || key === "stalled_days") return `${s}営業日`;
  if (key === "overdue_level") return OVERDUE_LABEL[s as OverdueLevel] ?? s;
  if (key === "status") return WORK_STATUS_LABEL[s as WorkStatus] ?? s;
  if (isValidDate(s)) return long ? fmtDate(s) : fmtShort(s);
  if (key.endsWith("_id")) return names[s] ?? "（不明）";
  return s;
}

export interface FieldChange {
  label: string;
  before: string;
  after: string;
}

export interface LogText {
  /** 何を。例: "タスク「画面設計の確認」"。プロジェクトそのものの変更は null */
  target: string | null;
  /** 追加・削除・入れ替えの言葉。項目の変更は null */
  event: string | null;
  /** どう変えたか */
  fields: FieldChange[];
}

export function describeLog(log: ChangeLog): LogText {
  if (log.table_name === "all") {
    const n = (k: string) => Number(log.after?.[k] ?? 0);
    return {
      target: null,
      event: `データを全部入れ替えた（プロジェクト ${n("initiatives")}件・タスク ${n("initiative_tasks")}件・マイルストーン ${n("milestones")}件）`,
      fields: [],
    };
  }
  const isProject = log.table_name === "initiatives";
  const target = isProject ? null : log.table_name === "stall_rule" ? log.title : `${TABLE_LABEL[log.table_name]}「${log.title}」`;
  if (log.action !== "update") {
    const row = log.after ?? log.before ?? {};
    const parts = SUMMARY_FIELDS.filter((k) => row[k]).map((k) => `${FIELD_LABEL[k]} ${valueText(k, row[k], log.names, false)}`);
    const verb = log.action === "insert" ? "追加" : "削除";
    return { target, event: `${isProject ? "プロジェクトを" : ""}${verb}${parts.length ? `（${parts.join("・")}）` : ""}`, fields: [] };
  }
  const before = log.before ?? {};
  const after = log.after ?? {};
  const fields = Object.keys(after)
    .sort((a, b) => FIELD_ORDER.indexOf(a) - FIELD_ORDER.indexOf(b))
    .map((k) => {
      // 年をまたぐ変更だけ、年も出す
      const long = isValidDate(before[k]) && isValidDate(after[k]) && before[k].slice(0, 4) !== after[k].slice(0, 4);
      return { label: FIELD_LABEL[k] ?? k, before: valueText(k, before[k], log.names, long), after: valueText(k, after[k], log.names, long) };
    });
  return { target, event: null, fields };
}

/**
 * プロジェクトを消したときに一緒に消えたタスクの行は、プロジェクトの行と重なるので省く。
 * （同じ保存で書かれた行は at が同じになる）
 */
export function hideCascaded(logs: readonly ChangeLog[]): ChangeLog[] {
  const removed = new Set(logs.filter((l) => l.table_name === "initiatives" && l.action === "delete").map((l) => `${l.initiative_id} ${l.at}`));
  return logs.filter((l) => !(l.table_name === "initiative_tasks" && l.action === "delete" && removed.has(`${l.initiative_id} ${l.at}`)));
}

/** カテゴリーのタブで絞る。今あるプロジェクトは連携先のタブにも出し、消したものは最後のカテゴリーで見る */
export function logInTab(log: ChangeLog, data: PgeData, tab: TabId): boolean {
  if (tab === "all") return true;
  const live = log.initiative_id ? data.initiatives.find((i) => i.initiative_id === log.initiative_id) : undefined;
  return live ? initiativeInTab(live, tab) : log.category_id === tab;
}

export interface LogGroup {
  key: string;
  title: string;
  /** 今もあるプロジェクトの ID（押すと詳細を開ける） */
  initiative_id: string | null;
  deleted: boolean;
  /** 新しい順 */
  logs: ChangeLog[];
}

/** プロジェクトごとにまとめる。最後に変えたものが上。プロジェクトに属さないもの（マイルストーン・設定・データの入れ替え）は下に置く */
export function groupLogs(logs: readonly ChangeLog[], data: PgeData): LogGroup[] {
  const groups = new Map<string, LogGroup>();
  for (const l of logs) {
    const fixed = l.table_name === "milestones" ? "マイルストーン" : l.table_name === "all" ? "データの入れ替え" : "設定（カテゴリー・レーン・メンバー・判定ルール・変更理由）";
    const key = l.initiative_id ?? fixed;
    let g = groups.get(key);
    if (!g) {
      const live = data.initiatives.find((i) => i.initiative_id === l.initiative_id);
      g = {
        key,
        title: l.initiative_id ? (live?.title ?? l.initiative_title ?? "（名前の記録なし）") : fixed,
        initiative_id: live?.initiative_id ?? null,
        deleted: !!l.initiative_id && !live,
        logs: [],
      };
      groups.set(key, g);
    }
    g.logs.push(l);
  }
  const all = [...groups.values()];
  const isProject = (g: LogGroup) => !!g.logs[0].initiative_id;
  return [...all.filter(isProject), ...all.filter((g) => !isProject(g))];
}

/** 画面の表記：12/29 14:05（今年でなければ年も出す） */
export function fmtLogTime(at: string, today: string): string {
  return `${at.slice(0, 4) === today.slice(0, 4) ? fmtShort(at) : fmtDate(at)} ${at.slice(11, 16)}`;
}
