/** 日付の小道具。すべて日本時間で扱う（"YYYY-MM-DD"） */

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** 今の日時を日本時間の ISO 文字列で（例: "2026-12-29T11:40:12+09:00"） */
export function nowJst(now: Date = new Date()): string {
  const j = new Date(now.getTime() + JST_OFFSET_MS);
  return (
    `${j.getUTCFullYear()}-${pad(j.getUTCMonth() + 1)}-${pad(j.getUTCDate())}` +
    `T${pad(j.getUTCHours())}:${pad(j.getUTCMinutes())}:${pad(j.getUTCSeconds())}+09:00`
  );
}

/** 今日（日本時間） */
export function todayJst(now: Date = new Date()): string {
  return nowJst(now).slice(0, 10);
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** その月の日数 */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function monthStart(year: number, month: number): string {
  return `${year}-${pad(month)}-01`;
}

export function monthEnd(year: number, month: number): string {
  return `${year}-${pad(month)}-${pad(daysInMonth(year, month))}`;
}

/** "2027-03" に n か月足す */
export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`;
}

/**
 * from〜to が少しでも見えるように、表示の始まりの月を決める。もう見えていれば変えない。
 * 前にはみ出すときは from の月から、後ろにはみ出すときは from の月が最後に来るようにする。
 */
export function startMonthToShow(startYm: string, months: number, from: string, to: string): string {
  if (to.slice(0, 7) < startYm) return from.slice(0, 7);
  if (from.slice(0, 7) > addMonths(startYm, months - 1)) return addMonths(from.slice(0, 7), 1 - months);
  return startYm;
}

/** 2つの日付の差（日数。b − a） */
export function diffDays(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** バーをつかむ場所。move は全体、start・end は端 */
export type DragMode = "move" | "start" | "end";

/** バーを days 日ぶん動かした後の期間。端を動かすときは、反対の端を越えない（最短1日） */
export function dragDates(start: string, end: string, mode: DragMode, days: number): { start_date: string; end_date: string } {
  if (mode === "move") return { start_date: addDays(start, days), end_date: addDays(end, days) };
  if (mode === "start") {
    const next = addDays(start, days);
    return { start_date: next > end ? end : next, end_date: end };
  }
  const next = addDays(end, days);
  return { start_date: start, end_date: next < start ? start : next };
}

/** マイルストーンを days 日ぶん動かした後の日付。見えなくならないように、表示している範囲（min〜max）で止める */
export function dragDate(date: string, days: number, min: string, max: string): string {
  const next = addDays(date, days);
  return next < min ? min : next > max ? max : next;
}

/** 画面の表記：2027/03/15 */
export function fmtDate(date: string | null | undefined): string {
  if (!date) return "―";
  return date.slice(0, 10).replaceAll("-", "/");
}

/** 画面の表記：3/15 */
export function fmtShort(date: string | null | undefined): string {
  if (!date) return "―";
  const [, m, d] = date.slice(0, 10).split("-");
  return `${Number(m)}/${Number(d)}`;
}

/** 日付の欄に入れられるいちばん後の日（年を4桁までにするためにも使う） */
export const MAX_DATE = "2099-12-31";

/** 予定の日付としてあり得るか。年を打っている途中の値（0002年・0202年など）を見分ける */
export function isPlanDate(s: unknown): s is string {
  return isValidDate(s) && s >= "2000-01-01" && s <= MAX_DATE;
}

export function isValidDate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}
