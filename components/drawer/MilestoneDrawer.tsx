"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { CategoryLaneFields } from "@/components/drawer/InitiativeDrawer";
import { DrawerFrame } from "@/components/drawer/DrawerFrame";
import { revealOnRoadmap } from "@/components/roadmap/reveal";
import { useStore } from "@/components/store/DataStore";
import { useNav, type DrawerTarget } from "@/components/store/useNav";
import { Button, CategoryTag, CommitInput, DateInput, Field, NewBadge } from "@/components/ui";
import { MAX_DATE, fmtDate, isPlanDate } from "@/lib/dates";
import { isNew } from "@/lib/new-mark";
import { createMilestone, deleteMilestone, newId, updateMilestone, type MilestoneDraft } from "@/lib/ops";
import { categoryOf, sortedCategories } from "@/lib/view";

type Target = Extract<DrawerTarget, { kind: "milestone" } | { kind: "new_milestone" }>;

export function MilestoneDrawer({ target }: { target: Target }) {
  const { data, today, update, notify } = useStore();
  const { openDrawer, tab } = useNav();
  const close = () => openDrawer(null);

  const initialCat = (target.kind === "new_milestone" && target.category_id) || (tab !== "all" ? tab : sortedCategories(data)[0].category_id);
  const [draft, setDraft] = useState<MilestoneDraft>({ title: "", date: today, category_id: initialCat, lane_id: null, note: "" });

  if (target.kind === "new_milestone") {
    const ok = draft.title.trim() && isPlanDate(draft.date);
    return (
      <DrawerFrame
        onClose={close}
        title="マイルストーンを追加"
        footer={
          <>
            <span className="flex-1" />
            <Button onClick={close}>やめる</Button>
            <Button
              variant="primary"
              disabled={!ok}
              onClick={() => {
                const id = newId("ms");
                if (!update((d, now) => createMilestone(d, { ...draft, title: draft.title.trim() }, now, id))) return;
                notify(`マイルストーン「${draft.title.trim()}」を ${fmtDate(draft.date)} に追加しました`);
                revealOnRoadmap(draft.date);
                close();
              }}
            >
              追加する
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <Field label="マイルストーン名">
              <input autoFocus className="input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="例：本リリース" />
            </Field>
          </div>
          <Field label="日付">
            <input type="date" max={MAX_DATE} className="input" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
          </Field>
          <span />
          <CategoryLaneFields laneOptional data={data} categoryId={draft.category_id} laneId={draft.lane_id} onChange={(c, l) => setDraft({ ...draft, category_id: c, lane_id: l || null })} />
          <div className="col-span-2">
            <Field label="メモ">
              <textarea className="input min-h-16" value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
            </Field>
          </div>
        </div>
      </DrawerFrame>
    );
  }

  const ms = data.milestones.find((m) => m.milestone_id === target.id);
  if (!ms) return null;
  const patch = (p: Partial<MilestoneDraft>) => update((d, now) => updateMilestone(d, ms.milestone_id, p, now));
  return (
    <DrawerFrame
      onClose={close}
      title={<CommitInput ariaLabel="マイルストーン名" className="text-[15px] font-bold" value={ms.title} onCommit={(v) => v.trim() && patch({ title: v.trim() })} />}
      badge={
        <>
          <NewBadge show={isNew(ms, today)} />
          <span className="text-[11px] font-bold text-ink-muted">◆ マイルストーン</span>
          <CategoryTag category={categoryOf(data, ms.category_id)} />
          <span className="text-[11px] text-ink-muted">{fmtDate(ms.date)}</span>
        </>
      }
      footer={
        <>
          <Button
            variant="danger"
            onClick={() => {
              if (window.confirm(`マイルストーン「${ms.title}」を削除しますか？`)) {
                update((d) => deleteMilestone(d, ms.milestone_id));
                close();
              }
            }}
          >
            <Trash2 size={14} />
            削除
          </Button>
          <span className="flex-1 text-right text-[11px] text-ink-muted">変更は自動で保存されます</span>
          <Button variant="primary" onClick={close}>
            閉じる
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="日付">
          <DateInput required value={ms.date} onCommit={(v) => v && patch({ date: v })} />
        </Field>
        <span />
        <CategoryLaneFields laneOptional data={data} categoryId={ms.category_id} laneId={ms.lane_id} onChange={(c, l) => patch({ category_id: c, lane_id: l || null })} />
        <div className="col-span-2">
          <Field label="メモ">
            <CommitInput multiline value={ms.note} onCommit={(note) => patch({ note })} />
          </Field>
        </div>
      </div>
    </DrawerFrame>
  );
}
