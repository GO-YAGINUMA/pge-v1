/**
 * 「＋ メモから一括更新」の解釈と反映。
 *
 *   1. 文章や箇条書きを、新規追加か既存変更か・種別（マイルストーン／プロジェクト）・名前・
 *      カテゴリー・レーン・開始日〜終了日・ボール保持者・子タスクに読み分けて「反映前プレビュー」を作る
 *      （API キーがあれば LLM。無ければこのファイルの簡易パースで、1行を1件に読む。子タスクは読まない）
 *   2. 人がプレビューで直して「すべて反映」→ applyMemoPlan でデータに入れる
 *
 * LLM の答えも sanitizePlan を通して、ID・日付・種別を確かめてから使う。
 */
import { daysInMonth, isValidDate } from "@/lib/dates";
import { addTask, createInitiative, createMilestone, newId, tasksOf, updateInitiative, updateMilestone } from "@/lib/ops";
import { CATEGORY, LANE } from "@/lib/seed";
import type { PgeData } from "@/lib/types";
import { lanesOf, sortedCategories } from "@/lib/view";

export type MemoKind = "milestone" | "project";
export type MemoAction = "create" | "update";
export type MemoEngine = "anthropic" | "gemini" | "chat" | "fallback";

/** プロジェクトの下に足す子タスク */
export interface MemoTaskPlan {
  key: string;
  include: boolean;
  title: string;
  /** null は未設定 */
  ball_holder_id: string | null;
  start_date: string | null;
  due_date: string | null;
  note: string;
}

export interface MemoPlanItem {
  key: string;
  /** 元のメモの行 */
  source_line: string;
  /** 反映するか（プレビューで外せる） */
  include: boolean;
  action: MemoAction;
  /** 既存変更のときの相手（initiative_id か milestone_id） */
  target_id: string | null;
  kind: MemoKind;
  title: string;
  category_id: string;
  lane_id: string;
  /** マイルストーンは start_date が日付（end_date も同じ値） */
  start_date: string;
  end_date: string;
  /** プロジェクトだけ。null は、新規なら未設定、既存変更なら「変えない」 */
  ball_holder_id: string | null;
  /** プロジェクトだけ */
  tasks: MemoTaskPlan[];
  /** 読み取りの注意（例: "日付が読めなかったので今月にしました"） */
  note: string;
}

/** LLM がロードマップに入れなかった部分。反映した後もメモに残す */
export interface MemoSkipped {
  text: string;
  reason: "unclear" | "not_a_plan";
}

export const SKIP_LABEL: Record<MemoSkipped["reason"], string> = {
  unclear: "何をするのか読み取れませんでした",
  not_a_plan: "予定や仕事ではなさそうです",
};

/** LLM に渡す・LLM の答えを確かめるための、いまのデータの要約 */
export interface MemoContext {
  today: string;
  categories: { id: string; name: string; short_name: string }[];
  lanes: { id: string; category_id: string; name: string; code: string }[];
  members: { id: string; name: string }[];
  /** 「自分」。新規でボール保持者が書いていないときに使う */
  me_id: string | null;
  existing: {
    id: string;
    kind: MemoKind;
    title: string;
    category_id: string;
    lane_id: string | null;
    start_date: string;
    end_date: string;
    ball_holder_id: string | null;
    /** 今ある子タスクの名前（同じものを足さないため） */
    tasks: string[];
  }[];
}

export function buildMemoContext(data: PgeData, today: string): MemoContext {
  return {
    today,
    categories: sortedCategories(data).map((c) => ({ id: c.category_id, name: c.name, short_name: c.short_name })),
    lanes: data.lanes.map((l) => ({ id: l.lane_id, category_id: l.category_id, name: l.name, code: l.code })),
    members: data.members.map((m) => ({ id: m.member_id, name: m.name })),
    me_id: data.me_member_id,
    existing: [
      ...data.initiatives.map((i) => ({
        id: i.initiative_id,
        kind: "project" as const,
        title: i.title,
        category_id: i.lead_category_id,
        lane_id: i.lane_id,
        start_date: i.start_date,
        end_date: i.end_date,
        ball_holder_id: i.ball_holder_id,
        tasks: tasksOf(data, i.initiative_id).map((t) => t.title),
      })),
      ...data.milestones.map((m) => ({
        id: m.milestone_id,
        kind: "milestone" as const,
        title: m.title,
        category_id: m.category_id,
        lane_id: m.lane_id,
        start_date: m.date,
        end_date: m.date,
        ball_holder_id: null,
        tasks: [],
      })),
    ],
  };
}

