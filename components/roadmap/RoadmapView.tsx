"use client";

/**
 * ロードマップ（/roadmap）：月次タイムラインに、マイルストーン（◆＋縦線）と親プロジェクトの期間バーをレーン別に描く。
 * バーの色は滞留アラートと同期（🟡鈍化・🔴頓挫リスク）。バーを押すと右から詳細ドロワー、つかんで動かすと期間を変える（端は開始日・終了日だけ）。
 */
import { ChevronLeft, ChevronRight, Diamond, Plus } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useStore } from "@/components/store/DataStore";
import { useNav } from "@/components/store/useNav";
import { Button, STALL_STYLE, cx } from "@/components/ui";
import { textColor } from "@/lib/color";
import { addMonths, diffDays, dragDates, fmtShort, monthEnd, monthStart, type DragMode } from "@/lib/dates";
import { updateInitiative } from "@/lib/ops";
import { STALL_LABEL, type InitiativeStall } from "@/lib/stagnation";
import type { Initiative, Milestone, PgeData } from "@/lib/types";
import { ALL_TAB_LABEL, buildRoadmap, categoryOf, countAlerts, memberName, placeBars, stallMap, textWidth } from "@/lib/view";

const LABEL_W = 196;
const TRACK_H = 34;
/** 表のいちばん狭い幅 */
const MIN_TABLE_W = 1000;
const MIN_BAR_W = 26;

/** 初期表示：2027年1月〜6月 */
const DEFAULT_START = "2027-01";
const DEFAULT_MONTHS = 6;

