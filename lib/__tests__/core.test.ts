import { describe, expect, it } from "vitest";
import { applyMemoPlan, buildMemoContext, parseDateSpan, parseMemoFallback, parseTaskLines, reconcilePlan, sanitizePlan, sanitizeSkipped, type MemoContext } from "@/lib/memo";
import { contrast, textColor } from "@/lib/color";
import { dragDate, dragDates } from "@/lib/dates";
import { addTask, createInitiative, deleteCategory, toggleTaskDone, updateInitiative, updateTask } from "@/lib/ops";
import { CATEGORY, LANE, buildSeed } from "@/lib/seed";
import { DEFAULT_STALL_RULE, initiativeStall, stallOf, stallRuleError, toStallRule } from "@/lib/stagnation";
import { exportJson, parseImport } from "@/lib/storage";
import { PLAN_SCHEMA, buildPrompt, readClaudeAnswer } from "@/lib/llm";
import { buildRoadmap, collaborationLabel, countAlerts, initiativeInTab, placeBars } from "@/lib/view";
import { BAR_H, MIN_W, clampRect, defaultRect, resizeRect } from "@/lib/window-rect";

const NOW = "2026-12-29T10:00:00+09:00";
const TODAY = "2026-12-29";

describe("滞留アラート（営業日）", () => {
  it("5営業日で鈍化、7営業日で頓挫リスク", () => {
    // 1/4（月）更新 → 1/11 は成人の日。1/5〜1/8 の4営業日 + 1/12 で5営業日
    expect(stallOf({ status: "in_progress", updated_at: "2027-01-04T09:00:00+09:00", due: null }, "2027-01-11").level).toBe("ok");
    expect(stallOf({ status: "in_progress", updated_at: "2027-01-04T09:00:00+09:00", due: null }, "2027-01-12").level).toBe("slowing");
    expect(stallOf({ status: "in_progress", updated_at: "2027-01-04T09:00:00+09:00", due: null }, "2027-01-14").level).toBe("stalled");
  });
  it("年末年始は数えない", () => {
    // 12/25（金）更新 → 12/28（月）で1営業日、年末年始を挟んで 1/4〜1/7 で5営業日
    expect(stallOf({ status: "in_progress", updated_at: "2026-12-25T18:00:00+09:00", due: null }, "2027-01-06").idle_days).toBe(4);
    expect(stallOf({ status: "in_progress", updated_at: "2026-12-25T18:00:00+09:00", due: null }, "2027-01-07").level).toBe("slowing");
  });
  it("期限超過は頓挫リスク。完了・保留は判定しない", () => {
    expect(stallOf({ status: "not_started", updated_at: NOW, due: "2026-12-28" }, TODAY)).toMatchObject({ level: "stalled", overdue: true });
    expect(stallOf({ status: "done", updated_at: "2026-01-01", due: "2026-02-01" }, TODAY).level).toBe("ok");
    expect(stallOf({ status: "on_hold", updated_at: "2026-01-01", due: null }, TODAY).level).toBe("ok");
  });
  it("親プロジェクトは配下のタスクのいちばん悪い判定を受け継ぐ", () => {
    let data = buildSeed("2027-01-04T09:00:00+09:00");
    data = addTask(data, "ini_maestro_beta", "要件の確定", "2027-01-04T09:00:00+09:00", { due_date: "2027-01-05" });
    const ini = data.initiatives.find((i) => i.initiative_id === "ini_maestro_beta")!;
    const s = initiativeStall(ini, data.initiative_tasks, "2027-01-06", data.stall_rule);
    expect(s.level).toBe("stalled");
    expect(s.own.level).toBe("ok");
    expect(s.reason).toContain("要件の確定");
  });
  it("初期データは今日の時点でアラートなし", () => {
    const data = buildSeed(NOW);
    expect(countAlerts(data, "all", TODAY)).toEqual({ stalled: 0, slowing: 0 });
  });
});

describe("タスクの操作", () => {
  it("タスクを動かすと親プロジェクトの最終更新が進む", () => {
    let data = buildSeed(NOW);
    data = addTask(data, "ini_corp_plan", "数字の締め", NOW, {}, "t1");
    data = toggleTaskDone(data, "t1", "2027-01-20T10:00:00+09:00");
    expect(data.initiative_tasks[0].status).toBe("done");
    expect(data.initiatives.find((i) => i.initiative_id === "ini_corp_plan")!.updated_at).toBe("2027-01-20T10:00:00+09:00");
  });
});

