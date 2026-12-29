"use client";

/**
 * 親プロジェクトの詳細ドロワー：基本情報・連携タグ・配下の WBS 子タスクをその場で編集する。
 * 既存のものは変えた端から保存する。新規は「追加する」で作る。
 */
import { ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { useState } from "react";
import { InitiativeHistory } from "@/components/changes/InitiativeHistory";
import { DrawerFrame } from "@/components/drawer/DrawerFrame";
import { revealOnRoadmap } from "@/components/roadmap/reveal";
import { useStore } from "@/components/store/DataStore";
import { useNav, type DrawerTarget } from "@/components/store/useNav";
import {
  Button,
  CategoryTag,
  CommitInput,
  Field,
  MemberSelect,
  NewBadge,
  SectionTitle,
  StallBadge,
  StatusChip,
  StatusSelect,
  TaskDatesWarning,
  cx,
} from "@/components/ui";
import { textColor } from "@/lib/color";
import { addDays, fmtDate } from "@/lib/dates";
import { isNew } from "@/lib/new-mark";
import {
  addTask,
  createInitiative,
  deleteInitiative,
  deleteTask,
  ensureMember,
  moveTask,
  newId,
  tasksOf,
  toggleTaskDone,
  updateInitiative,
  updateTask,
  type InitiativeDraft,
} from "@/lib/ops";
import { initiativeStall, ruleText, taskStall } from "@/lib/stagnation";
import type { PgeData } from "@/lib/types";
import { categoryOf, collaborationLabel, lanesOf, sortedCategories } from "@/lib/view";
import { businessDaysBetween, toDateOnly } from "@/lib/business-days";

type Target = Extract<DrawerTarget, { kind: "initiative" } | { kind: "new_initiative" }>;

export function InitiativeDrawer({ target }: { target: Target }) {
  const { data, today, update } = useStore();
  const { openDrawer, tab } = useNav();
  const close = () => openDrawer(null);

  if (target.kind === "new_initiative") {
    return <NewInitiative data={data} today={today} target={target} tab={tab} onClose={close} />;
  }
  const ini = data.initiatives.find((i) => i.initiative_id === target.id);
  if (!ini) return null;
  const stall = initiativeStall(ini, data.initiative_tasks, today, data.stall_rule);
  const rule = ruleText(data.stall_rule);
  const tasks = tasksOf(data, ini.initiative_id);
  const done = tasks.filter((t) => t.status === "done").length;
  const patch = (p: Partial<InitiativeDraft>) => update((d, now) => updateInitiative(d, ini.initiative_id, p, now));
  const addMemberThen = (name: string, apply: (d: PgeData, id: string, now: string) => PgeData) =>
    update((d, now) => {
      const r = ensureMember(d, name);
      return apply(r.data, r.member_id, now);
    });
  const idle = businessDaysBetween(toDateOnly(ini.updated_at), today);

  return (
    <DrawerFrame
      onClose={close}
      title={<CommitInput ariaLabel="プロジェクト名" className="text-[15px] font-bold" value={ini.title} onCommit={(v) => v.trim() && patch({ title: v.trim() })} />}
      badge={
        <>
          <NewBadge show={isNew(ini, today)} />
          <CategoryTag category={categoryOf(data, ini.lead_category_id)} />
          <StatusChip status={ini.status} />
          <StallBadge stall={stall} />
          {collaborationLabel(ini, data) && <span className="text-[11px] font-bold text-ink-muted">{collaborationLabel(ini, data)}</span>}
        </>
      }
      footer={
        <>
          <Button
            variant="danger"
            onClick={() => {
              if (window.confirm(`「${ini.title}」と配下のタスク ${tasks.length} 件を削除します。よろしいですか？`)) {
                update((d) => deleteInitiative(d, ini.initiative_id));
                close();
              }
            }}
          >
            <Trash2 size={14} />
            削除
          </Button>
          <span className="flex-1 text-right text-[11px] text-ink-muted">
            最終更新 {fmtDate(ini.updated_at)} {ini.updated_at.slice(11, 16)}（{idle}営業日前）・変更は自動で保存されます
          </span>
          <Button variant="primary" onClick={close}>
            閉じる
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <section>
          <SectionTitle>基本情報</SectionTitle>
          <div className="grid grid-cols-2 gap-3">
            <Field label="状態">
              <StatusSelect value={ini.status} onChange={(status) => patch({ status })} />
            </Field>
            <Field label="ボール保持者（1名）">
              <MemberSelect
                data={data}
                value={ini.ball_holder_id}
                onChange={(id) => patch({ ball_holder_id: id })}
                onAddMember={(name) => addMemberThen(name, (d, id, now) => updateInitiative(d, ini.initiative_id, { ball_holder_id: id }, now))}
              />
            </Field>
            <Field label="開始日">
              <input type="date" className="input" value={ini.start_date} onChange={(e) => e.target.value && patch({ start_date: e.target.value })} />
            </Field>
            <Field label="終了日（期限）">
              <input type="date" className="input" value={ini.end_date} min={ini.start_date} onChange={(e) => e.target.value && patch({ end_date: e.target.value })} />
            </Field>
            <CategoryLaneFields
              data={data}
              categoryId={ini.lead_category_id}
              laneId={ini.lane_id}
              onChange={(lead_category_id, lane_id) => patch({ lead_category_id, lane_id })}
            />
          </div>
          <div className="mt-3">
            <CollaboratorPicker data={data} lead={ini.lead_category_id} value={ini.collaborator_category_ids} onChange={(v) => patch({ collaborator_category_ids: v })} />
          </div>
          <div className="mt-3">
            <Field label="メモ">
              <CommitInput multiline value={ini.description} onCommit={(description) => patch({ description })} placeholder="背景・決まったことなど（顧客の個人情報は書かない）" />
            </Field>
          </div>
        </section>

        <section>
          <SectionTitle right={<span className="text-[11px] text-ink-muted">完了 {done} / {tasks.length}</span>}>WBS 子タスク</SectionTitle>
          {tasks.length > 0 && (
            <div className="mb-2 h-1.5 overflow-hidden rounded bg-surface-sub">
              <div className="h-full bg-health-green" style={{ width: `${(done / tasks.length) * 100}%` }} />
            </div>
          )}
          <ul className="divide-y divide-line rounded-md border border-line">
            {tasks.map((t, idx) => {
              const s = taskStall(t, today, data.stall_rule);
              return (
                <li key={t.task_id} className={cx("px-2 py-2", s.level === "stalled" && "bg-health-red-bg/50", s.level === "slowing" && "bg-health-yellow-bg/50")}>
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      aria-label={`「${t.title}」を完了にする`}
                      className="h-4 w-4 accent-[var(--health-green)]"
                      checked={t.status === "done"}
                      onChange={() => update((d, now) => toggleTaskDone(d, t.task_id, now))}
                    />
                    <CommitInput
                      ariaLabel="タスク名"
                      className={cx("input-sm flex-1 border-transparent", t.status === "done" && "text-ink-muted line-through")}
                      value={t.title}
                      onCommit={(v) => v.trim() && update((d, now) => updateTask(d, t.task_id, { title: v.trim() }, now))}
                    />
                    <NewBadge show={isNew(t, today)} />
                    <div className="flex">
                      <Button size="sm" variant="plain" disabled={idx === 0} title="上へ" onClick={() => update((d, now) => moveTask(d, t.task_id, -1, now))}>
                        <ChevronUp size={14} />
                      </Button>
                      <Button size="sm" variant="plain" disabled={idx === tasks.length - 1} title="下へ" onClick={() => update((d, now) => moveTask(d, t.task_id, 1, now))}>
                        <ChevronDown size={14} />
                      </Button>
                      <Button
                        size="sm"
                        variant="plain"
                        title="削除"
                        onClick={() => window.confirm(`タスク「${t.title}」を削除しますか？`) && update((d, now) => deleteTask(d, t.task_id, now))}
                      >
                        <Trash2 size={13} />
                      </Button>
                    </div>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-6">
                    <StatusSelect small value={t.status} onChange={(status) => update((d, now) => updateTask(d, t.task_id, { status }, now))} />
                    <MemberSelect
                      small
                      data={data}
                      value={t.ball_holder_id}
                      onChange={(id) => update((d, now) => updateTask(d, t.task_id, { ball_holder_id: id }, now))}
                      onAddMember={(name) => addMemberThen(name, (d, id, now) => updateTask(d, t.task_id, { ball_holder_id: id }, now))}
                    />
                    <StallBadge stall={s} />
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 pl-6">
                    <label className="flex items-center gap-1 text-[11px] text-ink-muted">
                      開始日
                      <input
                        type="date"
                        className="input input-sm w-auto"
                        value={t.start_date ?? ""}
                        onChange={(e) => update((d, now) => updateTask(d, t.task_id, { start_date: e.target.value || null }, now))}
                      />
                    </label>
                    <label className="flex items-center gap-1 text-[11px] text-ink-muted">
                      期限
                      <input
                        type="date"
                        className="input input-sm w-auto"
                        value={t.due_date ?? ""}
                        min={t.start_date ?? undefined}
                        onChange={(e) => update((d, now) => updateTask(d, t.task_id, { due_date: e.target.value || null }, now))}
                      />
                    </label>
                    <TaskDatesWarning task={t} />
                  </div>
                </li>
              );
            })}
            <li className="px-2 py-2">
              <AddTaskRow onAdd={(title, start, due) => update((d, now) => addTask(d, ini.initiative_id, title, now, { start_date: start, due_date: due }))} />
            </li>
          </ul>
          <p className="mt-2 text-[11px] text-ink-muted">
            タスクを動かすと、親プロジェクトの最終更新日も進みます（滞留アラートが消えます）。🟡鈍化：{rule.slowing}、🔴頓挫リスク：{rule.stalled}。開始日が来るまでは数えません。
          </p>
        </section>

        <InitiativeHistory key={ini.initiative_id} initiativeId={ini.initiative_id} />
      </div>
    </DrawerFrame>
  );
}

function AddTaskRow({ onAdd }: { onAdd: (title: string, start: string | null, due: string | null) => void }) {
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("");
  const [due, setDue] = useState("");
  const submit = () => {
    if (!title.trim()) return;
    onAdd(title.trim(), start || null, due || null);
    setTitle("");
    setStart("");
    setDue("");
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <input
        className="input input-sm basis-full"
        placeholder="＋ タスクを追加（Enter）"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && submit()}
      />
      <label className="flex items-center gap-1 text-[11px] text-ink-muted">
        開始日
        <input type="date" className="input input-sm w-auto" value={start} onChange={(e) => setStart(e.target.value)} />
      </label>
      <label className="flex items-center gap-1 text-[11px] text-ink-muted">
        期限
        <input type="date" className="input input-sm w-auto" value={due} min={start || undefined} onChange={(e) => setDue(e.target.value)} />
      </label>
      <Button size="sm" onClick={submit} disabled={!title.trim()}>
        追加
      </Button>
    </div>
  );
}

export function CategoryLaneFields({
  data,
  categoryId,
  laneId,
  onChange,
  laneOptional,
}: {
  data: PgeData;
  categoryId: string;
  laneId: string | null;
  onChange: (categoryId: string, laneId: string) => void;
  laneOptional?: boolean;
}) {
  const lanes = lanesOf(data, categoryId);
  return (
    <>
      <Field label={laneOptional ? "カテゴリー" : "主幹カテゴリー"}>
        <select
          className="input"
          value={categoryId}
          onChange={(e) => onChange(e.target.value, laneOptional ? "" : (lanesOf(data, e.target.value)[0]?.lane_id ?? ""))}
        >
          {sortedCategories(data).map((c) => (
            <option key={c.category_id} value={c.category_id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label={laneOptional ? "レーン（任意）" : "レーン"}>
        <select className="input" value={laneId ?? ""} onChange={(e) => onChange(categoryId, e.target.value)}>
          {laneOptional && <option value="">カテゴリー全体</option>}
          {lanes.map((l) => (
            <option key={l.lane_id} value={l.lane_id}>
              {l.name}
              {l.code ? `（${l.code}）` : ""}
            </option>
          ))}
        </select>
      </Field>
    </>
  );
}

function CollaboratorPicker({ data, lead, value, onChange }: { data: PgeData; lead: string; value: string[]; onChange: (v: string[]) => void }) {
  const others = sortedCategories(data).filter((c) => c.category_id !== lead);
  return (
    <div>
      <span className="mb-1 block text-[11px] font-bold text-ink-muted">連携タグ（複数可・そのカテゴリーのタブにも出ます）</span>
      <div className="flex flex-wrap gap-2">
        {others.map((c) => {
          const on = value.includes(c.category_id);
          return (
            <button
              key={c.category_id}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((x) => x !== c.category_id) : [...value, c.category_id])}
              className={cx("rounded-full border px-3 py-1 text-[12px]", on ? "font-bold" : "border-line text-ink-muted")}
              style={on ? { borderColor: c.color, color: textColor(c.color), background: `${c.color}14` } : undefined}
            >
              {on ? "✓ " : "＋ "}
              {c.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function NewInitiative({
  data,
  today,
  target,
  tab,
  onClose,
}: {
  data: PgeData;
  today: string;
  target: Extract<DrawerTarget, { kind: "new_initiative" }>;
  tab: string;
  onClose: () => void;
}) {
  const { update, notify } = useStore();
  const { openDrawer } = useNav();
  const initialCat = target.category_id ?? (tab !== "all" ? tab : sortedCategories(data)[0].category_id);
  const [draft, setDraft] = useState<InitiativeDraft>({
    title: "",
    description: "",
    lead_category_id: initialCat,
    lane_id: target.lane_id ?? lanesOf(data, initialCat)[0]?.lane_id ?? "",
    collaborator_category_ids: [],
    status: "not_started",
    ball_holder_id: data.me_member_id,
    start_date: today,
    end_date: addDays(today, 30),
  });
  const set = (p: Partial<InitiativeDraft>) => setDraft((d) => ({ ...d, ...p }));
  const ok = draft.title.trim() && draft.lane_id && draft.end_date >= draft.start_date;
  const submit = () => {
    if (!ok) return;
    const id = newId("ini");
    if (!update((d, now) => createInitiative(d, { ...draft, title: draft.title.trim() }, now, id))) return;
    notify(`「${draft.title.trim()}」を追加しました`);
    revealOnRoadmap(draft.start_date, draft.end_date);
    openDrawer({ kind: "initiative", id });
  };
  return (
    <DrawerFrame
      onClose={onClose}
      title="親プロジェクトを追加"
      footer={
        <>
          <span className="flex-1" />
          <Button onClick={onClose}>やめる</Button>
          <Button variant="primary" onClick={submit} disabled={!ok}>
            追加する
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <Field label="プロジェクト名">
            <input autoFocus className="input" value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder="例：展示会出展準備（訴求・デモ資料・ブース設計）" />
          </Field>
        </div>
        <CategoryLaneFields data={data} categoryId={draft.lead_category_id} laneId={draft.lane_id} onChange={(c, l) => set({ lead_category_id: c, lane_id: l, collaborator_category_ids: draft.collaborator_category_ids.filter((x) => x !== c) })} />
        <Field label="開始日">
          <input type="date" className="input" value={draft.start_date} onChange={(e) => set({ start_date: e.target.value })} />
        </Field>
        <Field label="終了日（期限）">
          <input type="date" className="input" value={draft.end_date} min={draft.start_date} onChange={(e) => set({ end_date: e.target.value })} />
        </Field>
        <Field label="状態">
          <StatusSelect value={draft.status} onChange={(status) => set({ status })} />
        </Field>
        <Field label="ボール保持者（1名）">
          <MemberSelect
            data={data}
            value={draft.ball_holder_id}
            onChange={(id) => set({ ball_holder_id: id })}
            onAddMember={(name) => {
              const id = newId("member");
              update((d) => ({ ...d, members: [...d.members, { member_id: id, name, affiliation: "", sort_order: d.members.length + 1 }] }));
              set({ ball_holder_id: id });
            }}
          />
        </Field>
        <div className="col-span-2">
          <CollaboratorPicker data={data} lead={draft.lead_category_id} value={draft.collaborator_category_ids} onChange={(v) => set({ collaborator_category_ids: v })} />
        </div>
        <div className="col-span-2">
          <Field label="メモ">
            <textarea className="input min-h-16" value={draft.description} onChange={(e) => set({ description: e.target.value })} />
          </Field>
        </div>
      </div>
      <p className="mt-4 text-[11px] text-ink-muted">追加したあと、WBS 子タスクを足せます。</p>
    </DrawerFrame>
  );
}
