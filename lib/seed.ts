/**
 * 初めて開いたときに入れるデータ（2027年1月〜5月）。すべて画面で直したり消したりできる。
 * 設定の「初期データに戻す」でもこれを入れ直す。
 */
import { DEFAULT_REASONS } from "@/lib/reasons";
import { DEFAULT_STALL_RULE } from "@/lib/stagnation";
import { SCHEMA_VERSION, type Initiative, type Milestone, type PgeData } from "@/lib/types";

export const CATEGORY = {
  maestro: "cat_maestro",
  cashier: "cat_cashier",
  corporate: "cat_corporate",
} as const;

export const LANE = {
  maestroDev: "lane_maestro_dev",
  maestroMrk: "lane_maestro_mrk",
  cashier: "lane_cashier",
  otherBiz: "lane_other_biz",
  corpStrategy: "lane_corp_strategy",
  corpBudget: "lane_corp_budget",
  corpOrg: "lane_corp_org",
  corpTrip: "lane_corp_trip",
  corpMeeting: "lane_corp_meeting",
} as const;

export const ME = "member_yaginuma";

export function buildSeed(now: string): PgeData {
  const ini = (
    id: string,
    title: string,
    lead: string,
    lane: string,
    start: string,
    end: string,
    collaborators: string[] = [],
    order = 0,
  ): Initiative => ({
    initiative_id: id,
    title,
    description: "",
    lead_category_id: lead,
    lane_id: lane,
    collaborator_category_ids: collaborators,
    status: "not_started",
    ball_holder_id: ME,
    start_date: start,
    end_date: end,
    sort_order: order,
    created_at: now,
    updated_at: now,
    phase: null,
  });
  const ms = (id: string, title: string, date: string, category: string): Milestone => ({
    milestone_id: id,
    title,
    date,
    category_id: category,
    lane_id: null,
    note: "",
    created_at: now,
    updated_at: now,
  });

  return {
    schema_version: SCHEMA_VERSION,
    categories: [
      { category_id: CATEGORY.maestro, name: "MAeSTRO", short_name: "MAeSTRO", color: "#6d4fd8", sort_order: 1 },
      { category_id: CATEGORY.cashier, name: "CASHIER / その他事業", short_name: "CASHIER", color: "#e08a00", sort_order: 2 },
      { category_id: CATEGORY.corporate, name: "全社・経営企画", short_name: "経営企画", color: "#2f7d8c", sort_order: 3 },
    ],
    lanes: [
      { lane_id: LANE.maestroDev, category_id: CATEGORY.maestro, name: "開発", code: "DEV", sort_order: 1 },
      { lane_id: LANE.maestroMrk, category_id: CATEGORY.maestro, name: "マーケティング", code: "MRK", sort_order: 2 },
      { lane_id: LANE.cashier, category_id: CATEGORY.cashier, name: "CASHIER", code: "", sort_order: 1 },
      { lane_id: LANE.otherBiz, category_id: CATEGORY.cashier, name: "その他事業・スポット", code: "", sort_order: 2 },
      { lane_id: LANE.corpStrategy, category_id: CATEGORY.corporate, name: "全社戦略・事業計画", code: "", sort_order: 1 },
      { lane_id: LANE.corpBudget, category_id: CATEGORY.corporate, name: "予算・予実", code: "", sort_order: 2 },
      { lane_id: LANE.corpOrg, category_id: CATEGORY.corporate, name: "組織", code: "", sort_order: 3 },
      { lane_id: LANE.corpTrip, category_id: CATEGORY.corporate, name: "出張", code: "", sort_order: 4 },
      { lane_id: LANE.corpMeeting, category_id: CATEGORY.corporate, name: "定例", code: "", sort_order: 5 },
    ],
    members: [{ member_id: ME, name: "八木沼", affiliation: "経営企画", sort_order: 1 }],
    initiatives: [
      ini("ini_maestro_beta", "年明け開発実装・ベータ版構築", CATEGORY.maestro, LANE.maestroDev, "2027-01-05", "2027-03-10", [], 1),
      ini("ini_maestro_poc", "CASHIER既存顧客PoC対応・フィードバック反映", CATEGORY.maestro, LANE.maestroDev, "2027-03-10", "2027-04-30", [CATEGORY.cashier], 2),
      ini("ini_maestro_release", "本リリース最終調整・本番公開", CATEGORY.maestro, LANE.maestroDev, "2027-05-01", "2027-05-20", [], 3),
      ini("ini_maestro_expo_prep", "展示会出展準備（訴求・デモ資料・ブース設計）", CATEGORY.maestro, LANE.maestroMrk, "2027-01-15", "2027-03-20", [], 4),
      ini("ini_maestro_expo", "展示会出展・リード獲得＆PoC事例化", CATEGORY.maestro, LANE.maestroMrk, "2027-03-20", "2027-04-15", [], 5),
      ini("ini_maestro_launch", "本リリースLP・プロモーション展開", CATEGORY.maestro, LANE.maestroMrk, "2027-04-01", "2027-05-31", [], 6),
      ini("ini_corp_plan", "2027年度 事業計画・予算策定フォロー", CATEGORY.corporate, LANE.corpStrategy, "2027-01-10", "2027-02-28", [], 7),
      ini("ini_cashier_poc_list", "CASHIER既存顧客PoC対象リスト選定・打診", CATEGORY.cashier, LANE.cashier, "2027-01-15", "2027-02-20", [CATEGORY.maestro], 8),
    ],
    initiative_tasks: [],
    milestones: [
      ms("ms_maestro_poc", "CASHIER既存顧客とのPoC開始", "2027-03-15", CATEGORY.maestro),
      ms("ms_maestro_expo", "ベータ版で展示会出展", "2027-03-25", CATEGORY.maestro),
      ms("ms_maestro_release", "本リリース", "2027-05-15", CATEGORY.maestro),
    ],
    todos: [],
    reasons: [...DEFAULT_REASONS],
    me_member_id: ME,
    stall_rule: DEFAULT_STALL_RULE,
    saved_at: now,
  };
}
