"use client";

/**
 * タスク進捗・滞留管理（/pm-board）：親プロジェクト × WBS 子タスク。カンバン／リストを切り替える。
 * カンバンは状態（未着手・進行中・確認待ち・保留・完了）の列。カードをドラッグして状態を変えられる。
 */
import { Columns3, List, Plus } from "lucide-react";
import { useMemo, useState, type DragEvent } from "react";
import { useStore } from "@/components/store/DataStore";
import { useNav } from "@/components/store/useNav";
import { Button, CategoryTag, MemberSelect, NewBadge, StallBadge, StatusChip, StatusSelect, TaskDatesWarning, cx } from "@/components/ui";
import { businessDaysBetween, toDateOnly } from "@/lib/business-days";
import { fmtShort } from "@/lib/dates";
import { isNew } from "@/lib/new-mark";
import { addTask, ensureMember, tasksOf, toggleTaskDone, updateInitiative, updateTask } from "@/lib/ops";
import { taskStall, type InitiativeStall } from "@/lib/stagnation";
import { WORK_STATUSES, WORK_STATUS_LABEL, type Initiative, type WorkStatus } from "@/lib/types";
import { ALL_TAB_LABEL, categoryOf, collaborationLabel, countAlerts, initiativeInTab, laneLabel, laneOf, memberName, stallMap } from "@/lib/view";

type ViewMode = "kanban" | "list";
const RANK = { stalled: 0, slowing: 1, ok: 2 } as const;

