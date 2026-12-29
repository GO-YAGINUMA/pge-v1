/**
 * 「＋ メモから一括更新」の解釈と反映。
 *
 *   1. 文章や箇条書きを、新規追加か既存変更か・種別（マイルストーン／プロジェクト）・名前・
 *      カテゴリー・レーン・開始日〜終了日・ボール保持者・子タスクに読み分けて「反映前プレビュー」を作る
 *      （API キーがあれば LLM。無ければ、画面の凡例にそった書き方をこのファイルで読む。いまはこちらを使う）
 *   2. 人がプレビューで直して「すべて反映」→ applyMemoPlan でデータに入れる
 *
 * LLM の答えも sanitizePlan を通して、ID・日付・種別を確かめてから使う。
 */
import { addDays, addMonths, daysInMonth, isValidDate } from "@/lib/dates";
import { addTask, createInitiative, createMilestone, newId, tasksOf, updateInitiative, updateMilestone } from "@/lib/ops";
import { CATEGORY, LANE } from "@/lib/seed";
import type { PgeData } from "@/lib/types";
import { lanesOf, sortedCategories } from "@/lib/view";

export type MemoKind = "milestone" | "project";
export type MemoAction = "create" | "update";
export type MemoEngine = "anthropic" | "gemini" | "fallback";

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

const BULLET_RE = /^\s*(?:[・･\-–—*＊●○■□▶>→]|\d+[.)．）](?!\d)|[（(]\d+[)）])\s*/;
const CHILD_RE = /^\s*[└∟┗├]\s*/;

export interface MemoLine {
  text: string;
  /** ◆ で始まる行（マイルストーン） */
  milestone: boolean;
  /** 下に続く「└」か字下げの行（子タスク） */
  children: string[];
}

/**
 * メモを行に分ける。行の頭が「└」か、ほかより字下げしてある行は、すぐ上の行の子タスクにする。
 * 1行に文が続いているときは「。」で分ける。
 */
export function splitMemoLines(memo: string): MemoLine[] {
  const lines = memo.split(/\r?\n/).filter((l) => l.trim());
  const indentOf = (l: string) => /^[\s　]*/.exec(l)![0].replace(/　/g, "  ").replace(/\t/g, "    ").length;
  const base = Math.min(...lines.map(indentOf));
  const out: MemoLine[] = [];
  for (const raw of lines) {
    const child = CHILD_RE.test(raw) || indentOf(raw) > base;
    const body = raw.replace(CHILD_RE, "").replace(BULLET_RE, "").trim();
    if (!body) continue;
    const parent = out.at(-1);
    if (child && parent) {
      parent.children.push(body);
      continue;
    }
    for (const t of body.split("。")) {
      const text = t.trim();
      if (text) out.push({ text: text.replace(/^[◆◇]\s*/, ""), milestone: /^[◆◇]/.test(text), children: [] });
    }
  }
  // 「型を入れる」で入れた言葉が残っていたら外す。何も書き換えていない行は読まない
  return out.flatMap((l): MemoLine[] => {
    const text = dropTemplate(l.text);
    const children = l.children.map(dropTemplate).filter(Boolean);
    if (text) return [{ ...l, text, children }];
    return children.map((c) => ({ text: c, milestone: false, children: [] }));
  });
}

/** 凡例の型の言葉（components/memo/MemoWindow.tsx の TEMPLATE） */
const TEMPLATE_WORDS = /(?<=^|[\s　])(?:カテゴリー名|タスク名|子タスク名|マイルストーン名|期間|日付|担当者)(?=$|[\s　])/g;

function dropTemplate(line: string): string {
  return line.replace(TEMPLATE_WORDS, "").trim();
}

// ─── 日付の読み取り ─────────────────────────────