// ─── 行の分け方 ─────────────────────────────

export function splitMemoLines(memo: string): string[] {
  return memo
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[・･\-–—*＊●○◆◇■□▶>→]|\d+[.)．）]|[（(]\d+[)）])\s*/, "").trim())
    .filter((l) => l.length > 0);
}

// ─── 日付の読み取り ─────────────────────────────

export interface DateSpan {
  start: string;
  end: string;
  /** 日まで書いてあった（"5/15" "5月15日"） */
  exact_day: boolean;
  /** 範囲（〜）で書いてあった */
  ranged: boolean;
  /** 行の中で日付だった部分（タイトルから外す） */
  matched: string[];
}

const PART_RANGE: Record<string, [number, number | "end"]> = {
  上旬: [1, 10],
  初旬: [1, 10],
  頭: [1, 10],
  前半: [1, 15],
  中旬: [11, 20],
  下旬: [21, "end"],
  末: [21, "end"],
  後半: [16, "end"],
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function toHalfWidth(s: string): string {
  return s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/／/g, "/");
}

/** 年が書いていない月は、今日より前の月なら来年とみなす（12月に「5月」と書けば翌年5月） */
function inferYear(month: number, today: string): number {
  const ty = Number(today.slice(0, 4));
  const tm = Number(today.slice(5, 7));
  return month < tm ? ty + 1 : ty;
}

interface Point {
  year: number;
  month: number;
  from: number;
  to: number;
  exact: boolean;
}

function pointOf(year: number, month: number, day: number | null, part: string | undefined): Point {
  const last = daysInMonth(year, month);
  if (day !== null) {
    const d = Math.min(Math.max(day, 1), last);
    return { year, month, from: d, to: d, exact: true };
  }
  if (part && PART_RANGE[part]) {
    const [f, t] = PART_RANGE[part];
    return { year, month, from: f, to: t === "end" ? last : t, exact: false };
  }
  return { year, month, from: 1, to: last, exact: false };
}

const DATE_RE = /(?:(\d{4})\s*[年/.-]\s*)?(\d{1,2})\s*(?:月|\/)\s*(?:(\d{1,2})\s*日?)?\s*(上旬|中旬|下旬|初旬|頭|末|前半|後半)?/g;
const CONNECTOR_RE = /^\s*(?:〜|~|～|ー|-|–|から)\s*/;

export function parseDateSpan(line: string, today: string): DateSpan | null {
  const text = toHalfWidth(line);
  DATE_RE.lastIndex = 0;
  const m = DATE_RE.exec(text);
  if (!m) return null;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  const year = m[1] ? Number(m[1]) : inferYear(month, today);
  const first = pointOf(year, month, m[3] ? Number(m[3]) : null, m[4]);
  const matched = [m[0]];

  let second: Point | null = null;
  const rest = text.slice(m.index + m[0].length);
  const conn = CONNECTOR_RE.exec(rest);
  if (conn) {
    const after = rest.slice(conn[0].length);
    DATE_RE.lastIndex = 0;
    const m2 = DATE_RE.exec(after);
    if (m2 && m2.index === 0 && Number(m2[2]) >= 1 && Number(m2[2]) <= 12) {
      const month2 = Number(m2[2]);
      let year2 = m2[1] ? Number(m2[1]) : first.year;
      if (!m2[1] && month2 < first.month) year2 = first.year + 1;
      second = pointOf(year2, month2, m2[3] ? Number(m2[3]) : null, m2[4]);
      matched.push(conn[0] + m2[0]);
    } else {
      // 「5月中旬〜下旬」「5/10〜20」：月を省いた後ろ側
      const part = /^(上旬|中旬|下旬|初旬|頭|末|前半|後半)/.exec(after);
      const day = /^(\d{1,2})\s*日?/.exec(after);
      if (part) {
        second = pointOf(first.year, first.month, null, part[1]);
        matched.push(conn[0] + part[0]);
      } else if (day) {
        second = pointOf(first.year, first.month, Number(day[1]), undefined);
        matched.push(conn[0] + day[0]);
      }
    }
  }

  const start = `${first.year}-${pad(first.month)}-${pad(first.from)}`;
  const endPoint = second ?? first;
  let end = `${endPoint.year}-${pad(endPoint.month)}-${pad(endPoint.to)}`;
  if (end < start) end = start;
  return { start, end, exact_day: first.exact && (second?.exact ?? true), ranged: second !== null, matched };
}

