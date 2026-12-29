/**
 * 画面の表示用の計算（純粋な関数）。カテゴリータブの絞り込み・マルチ掲出・連携の表記など。
 */
import { initiativeStall, type InitiativeStall } from "@/lib/stagnation";
import type { Category, Initiative, Lane, Milestone, PgeData } from "@/lib/types";

/** 上部のタブ。"all" は全体（経営企画俯瞰）、それ以外はカテゴリーの ID */
export type TabId = "all" | string;

export const ALL_TAB_LABEL = "全体（経営企画俯瞰）";

export function sortedCategories(data: PgeData): Category[] {
  return [...data.categories].sort((a, b) => a.sort_order - b.sort_order);
}

export function lanesOf(data: PgeData, categoryId: string): Lane[] {
  return data.lanes.filter((l) => l.category_id === categoryId).sort((a, b) => a.sort_order - b.sort_order);
}

export function normalizeTab(data: PgeData, raw: string | null): TabId {
  if (raw && data.categories.some((c) => c.category_id === raw)) return raw;
  return "all";
}

/** 主幹か連携にそのカテゴリーが入っていれば、そのタブに出す */
export function initiativeInTab(i: Initiative, tab: TabId): boolean {
  return tab === "all" || i.lead_category_id === tab || i.collaborator_category_ids.includes(tab);
}

export function milestoneInTab(m: Milestone, tab: TabId): boolean {
  return tab === "all" || m.category_id === tab;
}

/** 連携の表記。例: "連携: MAeSTRO ⇄ CASHIER"（主幹が先）。連携が無ければ null */
export function collaborationLabel(i: Initiative, data: PgeData): string | null {
  if (i.collaborator_category_ids.length === 0) return null;
  const name = (id: string) => data.categories.find((c) => c.category_id === id)?.short_name ?? "?";
  return `連携: ${[i.lead_category_id, ...i.collaborator_category_ids].map(name).join(" ⇄ ")}`;
}

export function categoryOf(data: PgeData, id: string): Category | undefined {
  return data.categories.find((c) => c.category_id === id);
}

export function laneOf(data: PgeData, id: string | null): Lane | undefined {
  return id ? data.lanes.find((l) => l.lane_id === id) : undefined;
}

export function laneLabel(lane: Lane | undefined): string {
  if (!lane) return "―";
  return lane.code ? `${lane.name}（${lane.code}）` : lane.name;
}

export function memberName(data: PgeData, id: string | null): string {
  if (!id) return "未設定";
  return data.members.find((m) => m.member_id === id)?.name ?? "未設定";
}

// ─── ロードマップの行 ─────────────────────────────

export interface RoadmapRow {
  key: string;
  label: string;
  /** 行に置くプロジェクト（開始日順） */
  initiatives: Initiative[];
  /** 他のカテゴリーが主幹で、このタブには連携として出ているもの */
  borrowed: boolean;
}

export interface RoadmapGroup {
  category: Category;
  rows: RoadmapRow[];
  milestones: Milestone[];
}

const byStart = (a: Initiative, b: Initiative) =>
  a.start_date.localeCompare(b.start_date) || a.sort_order - b.sort_order;

/**
 * タブに応じてカテゴリー → レーンの行を組み立てる。
 * カテゴリーのタブでは、他のカテゴリーが主幹で連携に入っている案件を「連携」の行にまとめて出す。
 */
export function buildRoadmap(data: PgeData, tab: TabId): RoadmapGroup[] {
  const cats = tab === "all" ? sortedCategories(data) : sortedCategories(data).filter((c) => c.category_id === tab);
  return cats.map((category) => {
    const rows: RoadmapRow[] = lanesOf(data, category.category_id).map((lane) => ({
      key: lane.lane_id,
      label: laneLabel(lane),
      initiatives: data.initiatives.filter((i) => i.lane_id === lane.lane_id).sort(byStart),
      borrowed: false,
    }));
    if (tab !== "all") {
      const borrowed = data.initiatives
        .filter((i) => i.lead_category_id !== category.category_id && i.collaborator_category_ids.includes(category.category_id))
        .sort(byStart);
      if (borrowed.length > 0) rows.push({ key: `borrowed_${category.category_id}`, label: "他カテゴリーからの連携", initiatives: borrowed, borrowed: true });
    }
    return {
      category,
      rows,
      milestones: data.milestones.filter((m) => m.category_id === category.category_id).sort((a, b) => a.date.localeCompare(b.date)),
    };
  });
}

/** バーの文字の幅の目安（px）。全角と半角で数える */
export function textWidth(text: string, px: number): number {
  let em = 0;
  for (const ch of text) em += ch.codePointAt(0)! > 0xff ? 1 : 0.62;
  return em * px;
}

export interface PlacedBar {
  initiative: Initiative;
  /** 上から何段目か */
  track: number;
  /** 名前がバーに入りきらないとき、どちら側にはみ出させるか */
  spill: "right" | "left";
}

const BAR_GAP = 8;

/**
 * 1つの行のバーを、はみ出した名前も含めて重ならないように段に分ける。
 * 名前は右にはみ出させる。右端に届いてしまうときだけ左にはみ出させる。
 * span はバーの左端と右端（px。表示範囲の外なら null）、label は中身を全部出すのに要る幅（px）。
 */
export function placeBars(
  items: readonly Initiative[],
  span: (i: Initiative) => { left: number; right: number } | null,
  label: (i: Initiative) => number,
  width: number,
): PlacedBar[] {
  const tracks: { from: number; to: number }[][] = [];
  return items.flatMap((initiative): PlacedBar[] => {
    const s = span(initiative);
    if (!s) return [];
    const need = Math.max(label(initiative), s.right - s.left);
    const spill = s.left + need > width && s.right - need >= 0 ? "left" : "right";
    const from = spill === "left" ? s.right - need : s.left;
    const to = spill === "left" ? s.right : s.left + need;
    let track = tracks.findIndex((t) => t.every((o) => to + BAR_GAP <= o.from || o.to + BAR_GAP <= from));
    if (track < 0) track = tracks.push([]) - 1;
    tracks[track].push({ from, to });
    return [{ initiative, track, spill }];
  });
}

// ─── アラートの集計 ─────────────────────────────

export interface AlertCounts {
  stalled: number;
  slowing: number;
}

export function stallMap(data: PgeData, today: string): Map<string, InitiativeStall> {
  return new Map(data.initiatives.map((i) => [i.initiative_id, initiativeStall(i, data.initiative_tasks, today, data.stall_rule)]));
}

export function countAlerts(data: PgeData, tab: TabId, today: string): AlertCounts {
  const stalls = stallMap(data, today);
  let stalled = 0;
  let slowing = 0;
  for (const i of data.initiatives) {
    if (!initiativeInTab(i, tab)) continue;
    const s = stalls.get(i.initiative_id)!;
    if (s.level === "stalled") stalled++;
    else if (s.level === "slowing") slowing++;
  }
  return { stalled, slowing };
}
