"use client";

/**
 * データの持ち回り。開いたときに読み、変えるたびに保存する（通信は lib/storage.ts、そろえ方は lib/sync.ts）。
 * 画面からの変更は update(ops の関数) で行う。画面に戻ったときは読み直す。
 * つながらないとき・保存に失敗したときは見るだけにし、画面の下に知らせを出す。
 */
import { CloudOff, RefreshCw } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { FirstRun } from "@/components/store/FirstRun";
import { Button, EditableContext, cx } from "@/components/ui";
import { todayJst } from "@/lib/dates";
import { remote, saveReason } from "@/lib/storage";
import { SyncStore, type SavedListener, type SyncState } from "@/lib/sync";
import type { PgeData } from "@/lib/types";

/** ブラウザの中の入れ物（1つだけ） */
const store = new SyncStore(remote);
const SERVER_STATE: SyncState = { phase: "loading", data: null, offline: null, saving: false, saveError: null };

/** つながらない間、つながったかを確かめる間隔 */
const RETRY_MS = 10_000;
/** 画面に戻ったときの読み直しを、続けて行わない間隔 */
const REFRESH_GAP_MS = 3_000;

// 今日（1分ごとに見直す）
function subscribeClock(listener: () => void) {
  const t = window.setInterval(listener, 60_000);
  return () => window.clearInterval(t);
}

// ─── React から使う ─────────────────────────────

interface StoreValue {
  data: PgeData;
  /** 今日（日本時間） */
  today: string;
  /** 変更を入れる。fn には今の日時（最終更新日に入れる）を渡す */
  /** 見るだけのときは受け付けず、知らせを出して false を返す */
  update: (fn: (data: PgeData, now: string) => PgeData) => boolean;
  /** データを丸ごと入れ替える（取り込み・初期化）。失敗したら理由を返す */
  replace: (data: PgeData) => Promise<string | null>;
  /** 読み直して、最新のデータを返す */
  refresh: () => Promise<PgeData | null>;
  /** 画面の下のお知らせ。undo を渡すと「元に戻す」を付ける */
  notify: (text: string, undo?: () => void) => void;
  status: "saved" | "saving" | "offline" | "unsaved";
  /** 1回保存するたびに呼ぶ。返り値で解除 */
  onSaved: (listener: SavedListener) => () => void;
  /** 変更ログに理由を付ける（null なら外す）。失敗したら理由を返す */
  setReason: (logIds: number[], reason: string | null, note?: string) => Promise<string | null>;
  /** 理由を付けるたびに増える（変更ログの読み直しに使う） */
  reasonStamp: number;
}

const StoreContext = createContext<StoreValue | null>(null);

export function useStore(): StoreValue {
  const v = useContext(StoreContext);
  if (!v) throw new Error("DataStoreProvider の外では使えません");
  return v;
}

interface Toast {
  id: number;
  text: string;
  undo?: () => void;
}
let toastSeq = 0;