// ─── カテゴリー・レーン・種別の読み取り ─────────────────────────────

/** 初期データのカテゴリー・レーンに足す、メモでよく使う呼び方 */
const CATEGORY_ALIASES: Record<string, string[]> = {
  [CATEGORY.maestro]: ["マエストロ", "まえすとろ", "maestro"],
  [CATEGORY.cashier]: ["キャッシャー", "cashier", "レンタル", "payment", "ペイメント"],
  [CATEGORY.corporate]: ["経企", "経営企画", "全社", "管理部", "経営"],
};

const LANE_ALIASES: Record<string, string[]> = {
  [LANE.maestroDev]: ["開発", "実装", "dev", "ベータ", "β", "テスト", "改修", "本番", "機能", "リリース"],
  [LANE.maestroMrk]: ["マーケ", "mrk", "展示会", "出展", "営業", "lp", "広告", "プロモ", "sns", "セミナー", "pr", "リード", "事例"],
  [LANE.corpTrip]: ["出張"],
  [LANE.corpBudget]: ["予算", "予実", "決算", "着地"],
  [LANE.corpOrg]: ["組織", "採用", "人事", "評価", "研修"],
  [LANE.corpMeeting]: ["定例", "会議", "mtg", "ミーティング"],
  [LANE.corpStrategy]: ["戦略", "事業計画", "中計", "計画"],
  [LANE.otherBiz]: ["スポット", "その他"],
};

const MILESTONE_RE = /決定|リリース日|公開日|締切|〆切|期限|開始日|キックオフ|発表|納品|本リリース$|リリース$|開始$|確定/;

interface Hit {
  id: string;
  score: number;
  words: string[];
}

function findHits(text: string, entries: { id: string; words: string[] }[]): Hit | null {
  const lower = text.toLowerCase();
  let best: Hit | null = null;
  for (const e of entries) {
    const words = e.words.filter((w) => w && lower.includes(w.toLowerCase()));
    const score = words.reduce((s, w) => s + w.length, 0);
    if (score > 0 && (!best || score > best.score)) best = { id: e.id, score, words };
  }
  return best;
}

function categoryEntries(ctx: MemoContext) {
  return ctx.categories.map((c) => ({
    id: c.id,
    words: [c.name, c.short_name, ...c.name.split(/[\s/／・]+/), ...(CATEGORY_ALIASES[c.id] ?? [])].filter((w) => w.length >= 2),
  }));
}

function laneEntries(ctx: MemoContext, categoryId: string) {
  return ctx.lanes
    .filter((l) => l.category_id === categoryId)
    .map((l) => ({ id: l.id, words: [l.name, l.code, ...(LANE_ALIASES[l.id] ?? [])].filter((w) => w && w.length >= 2) }));
}

function normalizeTitle(s: string): string {
  return toHalfWidth(s)
    .toLowerCase()
    .replace(/[\s・、。,.()（）「」【】\[\]\-–—〜~＆&/／:：●○]+/g, "");
}

function bigrams(s: string): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
  return out;
}