export interface DateSpan {
  start: string;
  end: string;
  /** 日まで書いてあった（"5/15" "5月15日"） */
  exact_day: boolean;
  /** 範囲（〜）で書いてあった */
  ranged: boolean;
  /** 「1/15まで」「〜1/15」のように、終わりだけを書いてあった */
  deadline: boolean;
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

const PART = "上旬|中旬|下旬|初旬|頭|末|前半|後半";
const RELATIVE_RE = new RegExp(`(再来月|来月|今月)(?:の?(${PART}))?|(再来週|来週|今週)|(明後日|明日|今日|本日)`);

/** 「来月」「来週」「明日」など、今日から数える書き方。週は月〜金にする */
function parseRelative(text: string, today: string): Omit<DateSpan, "deadline"> | null {
  const m = RELATIVE_RE.exec(text);
  if (!m) return null;
  const base = { ranged: false, matched: [m[0]] };
  if (m[1]) {
    const [y, mo] = addMonths(today.slice(0, 7), ["今月", "来月", "再来月"].indexOf(m[1])).split("-").map(Number);
    const p = pointOf(y, mo, null, m[2]);
    return { ...base, start: `${y}-${pad(mo)}-${pad(p.from)}`, end: `${y}-${pad(mo)}-${pad(p.to)}`, exact_day: false };
  }
  if (m[3]) {
    const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
    const monday = addDays(today, -dow + 7 * ["今週", "来週", "再来週"].indexOf(m[3]));
    return { ...base, start: monday, end: addDays(monday, 4), exact_day: false };
  }
  const day = addDays(today, m[4] === "明日" ? 1 : m[4] === "明後日" ? 2 : 0);
  return { ...base, start: day, end: day, exact_day: true };
}

export function parseDateSpan(line: string, today: string): DateSpan | null {
  const text = toHalfWidth(line);
  const abs = parseAbsolute(text, today);
  const rel = parseRelative(text, today);
  const span = abs ?? rel;
  if (!span) return null;
  const last = span.matched.join("");
  const at = text.indexOf(last);
  const before = at >= 0 ? (/[〜~～]\s*$/.exec(text.slice(0, at))?.[0] ?? "") : "";
  const after = at >= 0 ? (/^\s*(?:までに?|迄に?)/.exec(text.slice(at + last.length))?.[0] ?? "") : "";
  // 日付のすぐ後ろの「に」「の」「頃」なども名前から外す
  const particle = !after && at >= 0 ? (/^(?:頃|ごろ|あたり|くらい)?(?:から|に|の)?/.exec(text.slice(at + last.length))?.[0] ?? "") : "";
  return {
    ...span,
    deadline: !span.ranged && !!(before || after),
    matched: [before + last + after + particle, ...(abs && rel ? rel.matched : [])],
  };
}

function parseAbsolute(text: string, today: string): Omit<DateSpan, "deadline"> | null {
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

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const EDGE = "\\s、,・:：";

/** 言い回しを外して、名前らしくする（「〜したい」「〜する予定」など） */
export function tidyTitle(title: string): string {
  let t = title
    .replace(/\s+/g, " ")
    .replace(/^(?:あと|また|それから|それと|次に|で)[、,\s]+/, "")
    .replace(/^[\s、,：:・\-〜~|]+|[\s、,：:・\-〜~|。]+$/g, "");
  t = t
    .replace(/(?:と思(?:います|ってます|っています|う|ってる)|んです|です|だ)$/, "")
    .replace(/(?:という|との)?(?:予定|つもり)$/, "")
    .replace(/(?:する|をする)?必要が(?:ある|あります)$/, "")
    .replace(/をしたい$/, "")
    .replace(/([一-龠ァ-ヶーA-Za-z]{2,})したい$/, "$1")
    .replace(/([いきぎしちにびみり])たい$/, (_, c: string) => "うくぐすつぬぶむる"["いきぎしちにびみり".indexOf(c)])
    .replace(/([えけげせてねべめれ])たい$/, "$1る")
    .replace(/([一-龠ァ-ヶー]{2,})する$/, "$1");
  return t.replace(/^[\s、,]+|[\s、,をにがは]+$/g, "").trim();
}

/** 行から担当者を読む。「田中」「田中さん」「担当：田中」「@田中」。remove は名前から外す部分 */
function readHolder(line: string, ctx: MemoContext): { name: string | null; remove: string | null } {
  const tagged = new RegExp(`(?:担当|ボール)[：:\\s]\\s*([^${EDGE}]+)|[@＠]([^${EDGE}]+)`).exec(line);
  if (tagged) return { name: tagged[1] ?? tagged[2], remove: tagged[0] };
  const forms = ctx.members
    .flatMap((m) => [m.name, m.name.replace(/\s+/g, ""), m.name.split(/\s+/)[0]])
    .filter((n) => n.length >= 2)
    .sort((a, b) => b.length - a.length);
  if (forms.length) {
    const names = `(${[...new Set(forms)].map(esc).join("|")})`;
    // 前後が区切られている名前か、「さん」の付いた名前だけ（会社名などの一部を拾わないため）
    const hit = new RegExp(`(?<=^|[${EDGE}])${names}(?=$|[${EDGE}])`).exec(line) ?? new RegExp(`${names}(?:さん|氏)(?:が|に|へ|の|は)?`).exec(line);
    if (hit) return { name: hit[1], remove: hit[0] };
  }
  const unknown = new RegExp(`(?<=^|[${EDGE}])([^${EDGE}]{1,8}?さん)(?=$|[${EDGE}])`).exec(line);
  return unknown ? { name: unknown[1], remove: unknown[0] } : { name: null, remove: null };
}

/** 日付・担当を外した残り。「構成案は（田中さんが）書く」は「構成案を書く」にする */
function stripParts(line: string, parts: (string | null | undefined)[]): string {
  let t = toHalfWidth(line);
  for (const p of parts) if (p) t = t.replace(p, "\u0000");
  return t.replace(/は[\s、,]*\u0000[\s、,\u0000]*(?=[^\s\u0000])/, "を").replace(/\u0000/g, " ");
}

/** カテゴリーを読む。行の頭に書いてあればそれを優先し、区切られている（か「の」が続く）ときだけ名前から外す */
function readCategory(text: string, ctx: MemoContext): { id: string | null; rest: string; /** 名前の一部ではなく、カテゴリーとして区切って書いてある */ explicit: boolean } {
  const entries = categoryEntries(ctx);
  const t = text.trim();
  const lead = entries
    .flatMap((e) => e.words.map((w) => ({ id: e.id, w })))
    .filter((x) => new RegExp(`^${esc(x.w)}(?=$|[${EDGE}])`, "i").test(t))
    .sort((a, b) => b.w.length - a.w.length)[0];
  if (lead) return { id: lead.id, rest: t.slice(lead.w.length).trim(), explicit: true };
  const hit = findHits(t, entries);
  if (!hit) return { id: null, rest: t, explicit: false };
  let rest = t;
  for (const w of [...hit.words].sort((a, b) => b.length - a.length)) {
    rest = rest.replace(new RegExp(`(^|[${EDGE}])${esc(w)}(?:の|(?=$|[${EDGE}]))`, "i"), "$1");
  }
  return { id: hit.id, rest: rest.trim() || t, explicit: rest !== t };
}

/** 書き方の見本（画面の凡例）にそって読む。AI は使わない。1行（1文）を1件に、「└」の行を子タスクにする */
export function parseMemoFallback(memo: string, ctx: MemoContext): MemoPlanItem[] {
  let lastCategory: string | null = null;
  return splitMemoLines(memo).map((l, idx) => {
    const key = `memo_${idx}`;
    // 「 / 」「｜」で区切って書いても読めるようにする
    const line = l.text.replace(/\s[/／]\s/g, " ").replace(/[｜|\t　]/g, " ");
    const notes: string[] = [];
    const span = parseDateSpan(line, ctx.today);
    const who = readHolder(line, ctx);
    const cat = readCategory(stripParts(line, [...(span?.matched ?? []), who.remove]), ctx);
    let categoryId = cat.id ?? lastCategory ?? ctx.categories[0]?.id ?? "";
    const categoryNote = cat.id ? null : lastCategory ? "カテゴリーが書いていないので、上の行と同じにしました" : "カテゴリーが読めなかったので先頭のカテゴリーにしました";

    // カテゴリーのすぐ後ろにレーンの名前があれば、それに決める
    const lanes = ctx.lanes.filter((x) => x.category_id === categoryId);
    const named = lanes.flatMap((x) => [x.name, x.code].map((w) => ({ id: x.id, w }))).find(({ w }) => w && cat.rest.toLowerCase().startsWith(`${w.toLowerCase()} `));
    const lane = named ?? findHits(line, laneEntries(ctx, categoryId));
    let laneId = lane?.id ?? lanes[0]?.id ?? "";
    const title = tidyTitle(named ? cat.rest.slice(named.w.length) : cat.rest) || l.text;

    const kind: MemoKind = l.children.length === 0 && (l.milestone || (!!span && !span.ranged && MILESTONE_RE.test(title))) ? "milestone" : "project";
    if (l.milestone && l.children.length) notes.push("子タスクがあるので、プロジェクトにしました");
    const existing = findExisting(ctx, title, kind, categoryId);
    const target = existing ? ctx.existing.find((e) => e.id === existing.id) : undefined;
    if (target) {
      // 既存変更で書いていないカテゴリー・レーンは、いまのままにする
      if (!cat.explicit) categoryId = target.category_id;
      if (!named && target.lane_id && categoryId === target.category_id) laneId = target.lane_id;
      notes.push(`既存の「${target.title}」と似ているので変更にしました`);
    } else {
      if (categoryNote) notes.push(categoryNote);
      if (!lane && kind === "project") notes.push("レーンは既定（いちばん上）にしました");
    }
    lastCategory = categoryId;

    let start = span?.start ?? target?.start_date ?? ctx.today;
    let end = span?.end ?? target?.end_date ?? ctx.today;
    if (!span) notes.push(target ? "期間が書いていないので、日付は変えません" : "期間が読めなかったので今日にしました");
    else if (span.deadline && kind === "project") {
      // 「1/15まで」は終わりだけ。始まりは今日（既存なら今のまま）
      start = target?.start_date ?? ctx.today;
    }
    if (kind === "milestone") {
      if (span?.deadline) start = end;
      if (span && !span.exact_day) notes.push(span.deadline ? "日が書いていないので期間の最後の日に置きました" : "日が書いていないので期間の初日に置きました");
      end = start;
    }
    if (start > end) [start, end] = [end, start];

    const holder = kind === "project" ? resolveHolder(who.name, ctx, target ? null : ctx.me_id) : { id: null, note: null };
    if (holder.note) notes.push(holder.note);
    const tasks = l.children.map((c) => readTaskLine(c, ctx));

    return {
      key,
      source_line: [l.milestone ? `◆${l.text}` : l.text, ...l.children.map((c) => `└ ${c}`)].join("\n"),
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
      tasks: sanitizeTasks(tasks, key, holder.id ?? target?.ball_holder_id ?? null, ctx, target?.tasks ?? []),
      note: notes.join("／"),
    };
  });
}

/** 子タスクの行。1日だけ書いてあるとき・「〜まで」のときは期限にする */
function readTaskLine(text: string, ctx: MemoContext) {
  const line = text.replace(/\s[/／]\s/g, " ").replace(/[｜|\t　]/g, " ");
  const span = parseDateSpan(line, ctx.today);
  const who = readHolder(line, ctx);
  const onlyDue = !!span && (span.deadline || (span.exact_day && !span.ranged));
  return {
    title: tidyTitle(stripParts(line, [...(span?.matched ?? []), who.remove])) || text,
    ball_holder: who.name,
    start_date: span && !onlyDue ? span.start : null,
    due_date: span?.end ?? null,
  };
}

/**
 * 子タスクの表に貼り付けた文章を読む。1行が1件（字下げや「・」「└」は外す）。
 * 担当が書いていない行は otherwise。登録のない人は未設定にして、notes で知らせる。
 */
export function parseTaskLines(text: string, ctx: MemoContext, otherwise: string | null) {
  const notes = new Set<string>();
  const tasks = text.split(/\r?\n/).flatMap((raw) => {
    const body = dropTemplate(raw.replace(CHILD_RE, "").replace(BULLET_RE, "").trim());
    if (!body) return [];
    const t = readTaskLine(body, ctx);
    const h = resolveHolder(t.ball_holder, ctx, otherwise);
    if (h.note) notes.add(h.note);
    const [start_date, due_date] = t.start_date && t.due_date && t.due_date < t.start_date ? [t.due_date, t.start_date] : [t.start_date, t.due_date];
    return [{ title: t.title, ball_holder_id: h.id, start_date, due_date }];
  });
  return { tasks, notes: [...notes] };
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
