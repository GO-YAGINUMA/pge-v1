"use client";

import { LogRow } from "@/components/changes/LogRow";
import { useLogs } from "@/components/changes/useLogs";
import { useStore } from "@/components/store/DataStore";
import { Button, SectionTitle } from "@/components/ui";

/** 詳細ドロワーの「変更の履歴」：このプロジェクトと、中のタスクの変更 */
export function InitiativeHistory({ initiativeId }: { initiativeId: string }) {
  const { today } = useStore();
  const { logs, more, error, loadMore } = useLogs(10, initiativeId);
  return (
    <section>
      <SectionTitle>変更の履歴</SectionTitle>
      {error && <p role="alert" className="mb-2 text-[12px] text-health-red">{error}</p>}
      {!logs && !error && <p className="text-[12px] text-ink-muted">読み込んでいます…</p>}
      {logs?.length === 0 && <p className="text-[12px] text-ink-muted">記録された変更はまだありません。</p>}
      {!!logs?.length && (
        <ul className="divide-y divide-line rounded-md border border-line">
          {logs.map((l) => (
            <LogRow key={l.log_id} log={l} today={today} />
          ))}
        </ul>
      )}
      {more && (
        <Button size="sm" variant="plain" className="mt-1" onClick={() => void loadMore()}>
          以前の変更も見る
        </Button>
      )}
    </section>
  );
}
