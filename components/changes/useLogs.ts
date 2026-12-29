"use client";

/** 変更ログを読む。画面で何かを変えて保存が終わるたびに読み直す */
import { useCallback, useEffect, useState } from "react";
import { useStore } from "@/components/store/DataStore";
import type { ChangeLog } from "@/lib/change-log";
import { loadLogs } from "@/lib/storage";

interface LogsState {
  logs: ChangeLog[] | null;
  more: boolean;
  error: string | null;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "変更ログを読み込めませんでした");

export function useLogs(pageSize: number, initiativeId?: string) {
  const { data, status, reasonStamp } = useStore();
  const [state, setState] = useState<LogsState>({ logs: null, more: false, error: null });
  const [limit, setLimit] = useState(pageSize);
  const savedAt = data.saved_at;

  useEffect(() => {
    if (status !== "saved") return;
    let live = true;
    loadLogs({ initiativeId, limit }).then(
      (r) => live && setState({ ...r, error: null }),
      (e: unknown) => live && setState((s) => ({ ...s, error: messageOf(e) })),
    );
    return () => {
      live = false;
    };
  }, [initiativeId, limit, savedAt, status, reasonStamp]);

  /** さらに前の変更も読む（1度に読めるのは 1000件まで。それより前は続きとして足す） */
  const loadMore = useCallback(async () => {
    if (limit + pageSize <= 1000) {
      setLimit(limit + pageSize);
      return;
    }
    try {
      const r = await loadLogs({ initiativeId, before: state.logs?.at(-1)?.log_id, limit: pageSize });
      setState((s) => ({ logs: [...(s.logs ?? []), ...r.logs], more: r.more, error: null }));
    } catch (e) {
      setState((s) => ({ ...s, error: messageOf(e) }));
    }
  }, [initiativeId, limit, pageSize, state.logs]);

  return { ...state, loadMore };
}
