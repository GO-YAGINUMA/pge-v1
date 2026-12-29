"use client";

/**
 * 今日（/today）：左に「今日やること」、右に「子タスクから選ぶ」。
 * 子タスクはカテゴリーの色とプロジェクト名つきの札、書き足した用事は1行の文字だけにして、見分けられるようにする。
 */
import { Plus, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useStore } from "@/components/store/DataStore";
import { useNav } from "@/components/store/useNav";
import { CategoryTag, CommitInput, NewBadge, StallBadge, cx } from "@/components/ui";
import { fmtShort } from "@/lib/dates";
import { isNew } from "@/lib/new-mark";
import { addTodo, removeTodo, renameTodo, toggleTodo } from "@/lib/ops";
import { taskStall } from "@/lib/stagnation";
import { CANDIDATE_LABEL, candidates, todayItems, withoutTasks, type Candidate, type CandidateGroup, type TodayItem } from "@/lib/today";
import { categoryOf, initiativeInTab, memberName } from "@/lib/view";

const WEEK = "日月火水木金土";

export function TodayView() {
  const { data, today } = useStore();
  const items = todayItems(data, today);
  const open = items.filter((i) => !i.done);
  const done = items.filter((i) => i.done);
  const [, m, d] = today.split("-").map(Number);

  return (
    <div className="px-6 py-5">
      <div className="mb-4">
        <h1 className="text-lg font-bold">
          今日　{m}月{d}日（{WEEK[new Date(`${today}T00:00:00Z`).getUTCDay()]}）
        </h1>
        <p className="text-[12px] text-ink-muted">
          {items.length === 0 ? "右の子タスクから今日やるものを選ぶか、用事を書き足してください" : `残り ${open.length} 件・終わったもの ${done.length} 件`}
        </p>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(340px,1fr)]">
        <TodayList open={open} done={done} />
        <Picker />
      </div>
    </div>
  );
}