describe("マルチ掲出", () => {
  const data = buildSeed(NOW);
  it("連携に入っているカテゴリーのタブにも出す", () => {
    const poc = data.initiatives.find((i) => i.initiative_id === "ini_maestro_poc")!;
    expect(initiativeInTab(poc, CATEGORY.maestro)).toBe(true);
    expect(initiativeInTab(poc, CATEGORY.cashier)).toBe(true);
    expect(initiativeInTab(poc, CATEGORY.corporate)).toBe(false);
    expect(collaborationLabel(poc, data)).toBe("連携: MAeSTRO ⇄ CASHIER");
  });
  it("カテゴリーのタブでは「他カテゴリーからの連携」の行にまとめる", () => {
    const groups = buildRoadmap(data, CATEGORY.cashier);
    const borrowed = groups[0].rows.find((r) => r.borrowed)!;
    expect(borrowed.initiatives.map((i) => i.initiative_id)).toEqual(["ini_maestro_poc"]);
  });
  it("主幹は連携に重ねない", () => {
    const d = createInitiative(
      data,
      {
        title: "x",
        description: "",
        lead_category_id: CATEGORY.maestro,
        lane_id: LANE.maestroDev,
        collaborator_category_ids: [CATEGORY.maestro, CATEGORY.cashier],
        status: "not_started",
        ball_holder_id: null,
        start_date: "2027-01-01",
        end_date: "2027-01-31",
      },
      NOW,
      "x1",
    );
    expect(d.initiatives.at(-1)!.collaborator_category_ids).toEqual([CATEGORY.cashier]);
    const moved = updateInitiative(d, "x1", { lead_category_id: CATEGORY.cashier, lane_id: LANE.cashier }, NOW);
    expect(moved.initiatives.at(-1)!.collaborator_category_ids).toEqual([]);
  });
  it("使われているカテゴリーは消せない", () => {
    expect(deleteCategory(data, CATEGORY.maestro).categories.length).toBe(3);
  });
});

describe("日付の読み取り（今日 2026-12-29）", () => {
  it.each([
    ["5月", "2027-05-01", "2027-05-31"],
    ["5月中旬〜下旬", "2027-05-11", "2027-05-31"],
    ["5月上旬", "2027-05-01", "2027-05-10"],
    ["3/10〜4/30", "2027-03-10", "2027-04-30"],
    ["5月15日", "2027-05-15", "2027-05-15"],
    ["12月中旬", "2026-12-11", "2026-12-20"],
    ["12月〜2月", "2026-12-01", "2027-02-28"],
    ["2028年1月", "2028-01-01", "2028-01-31"],
    ["５／１０〜２０", "2027-05-10", "2027-05-20"],
  ])("%s", (text, start, end) => {
    expect(parseDateSpan(`・${text} 何か`, TODAY)).toMatchObject({ start, end });
  });
});

