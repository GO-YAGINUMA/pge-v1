"use client";

/**
 * 共通の枠：左にサイドメニュー（Phase 0 の5つ＋Coming Soon）、上にカテゴリーのタブと「＋ メモから一括更新」。
 * ドロワーとメモの窓もここに置き、どの画面からでも開けるようにする。
 */
import Link from "next/link";
import { useState, type ReactNode } from "react";
import {
  ChartGantt,
  FileText,
  FlaskConical,
  History,
  LayoutDashboard,
  ListTodo,
  NotebookPen,
  Settings,
  Sparkles,
  SquareKanban,
} from "lucide-react";
import { InitiativeDrawer } from "@/components/drawer/InitiativeDrawer";
import { MilestoneDrawer } from "@/components/drawer/MilestoneDrawer";
import { MemoWindow } from "@/components/memo/MemoWindow";
import { usePipWindow } from "@/components/memo/usePipWindow";
import { useStore } from "@/components/store/DataStore";
import { useNav } from "@/components/store/useNav";
import { cx } from "@/components/ui";
import { loadMemo, saveMemo, type MemoWindowState } from "@/lib/storage";
import { ALL_TAB_LABEL, countAlerts, sortedCategories } from "@/lib/view";

const MENU = [
  { href: "/today", label: "今日", icon: ListTodo },
  { href: "/roadmap", label: "ロードマップ", icon: ChartGantt },
  { href: "/pm-board", label: "タスク進捗・滞留管理", icon: SquareKanban },
  { href: "/changes", label: "変更ログ", icon: History },
  { href: "/settings", label: "設定・マスタ管理", icon: Settings },
] as const;

