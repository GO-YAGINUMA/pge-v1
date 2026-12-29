"use client";

/**
 * 変更ログ（/changes）：いつ・何を・どう変えたか。プロジェクトごと／新しい順を切り替える。見るだけ。
 */
import { Clock, FolderKanban } from "lucide-react";
import { useMemo, useState } from "react";
import { LogRow } from "@/components/changes/LogRow";
import { useLogs } from "@/components/changes/useLogs";
import { useStore } from "@/components/store/DataStore";
import { useNav } from "@/components/store/useNav";
import { Button, CategoryTag, cx } from "@/components/ui";
import { fmtLogTime, groupLogs, hideCascaded, logInTab, type ChangeLog, type LogGroup } from "@/lib/change-log";
import { fmtDate } from "@/lib/dates";
import { ALL_TAB_LABEL, categoryOf } from "@/lib/view";

type ViewMode = "project" | "time";
const PAGE = 200;
/** まとまりごとに、はじめに出す件数 */
const HEAD = 5;

export function ChangesView() {
  const { data, today } = useStore();
  const { tab, openDrawer } = useNav();
  const { logs, more, error, loadMore } = useLogs(PAGE);
  const [mode, setMode] = useState<ViewMode>("project");
  const shown = useMemo(() => hideCascaded(logs ?? []).filter((l) => logInTab(l, data, tab)), [logs, data, tab]);
  const tabName = tab === "all" ? ALL_TAB_LABEL : (categoryOf(data, tab)?.name ?? "");
  const open = (id: string) => openDrawer({ kind: "initiative", id });

  return (
    <div className="px-6 py-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-lg font-bold">変更ログ</h1>
          <p className="text-[12px] text-ink-muted">
            {tabName}・{more ? `新しい ${shown.length} 件` : `${shown.length} 件`}
          </p>
        </div>
        <div className="ml-auto flex rounded-md border border-line bg-surface p-0.5" role="group" aria-label="表示の切り替え">
          {(
            [
              ["project", "プロジェクトごと", FolderKanban],
              ["time", "新しい順", Clock],
            ] as const
          ).map(([m, label, Icon]) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={cx("flex items-center gap-1 rounded px-2.5 py-1 text-[12px]", mode === m ? "bg-ink font-bold text-white" : "text-ink-muted hover:text-ink")}
            >
              <Icon size={13} aria-hidden />
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <p role="alert" className="mb-3 rounded-md border border-health-red/40 bg-health-red-bg px-3 py-2 text-[12px] text-health-red">{error}</p>}
      {!logs && !error && <p className="text-sm text-ink-muted">読み込んでいます…</p>}
      {logs && shown.length === 0 && <p className="mt-6 text-center text-sm text-ink-muted">記録された変更はまだありません。</p>}

      {mode === "project" ? (
        <div className="space-y-3">
          {groupLogs(shown, data).map((g) => (
            <Group key={g.key} group={g} today={today} onOpen={open} />
          ))}
        </div>
      ) : (
        <ByDay logs={shown} today={today} onOpen={open} />
      )}

      {logs && (
        <div className="mt-4 text-center text-[11px] text-ink-muted">
          {more ? <Button size="sm" onClick={() => void loadMore()}>以前の変更も読み込む</Button> : "ここまでが、記録を始めてからのすべての変更です。並び順の入れ替えは記録しません。"}
        </div>
      )}
    </div>
  );
}

function Group({ group: g, today, onOpen }: { group: LogGroup; today: string; onOpen: (id: string) => void }) {
  const { data } = useStore();
  const [all, setAll] = useState(false);
  const id = g.initiative_id;
  const lead = data.initiatives.find((i) => i.initiative_id === id)?.lead_category_id ?? (g.deleted ? g.logs[0].category_id : null);
  const rest = g.logs.length - HEAD;
  return (
    <section aria-label={g.title} className="rounded-lg border border-line bg-surface">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        {lead && <CategoryTag small category={categoryOf(data, lead)} />}
        {id ? (
          <button type="button" onClick={() => onOpen(id)} className="text-left text-[13px] font-bold hover:underline">
            {g.title}
          </button>
        ) : (
          <h2 className="text-[13px] font-bold">{g.title}</h2>
        )}
        {g.deleted && <span className="rounded bg-surface-sub px-1.5 text-[10px] font-bold text-ink-muted">削除済み</span>}
        <span className="ml-auto text-[11px] text-ink-muted">
          変更 {g.logs.length}件・最後の変更 {fmtLogTime(g.logs[0].at, today)}
        </span>
      </div>
      <ul className="divide-y divide-line/60">
        {(all ? g.logs : g.logs.slice(0, HEAD)).map((l) => (
          <LogRow key={l.log_id} log={l} today={today} />
        ))}
      </ul>
      {rest > 0 && (
        <div className="border-t border-line/60 px-2 py-1">
          <Button size="sm" variant="plain" onClick={() => setAll(!all)}>
            {all ? "たたむ" : `ほか ${rest}件を見る`}
          </Button>
        </div>
      )}
    </section>
  );
}

function ByDay({ logs, today, onOpen }: { logs: ChangeLog[]; today: string; onOpen: (id: string) => void }) {
  const { data } = useStore();
  const days = [...new Set(logs.map((l) => l.at.slice(0, 10)))];
  return (
    <div className="space-y-3">
      {days.map((day) => (
        <section key={day} aria-label={fmtDate(day)} className="rounded-lg border border-line bg-surface">
          <h2 className="border-b border-line px-3 py-2 text-[13px] font-bold">
            {fmtDate(day)}
            {day === today && "（今日）"}
          </h2>
          <ul className="divide-y divide-line/60">
            {logs
              .filter((l) => l.at.startsWith(day))
              .map((l) => {
                const live = data.initiatives.find((i) => i.initiative_id === l.initiative_id);
                return (
                  <LogRow
                    key={l.log_id}
                    log={l}
                    today={today}
                    project={live?.title ?? l.initiative_title ?? undefined}
                    onOpen={live && (() => onOpen(live.initiative_id))}
                  />
                );
              })}
          </ul>
        </section>
      ))}
    </div>
  );
}
