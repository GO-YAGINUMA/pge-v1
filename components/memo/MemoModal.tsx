"use client";

/**
 * ＋ メモから一括更新：雑な箇条書きを貼る →「AIで整理する」→ 反映前プレビューで直す →「すべて反映」。
 * 誤爆を防ぐため、プレビューを見てからでないと反映しない。
 */
import { WandSparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useStore } from "@/components/store/DataStore";
import { Button, cx } from "@/components/ui";
import { applyMemoPlan, buildMemoContext, fixLane, parseMemoFallback, type MemoEngine, type MemoPlanItem } from "@/lib/memo";
import { lanesOf, sortedCategories } from "@/lib/view";

const EXAMPLE = "・マエストロ 5月 展示会●●出展決定\n・マエストロ6月 大阪営業\n・経企 5月中旬〜下旬 福岡出張";

const ENGINE_LABEL: Record<MemoEngine, string> = {
  anthropic: "AI（Claude）で整理しました",
  gemini: "AI（Gemini）で整理しました",
  fallback: "簡易パースで整理しました（API キー未設定）",
};

export function MemoModal({ onClose }: { onClose: () => void }) {
  const { data, today, update, notify } = useStore();
  const [memo, setMemo] = useState("");
  const [items, setItems] = useState<MemoPlanItem[] | null>(null);
  const [engine, setEngine] = useState<MemoEngine | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const organize = async () => {
    if (!memo.trim()) return;
    setBusy(true);
    setWarning(null);
    const context = buildMemoContext(data, today);
    try {
      const res = await fetch("/api/memo-parse", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ memo, context }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { engine: MemoEngine; items: MemoPlanItem[]; warning?: string };
      setItems(json.items);
      setEngine(json.engine);
      setWarning(json.warning ?? null);
    } catch {
      // サーバーにつながらないときも、手元の簡易パースで続けられるようにする
      setItems(parseMemoFallback(memo, context));
      setEngine("fallback");
      setWarning("サーバーにつながらなかったので、手元の簡易パースで読みました");
    } finally {
      setBusy(false);
    }
  };

  const patch = (key: string, p: Partial<MemoPlanItem>) =>
    setItems((cur) =>
      (cur ?? []).map((it) => {
        if (it.key !== key) return it;
        let next = { ...it, ...p };
        if (p.category_id) next = fixLane(next, data);
        if (next.kind === "milestone") next.end_date = next.start_date;
        if (p.action === "create") next.target_id = null;
        if (p.kind && next.target_id) {
          const stillOk = p.kind === "project" ? data.initiatives.some((i) => i.initiative_id === next.target_id) : data.milestones.some((m) => m.milestone_id === next.target_id);
          if (!stillOk) {
            next.target_id = null;
            next.action = "create";
          }
        }
        return next;
      }),
    );

  const apply = () => {
    if (!items) return;
    // 件数はいまのデータで数えておく（反映そのものは update の中で行う）
    const preview = applyMemoPlan(data, items, today);
    update((d, now) => applyMemoPlan(d, items, now).data);
    notify(`新規 ${preview.created}件・変更 ${preview.updated}件を反映しました`);
    onClose();
  };

  const included = items?.filter((i) => i.include).length ?? 0;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/30 p-6">
      <div role="dialog" aria-modal aria-label="メモから一括更新" className="w-full max-w-[1100px] rounded-xl bg-surface shadow-2xl">
        <div className="flex items-center gap-2 border-b border-line px-5 py-3">
          <WandSparkles size={18} className="text-accent" />
          <h2 className="text-[15px] font-bold">メモから一括更新</h2>
          <span className="text-[11px] text-ink-muted">{items ? "② 反映前のプレビュー" : "① メモを貼る"}</span>
          <button type="button" onClick={onClose} className="ml-auto rounded p-1 text-ink-muted hover:bg-surface-sub" aria-label="閉じる">
            <X size={18} />
          </button>
        </div>

        {!items ? (
          <div className="p-5">
            <p className="mb-2 text-[12px] text-ink-muted">
              1行に1件。表記ゆれ（「マエストロ」「経企」「5月中旬〜下旬」など）はそのままで大丈夫です。新規か既存の変更か・カテゴリー・レーン・期間・種別を読み取って、反映前に一覧で見せます。
            </p>
            <textarea
              autoFocus
              className="input min-h-48 font-mono text-[13px]"
              placeholder={EXAMPLE}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void organize();
              }}
            />
            <div className="mt-3 flex items-center gap-2">
              <Button size="sm" variant="plain" onClick={() => setMemo(EXAMPLE)}>
                例を入れる
              </Button>
              <span className="flex-1 text-right text-[11px] text-ink-muted">⌘/Ctrl + Enter でも整理できます</span>
              <Button onClick={onClose}>やめる</Button>
              <Button variant="primary" onClick={organize} disabled={!memo.trim() || busy}>
                <WandSparkles size={14} />
                {busy ? "整理しています…" : "AIで整理する"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="p-5">
            <div className="mb-3 flex flex-wrap items-center gap-2 text-[12px]">
              {engine && <span className="rounded bg-surface-sub px-2 py-0.5 font-bold">{ENGINE_LABEL[engine]}</span>}
              {warning && <span className="font-bold text-health-yellow">{warning}</span>}
              <span className="ml-auto text-ink-muted">反映する {included} / {items.length} 件</span>
            </div>
            <div className="overflow-x-auto rounded-md border border-line">
              <table className="w-full min-w-[1000px] text-[12px]">
                <thead className="bg-surface-sub text-left text-[11px] text-ink-muted">
                  <tr>
                    <th className="px-2 py-2">反映</th>
                    <th className="px-2 py-2">区分</th>
                    <th className="px-2 py-2">種別</th>
                    <th className="px-2 py-2">名前</th>
                    <th className="px-2 py-2">カテゴリー</th>
                    <th className="px-2 py-2">レーン</th>
                    <th className="px-2 py-2">開始日</th>
                    <th className="px-2 py-2">終了日</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => {
                    const targets =
                      it.kind === "project"
                        ? data.initiatives.map((i) => ({ id: i.initiative_id, title: i.title }))
                        : data.milestones.map((m) => ({ id: m.milestone_id, title: m.title }));
                    return [
                      <tr key={it.key} className={cx("border-t border-line align-top", !it.include && "opacity-45")}>
                        <td className="px-2 py-2">
                          <input type="checkbox" aria-label="反映する" checked={it.include} onChange={(e) => patch(it.key, { include: e.target.checked })} />
                        </td>
                        <td className="px-2 py-2">
                          <select
                            className={cx("input input-sm w-44 font-bold", it.action === "create" ? "text-health-green" : "text-[#2c5ea8]")}
                            value={it.action === "update" && it.target_id ? `update:${it.target_id}` : "create"}
                            onChange={(e) => {
                              const v = e.target.value;
                              if (v === "create") patch(it.key, { action: "create", target_id: null });
                              else patch(it.key, { action: "update", target_id: v.slice(7) });
                            }}
                          >
                            <option value="create">新規追加</option>
                            {targets.map((t) => (
                              <option key={t.id} value={`update:${t.id}`}>
                                既存変更：{t.title}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-2">
                          <select className="input input-sm w-36" value={it.kind} onChange={(e) => patch(it.key, { kind: e.target.value as MemoPlanItem["kind"] })}>
                            <option value="project">プロジェクト</option>
                            <option value="milestone">◆ マイルストーン</option>
                          </select>
                        </td>
                        <td className="px-2 py-2">
                          <input
                            className="input input-sm w-64"
                            value={it.title}
                            disabled={it.action === "update"}
                            title={it.action === "update" ? "既存の変更では名前は変えません（日付・カテゴリー・レーンを変えます）" : undefined}
                            onChange={(e) => patch(it.key, { title: e.target.value })}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <select className="input input-sm w-44" value={it.category_id} onChange={(e) => patch(it.key, { category_id: e.target.value })}>
                            {sortedCategories(data).map((c) => (
                              <option key={c.category_id} value={c.category_id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-2">
                          <select className="input input-sm w-40" value={it.lane_id} disabled={it.kind === "milestone"} onChange={(e) => patch(it.key, { lane_id: e.target.value })}>
                            {lanesOf(data, it.category_id).map((l) => (
                              <option key={l.lane_id} value={l.lane_id}>
                                {l.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-2">
                          <input type="date" className="input input-sm w-auto" value={it.start_date} onChange={(e) => e.target.value && patch(it.key, { start_date: e.target.value })} />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="date"
                            className="input input-sm w-auto"
                            value={it.end_date}
                            min={it.start_date}
                            disabled={it.kind === "milestone"}
                            onChange={(e) => e.target.value && patch(it.key, { end_date: e.target.value })}
                          />
                        </td>
                      </tr>,
                      <tr key={`${it.key}_src`} className={cx(!it.include && "opacity-45")}>
                        <td />
                        <td colSpan={7} className="px-2 pb-2 text-[11px] text-ink-muted">
                          元のメモ：「{it.source_line}」{it.note && <span className="ml-2 font-bold text-health-yellow">※ {it.note}</span>}
                        </td>
                      </tr>,
                    ];
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex items-center gap-2">
              <Button
                onClick={() => {
                  setItems(null);
                  setEngine(null);
                }}
              >
                ← メモに戻る
              </Button>
              <span className="flex-1 text-right text-[11px] text-ink-muted">反映したものは、あとからロードマップやドロワーで直せます</span>
              <Button variant="primary" onClick={apply} disabled={included === 0}>
                すべて反映（{included}件）
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