/** 将来の拡張枠（Phase 1〜3）。今は押せない */
const COMING_SOON = [
  { label: "統合コックピット", icon: LayoutDashboard, phase: "Phase 3" },
  { label: "AI定例レポート", icon: FileText, phase: "Phase 1" },
  { label: "施策設計＆AIスタジオ", icon: Sparkles, phase: "Phase 2" },
  { label: "効果検証", icon: FlaskConical, phase: "Phase 2" },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const { data, today, status } = useStore();
  const { tab, setTab, hrefFor, drawer, pathname } = useNav();
  const [memoWin, setMemoWin] = useState<MemoWindowState>(() => {
    const { open, minimized, rect } = loadMemo();
    return { open, minimized, rect };
  });
  const [memoFocus, setMemoFocus] = useState(false);
  const changeMemoWin = (patch: Partial<MemoWindowState>) => {
    setMemoWin((cur) => ({ ...cur, ...patch }));
    saveMemo(patch);
  };
  const pip = usePipWindow();
  /** 別窓に出していれば画面の中に戻す・閉じていれば開く・たたんでいれば戻す・開いていれば閉じる */
  const toggleMemo = () => {
    setMemoFocus(true);
    if (pip.pip) {
      pip.close();
      return;
    }
    changeMemoWin(memoWin.open && !memoWin.minimized ? { open: false } : { open: true, minimized: false });
  };
  const allAlerts = countAlerts(data, "all", today);

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-line bg-surface md:flex">
        <div className="border-b border-line px-5 py-4">
          <div className="text-lg font-bold tracking-wide">PGE</div>
          <div className="text-[11px] text-ink-muted">Project Growth Engine ・ Phase 0</div>
        </div>
        <nav className="flex-1 px-3 py-4" aria-label="メニュー">
          <ul className="space-y-1">
            {MENU.map((m) => {
              const active = pathname.startsWith(m.href);
              const Icon = m.icon;
              const badge =
                m.href === "/pm-board" && allAlerts.stalled + allAlerts.slowing > 0 ? (
                  <span className="ml-auto flex shrink-0 gap-1 text-[10px] font-bold">
                    {allAlerts.stalled > 0 && <span className="rounded bg-health-red-bg px-1 text-health-red" title="頓挫リスク">🔴{allAlerts.stalled}</span>}
                    {allAlerts.slowing > 0 && <span className="rounded bg-health-yellow-bg px-1 text-health-yellow" title="鈍化">🟡{allAlerts.slowing}</span>}
                  </span>
                ) : null;
              return (
                <li key={m.href}>
                  <Link
                    href={hrefFor(m.href)}
                    className={cx(
                      "flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-[13px]",
                      active ? "bg-accent/12 font-bold text-accent-strong" : "text-ink hover:bg-surface-sub",
                    )}
                    aria-current={active ? "page" : undefined}
                  >
                    <Icon size={16} aria-hidden className="shrink-0" />
                    {m.label}
                    {badge}
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="mt-8 px-3 text-[10px] font-bold tracking-wider text-ink-muted">これから（Coming Soon）</div>
          <ul className="mt-2 space-y-1" aria-label="これから追加する機能">
            {COMING_SOON.map((m) => {
              const Icon = m.icon;
              return (
                <li key={m.label} className="flex cursor-not-allowed items-center gap-2 whitespace-nowrap rounded-md py-2 pl-3 pr-1.5 text-[13px] text-ink-muted/60" title="これから追加する機能です">
                  <Icon size={16} aria-hidden className="shrink-0" />
                  <span className="flex-1">{m.label}</span>
                  <span className="rounded border border-line px-1 text-[9px]">{m.phase}</span>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="border-t border-line px-5 py-3 text-[11px] text-ink-muted">
          {status === "saving" && "保存しています…"}
          {status === "saved" && <>保存しました（{data.saved_at.slice(11, 16)}）・どの PC でも同じデータです</>}
          {status === "offline" && <span className="font-bold text-health-yellow">つながっていません（見るだけ）</span>}
          {status === "unsaved" && <span className="font-bold text-health-red">保存できていない変更があります</span>}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-line bg-surface">
          <div className="flex items-center gap-3 px-6 pt-3">
            <div role="tablist" aria-label="カテゴリー" className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
              {[{ id: "all", label: ALL_TAB_LABEL, color: "#1f1d1a" }, ...sortedCategories(data).map((c) => ({ id: c.category_id, label: c.name, color: c.color }))].map(
                (t) => {
                  const active = tab === t.id;
                  const a = countAlerts(data, t.id, today);
                  return (
                    <button
                      key={t.id}
                      role="tab"
                      aria-selected={active}
                      onClick={() => setTab(t.id)}
                      className={cx(
                        "flex shrink-0 items-center gap-1.5 border-b-[3px] px-3 pb-2.5 pt-1 text-[13px] whitespace-nowrap",
                        active ? "font-bold text-ink" : "border-transparent text-ink-muted hover:text-ink",
                      )}
                      style={active ? { borderColor: t.color } : undefined}
                    >
                      {t.id !== "all" && <span className="h-2 w-2 rounded-full" style={{ background: t.color }} aria-hidden />}
                      {t.label}
                      {a.stalled > 0 && <span className="rounded bg-health-red-bg px-1 text-[10px] font-bold text-health-red" title="頓挫リスク">{a.stalled}</span>}
                      {a.slowing > 0 && <span className="rounded bg-health-yellow-bg px-1 text-[10px] font-bold text-health-yellow" title="鈍化">{a.slowing}</span>}
                    </button>
                  );
                },
              )}
            </div>
            <button
              type="button"
              onClick={toggleMemo}
              aria-expanded={memoWin.open && !memoWin.minimized}
              className="mb-2 inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-[13px] font-bold text-white shadow-sm hover:bg-accent-strong"
            >
              <NotebookPen size={15} aria-hidden />＋ メモから一括更新
            </button>
          </div>
        </header>
        <main className="min-w-0 flex-1">{children}</main>
      </div>

      {(drawer?.kind === "initiative" || drawer?.kind === "new_initiative") && <InitiativeDrawer target={drawer} />}
      {(drawer?.kind === "milestone" || drawer?.kind === "new_milestone") && <MilestoneDrawer target={drawer} />}
      <MemoWindow win={memoWin} focusOnOpen={memoFocus} pip={pip} onChange={changeMemoWin} />
    </div>
  );
}
