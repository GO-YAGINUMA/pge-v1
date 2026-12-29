"use client";

/**
 * データの持ち回り。localStorage から読み、変えるたびに保存する（lib/storage.ts）。
 * 画面からの変更は update(ops の関数) で行う。別のタブで変えた分も取り込む。
 * サーバーではデータを持たない（null）ので、読み込むまでは「読み込んでいます」を出す。
 */
import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { nowJst, todayJst } from "@/lib/dates";
import { STORAGE_KEY, loadData, parseImport, saveData } from "@/lib/storage";
import type { PgeData } from "@/lib/types";

// ─── ブラウザの中の入れ物（1つだけ） ─────────────────────────────

let current: PgeData | null = null;
let saveFailed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function ensureLoaded(): PgeData {
  if (!current) {
    current = loadData();
    saveFailed = !saveData(current);
  }
  return current;
}

function setCurrent(next: PgeData) {
  current = { ...next, saved_at: nowJst() };
  saveFailed = !saveData(current);
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY || !e.newValue) return;
    const parsed = parseImport(e.newValue);
    if (parsed.ok) {
      current = parsed.data;
      emit();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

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
  update: (fn: (data: PgeData, now: string) => PgeData) => void;
  /** データを丸ごと入れ替える（取り込み・初期化） */
  replace: (data: PgeData) => void;
  /** 画面の下のお知らせ。undo を渡すと「元に戻す」を付ける */
  notify: (text: string, undo?: () => void) => void;
  saveError: boolean;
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

export function DataStoreProvider({ children }: { children: ReactNode }) {
  const data = useSyncExternalStore(subscribe, ensureLoaded, () => null);
  const today = useSyncExternalStore(subscribeClock, () => todayJst(), () => "");
  const saveError = useSyncExternalStore(subscribe, () => saveFailed, () => false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const update = useCallback((fn: (d: PgeData, now: string) => PgeData) => setCurrent(fn(ensureLoaded(), nowJst())), []);
  const replace = useCallback((next: PgeData) => setCurrent(next), []);
  const notify = useCallback((text: string, undo?: () => void) => {
    const id = ++toastSeq;
    setToasts((t) => [...t, { id, text, undo }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), undo ? 8000 : 3500);
  }, []);

  const value = useMemo(
    () => (data && today ? { data, today, update, replace, notify, saveError } : null),
    [data, today, update, replace, notify, saveError],
  );

  if (!value) {
    return <div className="flex min-h-screen items-center justify-center text-sm text-ink-muted">読み込んでいます…</div>;
  }

  return (
    <StoreContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-5 left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-2">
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