export function PmBoardView() {
  const { data, today, update } = useStore();
  const { tab, openDrawer } = useNav();
  const [mode, setMode] = useState<ViewMode>("kanban");
  const [holder, setHolder] = useState<string>("");
  const [alertsOnly, setAlertsOnly] = useState(false);
  const [showDone, setShowDone] = useState(false);

  const stalls = useMemo(() => stallMap(data, today), [data, today]);
  const alerts = countAlerts(data, tab, today);
  const tabName = tab === "all" ? ALL_TAB_LABEL : (categoryOf(data, tab)?.name ?? "");

  const items = data.initiatives
    .filter((i) => initiativeInTab(i, tab))
    .filter((i) => {
      if (!holder) return true;
      // ボール保持者で絞る：プロジェクトか、配下の終わっていないタスクのボールを持っている
      return i.ball_holder_id === holder || data.initiative_tasks.some((t) => t.initiative_id === i.initiative_id && t.status !== "done" && t.ball_holder_id === holder);
    })
    .filter((i) => !alertsOnly || stalls.get(i.initiative_id)!.level !== "ok")
    .sort((a, b) => RANK[stalls.get(a.initiative_id)!.level] - RANK[stalls.get(b.initiative_id)!.level] || a.end_date.localeCompare(b.end_date));

  return (
    <div className="px-6 py-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-lg font-bold">タスク進捗・滞留管理</h1>
          <p className="text-[12px] text-ink-muted">{tabName}・親プロジェクト {items.length} 件</p>
        </div>
        <div className="flex gap-2">
          <span className={cx("rounded-md px-2 py-1 text-[12px] font-bold", alerts.stalled ? "bg-health-red-bg text-health-red" : "bg-surface-sub text-ink-muted")}>🔴 頓挫リスク {alerts.stalled}</span>
          <span className={cx("rounded-md px-2 py-1 text-[12px] font-bold", alerts.slowing ? "bg-health-yellow-bg text-health-yellow" : "bg-surface-sub text-ink-muted")}>🟡 鈍化 {alerts.slowing}</span>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-[12px]">
            ボール保持者
            <select className="input input-sm w-auto" value={holder} onChange={(e) => setHolder(e.target.value)}>
              <option value="">全員</option>
              {data.members.map((m) => (
                <option key={m.member_id} value={m.member_id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1 text-[12px]">
            <input type="checkbox" checked={alertsOnly} onChange={(e) => setAlertsOnly(e.target.checked)} />
            アラートだけ
          </label>
          <div className="flex rounded-md border border-line bg-surface p-0.5" role="group" aria-label="表示の切り替え">
            {(
              [
                ["kanban", "カンバン", Columns3],
                ["list", "リスト", List],
              ] as const
            ).map(([m, label, Icon]) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={cx("flex items-center gap-1 rounded px-2.5 py-1 text-[12px]", mode === m ? "bg-ink font-bold text-white" : "text-ink-muted hover:text-ink")}
              >
                <Icon size={13} />
                {label}
              </button>
            ))}
          </div>
          <Button variant="primary" onClick={() => openDrawer({ kind: "new_initiative", category_id: tab !== "all" ? tab : undefined })}>
            <Plus size={14} />
            プロジェクト
          </Button>
        </div>
      </div>

      {mode === "kanban" ? (
        <Kanban
          items={items}
          stalls={stalls}
          onOpen={(id) => openDrawer({ kind: "initiative", id })}
          onMove={(id, status) => update((d, now) => updateInitiative(d, id, { status }, now))}
        />
      ) : (
        <ListView items={items} stalls={stalls} showDone={showDone} setShowDone={setShowDone} />
      )}
      {items.length === 0 && <div className="mt-6 text-center text-sm text-ink-muted">該当する親プロジェクトはありません。</div>}
    </div>
  );
}

function Kanban({
  items,
  stalls,
  onOpen,
  onMove,
}: {
  items: Initiative[];
  stalls: Map<string, InitiativeStall>;
  onOpen: (id: string) => void;
  onMove: (id: string, status: WorkStatus) => void;
}) {
  const [over, setOver] = useState<WorkStatus | null>(null);
  const drop = (status: WorkStatus) => (e: DragEvent) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain");
    setOver(null);
    if (id) onMove(id, status);
  };
  return (
    <div className="grid grid-cols-5 gap-3">
      {WORK_STATUSES.map((status) => {
        const col = items.filter((i) => i.status === status);
        return (
          <section
            key={status}
            aria-label={WORK_STATUS_LABEL[status]}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(status);
            }}
            onDragLeave={() => setOver((o) => (o === status ? null : o))}
            onDrop={drop(status)}
            className={cx("min-h-40 rounded-lg border bg-surface-sub/70 p-2", over === status ? "border-accent bg-accent/5" : "border-line")}
          >
            <div className="mb-2 flex items-center justify-between px-1">
              <StatusChip status={status} />
              <span className="text-[11px] text-ink-muted">{col.length}</span>
            </div>
            <div className="space-y-2">
              {col.map((i) => (
                <Card key={i.initiative_id} ini={i} stall={stalls.get(i.initiative_id)!} onOpen={() => onOpen(i.initiative_id)} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Card({ ini, stall, onOpen }: { ini: Initiative; stall: InitiativeStall; onOpen: () => void }) {
  const { data, today } = useStore();
  const tasks = tasksOf(data, ini.initiative_id);
  const done = tasks.filter((t) => t.status === "done").length;
  const next = tasks.find((t) => t.status !== "done");
  const collab = collaborationLabel(ini, data);
  const idle = businessDaysBetween(toDateOnly(ini.updated_at), today);
  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => e.dataTransfer.setData("text/plain", ini.initiative_id)}
      onClick={onOpen}
      className={cx(
        "block w-full rounded-md border bg-surface p-2.5 text-left shadow-sm hover:shadow-md",
        stall.level === "stalled" && "border-2 border-health-red",
        stall.level === "slowing" && "border-2 border-health-yellow",
        stall.level === "ok" && "border-line",
      )}
    >
      <div className="mb-1 flex flex-wrap items-center gap-1">
        <CategoryTag small category={categoryOf(data, ini.lead_category_id)} />
        <span className="text-[10px] text-ink-muted">{laneLabel(laneOf(data, ini.lane_id))}</span>
      </div>
      <div className="wrap-title text-[13px] font-bold leading-snug">
        <NewBadge show={isNew(ini, today)} className="mr-1 align-[1px]" />
        {ini.title}
      </div>
      {collab && <div className="mt-0.5 text-[10px] font-bold text-ink-muted">{collab}</div>}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-ink-muted">
        <span className="whitespace-nowrap">開始 <b className="text-ink">{fmtShort(ini.start_date)}</b></span>
        <span aria-hidden>→</span>
        <span className="whitespace-nowrap">期限 <b className="text-ink">{fmtShort(ini.end_date)}</b></span>
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-muted">
        <span>ボール：<b className="text-ink">{memberName(data, ini.ball_holder_id)}</b></span>
        <span>更新 {idle}営業日前</span>
      </div>
      {tasks.length > 0 && (
        <div className="mt-1.5">
          <div className="h-1 overflow-hidden rounded bg-surface-sub">
            <div className="h-full bg-health-green" style={{ width: `${(done / tasks.length) * 100}%` }} />
          </div>
          <div className="mt-0.5 truncate text-[10px] text-ink-muted">
            WBS {done}/{tasks.length}
            {next && `・次：${next.title}`}
          </div>
        </div>
      )}
      {stall.level !== "ok" && (
        <div className="mt-1.5">
          <StallBadge stall={stall} />
        </div>
      )}
    </button>
  );
}

function ListView({
  items,
  stalls,
  showDone,
  setShowDone,
}: {
  items: Initiative[];
  stalls: Map<string, InitiativeStall>;
  showDone: boolean;
  setShowDone: (v: boolean) => void;
}) {
  const { data, today, update } = useStore();
  const { openDrawer } = useNav();
  const [newTask, setNewTask] = useState<Record<string, string>>({});
  const addMemberThen = (name: string, taskId: string) =>
    update((d, now) => {
      const r = ensureMember(d, name);
      return updateTask(r.data, taskId, { ball_holder_id: r.member_id }, now);
    });

  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="w-full min-w-[1000px] text-[12px]">
        <thead className="bg-surface-sub text-left text-[11px] text-ink-muted">
          <tr>
            <th className="px-3 py-2">親プロジェクト／WBS 子タスク</th>
            <th className="px-2 py-2">カテゴリー・レーン</th>
            <th className="px-2 py-2">状態</th>
            <th className="px-2 py-2">ボール保持者</th>
            <th className="px-2 py-2">開始</th>
            <th className="px-2 py-2">期限</th>
            <th className="px-2 py-2">最終更新</th>
            <th className="whitespace-nowrap px-2 py-2">アラート</th>
          </tr>
        </thead>
        <tbody>
          {items.map((ini) => {
            const stall = stalls.get(ini.initiative_id)!;
            const tasks = tasksOf(data, ini.initiative_id).filter((t) => showDone || t.status !== "done");
            const all = tasksOf(data, ini.initiative_id);
            const done = all.filter((t) => t.status === "done").length;
            return [
              <tr key={ini.initiative_id} className={cx("border-t border-line", stall.level === "stalled" && "bg-health-red-bg/60", stall.level === "slowing" && "bg-health-yellow-bg/60")}>
                <td className="px-3 py-2">
                  <button type="button" className="text-left text-[13px] font-bold hover:underline" onClick={() => openDrawer({ kind: "initiative", id: ini.initiative_id })}>
                    <NewBadge show={isNew(ini, today)} className="mr-1 align-[1px]" />
                    {ini.title}
                  </button>
                  <div className="text-[10px] text-ink-muted">
                    {collaborationLabel(ini, data) ?? ""} {all.length > 0 && `WBS ${done}/${all.length}`}
                  </div>
                </td>
                <td className="px-2 py-2">
                  <CategoryTag small category={categoryOf(data, ini.lead_category_id)} /> <span className="text-ink-muted">{laneLabel(laneOf(data, ini.lane_id))}</span>
                </td>
                <td className="px-2 py-2">
                  <StatusSelect small value={ini.status} onChange={(status) => update((d, now) => updateInitiative(d, ini.initiative_id, { status }, now))} />
                </td>
                <td className="px-2 py-2">{memberName(data, ini.ball_holder_id)}</td>
                <td className="px-2 py-2 whitespace-nowrap">{fmtShort(ini.start_date)}</td>
                <td className="px-2 py-2 whitespace-nowrap">{fmtShort(ini.end_date)}</td>
                <td className="px-2 py-2 whitespace-nowrap">{businessDaysBetween(toDateOnly(ini.updated_at), today)}営業日前</td>
                <td className="px-2 py-2">
                  <StallBadge stall={stall} />
                </td>
              </tr>,
              ...tasks.map((t) => {
                const s = taskStall(t, today, data.stall_rule);
                return (
                  <tr key={t.task_id} className="border-t border-line/50 text-ink">
                    <td className="py-1.5 pl-8 pr-2">
                      <label className="flex items-center gap-2">
                        <input type="checkbox" checked={t.status === "done"} onChange={() => update((d, now) => toggleTaskDone(d, t.task_id, now))} />
                        <span className={cx(t.status === "done" && "text-ink-muted line-through")}>
                          <NewBadge show={isNew(t, today)} className="mr-1 align-[1px]" />
                          {t.title}
                        </span>
                      </label>
                    </td>
                    <td />
                    <td className="px-2 py-1.5">
                      <StatusSelect small value={t.status} onChange={(status) => update((d, now) => updateTask(d, t.task_id, { status }, now))} />
                    </td>
                    <td className="px-2 py-1.5">
                      <MemberSelect
                        small
                        data={data}
                        value={t.ball_holder_id}
                        onChange={(id) => update((d, now) => updateTask(d, t.task_id, { ball_holder_id: id }, now))}
                        onAddMember={(name) => addMemberThen(name, t.task_id)}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="date"
                        aria-label="開始日"
                        className="input input-sm w-auto"
                        value={t.start_date ?? ""}
                        onChange={(e) => update((d, now) => updateTask(d, t.task_id, { start_date: e.target.value || null }, now))}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="date"
                        aria-label="期限"
                        min={t.start_date ?? undefined}
                        className="input input-sm w-auto"
                        value={t.due_date ?? ""}
                        onChange={(e) => update((d, now) => updateTask(d, t.task_id, { due_date: e.target.value || null }, now))}
                      />
                      <TaskDatesWarning task={t} />
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap text-ink-muted">{businessDaysBetween(toDateOnly(t.updated_at), today)}営業日前</td>
                    <td className="px-2 py-1.5">
                      <StallBadge stall={s} withReason={false} />
                    </td>
                  </tr>
                );
              }),
              <tr key={`${ini.initiative_id}_add`} className="border-t border-line/50">
                <td className="py-1.5 pl-8 pr-2" colSpan={8}>
                  <input
                    className="input input-sm max-w-md"
                    placeholder="＋ タスクを追加（Enter）"
                    value={newTask[ini.initiative_id] ?? ""}
                    onChange={(e) => setNewTask({ ...newTask, [ini.initiative_id]: e.target.value })}
                    onKeyDown={(e) => {
                      const v = (newTask[ini.initiative_id] ?? "").trim();
                      if (e.key === "Enter" && !e.nativeEvent.isComposing && v) {
                        update((d, now) => addTask(d, ini.initiative_id, v, now));
                        setNewTask({ ...newTask, [ini.initiative_id]: "" });
                      }
                    }}
                  />
                </td>
              </tr>,
            ];
          })}
        </tbody>
      </table>
      <div className="border-t border-line px-3 py-2 text-[11px]">
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
          完了したタスクも表示する
        </label>
      </div>
    </div>
  );
}
