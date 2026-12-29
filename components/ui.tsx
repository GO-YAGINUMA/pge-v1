"use client";

/** 画面で使い回す小さな部品 */
import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { textColor } from "@/lib/color";
import { MAX_DATE, isPlanDate } from "@/lib/dates";
import { STALL_LABEL, type Stall, type StallLevel } from "@/lib/stagnation";
import type { Category, PgeData, WorkStatus } from "@/lib/types";
import { WORK_STATUSES, WORK_STATUS_LABEL } from "@/lib/types";

export function cx(...xs: (string | false | null | undefined)[]): string {
  return xs.filter(Boolean).join(" ");
}

/** つながらないなどで「見るだけ」のときは false（components/store/DataStore.tsx が入れる） */
export const EditableContext = createContext(true);

export function Button({
  children,
  onClick,
  variant = "ghost",
  size = "md",
  type = "button",
  disabled,
  title,
  className,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "ghost" | "danger" | "plain";
  size?: "sm" | "md";
  type?: "button" | "submit";
  disabled?: boolean;
  title?: string;
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cx(
        "inline-flex items-center justify-center gap-1 rounded-md font-bold transition disabled:cursor-not-allowed disabled:opacity-40",
        size === "sm" ? "px-2 py-0.5 text-xs" : "px-3 py-1.5 text-[13px]",
        variant === "primary" && "bg-accent text-white hover:bg-accent-strong",
        variant === "ghost" && "border border-line bg-surface text-ink hover:bg-surface-sub",
        variant === "danger" && "border border-health-red/40 bg-surface text-health-red hover:bg-health-red-bg",
        variant === "plain" && "text-ink-muted hover:bg-surface-sub hover:text-ink",
        className,
      )}
    >
      {children}
    </button>
  );
}

export const STALL_STYLE: Record<StallLevel, { bar: string; chip: string; icon: string }> = {
  ok: { bar: "", chip: "bg-health-green-bg text-health-green", icon: "" },
  slowing: { bar: "border-health-yellow bg-health-yellow-bg", chip: "bg-health-yellow-bg text-health-yellow", icon: "🟡" },
  stalled: { bar: "border-health-red bg-health-red-bg", chip: "bg-health-red-bg text-health-red", icon: "🔴" },
};

/** 滞留アラートのバッジ（色だけでなく文字でも示す） */
export function StallBadge({ stall, withReason = true }: { stall: Stall; withReason?: boolean }) {
  if (stall.level === "ok") return null;
  const s = STALL_STYLE[stall.level];
  return (
    <span className={cx("inline-flex flex-wrap items-center gap-x-1 rounded px-1.5 py-0.5 text-[11px] font-bold", s.chip)} title={stall.reason}>
      <span className="whitespace-nowrap">
        <span aria-hidden>{s.icon}</span> {STALL_LABEL[stall.level]}
      </span>
      {withReason && stall.reason && <span className="font-normal">・{stall.reason}</span>}
    </span>
  );
}

/** 追加したばかりの目印。出すかどうかは lib/new-mark.ts で決める */
export function NewBadge({ show, className }: { show: boolean; className?: string }) {
  if (!show) return null;
  return (
    <span className={cx("new-badge", className)} title="追加したばかり（3営業日で消えます）">
      NEW
    </span>
  );
}

export function CategoryTag({ category, small }: { category: Category | undefined; small?: boolean }) {
  if (!category) return null;
  return (
    <span
      className={cx("inline-flex items-center rounded font-bold", small ? "px-1 py-0 text-[10px]" : "px-1.5 py-0.5 text-[11px]")}
      style={{ color: textColor(category.color), background: `${category.color}18`, border: `1px solid ${category.color}40` }}
    >
      {category.short_name}
    </span>
  );
}

export const STATUS_STYLE: Record<WorkStatus, string> = {
  not_started: "bg-surface-sub text-ink-muted",
  in_progress: "bg-[#e8f0fb] text-[#2c5ea8]",
  waiting: "bg-[#f3ecfb] text-[#7140b0]",
  on_hold: "bg-[#efefef] text-[#777]",
  done: "bg-health-green-bg text-health-green",
};

export function StatusChip({ status }: { status: WorkStatus }) {
  return <span className={cx("rounded px-1.5 py-0.5 text-[11px] font-bold", STATUS_STYLE[status])}>{WORK_STATUS_LABEL[status]}</span>;
}

export function StatusSelect({ value, onChange, small }: { value: WorkStatus; onChange: (s: WorkStatus) => void; small?: boolean }) {
  return (
    <select className={cx("input", small && "input-sm", "w-auto")} value={value} onChange={(e) => onChange(e.target.value as WorkStatus)}>
      {WORK_STATUSES.map((s) => (
        <option key={s} value={s}>
          {WORK_STATUS_LABEL[s]}
        </option>
      ))}
    </select>
  );
}

const NEW_MEMBER = "__new__";