export function DataStoreProvider({ children, dock }: { children: ReactNode; /** 画面の下、お知らせの上に出すもの */ dock?: ReactNode }) {
  const { data, phase, offline, saving, saveError } = useSyncExternalStore(store.subscribe, store.getState, () => SERVER_STATE);
  const today = useSyncExternalStore(subscribeClock, () => todayJst(), () => "");
  const [toasts, setToasts] = useState<Toast[]>([]);

  const notify = useCallback((text: string, undo?: () => void) => {
    const id = ++toastSeq;
    setToasts((t) => [...t, { id, text, undo }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), undo ? 8000 : 3500);
  }, []);

  const update = useCallback(
    (fn: (d: PgeData, now: string) => PgeData) => {
      const ok = store.update(fn);
      if (!ok) notify(store.getState().saveError ? "先に、保存できていない変更をどうするか選んでください" : "つながっていないため、変更できません");
      return ok;
    },
    [notify],
  );

  const [reasonStamp, setReasonStamp] = useState(0);
  const setReason = useCallback(async (logIds: number[], reason: string | null, note = "") => {
    try {
      await saveReason(logIds, reason, note);
      setReasonStamp((n) => n + 1);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "変更理由を保存できませんでした";
    }
  }, []);

  // 開いたとき・画面に戻ったとき・つながったときに読み直す
  useEffect(() => {
    let last = 0;
    const refresh = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < REFRESH_GAP_MS) return;
      last = Date.now();
      void store.refresh();
    };
    const onOnline = () => void store.refresh();
    const onLeave = (e: BeforeUnloadEvent) => {
      if (store.dirty) e.preventDefault();
    };
    void store.refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", store.markOffline);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", store.markOffline);
      window.removeEventListener("beforeunload", onLeave);
    };
  }, []);

  useEffect(() => {
    if (offline === null) return;
    const t = window.setInterval(() => void store.refresh(), RETRY_MS);
    return () => window.clearInterval(t);
  }, [offline]);

  const status = saveError ? "unsaved" : offline ? "offline" : saving ? "saving" : "saved";
  const value = useMemo(
    () => (data && today ? { data, today, update, replace: store.replace, refresh: store.refresh, notify, status, onSaved: store.onSaved, setReason, reasonStamp } as const : null),
    [data, today, update, notify, status, setReason, reasonStamp],
  );

  if (phase === "load_failed") {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-4 px-6 text-center">
        <CloudOff size={32} className="text-ink-muted" aria-hidden />
        <h1 className="text-lg font-bold">データを読み込めませんでした</h1>
        <p role="alert" className="text-[13px] text-ink-muted">{offline}</p>
        <Button variant="primary" onClick={() => void store.refresh()}>
          <RefreshCw size={14} aria-hidden /> もう一度読み込む
        </Button>
      </main>
    );
  }
  if (phase === "empty") return <FirstRun onStart={store.replace} onReload={() => void store.refresh()} />;
  if (!value) {
    return <div className="flex min-h-screen items-center justify-center text-sm text-ink-muted">読み込んでいます…</div>;
  }

  const blocked = !!saveError || !!offline;
  return (
    <StoreContext.Provider value={value}>
      <EditableContext.Provider value={!blocked}>{children}</EditableContext.Provider>
      {blocked && (
        <div
          role="alert"
          className={cx(
            "fixed bottom-5 left-4 z-[55] w-[34rem] max-w-[calc(100vw-2rem)] rounded-lg border-2 bg-surface p-3 shadow-2xl md:left-[17rem]",
            saveError ? "border-health-red" : "border-health-yellow",
          )}
        >
          <p className={cx("flex items-center gap-1.5 text-[13px] font-bold", saveError ? "text-health-red" : "text-health-yellow")}>
            <CloudOff size={15} aria-hidden />
            {saveError ? "直前の変更を保存できていません" : "つながっていないため、変更できません（見るだけ）"}
          </p>
          <p className="mt-1 text-[12px]">
            {saveError ?? offline}
            {!saveError && "。つながったら、自動で元に戻ります。"}
          </p>
          {saveError && (
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="primary" disabled={saving} onClick={() => void store.retrySave()}>
                {saving ? "保存しています…" : "もう一度保存する"}
              </Button>
              <Button
                size="sm"
                disabled={saving}
                onClick={() => window.confirm("保存できていない変更をやめて、保存済みのデータに戻します。よろしいですか？") && void store.discard()}
              >
                この変更をやめる
              </Button>
            </div>
          )}
        </div>
      )}
      <div className={cx("pointer-events-none fixed left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-2", blocked ? "bottom-40" : "bottom-5")}>
        {dock}
        {toasts.map((t) => (
          <div key={t.id} role="status" className="rounded-full bg-ink px-4 py-2 text-sm text-white shadow-lg">
            {t.text}
            {t.undo && (
              <button
                type="button"
                className="pointer-events-auto ml-3 font-bold text-accent underline underline-offset-2"
                onClick={() => {
                  t.undo?.();
                  setToasts((cur) => cur.filter((x) => x.id !== t.id));
                }}
              >
                元に戻す
              </button>
            )}
          </div>
        ))}
      </div>
    </StoreContext.Provider>
  );
}