describe("メモの簡易パース", () => {
  const data = buildSeed(NOW);
  const ctx = buildMemoContext(data, TODAY);
  const items = parseMemoFallback("・マエストロ 5月 展示会●●出展決定\n・マエストロ6月 大阪営業\n・経企 5月中旬〜下旬 福岡出張\n", ctx);

  it("例の3行", () => {
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ kind: "milestone", category_id: CATEGORY.maestro, start_date: "2027-05-01", action: "create" });
    expect(items[1]).toMatchObject({
      kind: "project",
      category_id: CATEGORY.maestro,
      lane_id: LANE.maestroMrk,
      start_date: "2027-06-01",
      end_date: "2027-06-30",
      title: "大阪営業",
    });
    expect(items[2]).toMatchObject({
      kind: "project",
      category_id: CATEGORY.corporate,
      lane_id: LANE.corpTrip,
      start_date: "2027-05-11",
      end_date: "2027-05-31",
      title: "福岡出張",
    });
  });
  it("既存と似ていれば変更にする", () => {
    const [x] = parseMemoFallback("マエストロ 開発 本リリース最終調整・本番公開 5/6〜5/25", ctx);
    expect(x).toMatchObject({ action: "update", target_id: "ini_maestro_release", start_date: "2027-05-06", end_date: "2027-05-25" });
  });
  it("反映すると新規3件", () => {
    const r = applyMemoPlan(data, items, NOW);
    expect(r.created).toBe(3);
    expect(r.data.milestones).toHaveLength(4);
    expect(r.data.initiatives).toHaveLength(10);
  });
  it("プレビュー中に変更先やカテゴリーが消えても、いまのデータに合わせ直す", () => {
    const base = { ...parseMemoFallback("・マエストロ 5月 展示会", ctx)[0], kind: "project" as const };
    const [gone, noCat] = reconcilePlan(
      [
        { ...base, action: "update", target_id: "消えた案件" },
        { ...base, action: "create", target_id: null, category_id: "消えたカテゴリー", lane_id: "x" },
      ],
      data,
    );
    expect(gone).toMatchObject({ action: "create", target_id: null });
    expect(gone.note).toContain("変更先が消えた");
    expect(noCat).toMatchObject({ category_id: CATEGORY.maestro, lane_id: LANE.maestroDev });
  });
  it("LLM の答えの知らない ID・壊れた日付を直す", () => {
    const fixed = sanitizePlan(
      { items: [{ action: "update", target_id: "nope", kind: "project", title: "a", category_id: "zzz", lane_id: "zzz", start_date: "2027-13-01", end_date: "2027-02-01" }] },
      ctx,
    );
    expect(fixed[0]).toMatchObject({ action: "create", target_id: null, category_id: CATEGORY.maestro, lane_id: LANE.maestroDev, start_date: "2027-02-01" });
  });
});

describe("JSON の書き出し・取り込み", () => {
  it("往復して同じ中身", () => {
    const data = addTask(buildSeed(NOW), "ini_corp_plan", "t", NOW);
    const r = parseImport(exportJson(data));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.initiatives).toEqual(data.initiatives);
      expect(r.data.initiative_tasks).toEqual(data.initiative_tasks);
    }
  });
  it("壊れたものは取り込まない", () => {
    expect(parseImport("{").ok).toBe(false);
    expect(parseImport(JSON.stringify({ schema_version: 1 })).ok).toBe(false);
    const bad = buildSeed(NOW);
    bad.initiatives[0].lane_id = "nope";
    expect(parseImport(JSON.stringify(bad))).toMatchObject({ ok: false });
  });
  it("PII らしい項目を持たない", () => {
    const text = exportJson(buildSeed(NOW));
    expect(text).not.toMatch(/email|phone|電話|@/i);
  });
});

describe("メモの窓の位置と大きさ", () => {
  const vp = { w: 1000, h: 800 };
  it("初めは右下、はみ出したら画面の中に戻す", () => {
    expect(defaultRect(vp)).toEqual({ x: 540, y: 360, w: 440, h: 420 });
    expect(clampRect({ x: 900, y: -50, w: 400, h: 2000 }, vp)).toEqual({ x: 600, y: 0, w: 400, h: 800 });
    expect(clampRect({ x: 0, y: 790, w: 400, h: 400 }, vp, true).y).toBe(800 - BAR_H);
  });
  it("左の辺を引いても右の辺は動かず、小さくなりすぎない", () => {
    const r = { x: 200, y: 200, w: 400, h: 300 };
    expect(resizeRect(r, "w", -50, 0, vp)).toEqual({ x: 150, y: 200, w: 450, h: 300 });
    expect(resizeRect(r, "w", 999, 0, vp)).toEqual({ x: 600 - MIN_W, y: 200, w: MIN_W, h: 300 });
    expect(resizeRect(r, "se", 9999, 9999, vp)).toEqual({ x: 200, y: 200, w: 800, h: 600 });
  });
});