/** タイトルの似ている度合い（0〜1） */
export function titleSimilarity(a: string, b: string): number {
  const x = normalizeTitle(a);
  const y = normalizeTitle(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if ((x.length >= 4 && y.includes(x)) || (y.length >= 4 && x.includes(y))) return 0.9;
  const bx = bigrams(x);
  const by = bigrams(y);
  let inter = 0;
  for (const g of bx) if (by.has(g)) inter++;
  return (2 * inter) / (bx.size + by.size || 1);
}

export const MATCH_THRESHOLD = 0.6;

export function findExisting(ctx: MemoContext, title: string, kind: MemoKind, categoryId: string) {
  let best: { id: string; title: string; score: number } | null = null;
  for (const e of ctx.existing) {
    if (e.kind !== kind) continue;
    let score = titleSimilarity(title, e.title);
    if (e.category_id !== categoryId) score -= 0.15;
    if (score >= MATCH_THRESHOLD && (!best || score > best.score)) best = { id: e.id, title: e.title, score };
  }
  return best;
}

function cleanTitle(line: string, remove: string[]): string {
  let t = toHalfWidth(line);
  for (const r of [...remove].sort((a, b) => b.length - a.length)) {
    if (!r) continue;
    t = t.replace(new RegExp(r.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), " ");
  }
  return t.replace(/\s+/g, " ").replace(/^[\s、,：:・\-〜~]+|[\s、,：:・\-〜~]+$/g, "").trim();
}

/** API キーが無いときの簡易パース。1行を1件に読む */
export function parseMemoFallback(memo: string, ctx: MemoContext): MemoPlanItem[] {
  const firstCategory = ctx.categories[0]?.id ?? "";
  return splitMemoLines(memo).map((line, idx) => {
    const notes: string[] = [];
    const cat = findHits(line, categoryEntries(ctx));
    const categoryId = cat?.id ?? firstCategory;
    if (!cat) notes.push("カテゴリーが読めなかったので先頭のカテゴリーにしました");

    const lane = findHits(line, laneEntries(ctx, categoryId));
    const laneId = lane?.id ?? ctx.lanes.find((l) => l.category_id === categoryId)?.id ?? "";
    if (!lane) notes.push("レーンは既定（いちばん上）にしました");

    const span = parseDateSpan(line, ctx.today);
    const remove = [...(span?.matched ?? []), ...(cat?.words ?? [])];
    const title = cleanTitle(line, remove) || line;

    const kind: MemoKind = span && !span.ranged && MILESTONE_RE.test(title) ? "milestone" : "project";
    let start = span?.start ?? ctx.today;
    let end = span?.end ?? ctx.today;
    if (!span) notes.push("日付が読めなかったので今日にしました");
    if (kind === "milestone") {
      if (span && !span.exact_day) notes.push("日が書いていないので期間の初日に置きました");
      end = start;
    } else if (span && span.exact_day && !span.ranged) {
      // 「5/15 ◯◯」のように1日だけのプロジェクト
      end = start;
    }

    const existing = findExisting(ctx, title, kind, categoryId);
    if (existing) notes.push(`既存の「${existing.title}」と似ているので変更にしました`);
    if (start > end) [start, end] = [end, start];

    return {
      key: `memo_${idx}`,
      source_line: line,
      include: true,
      action: existing ? "update" : "create",
      target_id: existing?.id ?? null,
      kind,
      title,
      category_id: categoryId,
      lane_id: laneId,
      start_date: start,
      end_date: end,
      ball_holder_id: existing ? null : ctx.me_id,
      tasks: [],
      note: notes.join("／"),
    };
  });
}

/** 書かれた名前から登録済みのメンバーを探す。「田中さん」「田中（営業）」のような書き方も読む。2人以上に当てはまるときは選ばない */
export function findMember(ctx: MemoContext, name: string): string | null {
  const clean = (s: string) => s.replace(/[（(].*$/, "").replace(/\s+/g, "").replace(/(さん|様|氏|くん|ちゃん)$/, "");
  const x = clean(name);
  if (!x) return null;
  const exact = ctx.members.filter((m) => clean(m.name) === x);
  const hits = exact.length ? exact : ctx.members.filter((m) => clean(m.name) && (clean(m.name).startsWith(x) || x.startsWith(clean(m.name))));
  return hits.length === 1 ? hits[0].id : null;
}

/** ボール保持者を決める。書いてあるのに登録が無ければ、未設定にして知らせる */
function resolveHolder(raw: unknown, ctx: MemoContext, otherwise: string | null): { id: string | null; note: string | null } {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name) return { id: otherwise, note: null };
  if (/^(自分|私|わたし|僕|俺)$/.test(name)) return { id: ctx.me_id, note: null };
  const id = findMember(ctx, name);
  return id ? { id, note: null } : { id: null, note: `「${name}」は登録済みのメンバーから見つからないので、ボール保持者は未設定です` };
}

function sanitizeTasks(raw: unknown, key: string, holder: string | null, ctx: MemoContext, existing: readonly string[]): MemoTaskPlan[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set(existing.map(normalizeTitle));
  return raw.flatMap((r, idx): MemoTaskPlan[] => {
    if (!r || typeof r !== "object") return [];
    const o = r as Record<string, unknown>;
    const title = typeof o.title === "string" ? o.title.trim() : "";
    if (!title) return [];
    const notes = typeof o.note === "string" && o.note ? [o.note] : [];
    const h = resolveHolder(o.ball_holder, ctx, holder);
    if (h.note) notes.push(h.note);
    let start = isValidDate(o.start_date) ? o.start_date : null;
    let due = isValidDate(o.due_date) ? o.due_date : null;
    if (start && due && due < start) [start, due] = [due, start];
    // 同じ名前の子タスクがあるときは、重ねて足さないように外しておく
    const name = normalizeTitle(title);
    const dup = seen.has(name);
    seen.add(name);
    if (dup) notes.push("同じ名前の子タスクがあるので外しました。日付などの変更は、プロジェクトの詳細で直してください");
    return [{ key: `${key}_t${idx}`, include: !dup, title, ball_holder_id: h.id, start_date: start, due_date: due, note: notes.join("／") }];
  });
}

export function sanitizeSkipped(raw: unknown): MemoSkipped[] {
  const arr = (raw as { skipped?: unknown })?.skipped;
  if (!Array.isArray(arr)) return [];
  return arr.flatMap((r): MemoSkipped[] => {
    const o = (r ?? {}) as Record<string, unknown>;
    const text = typeof o.text === "string" ? o.text.trim() : "";
    return text ? [{ text, reason: o.reason === "not_a_plan" ? "not_a_plan" : "unclear" }] : [];
  });
}

/**
 * LLM などから来た答えを確かめて、使える形にそろえる。
 * 知らない ID・壊れた日付は直すか、注意を付ける。既存変更で書いていない項目は、いまの値のままにする。
 */
export function sanitizePlan(raw: unknown, ctx: MemoContext): MemoPlanItem[] {
  const arr = Array.isArray(raw) ? raw : Array.isArray((raw as { items?: unknown })?.items) ? (raw as { items: unknown[] }).items : [];
  const catIds = new Set(ctx.categories.map((c) => c.id));
  return arr.flatMap((r, idx): MemoPlanItem[] => {
    if (!r || typeof r !== "object") return [];
    const o = r as Record<string, unknown>;
    const key = `memo_${idx}`;
    const notes: string[] = typeof o.note === "string" && o.note ? [o.note] : [];
    const kind: MemoKind = o.kind === "milestone" ? "milestone" : "project";
    const target = o.action === "update" && typeof o.target_id === "string" ? ctx.existing.find((e) => e.id === o.target_id && e.kind === kind) : undefined;

    let categoryId = typeof o.category_id === "string" && catIds.has(o.category_id) ? o.category_id : (target?.category_id ?? "");
    if (!categoryId) {
      categoryId = ctx.categories[0]?.id ?? "";
      notes.push("カテゴリーを確かめてください");
    }
    const lanes = ctx.lanes.filter((l) => l.category_id === categoryId);
    const laneId = [o.lane_id, target?.lane_id].find((id): id is string => typeof id === "string" && lanes.some((l) => l.id === id)) ?? lanes[0]?.id ?? "";

    let start = isValidDate(o.start_date) ? o.start_date : (target?.start_date ?? "");
    let end = isValidDate(o.end_date) ? o.end_date : (target?.end_date ?? start);
    if (!start) {
      start = end || ctx.today;
      notes.push("日付を確かめてください");
    }
    if (!end) end = start;
    if (kind === "milestone") end = start;
    if (end < start) {
      // 既存変更で片方だけ書いてあったときは、書いてあったほうに合わせる
      if (target && !isValidDate(o.end_date)) end = start;
      else if (target && !isValidDate(o.start_date)) start = end;
      else [start, end] = [end, start];
      if (target) notes.push("開始日と終了日が逆になるので合わせました。日付を確かめてください");
    }

    const sourceLine = typeof o.source_line === "string" ? o.source_line.trim() : "";
    const title = target?.title ?? (typeof o.title === "string" && o.title.trim() ? o.title.trim() : sourceLine);
    if (!title) return [];

    const holder = kind === "project" ? resolveHolder(o.ball_holder, ctx, target ? null : ctx.me_id) : { id: null, note: null };
    if (holder.note) notes.push(holder.note);
    return [
      {
        key,
        source_line: sourceLine || title,
        include: true,
        action: target ? "update" : "create",
        target_id: target?.id ?? null,
        kind,
        title,
        category_id: categoryId,
        lane_id: laneId,
        start_date: start,
        end_date: end,
        ball_holder_id: holder.id,
        tasks: kind === "project" ? sanitizeTasks(o.tasks, key, holder.id ?? target?.ball_holder_id ?? null, ctx, target?.tasks ?? []) : [],
        note: notes.join("／"),
      },
    ];
  });
}

/** プレビューで直した項目のカテゴリー・レーンのずれを直す（カテゴリーを変えたらレーンをそのカテゴリーのものに） */
export function fixLane(item: MemoPlanItem, data: PgeData): MemoPlanItem {
  const lanes = lanesOf(data, item.category_id);
  if (lanes.some((l) => l.lane_id === item.lane_id)) return item;
  return { ...item, lane_id: lanes[0]?.lane_id ?? "" };
}

/**
 * プレビューを開いたまま他の画面でデータを変えられるので、いまのデータに合わせ直す。
 * 変更先が消えていたら新規に、カテゴリー・レーンが消えていたら今あるものにする。
 */
export function reconcilePlan(items: readonly MemoPlanItem[], data: PgeData): MemoPlanItem[] {
  return items.map((raw) => {
    let it = raw;
    if (!data.categories.some((c) => c.category_id === it.category_id)) {
      it = { ...it, category_id: sortedCategories(data)[0]?.category_id ?? "" };
    }
    it = fixLane(it, data);
    const alive = (id: string | null) => (id && data.members.some((m) => m.member_id === id) ? id : null);
    it = { ...it, ball_holder_id: alive(it.ball_holder_id), tasks: it.tasks.map((t) => ({ ...t, ball_holder_id: alive(t.ball_holder_id) })) };
    if (it.action === "update") {
      const found =
        it.kind === "project"
          ? data.initiatives.some((i) => i.initiative_id === it.target_id)
          : data.milestones.some((m) => m.milestone_id === it.target_id);
      if (!found) it = { ...it, action: "create", target_id: null, note: [it.note, "変更先が消えたので新規にしました"].filter(Boolean).join("／") };
    }
    return it;
  });
}

export interface ApplyResult {
  data: PgeData;
  created: number;
  updated: number;
  /** 足した子タスクの数 */
  tasks: number;
}

/** プレビューの「すべて反映」。include の項目だけを入れる */
export function applyMemoPlan(data: PgeData, items: readonly MemoPlanItem[], now: string): ApplyResult {
  let next = data;
  let created = 0;
  let updated = 0;
  let tasks = 0;
  for (const raw of items) {
    if (!raw.include) continue;
    const item = fixLane(raw, next);
    const start = item.start_date <= item.end_date ? item.start_date : item.end_date;
    const end = item.start_date <= item.end_date ? item.end_date : item.start_date;
    if (item.kind === "project") {
      let projectId = item.target_id;
      if (item.action === "update" && item.target_id && next.initiatives.some((i) => i.initiative_id === item.target_id)) {
        const cur = next.initiatives.find((i) => i.initiative_id === item.target_id)!;
        next = updateInitiative(
          next,
          item.target_id,
          {
            start_date: start,
            end_date: end,
            lead_category_id: item.category_id,
            lane_id: item.lane_id,
            // カテゴリーを付け替えたら、元のカテゴリーは連携に残す
            collaborator_category_ids:
              cur.lead_category_id !== item.category_id
                ? [...new Set([...cur.collaborator_category_ids, cur.lead_category_id])]
                : cur.collaborator_category_ids,
            ...(item.ball_holder_id ? { ball_holder_id: item.ball_holder_id } : {}),
          },
          now,
        );
        updated++;
      } else {
        projectId = newId("ini");
        next = createInitiative(
          next,
          {
            title: item.title,
            description: `メモから追加：${item.source_line}`,
            lead_category_id: item.category_id,
            lane_id: item.lane_id,
            collaborator_category_ids: [],
            status: "not_started",
            ball_holder_id: item.ball_holder_id,
            start_date: start,
            end_date: end,
          },
          now,
          projectId,
        );
        created++;
      }
      for (const t of item.tasks) {
        if (!t.include || !t.title.trim()) continue;
        next = addTask(next, projectId!, t.title.trim(), now, { ball_holder_id: t.ball_holder_id, start_date: t.start_date, due_date: t.due_date });
        tasks++;
      }
    } else {
      if (item.action === "update" && item.target_id && next.milestones.some((m) => m.milestone_id === item.target_id)) {
        next = updateMilestone(next, item.target_id, { date: start, category_id: item.category_id }, now);
        updated++;
      } else {
        next = createMilestone(
          next,
          { title: item.title, date: start, category_id: item.category_id, lane_id: null, note: `メモから追加：${item.source_line}` },
          now,
        );
        created++;
      }
    }
  }
  return { data: next, created, updated, tasks };
}
