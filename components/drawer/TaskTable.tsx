"use client";

/**
 * 子タスクの表（1件1行）。詳細と、プロジェクトの追加画面で同じものを使う。
 * いちばん下の行に書いて Enter で続けて追加できる。複数行を貼り付けると、1行が1件になる。
 */
import { ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { CommitInput, DateInput, MemberSelect, NewBadge, SectionTitle, StallBadge, StatusSelect, TaskDatesWarning, cx } from "@/components/ui";
import { MAX_DATE, isPlanDate } from "@/lib/dates";
import { buildMemoContext, parseTaskLines } from "@/lib/memo";
import type { Stall } from "@/lib/stagnation";
import type { InitiativeTask, PgeData } from "@/lib/types";

export type TaskFields = Pick<InitiativeTask, "title" | "status" | "ball_holder_id" | "start_date" | "due_date">;
export type NewTask = Omit<TaskFields, "status">;
export interface TaskRow extends TaskFields {
  key: string;
  fresh?: boolean;
  stall?: Stall;
}

const COLS = "grid grid-cols-[18px_minmax(180px,1fr)_88px_136px_124px_124px_66px] items-center gap-x-1.5";
/** 年を打っている途中の値は入れない */
const planDate = (s: string) => (isPlanDate(s) ? s : null);
const EMPTY = { title: "", start_date: "", due_date: "" };

export function TaskTable({
  data,
  today,
  rows,
  defaultHolder,
  onPatch,
  onAdd,
  onDelete,
  onMove,
  onAddMember,
  onPending,
}: {
  data: PgeData;
  today: string;
  rows: TaskRow[];
  /** 新しい行の担当（ふつうは親プロジェクトのボール保持者） */
  defaultHolder: string | null;
  onPatch: (key: string, patch: Partial<TaskFields>) => void;
  /** notes は、貼り付けたときに読めなかったところの知らせ。追加できなければ false を返す */
  onAdd: (tasks: NewTask[], notes: string[]) => boolean;
  onDelete: (key: string, title: string) => void;
  onMove: (key: string, dir: -1 | 1) => void;
  /** メンバーを足して、その ID を返す */
  onAddMember: (name: string) => string | null;
  /** まだ追加していない書きかけの行（追加画面では一緒に入れ、詳細では閉じるときに入れる） */
  onPending?: (task: NewTask | null) => void;
}) {
  const [draft, setDraft] = useState(EMPTY);
  /** 担当は、選び直したときだけ持つ */
  const [holder, setHolder] = useState<string | null | undefined>(undefined);
  const titleRef = useRef<HTMLInputElement>(null);
  const done = rows.filter((r) => r.status === "done").length;
  const holderNow = holder === undefined ? defaultHolder : holder;

  const toTask = (d: typeof EMPTY, h: string | null): NewTask | null =>
    d.title.trim() ? { title: d.title.trim(), ball_holder_id: h, start_date: planDate(d.start_date), due_date: planDate(d.due_date) } : null;
  const change = (patch: Partial<typeof EMPTY>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    onPending?.(toTask(next, holderNow));
  };
  const changeHolder = (h: string | null) => {
    setHolder(h);
    onPending?.(toTask(draft, h));
  };
  const submit = () => {
    const task = toTask(draft, holderNow);
    if (task && onAdd([task], [])) change(EMPTY);
    titleRef.current?.focus();
  };
  const onEnter = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    submit();
  };
  const onPaste = (e: ClipboardEvent) => {
    const text = e.clipboardData.getData("text");
    if (text.split(/\r?\n/).filter((l) => l.trim()).length < 2) return;
    e.preventDefault();
    const { tasks, notes } = parseTaskLines(text, buildMemoContext(data, today), holderNow);
    if (tasks.length) onAdd(tasks, notes);
  };

  return (
    <section>
      <SectionTitle right={rows.length > 0 && <span className="text-[11px] text-ink-muted">完了 {done} / {rows.length}</span>}>子タスク</SectionTitle>
      {rows.length > 0 && (
        <div className="mb-2 h-1.5 overflow-hidden rounded bg-surface-sub">
          <div className="h-full bg-health-green" style={{ width: `${(done / rows.length) * 100}%` }} />
        </div>
      )}
      <div className="overflow-x-auto rounded-md border border-line">
        <div className="min-w-[780px]">
          <div className={cx(COLS, "bg-surface-sub px-2 py-1.5 text-[11px] font-bold text-ink-muted")}>
            <span />
            <span className="px-1.5">名前</span>
            <span>状態</span>
            <span>担当</span>
            <span>開始日</span>
            <span>期限</span>
            <span />
          </div>
          <ul aria-label="子タスク">
            {rows.map((r, idx) => (
              <li key={r.key} className={cx("border-t border-line px-2 py-1", r.stall?.level === "stalled" && "bg-health-red-bg/50", r.stall?.level === "slowing" && "bg-health-yellow-bg/50")}>
                <div className={COLS}>
                  <input
                    type="checkbox"
                    aria-label={`「${r.title}」を完了にする`}
                    className="h-4 w-4 accent-[var(--health-green)]"
                    checked={r.status === "done"}
                    onChange={() => onPatch(r.key, { status: r.status === "done" ? "in_progress" : "done" })}
                  />
                  <div className="flex min-w-0 items-center gap-1">
                    <NewBadge show={!!r.fresh} />
                    <CommitInput
                      ariaLabel="子タスクの名前"
                      className={cx("input-sm min-w-0 flex-1 border-transparent bg-transparent hover:border-line focus:bg-surface", r.status === "done" && "text-ink-muted line-through")}
                      value={r.title}
                      onCommit={(v) => v.trim() && onPatch(r.key, { title: v.trim() })}
                    />
                  </div>
                  <StatusSelect small value={r.status} onChange={(status) => onPatch(r.key, { status })} />
                  <MemberSelect
                    small
                    data={data}
                    value={r.ball_holder_id}
                    onChange={(id) => onPatch(r.key, { ball_holder_id: id })}
                    onAddMember={(name) => {
                      const id = onAddMember(name);
                      if (id) onPatch(r.key, { ball_holder_id: id });
                    }}
                  />
                  <DateInput ariaLabel="開始日" className={cx("input-sm", !r.start_date && "text-ink-muted")} value={r.start_date} onCommit={(start_date) => onPatch(r.key, { start_date })} />
                  <DateInput ariaLabel="期限" className={cx("input-sm", !r.due_date && "text-ink-muted")} min={r.start_date ?? undefined} value={r.due_date} onCommit={(due_date) => onPatch(r.key, { due_date })} />
                  <div className="flex justify-end text-ink-muted">
                    <IconButton label="上へ" disabled={idx === 0} onClick={() => onMove(r.key, -1)}>
                      <ChevronUp size={14} />
                    </IconButton>
                    <IconButton label="下へ" disabled={idx === rows.length - 1} onClick={() => onMove(r.key, 1)}>
                      <ChevronDown size={14} />
                    </IconButton>
                    <IconButton label="削除" onClick={() => onDelete(r.key, r.title)}>
                      <Trash2 size={13} />
                    </IconButton>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pl-8 empty:hidden">
                  {r.stall && r.stall.level !== "ok" && <StallBadge stall={r.stall} />}
                  <TaskDatesWarning task={r} />
                </div>
              </li>
            ))}
          </ul>
          <div className={cx(COLS, "border-t border-line bg-accent/5 px-2 py-1.5")}>
            <span aria-hidden className="text-center font-bold text-accent-strong">
              ＋
            </span>
            <input
              ref={titleRef}
              aria-label="追加する子タスクの名前"
              className="input input-sm"
              placeholder="子タスクの名前を書いて Enter"
              value={draft.title}
              onChange={(e) => change({ title: e.target.value })}
              onKeyDown={onEnter}
              onPaste={onPaste}
            />
            <span className="text-[11px] text-ink-muted">未着手</span>
            <MemberSelect
              small
              data={data}
              value={holderNow}
              onChange={changeHolder}
              onAddMember={(name) => {
                const id = onAddMember(name);
                if (id) changeHolder(id);
              }}
            />
            <input type="date" max={MAX_DATE} aria-label="追加する子タスクの開始日" className={cx("input input-sm", !draft.start_date && "text-ink-muted")} value={draft.start_date} onChange={(e) => change({ start_date: e.target.value })} onKeyDown={onEnter} />
            <input type="date" max={MAX_DATE} aria-label="追加する子タスクの期限" className={cx("input input-sm", !draft.due_date && "text-ink-muted")} min={draft.start_date || undefined} value={draft.due_date} onChange={(e) => change({ due_date: e.target.value })} onKeyDown={onEnter} />
            <button type="button" disabled={!draft.title.trim()} onClick={submit} className="rounded-md bg-accent px-2 py-1 text-[12px] font-bold text-white hover:bg-accent-strong disabled:opacity-40">
              追加
            </button>
          </div>
        </div>
      </div>
      <p className="mt-1.5 text-[11px] text-ink-muted">Enter で続けて追加できます。複数行を貼り付けると、1行が1件になります（例：ブースの設計　1/15〜1/31　担当者）。</p>
    </section>
  );
}

function IconButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} disabled={disabled} onClick={onClick} className="rounded p-1 hover:bg-surface-sub hover:text-ink disabled:opacity-30">
      {children}
    </button>
  );
}
