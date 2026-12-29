"use client";

/** 保存先が空のときだけ出す画面：いまあるデータを移すか、初期データで始める */
import { Database, FileUp, RefreshCw, Sprout } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui";
import { nowJst } from "@/lib/dates";
import { buildSeed } from "@/lib/seed";
import { loadBrowserData, parseImport } from "@/lib/storage";
import type { PgeData } from "@/lib/types";

const counts = (d: PgeData) => `親プロジェクト ${d.initiatives.length}件・タスク ${d.initiative_tasks.length}件・マイルストーン ${d.milestones.length}件`;

export function FirstRun({ onStart, onReload }: { onStart: (d: PgeData) => Promise<string | null>; onReload: () => void }) {
  const [browser] = useState(loadBrowserData);
  const [picked, setPicked] = useState<{ name: string; data: PgeData } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const start = async (d: PgeData) => {
    setBusy(true);
    setError(await onStart(d));
    setBusy(false);
  };
  const onFile = async (file: File) => {
    const r = parseImport(await file.text());
    setPicked(r.ok ? { name: file.name, data: r.data } : null);
    setError(r.ok ? null : `「${file.name}」は取り込めません：${r.error}`);
  };

  return (
    <main className="mx-auto max-w-2xl px-6 py-14">
      <h1 className="text-xl font-bold">データを入れて始めます</h1>
      <p className="mt-2 text-[13px] text-ink-muted">保存先はまだ空です。ここで入れたデータは、どの PC からも同じように使えます。</p>

      <div className="mt-6 space-y-3">
        <section className="rounded-lg border border-line bg-surface p-4">
          <h2 className="flex items-center gap-2 text-[14px] font-bold">
            <FileUp size={16} aria-hidden /> 控えの JSON を取り込む
          </h2>
          {picked && (
            <p className="mt-2 text-[12px]">
              <b>{picked.name}</b>
              <br />
              {counts(picked.data)}（最終保存 {picked.data.saved_at.slice(0, 16).replace("T", " ")}）
            </p>
          )}
          <div className="mt-3 flex gap-2">
            <Button disabled={busy} onClick={() => fileRef.current?.click()}>
              {picked ? "別のファイルを選ぶ" : "ファイルを選ぶ"}
            </Button>
            {picked && (
              <Button variant="primary" disabled={busy} onClick={() => start(picked.data)}>
                この内容で始める
              </Button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onFile(f);
              e.target.value = "";
            }}
          />
        </section>

        {browser && (
          <section className="rounded-lg border border-line bg-surface p-4">
            <h2 className="flex items-center gap-2 text-[14px] font-bold">
              <Database size={16} aria-hidden /> このブラウザに残っているデータを移す
            </h2>
            <p className="mt-2 text-[12px]">
              {counts(browser)}（最終保存 {browser.saved_at.slice(0, 16).replace("T", " ")}）
            </p>
            <p className="mt-1 text-[11px] text-ink-muted">控えを取った後に変えた分も入ります。移した後も、このブラウザのデータは予備として残します。</p>
            <Button className="mt-3" disabled={busy} onClick={() => start(browser)}>
              このデータで始める
            </Button>
          </section>
        )}

        <section className="rounded-lg border border-line bg-surface p-4">
          <h2 className="flex items-center gap-2 text-[14px] font-bold">
            <Sprout size={16} aria-hidden /> 初期データで始める
          </h2>
          <p className="mt-2 text-[12px] text-ink-muted">2027年1〜5月のプリセットを入れます。これまでのデータは入りません。</p>
          <Button className="mt-3" disabled={busy} onClick={() => start(buildSeed(nowJst()))}>
            初期データで始める
          </Button>
        </section>
      </div>

      {error && <p role="alert" className="mt-4 text-[13px] font-bold text-health-red">{error}</p>}
      <Button variant="plain" className="mt-4" disabled={busy} onClick={onReload}>
        <RefreshCw size={13} aria-hidden /> ほかの PC で入れたときは、読み直す
      </Button>
    </main>
  );
}
