"use client";

/**
 * 親プロジェクトの詳細ドロワー：基本情報・連携タグ・配下の WBS 子タスクをその場で編集する。
 * 既存のものは変えた端から保存する。新規は「追加する」で作る。
 */
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { InitiativeHistory } from "@/components/changes/InitiativeHistory";
import { DrawerFrame } from "@/components/drawer/DrawerFrame";
import { revealOnRoadmap } from "@/components/roadmap/reveal";
import { TaskTable, type NewTask, type TaskRow } from "@/components/drawer/TaskTable";
import { useStore } from "@/components/store/DataStore";
import { useNav, type DrawerTarget } from "@/components/store/useNav";
import {
  Button,
  CategoryTag,
  CommitInput,
  DateInput,
  Field,
  MemberSelect,
  NewBadge,
  SectionTitle,
  StallBadge,
  StatusChip,
  StatusSelect,
  cx,
} from "@/components/ui";
import { textColor } from "@/lib/color";
import { MAX_DATE, addDays, fmtDate, isPlanDate } from "@/lib/dates";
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
  const { data, today, update, notify } = useStore();
  const { openDrawer, tab } = useNav();
  /** 詳細で書きかけの子タスク。Enter を押していなくても、閉じるときに追加する */
  const [pending, setPending] = useState<NewTask | null>(null);
  const close = () => openDrawer(null);

  if (target.kind === "new_initiative") {
    return <NewInitiative data={data} today={today} target={target} tab={tab} onClose={close} />;
  }
  const ini = data.initiatives.find((i) => i.initiative_id === target.id);
  if (!ini) return null;
  const stall = initiativeStall(ini, data.initiative_tasks, today, data.stall_rule);
  const rule = ruleText(data.stall_rule);
  const tasks = tasksOf(data, ini.initiative_id);
  const patch = (p: Partial<InitiativeDraft>) => update((d, now) => updateInitiative(d, ini.initiative_id, p, now));
  const addMemberThen = (name: string, apply: (d: PgeData, id: string, now: string) => PgeData) =>
    update((d, now) => {
      const r = ensureMember(d, name);
      return apply(r.data, r.member_id, now);
    });
  const addMember = (name: string) => {
    let id: string | null = null;
    update((d) => {
      const r = ensureMember(d, name);
      id = r.member_id;
      return r.data;
    });
    return id;
  };
  const idle = businessDaysBetween(toDateOnly(ini.updated_at), today);

  const addTasks = (items: NewTask[], notes: string[]) => {
    const ids = items.map(() => newId("task"));
    if (!update((d, now) => items.reduce((acc, t, i) => addTask(acc, ini.initiative_id, t.title, now, t, ids[i]), d))) return false;
    if (items.length > 1 || notes.length) {
      notify([`子タスクを ${items.length} 件追加しました`, ...notes].join("。"), () => update((d, now) => ids.reduce((acc, id) => deleteTask(acc, id, now), d)));
    }
    return true;
  };

  const closeWithPending = () => {
    if (pending) {
      const id = newId("task");
      if (update((d, now) => addTask(d, ini.initiative_id, pending.title, now, pending, id))) {
        notify(`書きかけの子タスク「${pending.title}」を追加しました`, () => update((d, now) => deleteTask(d, id, now)));
      } else if (!window.confirm(`いまは保存できないため、書きかけの子タスク「${pending.title}」を追加できません。閉じると消えます。閉じますか？`)) {
        return;
      }
    }
    close();
  };

  return (
    <DrawerFrame
      wide
      onClose={closeWithPending}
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
          <Button variant="primary" onClick={closeWithPending}>
            閉じる
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <section>
          <SectionTitle>基本情報</SectionTitle>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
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
              <DateInput required value={ini.start_date} onCommit={(v) => v && patch({ start_date: v })} />
            </Field>
            <Field label="終了日（期限）">
              <DateInput required value={ini.end_date} min={ini.start_date} onCommit={(v) => v && patch({ end_date: v })} />
            </Field>
            <CategoryLaneFields
              data={data}
              categoryId={ini.lead_category_id}
              laneId={ini.lane_id}
              onChange={(lead_category_id, lane_id) => patch({ lead_category_id, lane_id })}
            />
          </div>
        </section>

        <div>
          <TaskTable
            key={ini.initiative_id}
            data={data}
            today={today}
            defaultHolder={ini.ball_holder_id}
            rows={tasks.map((t) => ({ ...t, key: t.task_id, fresh: isNew(t, today), stall: taskStall(t, today, data.stall_rule) }))}
            onPatch={(id, p) => update((d, now) => updateTask(d, id, p, now))}
            onAdd={addTasks}
            onDelete={(id, title) => window.confirm(`子タスク「${title}」を削除しますか？`) && update((d, now) => deleteTask(d, id, now))}
            onMove={(id, dir) => update((d, now) => moveTask(d, id, dir, now))}
            onAddMember={addMember}
            onPending={setPending}
          />
          <p className="mt-1 text-[11px] text-ink-muted">
            子タスクを動かすと、親プロジェクトの最終更新日も進みます（滞留アラートが消えます）。🟡鈍化：{rule.slowing}、🔴頓挫リスク：{rule.stalled}。開始日が来るまでは数えません。
          </p>
        </div>

        <section>
          <SectionTitle>連携・メモ</SectionTitle>
          <div>
            <CollaboratorPicker data={data} lead={ini.lead_category_id} value={ini.collaborator_category_ids} onChange={(v) => patch({ collaborator_category_ids: v })} />
          </div>
          <div className="mt-3">
            <Field label="メモ">
              <CommitInput multiline value={ini.description} onCommit={(description) => patch({ description })} placeholder="背景・決まったことなど（顧客の個人情報は書かない）" />
            </Field>
          </div>
        </section>

        <InitiativeHistory key={ini.initiative_id} initiativeId={ini.initiative_id} />
      </div>
    </DrawerFrame>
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
  const [rows, setRows] = useState<TaskRow[]>([]);
  /** 書きかけの子タスク。Enter を押していなくても、一緒に追加する */
  const [pending, setPending] = useState<NewTask | null>(null);
  const patchRow = (key: string, p: Partial<TaskRow>) => setRows((cur) => cur.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const set = (p: Partial<InitiativeDraft>) => setDraft((d) => ({ ...d, ...p }));
  const ready = draft.title.trim() && draft.lane_id && isPlanDate(draft.start_date) && isPlanDate(draft.end_date) && draft.end_date >= draft.start_date;
  const submit = () => {
    if (!ready) return;
    const id = newId("ini");
    const tasks = pending ? [...rows, { ...pending, status: "not_started" as const }] : rows;
    const ok = update((d, now) =>
      tasks.reduce(
        (acc, t) => {
          const taskId = newId("task");
          const added = addTask(acc, id, t.title, now, t, taskId);
          return t.status === "not_started" ? added : updateTask(added, taskId, { status: t.status }, now);
        },
        createInitiative(d, { ...draft, title: draft.title.trim() }, now, id),
      ),
    );
    if (!ok) return;
    notify(`「${draft.title.trim()}」を${tasks.length ? `、子タスク ${tasks.length} 件と一緒に` : ""}追加しました`);
    revealOnRoadmap(draft.start_date, draft.end_date);
    openDrawer({ kind: "initiative", id });
  };
  return (
    <DrawerFrame
      wide
      onClose={onClose}
      title="親プロジェクトを追加"
      footer={
        <>
          <span className="flex-1" />
          <Button onClick={onClose}>やめる</Button>
          <Button variant="primary" onClick={submit} disabled={!ready}>
            追加する
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="col-span-full">
          <Field label="プロジェクト名">
            <input autoFocus className="input" value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder="例：展示会出展準備（訴求・デモ資料・ブース設計）" />
          </Field>
        </div>
        <CategoryLaneFields data={data} categoryId={draft.lead_category_id} laneId={draft.lane_id} onChange={(c, l) => set({ lead_category_id: c, lane_id: l, collaborator_category_ids: draft.collaborator_category_ids.filter((x) => x !== c) })} />
        <Field label="開始日">
          <input type="date" max={MAX_DATE} className="input" value={draft.start_date} onChange={(e) => set({ start_date: e.target.value })} />
        </Field>
        <Field label="終了日（期限）">
          <input type="date" max={MAX_DATE} className="input" value={draft.end_date} min={draft.start_date} onChange={(e) => set({ end_date: e.target.value })} />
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
        <div className="col-span-full my-2">
          <TaskTable
            data={data}
            today={today}
            defaultHolder={draft.ball_holder_id}
            rows={rows}
            onPatch={patchRow}
            onAdd={(items, notes) => {
              setRows((cur) => [...cur, ...items.map((t) => ({ ...t, key: newId("task"), status: "not_started" as const }))]);
              if (notes.length) notify(notes.join("。"));
              return true;
            }}
            onDelete={(key) => setRows((cur) => cur.filter((x) => x.key !== key))}
            onMove={(key, dir) =>
              setRows((cur) => {
                const from = cur.findIndex((x) => x.key === key);
                const next = [...cur];
                next.splice(from + dir, 0, ...next.splice(from, 1));
                return next;
              })
            }
            onAddMember={(name) => {
              const id = newId("member");
              return update((d) => ({ ...d, members: [...d.members, { member_id: id, name, affiliation: "", sort_order: d.members.length + 1 }] })) ? id : null;
            }}
            onPending={setPending}
          />
        </div>
        <div className="col-span-full">
          <CollaboratorPicker data={data} lead={draft.lead_category_id} value={draft.collaborator_category_ids} onChange={(v) => set({ collaborator_category_ids: v })} />
        </div>
        <div className="col-span-full">
          <Field label="メモ">
            <textarea className="input min-h-16" value={draft.description} onChange={(e) => set({ description: e.target.value })} />
          </Field>
        </div>
      </div>
    </DrawerFrame>
  );
}
