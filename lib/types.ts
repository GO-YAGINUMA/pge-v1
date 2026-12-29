/**
 * PGE Phase 0（ロードマップ＆タスク進捗・滞留管理）のデータの形。
 *
 * テーブル名（initiatives / initiative_tasks / milestones ほか）と列名は、
 * Supabase の表（supabase/schema.sql）と同じ。日付は "YYYY-MM-DD"、
 * 日時は日本時間の ISO 文字列（"2026-12-29T11:40:00+09:00"）。
 *
 * 顧客の個人情報（氏名・メール・電話番号など）は持たない。メンバーは社内の担当者だけ。
 */

export const SCHEMA_VERSION = 1 as const;

export type CategoryId = string;
export type LaneId = string;
export type MemberId = string;
export type InitiativeId = string;
export type TaskId = string;
export type MilestoneId = string;
export type TodoId = string;

/** 業務カテゴリー（画面上部のタブ）。「全体」はカテゴリーではなく、全部を見るビュー */
export interface Category {
  category_id: CategoryId;
  /** タブの表示名。例: "MAeSTRO" "CASHIER / その他事業" */
  name: string;
  /** バーやタグに付ける短い名前。例: "MAeSTRO" "CASHIER" "経営企画" */
  short_name: string;
  /** タグ・見出しの色（#RRGGBB） */
  color: string;
  sort_order: number;
}

/** カテゴリーの中のレーン（部門・テーマ）。例: MAeSTRO の「開発（DEV）」「マーケティング（MRK）」 */
export interface Lane {
  lane_id: LaneId;
  category_id: CategoryId;
  name: string;
  /** 短い記号（任意）。例: "DEV" "MRK" */
  code: string;
  sort_order: number;
}

/** ボール保持者に選ぶ社内メンバー */
export interface Member {
  member_id: MemberId;
  name: string;
  /** 所属（任意）。例: "経営企画" */
  affiliation: string;
  sort_order: number;
}

/**
 * 親プロジェクト・タスクの状態（2026-12-29 決定：5つ）。
 * 承認フロー（PoC 001 の11段階）は Phase 2 で「施策」に足す。そのとき `phase` を使う。
 */
export type WorkStatus = "not_started" | "in_progress" | "waiting" | "on_hold" | "done";

export const WORK_STATUSES: readonly WorkStatus[] = ["not_started", "in_progress", "waiting", "on_hold", "done"];

export const WORK_STATUS_LABEL: Record<WorkStatus, string> = {
  not_started: "未着手",
  in_progress: "進行中",
  waiting: "確認待ち",
  on_hold: "保留",
  done: "完了",
};

/** 親プロジェクト（`initiatives`） */
export interface Initiative {
  initiative_id: InitiativeId;
  title: string;
  /** メモ（任意） */
  description: string;
  /** 主幹カテゴリー */
  lead_category_id: CategoryId;
  /** 主幹カテゴリーの中のレーン */
  lane_id: LaneId;
  /** 連携先のカテゴリー（複数）。そのカテゴリーのタブにも出す */
  collaborator_category_ids: CategoryId[];
  status: WorkStatus;
  /** ボール保持者（1名） */
  ball_holder_id: MemberId | null;
  start_date: string;
  /** 終了日＝期限 */
  end_date: string;
  sort_order: number;
  created_at: string;
  /** 最終更新日時。滞留はここから営業日で数える。配下のタスクを動かしても更新する */
  updated_at: string;
  /** Phase 2 の施策の承認フロー用に空けておく（今は使わない） */
  phase?: string | null;
}

/** WBS 子タスク（`initiative_tasks`） */
export interface InitiativeTask {
  task_id: TaskId;
  initiative_id: InitiativeId;
  title: string;
  status: WorkStatus;
  ball_holder_id: MemberId | null;
  /** 開始日（任意） */
  start_date: string | null;
  /** 期限（任意） */
  due_date: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

/** マイルストーン（`milestones`） */
export interface Milestone {
  milestone_id: MilestoneId;
  title: string;
  date: string;
  category_id: CategoryId;
  /** 特定のレーンだけに関わるとき（任意）。null はカテゴリー全体 */
  lane_id: LaneId | null;
  note: string;
  created_at: string;
  updated_at: string;
}

/**
 * 「今日」に入れたもの（`todos`）。子タスクを選んだもの（task_id あり）と、その場で書き足した用事（task_id なし）。
 * 終わるまで翌日に持ち越す。子タスクのほうは、完了かどうかを子タスクの状態で見る（ここには終えた日だけを控える）。
 */
export interface Todo {
  todo_id: TodoId;
  /** 誰の「今日」か */
  member_id: MemberId | null;
  task_id: TaskId | null;
  /** 用事の名前。子タスクのときは空 */
  title: string;
  /** 「今日」に入れた日 */
  added_on: string;
  /** 終えた日。子タスクのときは、完了にした日（戻すと null） */
  done_on: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

/** 変更理由の選択肢（`reasons`）。設定の画面で変える。付けた理由は、そのときの名前で記録に残る */
export interface Reason {
  reason_id: string;
  name: string;
  /** 選んだときに、一言書く欄を出す（「その他」など） */
  has_note: boolean;
  sort_order: number;
}

/** 期限を過ぎたときの扱い。none は滞留の判定に使わない */
export type OverdueLevel = "stalled" | "slowing" | "none";

/** 滞留の判定ルール（`app_settings`。設定の画面で変える。全カテゴリー共通） */
export interface StallRule {
  /** 🟡鈍化にする営業日数 */
  slowing_days: number;
  /** 🔴頓挫リスクにする営業日数（slowing_days より大きい） */
  stalled_days: number;
  overdue_level: OverdueLevel;
}

/** 画面が持ち、JSON で書き出す・取り込む単位 */
export interface PgeData {
  schema_version: typeof SCHEMA_VERSION;
  categories: Category[];
  lanes: Lane[];
  members: Member[];
  initiatives: Initiative[];
  initiative_tasks: InitiativeTask[];
  milestones: Milestone[];
  todos: Todo[];
  reasons: Reason[];
  /** 自分（見ている人）。メモからの一括更新で作るもののボール保持者の既定 */
  me_member_id: MemberId | null;
  stall_rule: StallRule;
  saved_at: string;
}
