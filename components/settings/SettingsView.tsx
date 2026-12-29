"use client";

/**
 * 設定・マスタ管理（/settings）：カテゴリー・レーン・メンバー・滞留の判定ルールの編集と、JSON の書き出し・取り込み。
 */
import { ChevronDown, ChevronUp, Download, RotateCcw, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { useStore } from "@/components/store/DataStore";
import { Button, CommitInput, SectionTitle } from "@/components/ui";
import { nowJst, todayJst } from "@/lib/dates";
import {
  addCategory,
  addLane,
  addMember,
  addReason,
  categoryInUse,
  deleteCategory,
  deleteLane,
  deleteMember,
  deleteReason,
  laneInUse,
  memberInUse,
  moveLane,
  moveReason,
  sortedReasons,
  updateCategory,
  updateLane,
  updateMember,
  updateReason,
} from "@/lib/ops";
import { buildSeed } from "@/lib/seed";
import { exportJson, parseImport } from "@/lib/storage";
import { DEFAULT_STALL_RULE, OVERDUE_LABEL, OVERDUE_LEVELS, stallRuleError } from "@/lib/stagnation";
import type { OverdueLevel, PgeData, StallRule } from "@/lib/types";
import { countAlerts, lanesOf, sortedCategories } from "@/lib/view";

export function SettingsView() {
  const { data, update, replace, notify } = useStore();
  const cats = sortedCategories(data);

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-6 py-5">
      <div>
        <h1 className="text-lg font-bold">設定・マスタ管理</h1>
        <p className="text-[12px] text-ink-muted">カテゴリー・レーン・メンバー・滞留の判定ルール・変更理由の編集と、データの書き出し・取り込み</p>
      </div>

      <Card>
        <SectionTitle>カテゴリーとレーン</SectionTitle>
        <p className="mb-3 text-[11px] text-ink-muted">カテゴリーは画面上部のタブになります。レーンはロードマップの行（部門・テーマ）です。使われているものは消せません。</p>
        <div className="space-y-4">
          {cats.map((c, ci) => {
            const inUse = categoryInUse(data, c.category_id);
            return (
              <div key={c.category_id} className="rounded-md border border-line p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="color"
                    aria-label="色"
                    className="h-7 w-9 cursor-pointer rounded border border-line"
                    value={c.color}
                    onChange={(e) => update((d) => updateCategory(d, c.category_id, { color: e.target.value }))}
                  />
                  <CommitInput ariaLabel="タブの名前" className="w-56 font-bold" value={c.name} onCommit={(v) => v.trim() && update((d) => updateCategory(d, c.category_id, { name: v.trim() }))} />
                  <label className="flex items-center gap-1 text-[11px] text-ink-muted">
                    短い名前
                    <CommitInput ariaLabel="短い名前" className="w-28" value={c.short_name} onCommit={(v) => v.trim() && update((d) => updateCategory(d, c.category_id, { short_name: v.trim() }))} />
                  </label>
                  <span className="ml-auto flex">
                    <Button size="sm" variant="plain" disabled={ci === 0} title="左へ" onClick={() => update((d) => swapCategory(d, c.category_id, -1))}>
                      <ChevronUp size={14} />
                    </Button>
                    <Button size="sm" variant="plain" disabled={ci === cats.length - 1} title="右へ" onClick={() => update((d) => swapCategory(d, c.category_id, 1))}>
                      <ChevronDown size={14} />
                    </Button>
                    <Button
                      size="sm"
                      variant="plain"
                      disabled={!!inUse}
                      title={inUse ?? "削除"}
                      onClick={() => window.confirm(`カテゴリー「${c.name}」を削除しますか？`) && update((d) => deleteCategory(d, c.category_id))}
                    >
                      <Trash2 size={13} />
                    </Button>
                  </span>
                </div>
                <ul className="mt-2 space-y-1 pl-10">
                  {lanesOf(data, c.category_id).map((l, li, arr) => {
                    const laneUse = laneInUse(data, l.lane_id);
                    return (
                      <li key={l.lane_id} className="flex items-center gap-2">
                        <span className="text-ink-muted">└</span>
                        <CommitInput ariaLabel="レーンの名前" className="input-sm w-56" value={l.name} onCommit={(v) => v.trim() && update((d) => updateLane(d, l.lane_id, { name: v.trim() }))} />
                        <CommitInput ariaLabel="記号" className="input-sm w-20" placeholder="記号" value={l.code} onCommit={(v) => update((d) => updateLane(d, l.lane_id, { code: v.trim() }))} />
                        <Button size="sm" variant="plain" disabled={li === 0} title="上へ" onClick={() => update((d) => moveLane(d, l.lane_id, -1))}>
                          <ChevronUp size={13} />
                        </Button>
                        <Button size="sm" variant="plain" disabled={li === arr.length - 1} title="下へ" onClick={() => update((d) => moveLane(d, l.lane_id, 1))}>
                          <ChevronDown size={13} />
                        </Button>
                        <Button
                          size="sm"
                          variant="plain"
                          disabled={!!laneUse}
                          title={laneUse ?? "削除"}
                          onClick={() => window.confirm(`レーン「${l.name}」を削除しますか？`) && update((d) => deleteLane(d, l.lane_id))}
                        >
                          <Trash2 size={12} />
                        </Button>
                      </li>
                    );
                  })}
                  <li>
                    <InlineAdd placeholder="＋ レーンを追加" onAdd={(name) => update((d) => addLane(d, c.category_id, name))} />
                  </li>
                </ul>
              </div>
            );
          })}
          <InlineAdd placeholder="＋ カテゴリー（タブ）を追加" onAdd={(name) => update((d) => addCategory(d, name, name, "#5b6b7a"))} />
        </div>
      </Card>

      <Card>
        <SectionTitle>メンバー（ボール保持者）</SectionTitle>
        <p className="mb-3 text-[11px] text-ink-muted">社内の担当者だけを登録します（顧客の個人情報は登録しない）。「自分」はメモから一括更新で作ったもののボール保持者になります。</p>
        <label className="mb-3 flex items-center gap-2 text-[12px]">
          自分
          <select className="input input-sm w-auto" value={data.me_member_id ?? ""} onChange={(e) => update((d) => ({ ...d, me_member_id: e.target.value || null }))}>
            <option value="">未設定</option>
            {data.members.map((m) => (
              <option key={m.member_id} value={m.member_id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <ul className="space-y-1">
          {data.members.map((m) => {
            const use = memberInUse(data, m.member_id);
            return (
              <li key={m.member_id} className="flex items-center gap-2">
                <CommitInput ariaLabel="名前" className="input-sm w-40" value={m.name} onCommit={(v) => v.trim() && update((d) => updateMember(d, m.member_id, { name: v.trim() }))} />
                <CommitInput ariaLabel="所属" className="input-sm w-40" placeholder="所属" value={m.affiliation} onCommit={(v) => update((d) => updateMember(d, m.member_id, { affiliation: v.trim() }))} />
                <Button size="sm" variant="plain" disabled={!!use} title={use ?? "削除"} onClick={() => window.confirm(`「${m.name}」を削除しますか？`) && update((d) => deleteMember(d, m.member_id))}>
                  <Trash2 size={12} />
                </Button>
              </li>
            );
          })}
          <li>
            <InlineAdd placeholder="＋ メンバーを追加" onAdd={(name) => update((d) => addMember(d, name))} />
          </li>
        </ul>
      </Card>

      <StallRuleCard key={JSON.stringify(data.stall_rule)} />

      <Card>
        <SectionTitle>変更理由の選択肢</SectionTitle>
        <p className="mb-3 text-[11px] text-ink-muted">
          日付の変更・「保留」への変更・削除をしたときに、画面の下に出るドロップダウンの中身です（全カテゴリー共通）。名前を変えたり消したりしても、これまでに付けた理由は変更ログにそのまま残ります。
        </p>
        <ul className="space-y-1">
          {sortedReasons(data).map((r, i, arr) => (
            <li key={r.reason_id} className="flex items-center gap-2">
              <CommitInput ariaLabel="変更理由" className="input-sm w-72" value={r.name} onCommit={(v) => v.trim() && update((d) => updateReason(d, r.reason_id, { name: v.trim() }))} />
              <label className="flex items-center gap-1 whitespace-nowrap text-[11px] text-ink-muted">
                <input type="checkbox" checked={r.has_note} onChange={(e) => update((d) => updateReason(d, r.reason_id, { has_note: e.target.checked }))} />
                一言の欄を出す
              </label>
              <Button size="sm" variant="plain" disabled={i === 0} title="上へ" onClick={() => update((d) => moveReason(d, r.reason_id, -1))}>
                <ChevronUp size={13} />
              </Button>
              <Button size="sm" variant="plain" disabled={i === arr.length - 1} title="下へ" onClick={() => update((d) => moveReason(d, r.reason_id, 1))}>
                <ChevronDown size={13} />
              </Button>
              <Button size="sm" variant="plain" title="削除" onClick={() => window.confirm(`選択肢「${r.name}」を削除しますか？`) && update((d) => deleteReason(d, r.reason_id))}>
                <Trash2 size={12} />
              </Button>
            </li>
          ))}
          <li>
            <InlineAdd placeholder="＋ 理由を追加" onAdd={(name) => update((d) => addReason(d, name))} />
          </li>
        </ul>
      </Card>

      <DataCard
        data={data}
        onReplace={async (d, msg) => {
          const error = await replace(d);
          if (!error) notify(msg);
          return error;
        }}
      />

      <Card>
        <SectionTitle>運用ルール（Phase 0）</SectionTitle>
        <ul className="list-disc space-y-1 pl-5 text-[12px] text-ink-muted">
          <li>滞留は営業日（土日・祝日・年末年始を除く）で数えます。日数は、上の「滞留の判定ルール」で変えられます。</li>
          <li>顧客の個人情報（氏名・メール・電話番号など）は入力しないでください。</li>
          <li>データは Supabase に保存していて、どの PC・ブラウザでも同じものが見えます。画面に戻ったときに読み直します。同じ1件を2か所で変えたときは、後から保存したほうが残ります。</li>
          <li>つながらないときは見るだけになります。自動の控えは取っていないので、ときどき JSON で書き出してください。</li>
          <li>外部ツール（BigQuery・HubSpot・Slack など）とはつないでいません。</li>
        </ul>
      </Card>
    </div>
  );
}

function swapCategory(d: PgeData, id: string, dir: -1 | 1): PgeData {
  const cats = sortedCategories(d);
  const idx = cats.findIndex((c) => c.category_id === id);
  const other = cats[idx + dir];
  if (!other) return d;
  const a = cats[idx];
  return {
    ...d,
    categories: d.categories.map((c) =>
      c.category_id === a.category_id ? { ...c, sort_order: other.sort_order } : c.category_id === other.category_id ? { ...c, sort_order: a.sort_order } : c,
    ),
  };
}

function Card({ children }: { children: React.ReactNode }) {
  return <section className="rounded-lg border border-line bg-surface p-4">{children}</section>;
}

/** 滞留の判定ルール。アラートの数が一度に変わるので、件数を見てから「保存する」で決める */
function StallRuleCard() {
  const { data, today, update, notify } = useStore();
  const [slowing, setSlowing] = useState(String(data.stall_rule.slowing_days));
  const [stalled, setStalled] = useState(String(data.stall_rule.stalled_days));
  const [overdue, setOverdue] = useState<OverdueLevel>(data.stall_rule.overdue_level);
  const toDays = (s: string) => (s.trim() === "" ? NaN : Number(s));
  const next: StallRule = { slowing_days: toDays(slowing), stalled_days: toDays(stalled), overdue_level: overdue };
  const same = (a: StallRule, b: StallRule) => a.slowing_days === b.slowing_days && a.stalled_days === b.stalled_days && a.overdue_level === b.overdue_level;
  const changed = !same(next, data.stall_rule);
  const error = stallRuleError(next);
  const now = countAlerts(data, "all", today);
  const after = error ? null : countAlerts({ ...data, stall_rule: next }, "all", today);
  const fill = (r: StallRule) => {
    setSlowing(String(r.slowing_days));
    setStalled(String(r.stalled_days));
    setOverdue(r.overdue_level);
  };

  return (
    <Card>
      <SectionTitle>滞留の判定ルール</SectionTitle>
      <p className="mb-3 text-[11px] text-ink-muted">
        最終更新から何営業日たったらアラートを出すかを決めます（全カテゴリー共通）。開始日が来るまでは数えません。完了・保留は判定しません。
      </p>
      <div className="space-y-2 text-[12px]">
        <label className="flex items-center gap-2">
          <span className="w-36 font-bold">🟡 鈍化</span>
          <input type="number" min={1} max={60} className="input input-sm w-20 text-right" value={slowing} onChange={(e) => setSlowing(e.target.value)} />
          営業日以上 更新がないとき
        </label>
        <label className="flex items-center gap-2">
          <span className="w-36 font-bold">🔴 頓挫リスク</span>
          <input type="number" min={2} max={90} className="input input-sm w-20 text-right" value={stalled} onChange={(e) => setStalled(e.target.value)} />
          営業日以上 更新がないとき
        </label>
        <label className="flex items-center gap-2">
          <span className="w-36 font-bold">期限を過ぎたとき</span>
          <select className="input input-sm w-auto" value={overdue} onChange={(e) => setOverdue(e.target.value as OverdueLevel)}>
            {OVERDUE_LEVELS.map((l) => (
              <option key={l} value={l}>
                {OVERDUE_LABEL[l]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          disabled={!changed || !!error}
          onClick={() => {
            if (update((d) => ({ ...d, stall_rule: next }))) notify("滞留の判定ルールを変えました");
          }}
        >
          保存する
        </Button>
        <Button disabled={same(next, DEFAULT_STALL_RULE)} onClick={() => fill(DEFAULT_STALL_RULE)}>
          はじめの値に戻す（5日・7日）
        </Button>
        {error ? (
          <span role="alert" className="text-[12px] font-bold text-health-red">{error}</span>
        ) : (
          changed &&
          after && (
            <span role="status" className="text-[12px]">
              保存すると：🔴 頓挫リスク {now.stalled} → <b>{after.stalled}</b> 件・🟡 鈍化 {now.slowing} → <b>{after.slowing}</b> 件
            </span>
          )
        )}
      </div>
    </Card>
  );
}

function InlineAdd({ placeholder, onAdd }: { placeholder: string; onAdd: (name: string) => void }) {
  const [v, setV] = useState("");
  const submit = () => {
    if (!v.trim()) return;
    onAdd(v.trim());
    setV("");
  };
  return (
    <div className="flex items-center gap-2">
      <input
        className="input input-sm w-56"
        placeholder={placeholder}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && submit()}
      />
      <Button size="sm" disabled={!v.trim()} onClick={submit}>
        追加
      </Button>
    </div>
  );
}

function DataCard({ data, onReplace }: { data: PgeData; onReplace: (d: PgeData, message: string) => Promise<string | null> }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const download = () => {
    const blob = new Blob([exportJson(data)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pge-data-${todayJst()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const run = async (d: PgeData, message: string) => {
    const failed = await onReplace(d, message);
    setError(failed && `入れ替えられませんでした（いまのデータはそのままです）：${failed}`);
  };

  const onFile = async (file: File) => {
    setError(null);
    const r = parseImport(await file.text());
    if (!r.ok) {
      setError(`取り込めませんでした：${r.error}`);
      return;
    }
    const d = r.data;
    const ok = window.confirm(
      `「${file.name}」を取り込み、いまのデータを置き換えます（ほかの PC で見ている分も変わります）。\n` +
        `親プロジェクト ${d.initiatives.length}件・タスク ${d.initiative_tasks.length}件・マイルストーン ${d.milestones.length}件・カテゴリー ${d.categories.length}件\n\n` +
        `いまのデータ（親プロジェクト ${data.initiatives.length}件）は消えます。先に書き出しておくことをおすすめします。よろしいですか？`,
    );
    if (ok) await run(d, `取り込みました（親プロジェクト ${d.initiatives.length}件）`);
  };

  return (
    <Card>
      <SectionTitle>データの書き出し・取り込み（JSON）</SectionTitle>
      <p className="mb-3 text-[11px] text-ink-muted">
        親プロジェクト {data.initiatives.length}件・タスク {data.initiative_tasks.length}件・マイルストーン {data.milestones.length}件 ・最終保存 {data.saved_at.slice(0, 16).replace("T", " ")}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={download}>
          <Download size={14} />
          JSON を書き出す
        </Button>
        <Button onClick={() => fileRef.current?.click()}>
          <Upload size={14} />
          JSON を取り込む（置き換え）
        </Button>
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
        <Button
          variant="danger"
          onClick={() => {
            if (window.confirm("いまのデータを消して、初期データ（2027年1〜5月のプリセット）に戻します。ほかの PC で見ている分も変わります。よろしいですか？")) {
              void run(buildSeed(nowJst()), "初期データに戻しました");
            }
          }}
        >
          <RotateCcw size={14} />
          初期データに戻す
        </Button>
      </div>
      {error && <p className="mt-2 text-[12px] font-bold text-health-red">{error}</p>}
    </Card>
  );
}
