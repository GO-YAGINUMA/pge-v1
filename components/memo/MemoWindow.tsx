"use client";

/**
 * ＋ メモから一括更新：文章や箇条書きを書く →「AIで整理する」→ 反映前プレビューで直す →「反映」。
 * 誤爆を防ぐため、プレビューを見てからでないと反映しない。
 *
 * 画面を止めない「浮かぶ窓」。題名の帯で動かし、辺と角で大きさを変える。後ろの画面はそのまま使える。
 * 閉じても・画面を移っても、書きかけのメモとプレビューは残る（メモと窓の形は lib/storage.ts で保存）。
 * 「別窓で出す」で、ほかのタブやアプリの上にも出る小窓に移せる（usePipWindow.ts）。
 */
import { ClipboardCopy, ExternalLink, Maximize2, Minus, PictureInPicture2, SquareArrowDownRight, WandSparkles, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { usePipWindow } from "@/components/memo/usePipWindow";
import { useStore } from "@/components/store/DataStore";
import { Button, TaskDatesWarning, cx } from "@/components/ui";
import {
  SKIP_LABEL,
  applyMemoPlan,
  buildMemoContext,
  fixLane,
  parseMemoFallback,
  reconcilePlan,
  sanitizePlan,
  sanitizeSkipped,
  type MemoEngine,
  type MemoPlanItem,
  type MemoSkipped,
  type MemoTaskPlan,
} from "@/lib/memo";
import { buildPrompt, readPastedAnswer } from "@/lib/memo-prompt";
import { loadMemo, saveMemo, type MemoWindowState } from "@/lib/storage";
import type { PgeData } from "@/lib/types";
import { lanesOf, sortedCategories } from "@/lib/view";
import { BAR_H, clampRect, defaultRect, resizeRect, type ResizeEdge, type Viewport, type WinRect } from "@/lib/window-rect";

const EXAMPLE = "来月MAeSTROのデモ動画を作りたい。構成案は1/15までに自分が書いて、撮影は1月下旬。\n\n・マエストロ 5月 展示会●●出展決定\n・経企 5月中旬〜下旬 福岡出張";

const ENGINE_LABEL: Record<MemoEngine, string> = {
  anthropic: "AI（Claude）で整理しました",
  gemini: "AI（Gemini）で整理しました",
  chat: "Gemini の答えを読み込みました",
  fallback: "AI を使わない簡単な読み取りです",
};

/** つかめる辺と角。角は辺より手前に置く */
const EDGES: { edge: ResizeEdge; className: string }[] = [
  { edge: "n", className: "-top-1 left-3 right-3 h-2 cursor-ns-resize" },
  { edge: "s", className: "-bottom-1 left-3 right-3 h-2 cursor-ns-resize" },
  { edge: "w", className: "-left-1 top-3 bottom-3 w-2 cursor-ew-resize" },
  { edge: "e", className: "-right-1 top-3 bottom-3 w-2 cursor-ew-resize" },
  { edge: "nw", className: "-left-1 -top-1 h-4 w-4 cursor-nwse-resize" },
  { edge: "se", className: "-bottom-1 -right-1 h-4 w-4 cursor-nwse-resize" },
  { edge: "ne", className: "-right-1 -top-1 h-4 w-4 cursor-nesw-resize" },
  { edge: "sw", className: "-bottom-1 -left-1 h-4 w-4 cursor-nesw-resize" },
];

const viewport = (): Viewport => ({ w: document.documentElement.clientWidth, h: window.innerHeight });

function Field({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={cx("min-w-0", className)}>
      <span className="mb-0.5 block text-[10px] text-ink-muted">{label}</span>
      {children}
    </label>
  );
}

/** 別窓でも使えるように、押したボタンのある窓でコピーする */
async function copyText(win: Window, text: string): Promise<boolean> {
  try {
    await win.navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function HolderSelect({ data, value, empty, onChange }: { data: PgeData; value: string | null; empty: string; onChange: (id: string | null) => void }) {
  return (
    <select className="input input-sm" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{empty}</option>
      {data.members.map((m) => (
        <option key={m.member_id} value={m.member_id}>
          {m.name}
        </option>
      ))}
    </select>
  );
}

function CopyButton({ label, primary, disabled, onCopy }: { label: string; primary?: boolean; disabled?: boolean; onCopy: (win: Window) => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  return (
    <span ref={ref}>
      <Button variant={primary ? "primary" : "ghost"} disabled={disabled} onClick={() => onCopy(ref.current?.ownerDocument.defaultView ?? window)}>
        <ClipboardCopy size={14} aria-hidden />
        {label}
      </Button>
    </span>
  );
}

export function MemoWindow({
  win,
  focusOnOpen,
  pip,
  onChange,
}: {
  win: MemoWindowState;
  /** ボタンで開いたときだけ入力欄にカーソルを置く（再読み込みで開き直したときは置かない） */
  focusOnOpen: boolean;
  pip: ReturnType<typeof usePipWindow>;
  onChange: (patch: Partial<MemoWindowState>) => void;
}) {
  const { data, today, update, notify, refresh } = useStore();
  const [memo, setMemoState] = useState(() => loadMemo().text);
  const [rawItems, setItems] = useState<MemoPlanItem[] | null>(null);
  const [engine, setEngine] = useState<MemoEngine | null>(null);
  const [skipped, setSkipped] = useState<MemoSkipped[]>([]);
  /** AI の鍵が入っているか。分からないうちは null */
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  /** Gemini の答えを貼る段階か（鍵を使わないときの流れ：書く → 依頼文をコピー → 答えを貼る → 確認） */
  const [pasting, setPasting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [answer, setAnswer] = useState("");
  const [warning, setWarning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** 反映した結果。別窓では画面側のお知らせが見えないので、窓の中に出す */
  const [result, setResult] = useState<string | null>(null);
  const [vp, setVp] = useState<Viewport>(viewport);
  /** 動かしている間だけの位置。離したら win.rect に保存する */
  const [live, setLive] = useState<WinRect | null>(null);
  const [grab, setGrab] = useState<{ px: number; py: number; from: WinRect; edge: ResizeEdge | null } | null>(null);

  useEffect(() => {
    const onResize = () => setVp(viewport());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const visible = win.open || !!pip.pip;
  useEffect(() => {
    if (!visible) return;
    let live = true;
    fetch("/api/memo-parse")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { provider: string | null } | null) => live && j && setAiReady(j.provider !== null))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [visible]);

  const setMemo = (text: string) => {
    setMemoState(text);
    setResult(null);
    saveMemo({ text });
  };

  // プレビュー中に他の画面で変わったデータに合わせる
  const items = rawItems && reconcilePlan(rawItems, data);
  const rect = live ?? clampRect(win.rect ?? defaultRect(vp), vp, win.minimized);

  const startGrab = (e: PointerEvent<HTMLElement>, edge: ResizeEdge | null) => {
    if (e.button !== 0 || (!edge && (e.target as HTMLElement).closest("button"))) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setGrab({ px: e.clientX, py: e.clientY, from: rect, edge });
  };
  const grabbedRect = (e: PointerEvent<HTMLElement>): WinRect | null => {
    if (!grab) return null;
    const dx = e.clientX - grab.px;
    const dy = e.clientY - grab.py;
    if (!dx && !dy) return null;
    return grab.edge ? resizeRect(grab.from, grab.edge, dx, dy, vp) : clampRect({ ...grab.from, x: grab.from.x + dx, y: grab.from.y + dy }, vp, win.minimized);
  };
  const moveGrab = (e: PointerEvent<HTMLElement>) => {
    const r = grabbedRect(e);
    if (r) setLive(r);
  };
  const endGrab = (e: PointerEvent<HTMLElement>) => {
    const r = grabbedRect(e);
    if (r) onChange({ rect: r });
    setGrab(null);
    setLive(null);
  };
  const grabProps = (edge: ResizeEdge | null) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => startGrab(e, edge),
    onPointerMove: moveGrab,
    onPointerUp: endGrab,
    onPointerCancel: () => {
      setGrab(null);
      setLive(null);
    },
  });

  /** 題名の帯にいるとき：矢印で動かす、Shift＋矢印で大きさを変える */
  const onBarKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    const step = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[e.key];
    if (!step) return;
    e.preventDefault();
    const [dx, dy] = step;
    if (e.shiftKey && win.minimized) return;
    onChange({ rect: e.shiftKey ? resizeRect(rect, "se", dx, dy, vp) : clampRect({ ...rect, x: rect.x + dx, y: rect.y + dy }, vp, win.minimized) });
  };

  const organize = async () => {
    if (!memo.trim()) return;
    setBusy(true);
    setWarning(null);
    // 別窓だけで使っていると画面が古いままのことがあるので、照合の前に読み直す
    const context = buildMemoContext((await refresh()) ?? data, today);
    try {
      const res = await fetch("/api/memo-parse", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ memo, context }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { engine: MemoEngine; items: MemoPlanItem[]; skipped?: MemoSkipped[]; warning?: string };
      setItems(json.items);
      setSkipped(json.skipped ?? []);
      setEngine(json.engine);
      setWarning(json.warning ?? null);
    } catch {
      // サーバーにつながらないときも、手元の簡易パースで続けられるようにする
      setItems(parseMemoFallback(memo, context));
      setSkipped([]);
      setEngine("fallback");
      setWarning("サーバーにつながらなかったので、手元の簡単な読み取りにしました");
    } finally {
      setBusy(false);
    }
  };

  const copyPrompt = async (win: Window) => {
    const ok = await copyText(win, buildPrompt(memo, buildMemoContext(data, today), true));
    setCopied(ok);
    setWarning(ok ? null : "コピーできませんでした。もう一度「依頼文をコピー」を押してください");
    setPasting(true);
  };

  const readAnswer = async (text: string) => {
    setAnswer(text);
    const r = readPastedAnswer(text);
    if (!r.ok) {
      setWarning(r.error);
      return;
    }
    setBusy(true);
    // Gemini を使っている間に、ほかの PC で変わっていることがある
    const context = buildMemoContext((await refresh()) ?? data, today);
    const plan = sanitizePlan(r.answer, context);
    const skip = sanitizeSkipped(r.answer);
    setBusy(false);
    if (plan.length === 0 && skip.length === 0) {
      setWarning("答えに1件も入っていません。メモの内容を確かめてください");
      return;
    }
    setItems(plan);
    setSkipped(skip);
    setEngine("chat");
    setWarning(null);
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

  const patchTask = (key: string, taskKey: string, p: Partial<MemoTaskPlan>) =>
    setItems((cur) => (cur ?? []).map((it) => (it.key === key ? { ...it, tasks: it.tasks.map((t) => (t.key === taskKey ? { ...t, ...p } : t)) } : it)));

  const apply = () => {
    if (!items) return;
    // 件数はいまのデータで数えておく（反映そのものは update の中で行う）
    const preview = applyMemoPlan(data, items, today);
    if (!update((d, now) => applyMemoPlan(d, reconcilePlan(items, d), now).data)) {
      setWarning("つながっていないため、反映できませんでした。つながってから、もう一度押してください");
      return;
    }
    // 反映しなかった行はメモに残す。窓は開いたままにして、続けて書けるようにする
    const rest = [...new Set([...items.filter((i) => !i.include).map((i) => i.source_line), ...skipped.map((s) => s.text)])];
    setMemo(rest.join("\n"));
    setItems(null);
    setEngine(null);
    setWarning(null);
    setPasting(false);
    setAnswer("");
    const text = `新規 ${preview.created}件・変更 ${preview.updated}件${preview.tasks ? `・子タスク ${preview.tasks}件` : ""}を反映しました${rest.length ? `（残り ${rest.length}件はメモに残しました）` : ""}`;
    notify(text);
    if (pip.pip) setResult(text);
  };

  const popOut = async () => {
    if (!(await pip.open(rect.w, rect.h))) notify("別窓を開けませんでした。Chrome か Edge で、もう一度お試しください");
  };

  if (!visible) return null;
  const included = items?.filter((i) => i.include).length ?? 0;

  const step = items ? `${engine === "chat" ? "③" : "②"} 反映前の確認` : pasting ? "② Gemini の答えを貼る" : "① メモを書く";

  const content = (
    <>
      {!items && pasting && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
          <ol className="shrink-0 list-decimal space-y-1 pl-5 text-[12px]">
            <li>
              {copied ? <b className="text-health-green">依頼文をコピーしました。</b> : null}
              <a href="https://gemini.google.com/app" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-[#2c5ea8] underline">
                Gemini を開く
                <ExternalLink size={12} aria-hidden />
              </a>
              （<b>会社のアカウント</b>で）
            </li>
            <li>依頼文を貼って送る</li>
            <li>返ってきた答えをコピーして、下に貼る</li>
          </ol>
          <textarea
            autoFocus
            aria-label="Gemini の答え"
            className="input min-h-16 flex-1 resize-none font-mono text-[12px]"
            placeholder="ここに貼ると、そのまま確認画面に進みます"
            value={answer}
            readOnly={busy}
            onChange={(e) => setAnswer(e.target.value)}
            onPaste={(e) => {
              e.preventDefault();
              void readAnswer(e.clipboardData.getData("text"));
            }}
          />
          {warning && <p role="alert" className="shrink-0 text-[11px] font-bold text-health-red">{warning}</p>}
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              onClick={() => {
                setPasting(false);
                setWarning(null);
              }}
            >
              ← メモに戻る
            </Button>
            <CopyButton label="もう一度コピー" onCopy={copyPrompt} />
            <Button variant="primary" className="ml-auto" disabled={!answer.trim() || busy} onClick={() => void readAnswer(answer)}>
              確認に進む
            </Button>
          </div>
        </div>
      )}

      {!items && !pasting && (
        <div className="flex min-h-0 flex-1 flex-col p-3">
          <textarea
            autoFocus={focusOnOpen}
            aria-label="メモ"
            className="input min-h-0 flex-1 resize-none font-mono text-[13px]"
            placeholder={`話し言葉の文章でも、箇条書きでも大丈夫です\n\n${EXAMPLE}`}
            value={memo}
            readOnly={busy}
            onChange={(e) => setMemo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || busy || !memo.trim()) return;
              if (aiReady) void organize();
              else void copyPrompt(e.currentTarget.ownerDocument.defaultView ?? window);
            }}
          />
          {aiReady === false && (
            <p className="mt-2 shrink-0 text-[11px] text-ink-muted">
              文章は Gemini に整理してもらいます（コピーして貼るだけ）。1行に1件の短い箇条書きなら「AI を使わずに読む」でも大丈夫です。
            </p>
          )}
          <div className="mt-2 flex shrink-0 flex-wrap items-center gap-2">
            {result ? (
              <span role="status" className="text-[11px] font-bold text-health-green">{result}</span>
            ) : memo ? (
              <span className="text-[11px] text-ink-muted">自動で保存しています</span>
            ) : (
              <Button size="sm" variant="plain" onClick={() => setMemo(EXAMPLE)}>
                例を入れる
              </Button>
            )}
            {aiReady ? (
              <Button variant="primary" className="ml-auto" onClick={organize} disabled={!memo.trim() || busy} title="⌘/Ctrl + Enter でも整理できます">
                <WandSparkles size={14} />
                {busy ? "整理しています…" : "AIで整理する"}
              </Button>
            ) : (
              <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
                <Button onClick={organize} disabled={!memo.trim() || busy}>
                  {busy ? "読んでいます…" : "AI を使わずに読む"}
                </Button>
                <CopyButton primary label="Gemini への依頼文をコピー" disabled={!memo.trim() || busy} onCopy={copyPrompt} />
              </span>
            )}
          </div>
        </div>
      )}

      {items && (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px]">
              {engine && <span className={cx("rounded px-2 py-0.5 font-bold", engine === "fallback" ? "bg-health-yellow-bg" : "bg-surface-sub")}>{ENGINE_LABEL[engine]}</span>}
              {warning && <span className="font-bold text-health-yellow">{warning}</span>}
            </div>
            <ul className="space-y-2">
              {items.map((it) => {
                const targets =
                  it.kind === "project"
                    ? data.initiatives.map((i) => ({ id: i.initiative_id, title: i.title }))
                    : data.milestones.map((m) => ({ id: m.milestone_id, title: m.title }));
                return (
                  <li key={it.key} className={cx("rounded-md border border-line p-2.5", !it.include && "opacity-45")}>
                    <label className="mb-2 flex items-start gap-2 text-[12px]">
                      <input type="checkbox" className="mt-0.5" checked={it.include} onChange={(e) => patch(it.key, { include: e.target.checked })} />
                      <span className="min-w-0 break-words text-ink-muted">
                        {it.source_line}
                        {it.note && <span className="ml-2 font-bold text-health-yellow">※ {it.note}</span>}
                      </span>
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <Field label="名前" className="grow-[3] basis-56">
                        <input
                          className="input input-sm"
                          value={it.title}
                          disabled={it.action === "update"}
                          title={it.action === "update" ? "既存の変更では名前は変えません（日付・カテゴリー・レーンを変えます）" : undefined}
                          onChange={(e) => patch(it.key, { title: e.target.value })}
                        />
                      </Field>
                      <Field label="区分" className="grow basis-32">
                        <select
                          className={cx("input input-sm font-bold", it.action === "create" ? "text-health-green" : "text-[#2c5ea8]")}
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
                      </Field>
                      <Field label="種別" className="grow basis-32">
                        <select className="input input-sm" value={it.kind} onChange={(e) => patch(it.key, { kind: e.target.value as MemoPlanItem["kind"] })}>
                          <option value="project">プロジェクト</option>
                          <option value="milestone">◆ マイルストーン</option>
                        </select>
                      </Field>
                      <Field label="カテゴリー" className="grow basis-32">
                        <select className="input input-sm" value={it.category_id} onChange={(e) => patch(it.key, { category_id: e.target.value })}>
                          {sortedCategories(data).map((c) => (
                            <option key={c.category_id} value={c.category_id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      {it.kind === "project" && (
                        <Field label="レーン" className="grow basis-32">
                          <select className="input input-sm" value={it.lane_id} onChange={(e) => patch(it.key, { lane_id: e.target.value })}>
                            {lanesOf(data, it.category_id).map((l) => (
                              <option key={l.lane_id} value={l.lane_id}>
                                {l.name}
                              </option>
                            ))}
                          </select>
                        </Field>
                      )}
                      <Field label={it.kind === "milestone" ? "日付" : "開始日"} className="grow basis-32">
                        <input type="date" className="input input-sm" value={it.start_date} onChange={(e) => e.target.value && patch(it.key, { start_date: e.target.value })} />
                      </Field>
                      {it.kind === "project" && (
                        <Field label="終了日" className="grow basis-32">
                          <input
                            type="date"
                            className="input input-sm"
                            value={it.end_date}
                            min={it.start_date}
                            onChange={(e) => e.target.value && patch(it.key, { end_date: e.target.value })}
                          />
                        </Field>
                      )}
                      {it.kind === "project" && (
                        <Field label="ボール保持者" className="grow basis-32">
                          <HolderSelect data={data} value={it.ball_holder_id} empty={it.action === "update" ? "変えない" : "未設定"} onChange={(id) => patch(it.key, { ball_holder_id: id })} />
                        </Field>
                      )}
                    </div>
                    {it.kind === "project" && it.tasks.length > 0 && (
                      <div className="mt-2.5 border-t border-line pt-2">
                        <p className="mb-1.5 text-[11px] font-bold">{it.action === "update" ? "足す子タスク" : "子タスク"}（{it.tasks.filter((t) => t.include).length}件）</p>
                        <ul className="space-y-2">
                          {it.tasks.map((t) => (
                            <li key={t.key} className={cx("flex items-start gap-2", !t.include && "opacity-45")}>
                              <input
                                type="checkbox"
                                className="mt-5"
                                aria-label={`子タスク「${t.title}」を入れる`}
                                checked={t.include}
                                onChange={(e) => patchTask(it.key, t.key, { include: e.target.checked })}
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap gap-2">
                                  <Field label="子タスク名" className="grow-[3] basis-44">
                                    <input className="input input-sm" value={t.title} onChange={(e) => patchTask(it.key, t.key, { title: e.target.value })} />
                                  </Field>
                                  <Field label="ボール保持者" className="grow basis-28">
                                    <HolderSelect data={data} value={t.ball_holder_id} empty="未設定" onChange={(id) => patchTask(it.key, t.key, { ball_holder_id: id })} />
                                  </Field>
                                  <Field label="開始日" className="grow basis-32">
                                    <input type="date" className="input input-sm" value={t.start_date ?? ""} onChange={(e) => patchTask(it.key, t.key, { start_date: e.target.value || null })} />
                                  </Field>
                                  <Field label="期限" className="grow basis-32">
                                    <input type="date" className="input input-sm" value={t.due_date ?? ""} min={t.start_date ?? undefined} onChange={(e) => patchTask(it.key, t.key, { due_date: e.target.value || null })} />
                                  </Field>
                                </div>
                                <TaskDatesWarning task={t} />
                                {t.note && <p className="mt-1 text-[11px] font-bold text-health-yellow">※ {t.note}</p>}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {skipped.length > 0 && (
              <div className="mt-3 rounded-md bg-surface-sub p-2.5 text-[11px]">
                <p className="font-bold">入れなかった文（{skipped.length}件。反映した後もメモに残ります）</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-ink-muted">
                  {skipped.map((s, i) => (
                    <li key={i}>
                      {s.text}（{SKIP_LABEL[s.reason]}）
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2 border-t border-line p-3">
            <Button
              onClick={() => {
                setItems(null);
                setEngine(null);
                setWarning(null);
              }}
            >
              ← メモに戻る
            </Button>
            <Button variant="primary" className="ml-auto" onClick={apply} disabled={included === 0}>
              {included === items.length ? "すべて反映" : "選んだものを反映"}（{included}件）
            </Button>
          </div>
        </>
      )}
    </>
  );

  if (pip.pip) {
    return createPortal(
      <section aria-label="メモから一括更新" className="flex h-screen flex-col bg-surface">
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line bg-surface-sub pl-3 pr-1.5">
          <WandSparkles size={15} className="shrink-0 text-accent" aria-hidden />
          <span className="flex-1 truncate text-[11px] text-ink-muted">{step}</span>
          <Button size="sm" variant="plain" onClick={pip.close}>
            <SquareArrowDownRight size={13} aria-hidden />
            画面の中に戻す
          </Button>
        </div>
        {content}
      </section>,
      pip.pip.document.body,
    );
  }

  return (
    <section
      role="dialog"
      aria-label="メモから一括更新"
      // たたんだときは、どこにあるか見失わないように黒い帯にする
      className={cx("fixed z-50 flex flex-col rounded-xl border shadow-2xl", win.minimized ? "border-ink bg-ink" : "border-line bg-surface")}
      style={{ left: rect.x, top: rect.y, width: rect.w, height: win.minimized ? BAR_H : rect.h }}
      // メモの中で Esc（変換の取り消しなど）を押しても、後ろのドロワーが閉じないようにする
      onKeyDown={(e) => e.key === "Escape" && e.stopPropagation()}
    >
      <div
        role="group"
        tabIndex={0}
        aria-label="メモの窓を動かす（矢印で移動、Shift＋矢印で大きさ）"
        title="つかんで動かせます。ダブルクリックでたたみます"
        className={cx("flex shrink-0 cursor-move touch-none select-none items-center gap-2 rounded-t-xl pl-3 pr-1.5", win.minimized ? "rounded-b-xl bg-ink text-white" : "border-b border-line bg-surface-sub")}
        style={{ height: BAR_H - 2 }}
        onKeyDown={onBarKey}
        onDoubleClick={(e) => !(e.target as HTMLElement).closest("button") && onChange({ minimized: !win.minimized })}
        {...grabProps(null)}
      >
        <WandSparkles size={15} className="shrink-0 text-accent" aria-hidden />
        <h2 className="truncate text-[13px] font-bold">メモから一括更新</h2>
        <span className={cx("flex-1 truncate text-[11px]", win.minimized ? "text-white/75" : "text-ink-muted")}>{step}</span>
        {pip.supported && (
          <button type="button" onClick={popOut} className={cx("rounded p-1.5", win.minimized ? "text-white hover:bg-white/20" : "text-ink-muted hover:bg-line")} aria-label="別窓で出す" title="別窓で出す（ほかのタブやアプリの上にも出ます）">
            <PictureInPicture2 size={14} />
          </button>
        )}
        <button type="button" onClick={() => onChange({ minimized: !win.minimized })} className={cx("rounded p-1.5", win.minimized ? "text-white hover:bg-white/20" : "text-ink-muted hover:bg-line")} aria-label={win.minimized ? "元の大きさに戻す" : "たたむ"} title={win.minimized ? "元の大きさに戻す" : "たたむ"}>
          {win.minimized ? <Maximize2 size={14} /> : <Minus size={14} />}
        </button>
        <button type="button" onClick={() => onChange({ open: false })} className={cx("rounded p-1.5", win.minimized ? "text-white hover:bg-white/20" : "text-ink-muted hover:bg-line")} aria-label="閉じる" title="閉じる（書きかけのメモは残ります）">
          <X size={14} />
        </button>
      </div>

      {!win.minimized && content}

      {!win.minimized && EDGES.map(({ edge, className }) => <div key={edge} aria-hidden data-edge={edge} className={cx("absolute touch-none", className)} {...grabProps(edge)} />)}
    </section>
  );
}
