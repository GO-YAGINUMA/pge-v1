"use client";

import { ReasonPicker } from "@/components/changes/ReasonPicker";
import { cx } from "@/components/ui";
import { describeLog, fmtLogTime, type ChangeLog, type FieldChange } from "@/lib/change-log";
import { needsReason } from "@/lib/reasons";

/** 変更ログの1行：いつ・何を・どう変えたか */
export function LogRow({ log, today, project, onOpen }: { log: ChangeLog; today: string; /** 「新しい順」のときだけ出す親の名前 */ project?: string; onOpen?: () => void }) {
  const t = describeLog(log);
  return (
    <li className="flex gap-3 px-3 py-2 text-[12px] leading-relaxed">
      <time dateTime={log.at} className="w-[84px] shrink-0 whitespace-nowrap tabular-nums text-ink-muted">
        {fmtLogTime(log.at, today)}
      </time>
      <div className="min-w-0 flex-1 break-words">
        {project &&
          (onOpen ? (
            <button type="button" onClick={onOpen} className="mr-2 text-left font-bold hover:underline">
              {project}
            </button>
          ) : (
            <span className="mr-2 font-bold">{project}</span>
          ))}
        {t.target && <span className="mr-2">{t.target}</span>}
        {t.event && <span className={cx(log.action === "delete" && "font-bold text-health-red", log.action === "insert" && "font-bold text-health-green")}>{t.event}</span>}
        {t.fields.map((f) => (
          <Change key={f.label} f={f} />
        ))}
        {(needsReason(log) || log.reason) && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-ink-muted">理由</span>
            <ReasonPicker key={`${log.reason} ${log.reason_note}`} logIds={[log.log_id]} reason={log.reason} note={log.reason_note ?? ""} quiet />
          </div>
        )}
      </div>
    </li>
  );
}

const LONG = 40;

function Change({ f }: { f: FieldChange }) {
  // メモなどの長い文は、押すと前後の全文を出す
  if (f.before.length > LONG || f.after.length > LONG || f.before.includes("\n") || f.after.includes("\n")) {
    return (
      <details className="mr-3 inline-block max-w-full align-top">
        <summary className="cursor-pointer">
          <span className="text-ink-muted">{f.label}</span> を変更（前後の文を見る）
        </summary>
        <div className="my-1 space-y-1 rounded bg-surface-sub p-2">
          <p className="whitespace-pre-wrap text-ink-muted">変更前：{f.before}</p>
          <p className="whitespace-pre-wrap">変更後：{f.after}</p>
        </div>
      </details>
    );
  }
  return (
    <span className="mr-3 inline-block">
      <span className="text-ink-muted">{f.label}</span> {f.before} <span aria-label="から">→</span> <b>{f.after}</b>
    </span>
  );
}