export function RoadmapView() {
  const { data, today, update, notify } = useStore();
  const { tab, openDrawer } = useNav();
  const [startYm, setStartYm] = useState(DEFAULT_START);
  const [months, setMonths] = useState(DEFAULT_MONTHS);

  // 名前がバーに入るかを見るため、表の実際の幅を測る
  const tableRef = useRef<HTMLDivElement>(null);
  const [tableW, setTableW] = useState(MIN_TABLE_W);
  useEffect(() => {
    const el = tableRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setTableW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const timelineW = tableW - LABEL_W;

  const [sy, sm] = startYm.split("-").map(Number);
  const endYm = addMonths(startYm, months - 1);
  const [ey, em] = endYm.split("-").map(Number);
  const rangeStart = monthStart(sy, sm);
  const rangeEnd = monthEnd(ey, em);
  const total = diffDays(rangeStart, rangeEnd) + 1;
  const pos = (date: string) => Math.min(Math.max(diffDays(rangeStart, date) / total, 0), 1);
  const at = (p: number) => `calc(${LABEL_W}px + (100% - ${LABEL_W}px) * ${p})`;

  const monthCols = Array.from({ length: months }, (_, i) => {
    const ym = addMonths(startYm, i);
    const [y, m] = ym.split("-").map(Number);
    return { ym, y, m, left: pos(monthStart(y, m)), width: (diffDays(monthStart(y, m), monthEnd(y, m)) + 1) / total };
  });

  const barSpan = (i: Initiative) => {
    if (i.end_date < rangeStart || i.start_date > rangeEnd) return null;
    const left = pos(i.start_date) * timelineW;
    const right = Math.min((diffDays(rangeStart, i.end_date) + 1) / total, 1) * timelineW;
    return { left, right: Math.max(right, left + MIN_BAR_W) };
  };

  const changeDates = (ini: Initiative, next: { start_date: string; end_date: string }) => {
    const { initiative_id: id, start_date, end_date, updated_at } = ini;
    let stamp = "";
    const ok = update((d, now) => {
      stamp = now;
      return updateInitiative(d, id, next, now);
    });
    if (!ok) return;
    notify(`「${ini.title}」を ${fmtShort(next.start_date)}〜${fmtShort(next.end_date)} に変えました`, () =>
      update((d, now) => {
        // ほかに変えていなければ、最終更新日も元に戻す（滞留の数え方を変えないため）
        const untouched = d.initiatives.some((i) => i.initiative_id === id && i.updated_at === stamp);
        return updateInitiative(d, id, { start_date, end_date }, untouched ? updated_at : now);
      }),
    );
  };

  const groups = buildRoadmap(data, tab);
  const stalls = stallMap(data, today);
  const alerts = countAlerts(data, tab, today);
  const todayIn = today >= rangeStart && today <= rangeEnd;
  const tabName = tab === "all" ? ALL_TAB_LABEL : (categoryOf(data, tab)?.name ?? "");

  return (
    <div className="px-6 py-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-lg font-bold">ロードマップ</h1>
          <p className="text-[12px] text-ink-muted">
            {tabName}・{sy}年{sm}月〜{ey}年{em}月
            {(alerts.stalled > 0 || alerts.slowing > 0) && (
              <span className="ml-2">
                {alerts.stalled > 0 && <span className="font-bold text-health-red">🔴 頓挫リスク {alerts.stalled}</span>}
                {alerts.stalled > 0 && alerts.slowing > 0 && "・"}
                {alerts.slowing > 0 && <span className="font-bold text-health-yellow">🟡 鈍化 {alerts.slowing}</span>}
              </span>
            )}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-md border border-line bg-surface">
            <Button variant="plain" title="1か月前へ" onClick={() => setStartYm(addMonths(startYm, -1))}>
              <ChevronLeft size={15} />
            </Button>
            <select aria-label="表示する月数" className="bg-transparent px-1 text-[13px]" value={months} onChange={(e) => setMonths(Number(e.target.value))}>
              {[3, 6, 9, 12].map((n) => (
                <option key={n} value={n}>
                  {n}か月
                </option>
              ))}
            </select>
            <Button variant="plain" title="1か月先へ" onClick={() => setStartYm(addMonths(startYm, 1))}>
              <ChevronRight size={15} />
            </Button>
          </div>
          <Button onClick={() => setStartYm(today.slice(0, 7))}>今月から</Button>
          <Button
            onClick={() => {
              setStartYm(DEFAULT_START);
              setMonths(DEFAULT_MONTHS);
            }}
          >
            2027年1月〜6月
          </Button>
          <Button onClick={() => openDrawer({ kind: "new_milestone", category_id: tab !== "all" ? tab : undefined })}>
            <Diamond size={13} />
            マイルストーン
          </Button>
          <Button variant="primary" onClick={() => openDrawer({ kind: "new_initiative", category_id: tab !== "all" ? tab : undefined })}>
            <Plus size={14} />
            プロジェクト
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-line bg-surface">
        <div ref={tableRef} className="relative" style={{ minWidth: MIN_TABLE_W }}>
          {/* 月の見出し */}
          <div className="sticky top-0 z-10 flex h-9 border-b border-line bg-surface-sub text-[12px] font-bold">
            <div className="shrink-0 border-r border-line px-3 py-2 text-ink-muted" style={{ width: LABEL_W }}>
              カテゴリー／レーン
            </div>
            <div className="relative flex-1">
              {monthCols.map((c) => (
                <div key={c.ym} className="absolute top-0 h-full border-l border-line px-2 py-2" style={{ left: `${c.left * 100}%`, width: `${c.width * 100}%` }}>
                  {c.m === 1 || c.ym === startYm ? `${c.y}年${c.m}月` : `${c.m}月`}
                </div>
              ))}
            </div>
          </div>

          {/* 月の区切り線と今日の線 */}
          <div className="pointer-events-none absolute inset-0 top-9" aria-hidden>
            {monthCols.map((c) => (
              <div key={c.ym} className="absolute top-0 h-full border-l border-line/70" style={{ left: at(c.left) }} />
            ))}
            {todayIn && (
              <div className="absolute top-0 z-[5] h-full border-l-2 border-accent" style={{ left: at(pos(today)) }}>
                <span className="absolute -top-0 left-1 rounded bg-accent px-1 text-[10px] font-bold text-white">今日 {fmtShort(today)}</span>
              </div>
            )}
          </div>

          {groups.length === 0 && <div className="p-8 text-center text-sm text-ink-muted">カテゴリーがありません。設定で追加してください。</div>}

          {groups.map((g) => (
            <section key={g.category.category_id} className="relative border-b border-line last:border-b-0" aria-label={g.category.name}>
              <div className="flex items-center gap-2 px-3 py-1.5" style={{ background: `${g.category.color}0d` }}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: g.category.color }} aria-hidden />
                <span className="text-[13px] font-bold" style={{ color: textColor(g.category.color) }}>
                  {g.category.name}
                </span>
                <span className="ml-auto flex gap-1">
                  <Button size="sm" variant="plain" onClick={() => openDrawer({ kind: "new_milestone", category_id: g.category.category_id })}>
                    ＋ マイルストーン
                  </Button>
                  <Button size="sm" variant="plain" onClick={() => openDrawer({ kind: "new_initiative", category_id: g.category.category_id })}>
                    ＋ プロジェクト
                  </Button>
                </span>
              </div>

              <div className="relative">
                {/* マイルストーンの行（◆と名前）。縦線はこのカテゴリーのレーン全体に引く */}
                <MilestoneRow milestones={g.milestones} pos={pos} at={at} rangeStart={rangeStart} rangeEnd={rangeEnd} color={g.category.color} onOpen={(id) => openDrawer({ kind: "milestone", id })} />

                {g.rows.map((row) => {
                  const bars = placeBars(row.initiatives, barSpan, (i) => barLabelWidth(i, data, stalls.get(i.initiative_id)!, row.borrowed), timelineW);
                  const trackCount = Math.max(1, ...bars.map((b) => b.track + 1));
                  return (
                    <div key={row.key} className="flex border-t border-line/60" style={{ minHeight: trackCount * TRACK_H + 10 }}>
                      <div className={cx("group shrink-0 border-r border-line px-3 py-2 text-[12px]", row.borrowed && "italic text-ink-muted")} style={{ width: LABEL_W }}>
                        <div className="flex items-start gap-1">
                          <span className="flex-1 leading-snug">{row.label}</span>
                          {!row.borrowed && (
                            <button
                              type="button"
                              title={`${row.label} にプロジェクトを追加`}
                              className="invisible rounded px-1 text-ink-muted hover:bg-surface-sub group-hover:visible"
                              onClick={() => openDrawer({ kind: "new_initiative", category_id: g.category.category_id, lane_id: row.key })}
                            >
                              ＋
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="relative flex-1 py-[5px]">
                        {bars.map(({ initiative: ini, track, spill }) => (
                          <Bar
                            key={ini.initiative_id}
                            ini={ini}
                            data={data}
                            stall={stalls.get(ini.initiative_id)!}
                            top={5 + track * TRACK_H}
                            spill={spill}
                            rangeStart={rangeStart}
                            rangeEnd={rangeEnd}
                            pos={pos}
                            borrowed={row.borrowed}
                            dayPx={timelineW / total}
                            onDates={(next) => changeDates(ini, next)}
                            onOpen={() => openDrawer({ kind: "initiative", id: ini.initiative_id })}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}

                {g.milestones
                  .filter((m) => m.date >= rangeStart && m.date <= rangeEnd)
                  .map((m) => (
                    <div
                      key={m.milestone_id}
                      aria-hidden
                      className="pointer-events-none absolute bottom-0 top-[4px] z-[1] border-l-2 border-dashed"
                      style={{ left: at(pos(m.date)), borderColor: `${g.category.color}99` }}
                    />
                  ))}
              </div>
            </section>
          ))}
        </div>
      </div>

      <Legend />
    </div>
  );
}

/** 名前が重ならないよう、近いマイルストーンは段を変える（ラベルの幅は文字数からの目安） */
function stackMilestones(items: Milestone[], pos: (d: string) => number): { m: Milestone; line: number }[] {
  const TIMELINE_PX = 1000;
  const ends: number[] = [];
  return items.map((m) => {
    const left = pos(m.date);
    const width = (m.title.length * 11 + 56) / TIMELINE_PX;
    let line = ends.findIndex((e) => e < left);
    if (line < 0) line = ends.length;
    ends[line] = left + width;
    return { m, line };
  });
}

const MS_LINE_H = 22;

function MilestoneRow({
  milestones,
  pos,
  at,
  rangeStart,
  rangeEnd,
  color,
  onOpen,
}: {
  milestones: Milestone[];
  pos: (d: string) => number;
  at: (p: number) => string;
  rangeStart: string;
  rangeEnd: string;
  color: string;
  onOpen: (id: string) => void;
}) {
  const visible = milestones.filter((m) => m.date >= rangeStart && m.date <= rangeEnd);
  const hidden = milestones.length - visible.length;
  const placed = stackMilestones(visible, pos);
  const lines = Math.max(1, ...placed.map((p) => p.line + 1));
  return (
    <div className="relative flex" style={{ height: lines * MS_LINE_H + 4 }}>
      <div className="shrink-0 border-r border-line px-3 pt-1 text-[11px] text-ink-muted" style={{ width: LABEL_W }}>
        ◆ マイルストーン{hidden > 0 && <span className="ml-1">（範囲外 {hidden}）</span>}
      </div>
      {placed.map(({ m, line }) => (
        <button
          key={m.milestone_id}
          type="button"
          onClick={() => onOpen(m.milestone_id)}
          className="absolute z-[6] flex -translate-x-[6px] items-center gap-1 whitespace-nowrap rounded bg-surface/90 px-0.5 text-[11px] font-bold hover:bg-surface-sub"
          style={{ left: at(pos(m.date)), top: 3 + line * MS_LINE_H, color: textColor(color) }}
          title={`${m.date.replaceAll("-", "/")} ${m.title}`}
        >
          <span className="inline-block h-[11px] w-[11px] rotate-45 border-2 border-white shadow" style={{ background: color }} aria-hidden />
          {fmtShort(m.date)} {m.title}
        </button>
      ))}
    </div>
  );
}

/** バーに出す連携の表記 */
function collabText(ini: Initiative, data: PgeData, borrowed: boolean): string {
  const names = ini.collaborator_category_ids.map((c) => categoryOf(data, c)?.short_name).filter(Boolean);
  if (names.length === 0) return "";
  return `⇄ ${borrowed ? categoryOf(data, ini.lead_category_id)?.short_name : names.join("・")}`;
}

function taskText(ini: Initiative, data: PgeData): string {
  const tasks = data.initiative_tasks.filter((t) => t.initiative_id === ini.initiative_id);
  return tasks.length > 0 ? `${tasks.filter((t) => t.status === "done").length}/${tasks.length}` : "";
}

/** バーの中身を全部出すのに要る幅の目安（px）。Bar の並びに合わせる */
function barLabelWidth(ini: Initiative, data: PgeData, stall: InitiativeStall, borrowed: boolean): number {
  const collab = collabText(ini, data, borrowed);
  const tasks = taskText(ini, data);
  return (
    22 +
    textWidth(ini.title, 12) +
    (collab ? textWidth(collab, 10) + 14 : 0) +
    (tasks ? textWidth(tasks, 10) + 4 : 0) +
    (stall.level !== "ok" ? 22 : 0) +
    (ini.status === "done" ? 16 : 0) +
    20 // 範囲の外に続く印（‹ ›）の分
  );
}

function Bar({
  ini: saved,
  data,
  stall,
  top,
  spill,
  rangeStart,
  rangeEnd,
  pos,
  borrowed,
  dayPx,
  onDates,
  onOpen,
}: {
  ini: Initiative;
  data: PgeData;
  stall: InitiativeStall;
  top: number;
  spill: "right" | "left";
  rangeStart: string;
  rangeEnd: string;
  pos: (d: string) => number;
  borrowed: boolean;
  /** 1日の幅（px） */
  dayPx: number;
  onDates: (next: { start_date: string; end_date: string }) => void;
  onOpen: () => void;
}) {
  const [drag, setDrag] = useState<{ x: number; mode: DragMode; days: number; moved: boolean } | null>(null);
  /** 動かした直後のクリックでドロワーを開かないための印 */
  const skipClick = useRef(false);
  const dragging = drag?.moved ?? false;

  // Esc で取りやめる
  useEffect(() => {
    if (!dragging) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrag(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dragging]);

  const daysAt = (e: PointerEvent) => (drag ? Math.round((e.clientX - drag.x) / dayPx) : 0);
  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    skipClick.current = false;
    // 指での操作は、画面の横スクロールを優先する
    if (e.button !== 0 || e.pointerType === "touch") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const mode = ((e.target as HTMLElement).dataset.edge as DragMode | undefined) ?? "move";
    setDrag({ x: e.clientX, mode, days: 0, moved: false });
  };
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (!drag || (!drag.moved && Math.abs(e.clientX - drag.x) < 4)) return;
    skipClick.current = true;
    setDrag({ ...drag, days: daysAt(e), moved: true });
  };
  const onPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    if (drag?.moved) {
      const next = dragDates(saved.start_date, saved.end_date, drag.mode, daysAt(e));
      if (next.start_date !== saved.start_date || next.end_date !== saved.end_date) onDates(next);
    }
    setDrag(null);
  };

  const ini = drag?.moved ? { ...saved, ...dragDates(saved.start_date, saved.end_date, drag.mode, drag.days) } : saved;
  const cat = categoryOf(data, ini.lead_category_id);
  const color = cat?.color ?? "#888";
  const left = pos(ini.start_date < rangeStart ? rangeStart : ini.start_date);
  const endPlus = diffDays(rangeStart, ini.end_date > rangeEnd ? rangeEnd : ini.end_date) + 1;
  const total = diffDays(rangeStart, rangeEnd) + 1;
  const right = endPlus / total;
  const s = STALL_STYLE[stall.level];
  const done = ini.status === "done";
  const tasks = taskText(ini, data);
  const collab = collabText(ini, data, borrowed);
  const label = [
    ini.title,
    `${ini.start_date.replaceAll("-", "/")}〜${ini.end_date.replaceAll("-", "/")}`,
    `ボール：${memberName(data, ini.ball_holder_id)}`,
    stall.level !== "ok" ? `${STALL_LABEL[stall.level]}（${stall.reason}）` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <button
      type="button"
      onClick={() => {
        if (skipClick.current) skipClick.current = false;
        else onOpen();
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setDrag(null)}
      title={dragging ? undefined : label}
      className={cx(
        "absolute flex h-[28px] select-none items-center gap-1 whitespace-nowrap rounded-md border px-2 text-left text-[12px] hover:z-[7]",
        dragging ? "z-[8] cursor-grabbing shadow-lg" : "z-[2] cursor-pointer shadow-sm hover:shadow-md",
        stall.level !== "ok" && cx("border-2", s.bar),
        borrowed && "border-dashed",
        done && "opacity-55",
        spill === "left" && "justify-end",
      )}
      style={{
        top,
        left: `${left * 100}%`,
        width: `max(${(right - left) * 100}%, ${MIN_BAR_W}px)`,
        ...(stall.level === "ok" ? { background: `color-mix(in srgb, ${color} 12%, white)`, borderColor: `${color}66` } : {}),
        borderLeft: `4px solid ${color}`,
      }}
    >
      {dragging && (
        <span role="status" className="absolute -top-6 left-0 rounded bg-ink px-1.5 py-0.5 text-[11px] font-bold text-white">
          {fmtShort(ini.start_date)}〜{fmtShort(ini.end_date)}（{diffDays(ini.start_date, ini.end_date) + 1}日間）
        </span>
      )}
      {/* つかめる端。表示範囲の外に続いている側は出さない */}
      {saved.start_date >= rangeStart && <span data-edge="start" aria-hidden className="absolute -left-1 top-0 h-full w-2.5 cursor-ew-resize rounded-l-md hover:bg-ink/15" />}
      {saved.end_date <= rangeEnd && <span data-edge="end" aria-hidden className="absolute -right-0.5 top-0 z-[1] h-full w-2 cursor-ew-resize rounded-r-md hover:bg-ink/15" />}
      {ini.start_date < rangeStart && <span aria-hidden>‹</span>}
      {stall.level !== "ok" && <span aria-hidden>{s.icon}</span>}
      {done && <span aria-hidden>✓</span>}
      <span className="shrink-0 font-bold">{ini.title}</span>
      {collab && (
        <span className="shrink-0 rounded bg-surface/80 px-1 text-[10px] font-bold text-ink-muted">
          {collab}
        </span>
      )}
      {tasks && <span className="shrink-0 text-[10px] text-ink-muted">{tasks}</span>}
      {stall.level !== "ok" && <span className="sr-only">{STALL_LABEL[stall.level]}</span>}
      {ini.end_date > rangeEnd && <span className="ml-auto" aria-hidden>›</span>}
    </button>
  );
}

function Legend() {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-ink-muted">
      <span>
        <span className="mr-1 inline-block h-2.5 w-2.5 rotate-45 bg-ink-muted align-middle" />
        マイルストーン（点線はカテゴリー全体にかかる）
      </span>
      <span>🟡 鈍化：最終更新から5営業日以上</span>
      <span>🔴 頓挫リスク：期限超過か7営業日以上（配下のタスクも含む）</span>
      <span>点線の枠：他カテゴリーが主幹で、連携として出ている案件</span>
      <span>‹ › 表示範囲の外に続く</span>
      <span>バーをつかむと期間を動かせます（端は開始日・終了日だけ）</span>
    </div>
  );
}
