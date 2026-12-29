"use client";

/**
 * 計画を変えた直後に、画面の下で変更理由を聞く小さな枠。選ばなくてもよい（後から変更ログで付けられる）。
 * どの画面で変えても、保存された変更ログを見て出す（どれを聞くかは lib/reasons.ts）。
 */
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ReasonPicker } from "@/components/changes/ReasonPicker";
import { useStore } from "@/components/store/DataStore";
import { useNav } from "@/components/store/useNav";
import { cx } from "@/components/ui";
import { describeLog, hideCascaded, type ChangeLog } from "@/lib/change-log";
import { mergeLogs, needsReason, nextAsk } from "@/lib/reasons";
import { loadLogs } from "@/lib/storage";

/** 触らないまま、この時間がたったら閉じる */
const HIDE_MS = 30_000;
const PLAN_TABLES = ["initiatives", "initiative_tasks", "milestones"] as const;

export function ReasonPrompt() {
  const { data, onSaved, notify } = useStore();
  const { drawer } = useNav();
  const [logs, setLogs] = useState<ChangeLog[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const seen = useRef(0);

  useEffect(
    () =>
      onSaved((at, cs) => {
        const n = PLAN_TABLES.reduce((sum, t) => sum + (cs.upserts[t]?.length ?? 0) + (cs.deletes[t]?.length ?? 0), 0);
        if (!n) return;
        // 読めなくても困らない（理由は後から付けられる）ので、知らせは出さない
        loadLogs({ limit: 200 }).then(
          (r) => {
            const fresh = hideCascaded(r.logs.filter((l) => l.at === at && l.log_id > seen.current));
            if (!fresh.length) return;
            seen.current = Math.max(...fresh.map((l) => l.log_id));
            setLogs((cur) => nextAsk(cur, fresh));
          },
          () => {},
        );
      }),
    [onSaved],
  );

  useEffect(() => {
    if (!logs.length) return;
    const t = window.setInterval(() => {
      if (!box.current?.matches(":hover, :focus-within")) setLogs([]);
    }, HIDE_MS);
    return () => window.clearInterval(t);
  }, [logs]);

  if (!logs.length || !data.reasons.length) return null;
  const items = mergeLogs(logs);
  const ids = logs.filter(needsReason).map((l) => l.log_id);
  const first = describeLog(items[0]);
  const what = items.length > 1 ? `${items.length}件の変更` : `「${items[0].title}」`;
  const how = items.length > 1 ? "" : (first.event ? "を削除" : first.fields.map((f) => `${f.label} ${f.before} → ${f.after}`).join("・"));

  // 詳細（右側・幅960px）を開いているときは、ボタンや履歴に重ならないように左に出す
  const panel = (
    <div ref={box} role="region" aria-label="変更理由" className={cx(
        "pointer-events-auto max-w-[calc(100vw-2rem)] rounded-lg border-2 border-accent bg-surface p-3 shadow-2xl",
        drawer ? "fixed bottom-5 left-4 z-[60] w-[clamp(18rem,calc(100vw-960px-2rem),28rem)]" : "w-[34rem]",
      )}
    >
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 break-words text-[12px]">
          <b>{what}</b> <span className="text-ink-muted">{how}</span>
        </p>
        <button type="button" aria-label="理由を付けずに閉じる" title="理由を付けずに閉じる" className="rounded p-0.5 text-ink-muted hover:bg-surface-sub hover:text-ink" onClick={() => setLogs([])}>
          <X size={15} />
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ReasonPicker
          key={ids.join()}
          logIds={ids}
          reason={null}
          note=""
          onDone={(reason) => {
            setLogs([]);
            if (reason) notify(`変更理由を記録しました：${reason}`);
          }}
        />
        <span className="text-[11px] text-ink-muted">選ばなくても変更は保存済み。後から「変更ログ」でも付けられます</span>
      </div>
    </div>
  );
  return drawer ? createPortal(panel, document.body) : panel;
}
