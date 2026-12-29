"use client";

/** 変更理由のドロップダウン。選んだらすぐ保存する。「その他」などは、一言を書いてから保存できる（書かなくてもよい） */
import { useState } from "react";
import { useStore } from "@/components/store/DataStore";
import { Button, cx } from "@/components/ui";
import { sortedReasons } from "@/lib/ops";

export function ReasonPicker({
  logIds,
  reason,
  note,
  quiet,
  onDone,
}: {
  /** 理由を付ける変更ログの行 */
  logIds: number[];
  reason: string | null;
  note: string;
  /** 変更ログの行の中で使う（小さく出す） */
  quiet?: boolean;
  onDone?: (reason: string | null) => void;
}) {
  const { data, setReason } = useStore();
  const options = sortedReasons(data);
  const [picked, setPicked] = useState(reason ?? "");
  const [text, setText] = useState(note);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const withNote = options.some((r) => r.name === picked && r.has_note) || (!!note && picked === reason);
  const unsaved = picked !== (reason ?? "") || text.trim() !== note;

  const save = async (name: string, memo: string) => {
    setBusy(true);
    const failed = await setReason(logIds, name || null, memo.trim());
    setBusy(false);
    setError(failed);
    if (!failed) onDone?.(name || null);
  };
  const choose = (name: string) => {
    setPicked(name);
    setText("");
    setError(null);
    if (!options.some((r) => r.name === name && r.has_note)) void save(name, "");
  };

  return (
    <>
      <select
        aria-label="変更理由"
        disabled={busy}
        className={cx("input input-sm w-auto max-w-full", quiet && !picked && "border-dashed text-ink-muted")}
        value={picked}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="">{quiet ? "理由なし" : "変更理由を選ぶ"}</option>
        {/* 選択肢から消した・名前を変えた理由も、記録したときの名前で出す */}
        {picked && !options.some((r) => r.name === picked) && <option value={picked}>{picked}</option>}
        {options.map((r) => (
          <option key={r.reason_id} value={r.name}>
            {r.name}
          </option>
        ))}
      </select>
      {withNote && (
        <>
          <input
            aria-label="理由の一言"
            autoFocus={unsaved}
            maxLength={200}
            disabled={busy}
            className="input input-sm w-52"
            placeholder="一言（書かなくてもよい）"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && void save(picked, text)}
          />
          {unsaved && (
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void save(picked, text)}>
              保存
            </Button>
          )}
        </>
      )}
      {error && <span role="alert" className="text-[11px] font-bold text-health-red">{error}</span>}
    </>
  );
}
