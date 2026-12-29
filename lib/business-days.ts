/**
 * 営業日の数え方。施策の滞留日数・効果検証までの日数はすべて営業日で数える。
 *
 * 全社の基本カレンダー（土日・祝日・年末年始）。
 */

/** 2026/10〜2027/12 の祝日と年末年始の休み（足りなくなったら足す。Supabase に移したら DB から読む） */
export const COMPANY_HOLIDAYS: ReadonlySet<string> = new Set([
  "2026-10-12", // スポーツの日
  "2026-11-03", // 文化の日
  "2026-11-23", // 勤労感謝の日
  "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", // 年末年始
  "2027-01-11", // 成人の日
  "2027-02-11", // 建国記念の日
  "2027-02-23", // 天皇誕生日
  "2027-03-21", "2027-03-22", // 春分の日・振替休日
  "2027-04-29", // 昭和の日
  "2027-05-03", "2027-05-04", "2027-05-05", // 憲法記念日・みどりの日・こどもの日
  "2027-07-19", // 海の日
  "2027-08-11", // 山の日
  "2027-09-20", // 敬老の日
  "2027-09-23", // 秋分の日
  "2027-10-11", // スポーツの日
  "2027-11-03", // 文化の日
  "2027-11-23", // 勤労感謝の日
  "2027-12-29", "2027-12-30", "2027-12-31", "2028-01-01", "2028-01-02", "2028-01-03", // 年末年始
]);

/** "2026-11-02" や "2026-11-02T09:00:00+09:00" から日付の部分だけを取る（日本時間で書かれている前提） */
export function toDateOnly(iso: string): string {
  return iso.slice(0, 10);
}

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function isBusinessDay(date: string, holidays: ReadonlySet<string> = COMPANY_HOLIDAYS): boolean {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return dow !== 0 && dow !== 6 && !holidays.has(date);
}

/**
 * from の翌日から to までの営業日の数（to を含む）。from 以前の to は 0。
 * 例：最後に動いたのが 10/26（月）、今日が 11/2（月）なら 10/27〜30・11/2 の 5営業日。
 */
export function businessDaysBetween(from: string, to: string, holidays: ReadonlySet<string> = COMPANY_HOLIDAYS): number {
  const start = toDateOnly(from);
  const end = toDateOnly(to);
  let count = 0;
  for (let d = addDays(start, 1); d <= end; d = addDays(d, 1)) {
    if (isBusinessDay(d, holidays)) count++;
  }
  return count;
}
