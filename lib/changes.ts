/**
 * データの「変わった分」を1件（1行）ごとに取り出す。保存先にはこの差分だけを送るので、
 * 2か所で別々の件を変えても両方残る（同じ1件なら後から保存したほうが残る）。
 */
import type { PgeData, StallRule } from "@/lib/types";

/** 表ごとの ID の列と、送る列（supabase/schema.sql と同じ名前） */
export const TABLES = {
  categories: { id: "category_id", columns: ["category_id", "name", "short_name", "color", "sort_order"] },
  lanes: { id: "lane_id", columns: ["lane_id", "category_id", "name", "code", "sort_order"] },
  members: { id: "member_id", columns: ["member_id", "name", "affiliation", "sort_order"] },
  initiatives: {
    id: "initiative_id",
    columns: [
      "initiative_id", "title", "description", "lead_category_id", "lane_id", "collaborator_category_ids", "status",
      "ball_holder_id", "start_date", "end_date", "sort_order", "created_at", "updated_at", "phase",
    ],
  },
  initiative_tasks: {
    id: "task_id",
    columns: ["task_id", "initiative_id", "title", "status", "ball_holder_id", "start_date", "due_date", "sort_order", "created_at", "updated_at"],
  },
  milestones: {
    id: "milestone_id",
    columns: ["milestone_id", "title", "date", "category_id", "lane_id", "note", "created_at", "updated_at"],
  },
  todos: {
    id: "todo_id",
    columns: ["todo_id", "member_id", "task_id", "title", "added_on", "done_on", "sort_order", "created_at", "updated_at"],
  },
  reasons: { id: "reason_id", columns: ["reason_id", "name", "has_note", "sort_order"] },
} as const;

export type TableName = keyof typeof TABLES;
export const TABLE_NAMES = Object.keys(TABLES) as TableName[];

type Row = Record<string, unknown>;

export interface ChangeSet {
  upserts: Partial<Record<TableName, Row[]>>;
  deletes: Partial<Record<TableName, string[]>>;
  /** 変わったときだけ入れる */
  me_member_id?: string | null;
  stall_rule?: StallRule;
}

/** 手で直した JSON などで抜けていても、保存先が受け取れる形にする */
const DEFAULTS: Row = { description: "", code: "", affiliation: "", note: "", has_note: false, sort_order: 0, collaborator_category_ids: [] };

function pick(row: Row, columns: readonly string[]): Row {
  return Object.fromEntries(columns.map((c) => [c, row[c] ?? DEFAULTS[c] ?? null]));
}

const rowsOf = (data: PgeData, table: TableName) => data[table] as unknown as Row[];

export function diffData(from: PgeData, to: PgeData): ChangeSet {
  const cs: ChangeSet = { upserts: {}, deletes: {} };
  for (const table of TABLE_NAMES) {
    if (from[table] === to[table]) continue;
    const { id, columns } = TABLES[table];
    const before = new Map(rowsOf(from, table).map((r) => [r[id] as string, r]));
    const upserts: Row[] = [];
    for (const row of rowsOf(to, table)) {
      const old = before.get(row[id] as string);
      before.delete(row[id] as string);
      if (old === row) continue;
      const next = pick(row, columns);
      if (!old || JSON.stringify(pick(old, columns)) !== JSON.stringify(next)) upserts.push(next);
    }
    if (upserts.length) cs.upserts[table] = upserts;
    if (before.size) cs.deletes[table] = [...before.keys()];
  }
  if ((from.me_member_id ?? null) !== (to.me_member_id ?? null)) cs.me_member_id = to.me_member_id ?? null;
  if (JSON.stringify(from.stall_rule) !== JSON.stringify(to.stall_rule)) cs.stall_rule = to.stall_rule;
  return cs;
}

export function isEmptyChange(cs: ChangeSet): boolean {
  return !Object.keys(cs.upserts).length && !Object.keys(cs.deletes).length && cs.me_member_id === undefined && cs.stall_rule === undefined;
}

/** 全部を入れ替えるとき（取り込み・初期化）に送る形 */
export function wholeData(data: PgeData): ChangeSet {
  const upserts: ChangeSet["upserts"] = {};
  for (const table of TABLE_NAMES) upserts[table] = rowsOf(data, table).map((r) => pick(r, TABLES[table].columns));
  return { upserts, deletes: {}, me_member_id: data.me_member_id ?? null, stall_rule: data.stall_rule };
}