describe("カテゴリーの色とロードマップのバー", () => {
  it("明るい色は文字だけ濃くし、もともと読める色は変えない", () => {
    for (const c of ["#eaea3c", "#ffff00", "#f07a2a", "#ffffff"]) expect(contrast(textColor(c), "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(textColor("#1f1d1a")).toBe("#1f1d1a");
  });
  it("はみ出した名前と重なるバーは段をずらし、右端では左にはみ出させる", () => {
    const [a, b, c] = buildSeed(NOW).initiatives;
    const at = new Map([[a, { left: 0, right: 50 }], [b, { left: 100, right: 300 }], [c, { left: 900, right: 950 }]]);
    const r = placeBars([a, b, c], (i) => at.get(i) ?? null, () => 150, 1000);
    expect(r.map((x) => [x.track, x.spill])).toEqual([[0, "right"], [1, "right"], [0, "left"]]);
    expect(placeBars([a], () => null, () => 10, 1000)).toEqual([]);
  });
});

describe("バーのドラッグ", () => {
  it("全体は長さを変えずに動き、端は反対の端を越えない", () => {
    expect(dragDates("2027-01-05", "2027-03-10", "move", 30)).toEqual({ start_date: "2027-02-04", end_date: "2027-04-09" });
    expect(dragDates("2027-01-05", "2027-01-10", "start", 99)).toEqual({ start_date: "2027-01-10", end_date: "2027-01-10" });
    expect(dragDates("2027-01-05", "2027-01-10", "end", -99)).toEqual({ start_date: "2027-01-05", end_date: "2027-01-05" });
    expect(dragDates("2027-01-05", "2027-01-10", "end", 3)).toEqual({ start_date: "2027-01-05", end_date: "2027-01-13" });
  });
  it("マイルストーンは1日単位で動き、表示している範囲で止まる", () => {
    expect(dragDate("2027-03-15", 7, "2027-01-01", "2027-06-30")).toBe("2027-03-22");
    expect(dragDate("2027-03-15", -20, "2027-01-01", "2027-06-30")).toBe("2027-02-23");
    expect(dragDate("2027-03-15", 999, "2027-01-01", "2027-06-30")).toBe("2027-06-30");
    expect(dragDate("2027-03-15", -999, "2027-01-01", "2027-06-30")).toBe("2027-01-01");
  });
});

describe("子タスクの開始日", () => {
  it("足すとき・変えるときに入り、無くてもよい。Vol.14 までの控えも取り込める", () => {
    let data = addTask(buildSeed(NOW), "ini_maestro_beta", "要件の確定", NOW, { start_date: "2027-01-05", due_date: "2027-01-08" }, "t1");
    data = addTask(data, "ini_maestro_beta", "日付なし", NOW, {}, "t2");
    expect(data.initiative_tasks.map((t) => [t.start_date, t.due_date])).toEqual([["2027-01-05", "2027-01-08"], [null, null]]);
    data = updateTask(data, "t2", { start_date: "2027-01-12" }, NOW);
    expect(data.initiative_tasks[1]).toMatchObject({ start_date: "2027-01-12", due_date: null });

    const old = JSON.parse(exportJson(data));
    for (const t of old.initiative_tasks) delete t.start_date;
    const r = parseImport(JSON.stringify(old));
    expect(r.ok && r.data.initiative_tasks.map((t) => t.start_date)).toEqual([null, null]);
  });
});

describe("滞留の判定ルール（設定）", () => {
  const item = { status: "in_progress" as const, updated_at: "2027-01-04T09:00:00+09:00", due: null };
  it("日数を変えると判定が変わる", () => {
    const rule = { ...DEFAULT_STALL_RULE, slowing_days: 2, stalled_days: 3 };
    expect(stallOf(item, "2027-01-05", rule).level).toBe("ok");
    expect(stallOf(item, "2027-01-06", rule).level).toBe("slowing");
    expect(stallOf(item, "2027-01-07", rule).level).toBe("stalled");
  });
  it("期限超過の扱い。🟡にしていても、日数で🔴になるものは🔴", () => {
    const late = { ...item, due: "2027-01-05" };
    expect(stallOf(late, "2027-01-06").level).toBe("stalled");
    const yellow = { ...DEFAULT_STALL_RULE, overdue_level: "slowing" as const };
    expect(stallOf(late, "2027-01-06", yellow)).toMatchObject({ level: "slowing", reason: "期限超過（1/5）" });
    expect(stallOf(late, "2027-01-20", yellow).level).toBe("stalled");
    expect(stallOf(late, "2027-01-06", { ...DEFAULT_STALL_RULE, overdue_level: "none" })).toMatchObject({ level: "ok", overdue: false });
  });
  it("開始日が来るまでは数えず、開始日から数える。後で更新していれば最終更新から", () => {
    const later = { ...item, start: "2027-02-01" };
    expect(stallOf(later, "2027-01-29")).toMatchObject({ level: "ok", idle_days: 0 });
    expect(stallOf(later, "2027-02-05").idle_days).toBe(4);
    expect(stallOf(later, "2027-02-08").level).toBe("slowing");
    expect(stallOf({ ...later, updated_at: "2027-02-04T09:00:00+09:00" }, "2027-02-08").idle_days).toBe(2);
  });
  it("使えない組み合わせは断り、無い・壊れた値ははじめのルールにする", () => {
    expect(stallRuleError({ ...DEFAULT_STALL_RULE, stalled_days: 5 })).toContain("大きく");
    expect(stallRuleError({ ...DEFAULT_STALL_RULE, slowing_days: NaN })).not.toBeNull();
    expect(toStallRule(undefined)).toEqual(DEFAULT_STALL_RULE);
    const old = JSON.parse(exportJson(buildSeed(NOW)));
    delete old.stall_rule;
    const r = parseImport(JSON.stringify(old));
    expect(r.ok && r.data.stall_rule).toEqual(DEFAULT_STALL_RULE);
  });
});

describe("AI の答えを確かめる（子タスク・ボール保持者）", () => {
  let data = addTask(buildSeed(NOW), "ini_maestro_beta", "要件の確定", NOW);
  data = { ...data, members: [...data.members, { member_id: "m_tanaka", name: "田中 一郎", affiliation: "開発", sort_order: 2 }] };
  const ctx: MemoContext = buildMemoContext(data, TODAY);
  const answer = {
    items: [
      {
        source_line: "来月デモ動画を作りたい。構成案は田中さんが1/15まで、撮影は佐藤さん",
        action: "create", target_id: null, title: "デモ動画の制作", category_id: CATEGORY.maestro, lane_id: LANE.maestroMrk,
        start_date: "2027-01-01", end_date: "2027-01-31", ball_holder: null, note: null, kind: "project",
        tasks: [
          { title: "構成案の作成", ball_holder: "田中さん", note: null, start_date: null, due_date: "2027-01-15" },
          { title: "撮影", ball_holder: "佐藤さん", note: null, start_date: "2027-01-21", due_date: "2027-01-31" },
          { title: "編集", ball_holder: null, note: null, start_date: null, due_date: null },
        ],
      },
      {
        source_line: "ベータ版構築に、動作確認を2/10までで追加",
        action: "update", target_id: "ini_maestro_beta", title: "x", category_id: null, lane_id: null, start_date: null, end_date: null, ball_holder: null, note: null, kind: "project",
        tasks: [
          { title: "動作確認", ball_holder: null, note: null, start_date: null, due_date: "2027-02-10" },
          { title: "要件の確定", ball_holder: null, note: null, start_date: null, due_date: null },
        ],
      },
    ],
    skipped: [{ text: "寒いですね", reason: "not_a_plan" }, { text: "" }],
  };
  const items = sanitizePlan(answer, ctx);

  it("名前から人を選び、登録のない人は未設定にして知らせる。書いていなければ親と同じ", () => {
    expect(items[0].ball_holder_id).toBe("member_yaginuma");
    expect(items[0].tasks.map((t) => t.ball_holder_id)).toEqual(["m_tanaka", null, "member_yaginuma"]);
    expect(items[0].tasks[1].note).toContain("佐藤さん");
  });
  it("既存に足すだけなら、日付・カテゴリー・ボールは変えない。同じ名前の子タスクは外す", () => {
    expect(items[1]).toMatchObject({ action: "update", title: "年明け開発実装・ベータ版構築", start_date: "2027-01-05", end_date: "2027-03-10", lane_id: LANE.maestroDev, ball_holder_id: null });
    expect(items[1].tasks.map((t) => t.include)).toEqual([true, false]);
  });
  it("反映すると、プロジェクトの下に子タスクが入る", () => {
    const r = applyMemoPlan(data, items, NOW);
    expect(r).toMatchObject({ created: 1, updated: 1, tasks: 4 });
    const ini = r.data.initiatives.find((i) => i.title === "デモ動画の制作")!;
    expect(ini.description).toContain("来月デモ動画を作りたい");
    expect(r.data.initiative_tasks.filter((t) => t.initiative_id === ini.initiative_id).map((t) => [t.title, t.ball_holder_id, t.start_date, t.due_date])).toEqual([
      ["構成案の作成", "m_tanaka", null, "2027-01-15"],
      ["撮影", null, "2027-01-21", "2027-01-31"],
      ["編集", "member_yaginuma", null, null],
    ]);
    expect(r.data.initiatives.find((i) => i.initiative_id === "ini_maestro_beta")!.ball_holder_id).toBe("member_yaginuma");
  });
  it("入れなかった文と、AI の返事の読み取り", () => {
    expect(sanitizeSkipped(answer)).toEqual([{ text: "寒いですね", reason: "not_a_plan" }]);
    expect(readClaudeAnswer({ stop_reason: "end_turn", content: [{ type: "thinking" }, { type: "text", text: '{"items":[]}' }] })).toEqual({ items: [] });
    expect(() => readClaudeAnswer({ stop_reason: "max_tokens", content: [] })).toThrow("長すぎ");
    expect(() => readClaudeAnswer({ stop_reason: "refusal", content: [] })).toThrow();
  });
  it("答えの形は、どの object も項目がすべて必須で、余分な項目を許さない", () => {
    const walk = (s: Record<string, unknown>): void => {
      if (s.type === "object") {
        expect(s.additionalProperties).toBe(false);
        expect(s.required).toEqual(Object.keys(s.properties as object));
        Object.values(s.properties as Record<string, Record<string, unknown>>).forEach(walk);
      }
      if (s.items) walk(s.items as Record<string, unknown>);
      if (s.anyOf) (s.anyOf as Record<string, unknown>[]).forEach(walk);
    };
    walk(PLAN_SCHEMA);
    expect(buildPrompt("メモ", ctx)).toContain("2026-12-29（火曜日");
  });
});

describe("メモの凡例にそった読み取り", () => {
  let data = buildSeed(NOW);
  data = { ...data, members: [...data.members, { member_id: "m_tanaka", name: "田中 一郎", affiliation: "", sort_order: 2 }] };
  const ctx = buildMemoContext(data, TODAY);
  const read = (t: string) => parseMemoFallback(t, ctx);

  it("カテゴリー・名前・期間・担当と、└ の子タスク・◆ のマイルストーン", () => {
    const [p, m] = read("MAeSTRO　デモ動画の制作　1月　田中\n└　構成案の作成　〜1/15　田中さん\n└ 撮影 1/21〜1/31 佐藤さん\n◆MAeSTRO　価格の発表会　1/20");
    expect(p).toMatchObject({ kind: "project", title: "デモ動画の制作", category_id: CATEGORY.maestro, start_date: "2027-01-01", end_date: "2027-01-31", ball_holder_id: "m_tanaka" });
    expect(p.tasks).toMatchObject([
      { title: "構成案の作成", start_date: null, due_date: "2027-01-15", ball_holder_id: "m_tanaka" },
      { title: "撮影", start_date: "2027-01-21", due_date: "2027-01-31", ball_holder_id: null },
    ]);
    expect(p.tasks[1].note).toContain("佐藤さん");
    expect(m).toMatchObject({ kind: "milestone", title: "価格の発表会", start_date: "2027-01-20" });
  });
  it("型の言葉が残っていても、書き換えたところだけを読む", () => {
    const template = "カテゴリー名　タスク名　期間　担当者\n└　子タスク名　期間　担当者\n◆カテゴリー名　マイルストーン名　日付";
    expect(read(template)).toHaveLength(0);
    const r = read("マエストロ　デモ動画の制作　1月　担当者\n└　子タスク名　期間　担当者\n└　撮影　1/20　担当者\n◆カテゴリー名　マイルストーン名　日付");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ title: "デモ動画の制作", ball_holder_id: "member_yaginuma" });
    expect(r[0].tasks.map((t) => t.title)).toEqual(["撮影"]);
  });
  it("字下げも子タスク。全体が字下げされて貼られたときは、いちばん浅い行を親にする", () => {
    const [p, ...rest] = read("  経企 予算の準備 1月\n    ・資料集め 1/10");
    expect(rest).toHaveLength(0);
    expect(p.tasks).toMatchObject([{ title: "資料集め", due_date: "2027-01-10" }]);
  });
  it("「 / 」区切りでも読め、名前の中のほかのカテゴリー名は残す", () => {
    expect(read("マエストロ / CASHIER連携の画面 / 3/20 / 八木沼")[0]).toMatchObject({ title: "CASHIER連携の画面", category_id: CATEGORY.maestro, start_date: "2027-03-20" });
  });
  it("今あるプロジェクトに子タスクだけ足すときは、日付を変えない", () => {
    const [x] = read("マエストロ 年明け開発実装・ベータ版構築\n└ 動作確認 〜2/10");
    expect(x).toMatchObject({ action: "update", target_id: "ini_maestro_beta", start_date: "2027-01-05", end_date: "2027-03-10", ball_holder_id: null });
    expect(x.tasks).toMatchObject([{ title: "動作確認", due_date: "2027-02-10", ball_holder_id: "member_yaginuma" }]);
  });
  it("既存変更で、書いていないカテゴリー・レーンは動かさない", () => {
    const [a] = read("マエストロ 展示会出展・リード獲得＆PoC事例化 4/1〜4/20");
    expect(a).toMatchObject({ target_id: "ini_maestro_expo", lane_id: LANE.maestroMrk });
    const [b] = read("CASHIER既存顧客PoC対応・フィードバック反映");
    expect(b).toMatchObject({ target_id: "ini_maestro_poc", category_id: CATEGORY.maestro, lane_id: LANE.maestroDev });
    const [c] = read("マエストロ 開発 展示会出展・リード獲得＆PoC事例化");
    expect(c).toMatchObject({ target_id: "ini_maestro_expo", lane_id: LANE.maestroDev });
  });
  it("文章は「。」で分け、言い回しを外す", () => {
    const r = read("来月MAeSTROのデモ動画を作りたい。構成案は田中さんが1/15までに書く。撮影は1月下旬に実施する予定です。");
    expect(r.map((x) => [x.title, x.start_date, x.end_date, x.ball_holder_id])).toEqual([
      ["デモ動画を作る", "2027-01-01", "2027-01-31", "member_yaginuma"],
      ["構成案を書く", TODAY, "2027-01-15", "m_tanaka"],
      ["撮影を実施", "2027-01-21", "2027-01-31", "member_yaginuma"],
    ]);
    expect(r.every((x) => x.category_id === CATEGORY.maestro)).toBe(true);
  });
  it.each([
    ["来週", "2027-01-04", "2027-01-08"],
    ["明日", "2026-12-30", "2026-12-30"],
    ["再来月の中旬", "2027-02-11", "2027-02-20"],
  ])("%s", (text, start, end) => {
    expect(parseDateSpan(`経企 会議 ${text}`, TODAY)).toMatchObject({ start, end, deadline: false });
  });
});

describe("子タスクの表への貼り付け", () => {
  it("1行を1件として、日付と担当を読む", () => {
    const ctx = buildMemoContext(buildSeed(NOW), TODAY);
    const { tasks, notes } = parseTaskLines("・ブースの設計　1/15〜1/31　八木沼\n\n└ 配布資料の印刷 2/10まで\n申し込み　山本さん", ctx, null);
    expect(tasks).toEqual([
      { title: "ブースの設計", ball_holder_id: "member_yaginuma", start_date: "2027-01-15", due_date: "2027-01-31" },
      { title: "配布資料の印刷", ball_holder_id: null, start_date: null, due_date: "2027-02-10" },
      { title: "申し込み", ball_holder_id: null, start_date: null, due_date: null },
    ]);
    expect(notes).toHaveLength(1);
  });
});

it("年を打っている途中の値は、予定の日付として扱わない", async () => {
  const { isPlanDate } = await import("@/lib/dates");
  expect(["0002-01-15", "0202-01-15", "2027-02-30", "", "20270-01-15"].some(isPlanDate)).toBe(false);
  expect(isPlanDate("2027-01-15")).toBe(true);
});