/** ボール保持者のプルダウン（メンバーのマスターから選ぶ。その場で新しい人も足せる） */
export function MemberSelect({
  data,
  value,
  onChange,
  onAddMember,
  small,
  allowEmpty = true,
}: {
  data: PgeData;
  value: string | null;
  onChange: (id: string | null) => void;
  onAddMember: (name: string) => void;
  small?: boolean;
  allowEmpty?: boolean;
}) {
  const members = [...data.members].sort((a, b) => a.sort_order - b.sort_order);
  return (
    <select
      className={cx("input", small && "input-sm", "w-auto max-w-full")}
      value={value ?? ""}
      onChange={(e) => {
        const v = e.target.value;
        if (v === NEW_MEMBER) {
          const name = window.prompt("新しいメンバーの名前")?.trim();
          if (name) onAddMember(name);
          return;
        }
        onChange(v || null);
      }}
    >
      {allowEmpty && <option value="">未設定</option>}
      {members.map((m) => (
        <option key={m.member_id} value={m.member_id}>
          {m.name}
          {m.affiliation ? `（${m.affiliation}）` : ""}
        </option>
      ))}
      <option value={NEW_MEMBER}>＋ 新しいメンバーを追加…</option>
    </select>
  );
}

/** 入力中は手元で持ち、確定（フォーカスが外れる・Enter）したときだけ保存する文字入力 */
export function CommitInput({
  value,
  onCommit,
  className,
  placeholder,
  multiline,
  ariaLabel,
}: {
  value: string;
  onCommit: (v: string) => void;
  className?: string;
  placeholder?: string;
  multiline?: boolean;
  ariaLabel?: string;
}) {
  const [draft, setDraft] = useState(value);
  // 外から値が変わったら（別の画面・別のタブでの変更）手元の下書きもそろえる
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  const editable = useContext(EditableContext);
  const [focused, setFocused] = useState(false);
  const commit = () => {
    setFocused(false);
    if (draft !== value) onCommit(draft);
  };
  // 打っている途中でつながらなくなったとき。打った文字は消さずに、保存していないことを示す
  const unsaved = !editable && !focused && draft !== value;
  const shared = {
    "aria-label": ariaLabel,
    value: draft,
    placeholder,
    readOnly: !editable,
    title: unsaved ? "まだ保存していません" : undefined,
    onFocus: () => setFocused(true),
    onBlur: commit,
  };
  if (multiline) {
    return (
      <textarea
        {...shared}
        className={cx("input min-h-16", className, unsaved && "outline-2 outline-health-yellow")}
        onChange={(e) => setDraft(e.target.value)}
      />
    );
  }
  return (
    <input
      {...shared}
      className={cx("input", className, unsaved && "outline-2 outline-health-yellow")}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") setDraft(value);
      }}
    />
  );
}

/**
 * 保存につながる日付の欄。手で打っている間は手元で持ち、欄を離れる・Enter・Esc で確定する（途中の年や月を保存しないため）。
 * カレンダーから選んだときは、すぐ確定する。日付として読めないもの・あり得ない年は、元の日付に戻す。
 */
export function DateInput({
  value,
  onCommit,
  required,
  className,
  min,
  ariaLabel,
}: {
  value: string | null;
  onCommit: (v: string | null) => void;
  /** 空にできない（空にしたら元の日付に戻す） */
  required?: boolean;
  className?: string;
  min?: string;
  ariaLabel?: string;
}) {
  const saved = value ?? "";
  const [draft, setDraft] = useState(saved);
  const [seen, setSeen] = useState(saved);
  if (seen !== saved) {
    setSeen(saved);
    setDraft(saved);
  }
  const typing = useRef(false);
  const commit = (el: HTMLInputElement) => {
    typing.current = false;
    const v = el.value;
    if (v === saved && !el.validity.badInput) return;
    if (el.validity.badInput || (v ? !isPlanDate(v) : required)) {
      // 一部だけ消した欄は value が空のままなので、直接入れ直す
      el.value = saved;
      setDraft(saved);
      return;
    }
    onCommit(v || null);
  };
  return (
    <input
      type="date"
      aria-label={ariaLabel}
      className={cx("input", className)}
      min={min}
      max={MAX_DATE}
      value={draft}
      onPointerDown={() => {
        typing.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === "Escape") commit(e.currentTarget);
        else if (e.key !== "Tab") typing.current = true;
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        if (!typing.current) commit(e.target);
      }}
      onBlur={(e) => commit(e.target)}
    />
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-bold text-ink-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-ink-muted">{hint}</span>}
    </label>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h3 className="text-[13px] font-bold">{children}</h3>
      {right}
    </div>
  );
}

/** 期限が開始日より前のとき。日付は勝手に直さず、文字で知らせる */
export function TaskDatesWarning({ task }: { task: { start_date: string | null; due_date: string | null } }) {
  if (!task.start_date || !task.due_date || task.due_date >= task.start_date) return null;
  return <span className="block text-[11px] font-bold text-health-red">期限が開始日より前です</span>;
}