function TodayList({ open, done }: { open: TodayItem[]; done: TodayItem[] }) {
  const { update } = useStore();
  const [title, setTitle] = useState("");
  const total = open.length + done.length;
  const tasks = open.filter((i) => i.task);
  const errands = open.filter((i) => !i.task);
  const add = () => {
    if (title.trim() && update((d, now) => addTodo(d, { title: title.trim() }, now))) setTitle("");
  };
  return (
    <section aria-label="今日やること" className="rounded-lg border border-line bg-surface p-4">
      <div className="mb-3 flex items-center gap-3">
        <h2 className="text-[14px] font-bold">今日やること</h2>
        <div className="h-1.5 flex-1 overflow-hidden rounded bg-surface-sub">
          <div className="h-full bg-health-green" style={{ width: total ? `${(done.length / total) * 100}%` : 0 }} />
        </div>
        <span className="text-[12px] text-ink-muted">
          {done.length} / {total}
        </span>
      </div>

      <Heading note="プロジェクトを進めるもの">子タスク</Heading>
      {tasks.length === 0 && <p className="mb-2 rounded-md border border-dashed border-line px-3 py-3 text-[12px] text-ink-muted">右の「子タスクから選ぶ」の ＋ を押すと、ここに入ります。</p>}
      <ul className="space-y-2">
        {tasks.map((i) => (
          <TaskCard key={i.todo.todo_id} item={i} />
        ))}
      </ul>

      <Heading className="mt-5" note="子タスクにするほどではない、細かいこと">
        用事
      </Heading>
      <ul>
        {errands.map((i) => (
          <Errand key={i.todo.todo_id} item={i} />
        ))}
      </ul>
      <div className="mt-1 flex items-center gap-2">
        <Plus size={16} className="shrink-0 text-accent-strong" aria-hidden />
        <input
          aria-label="用事を書き足す"
          className="input"
          placeholder="用事を書いて Enter（例：見積もりの返信をする）"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && add()}
        />
      </div>

      {done.length > 0 && (
        <>
          <Heading className="mt-5">終わったもの</Heading>
          <ul>
            {done.map((i) => (
              <li key={i.todo.todo_id} className="flex items-center gap-2.5 py-1 text-[13px] text-ink-muted">
                <Check item={i} />
                <span className="line-through">{i.title}</span>
                {i.initiative && <span className="truncate text-[11px]">{i.initiative.title}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Heading({ children, note, className }: { children: ReactNode; note?: string; className?: string }) {
  return (
    <h3 className={cx("mb-1.5 text-[12px] font-bold", className)}>
      {children}
      {note && <span className="ml-2 text-[11px] font-normal text-ink-muted">{note}</span>}
    </h3>
  );
}

function Check({ item }: { item: TodayItem }) {
  const { update } = useStore();
  return (
    <input
      type="checkbox"
      aria-label={`「${item.title}」を完了にする`}
      className="h-[18px] w-[18px] shrink-0 accent-[var(--health-green)]"
      checked={item.done}
      onChange={() => update((d, now) => toggleTodo(d, item.todo.todo_id, now))}
    />
  );
}

/** 持ち越しの日数。3日目からは色を付けて気づけるようにする */
function DayChip({ day }: { day: number }) {
  if (day < 2) return null;
  return <span className={cx("shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold", day >= 3 ? "bg-accent/15 text-[#8a5200]" : "bg-surface-sub text-ink-muted")}>{day}日目</span>;
}

function RemoveButton({ item }: { item: TodayItem }) {
  const { update } = useStore();
  const label = item.task ? "今日から外す（子タスクはプロジェクトに残ります）" : "この用事を消す";
  return (
    <button type="button" title={label} aria-label={label} className="shrink-0 rounded p-1 text-ink-muted hover:bg-surface-sub hover:text-ink" onClick={() => update((d) => removeTodo(d, item.todo.todo_id))}>
      <X size={15} />
    </button>
  );
}

function Due({ due, today }: { due: string | null; today: string }) {
  if (!due) return null;
  return <span className={cx("whitespace-nowrap", due <= today && "font-bold text-health-red")}>期限 {fmtShort(due)}{due === today ? "（今日）" : due < today ? "（過ぎています）" : ""}</span>;
}

function TaskCard({ item }: { item: TodayItem }) {
  const { data, today } = useStore();
  const { openDrawer } = useNav();
  const ini = item.initiative!;
  const cat = categoryOf(data, ini.lead_category_id);
  return (
    <li className="flex items-center gap-2.5 rounded-md border border-line py-2 pl-3 pr-2 shadow-sm" style={{ background: `${cat?.color ?? "#888888"}0d`, borderColor: `${cat?.color ?? "#888888"}55` }}>
      <Check item={item} />
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-bold leading-snug">{item.title}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-muted">
          <CategoryTag small category={cat} />
          <button type="button" className="text-left hover:underline" onClick={() => openDrawer({ kind: "initiative", id: ini.initiative_id })}>
            {ini.title}
          </button>
          <Due due={item.task!.due_date} today={today} />
        </div>
      </div>
      <DayChip day={item.day} />
      <RemoveButton item={item} />
    </li>
  );
}

function Errand({ item }: { item: TodayItem }) {
  const { update } = useStore();
  return (
    <li className="flex items-center gap-2.5 border-b border-line/60 py-1 pl-3 pr-2">
      <Check item={item} />
      <CommitInput
        ariaLabel="用事"
        className="input-sm flex-1 border-transparent bg-transparent text-[13px] hover:border-line"
        value={item.title}
        onCommit={(v) => v.trim() && update((d, now) => renameTodo(d, item.todo.todo_id, v.trim(), now))}
      />
      <DayChip day={item.day} />
      <RemoveButton item={item} />
    </li>
  );
}

function Picker() {
  const { data, today } = useStore();
  const { tab, openDrawer } = useNav();
  const [everyone, setEveryone] = useState(false);
  const [showLater, setShowLater] = useState(false);
  const groups = candidates(data, today, !everyone);
  const inTab = (g: CandidateGroup) => groups[g].filter((c) => initiativeInTab(c.initiative, tab));
  const later = inTab("later");
  const urgent = (["overdue", "soon", "active"] as const).map((g) => [g, inTab(g)] as const).filter(([, list]) => list.length > 0);
  const empty = withoutTasks(data, today).filter((i) => initiativeInTab(i, tab));

  return (
    <section aria-label="子タスクから選ぶ" className="rounded-lg border border-line bg-surface p-4">
      <div className="mb-1 flex items-center gap-2">
        <h2 className="text-[14px] font-bold">子タスクから選ぶ</h2>
        <label className="ml-auto flex items-center gap-1 text-[12px]">
          <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} />
          ほかの人の分も出す
        </label>
      </div>
      <p className="mb-3 text-[11px] text-ink-muted">＋ を押すと「今日やること」に入ります。上のタブでカテゴリーを絞れます。</p>

      {urgent.length === 0 && <p className="mb-3 text-[12px] text-ink-muted">急ぎの子タスクはありません。</p>}
      {urgent.map(([g, list]) => (
        <div key={g} className="mb-4">
          <Heading className={g === "overdue" ? "text-health-red" : undefined}>
            {CANDIDATE_LABEL[g]}（{list.length}）
          </Heading>
          <CandidateList list={list} />
        </div>
      ))}
      {later.length > 0 && (
        <div className="mb-4">
          <button type="button" aria-expanded={showLater} className="mb-1.5 text-[12px] font-bold hover:underline" onClick={() => setShowLater(!showLater)}>
            {showLater ? "▼" : "▶"} {CANDIDATE_LABEL.later}（{later.length}）
          </button>
          {showLater && <CandidateList list={later} />}
        </div>
      )}
      {empty.length > 0 && (
        <div className="rounded-md bg-surface-sub px-3 py-2 text-[12px]">
          <p className="mb-1 text-ink-muted">始まっているのに、子タスクがまだないプロジェクト</p>
          <ul className="space-y-0.5">
            {empty.map((i) => (
              <li key={i.initiative_id}>
                <button type="button" className="text-left font-bold underline underline-offset-2" onClick={() => openDrawer({ kind: "initiative", id: i.initiative_id })}>
                  {i.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function CandidateList({ list }: { list: Candidate[] }) {
  const { data, today, update } = useStore();
  return (
    <ul className="divide-y divide-line rounded-md border border-line">
      {list.map(({ task, initiative }) => (
        <li key={task.task_id} className="flex items-center gap-2 px-2 py-1.5">
          <button
            type="button"
            aria-label={`「${task.title}」を今日に入れる`}
            title="今日に入れる"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-accent text-accent-strong hover:bg-accent hover:text-white"
            onClick={() => update((d, now) => addTodo(d, { task_id: task.task_id }, now))}
          >
            <Plus size={15} />
          </button>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] leading-snug">
              <NewBadge show={isNew(task, today)} className="mr-1 align-[1px]" />
              {task.title}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-ink-muted">
              <CategoryTag small category={categoryOf(data, initiative.lead_category_id)} />
              <span>{initiative.title}</span>
              <Due due={task.due_date} today={today} />
              {task.ball_holder_id !== data.me_member_id && <span>担当：{memberName(data, task.ball_holder_id)}</span>}
            </div>
          </div>
          <StallBadge stall={taskStall(task, today, data.stall_rule)} withReason={false} />
        </li>
      ))}
    </ul>
  );
}
