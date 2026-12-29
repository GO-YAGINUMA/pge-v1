/**
 * メモの解析を LLM に頼む（サーバー側だけで使う）。
 * ANTHROPIC_API_KEY があれば Claude、無くて GEMINI_API_KEY があれば Gemini。どちらも無ければ null。
 * 答えは JSON で受け取り、lib/memo.ts の sanitizePlan で確かめてから使う。
 */
import type { MemoContext } from "@/lib/memo";

export type LlmProvider = "anthropic" | "gemini";

export function availableProvider(): LlmProvider | null {
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (process.env.GEMINI_API_KEY) return "gemini";
  return null;
}

export function buildPrompt(memo: string, ctx: MemoContext): string {
  return [
    "あなたは経営企画のロードマップ管理ツールのアシスタントです。",
    "雑な箇条書きメモを、ロードマップへの反映案（JSON）に変換してください。",
    "",
    "# ルール",
    "- メモの1行を1件にする（1行に複数の予定があれば分けてよい）。",
    `- 今日は ${ctx.today}（日本時間）。年が書いていない月は、今日より前の月なら翌年とみなす。`,
    "- 日付：「5月」は5/1〜5/31、「上旬」1〜10日、「中旬」11〜20日、「下旬」21日〜月末。範囲（〜）は開始〜終了。",
    "- kind：特定の日に起きる節目（決定・開始・リリース・出展日・締切など）は \"milestone\"、期間のある仕事は \"project\"。milestone は start_date と end_date を同じ日にする。",
    "- category_id / lane_id は下の一覧の id だけを使う。略称（マエストロ＝MAeSTRO、経企＝全社・経営企画 など）を読み替える。",
    "- 既存の一覧に同じ案件があれば action を \"update\"、target_id にその id。無ければ \"create\"、target_id は null。",
    "- title は、カテゴリー名・日付の表現を除いた短い名前にする。",
    "- 迷った点は note に短く日本語で書く（無ければ空文字）。",
    "- 顧客の個人名・メール・電話番号は title に入れない。",
    "",
    "# カテゴリー",
    JSON.stringify(ctx.categories),
    "# レーン",
    JSON.stringify(ctx.lanes),
    "# 既存（project と milestone）",
    JSON.stringify(ctx.existing),
    "",
    "# 出力（JSON だけ。前後に文章を書かない）",
    '{"items":[{"source_line":"元の行","action":"create","target_id":null,"kind":"project","title":"","category_id":"","lane_id":"","start_date":"YYYY-MM-DD","end_date":"YYYY-MM-DD","note":""}]}',
    "",
    "# メモ",
    memo,
  ].join("\n");
}

function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("JSON が見つかりません");
  return JSON.parse(body.slice(start, end + 1));
}

const TIMEOUT_MS = 45_000;

export async function callLlm(provider: LlmProvider, prompt: string): Promise<unknown> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  if (provider === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY!,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
        max_tokens: 4000,
        messages: [{ role: "user", content: prompt }],
      }),
    });
    if (!res.ok) throw new Error(`Claude API ${res.status}`);
    const json = (await res.json()) as { content?: { type: string; text?: string }[] };
    const text = (json.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
    return extractJson(text);
  }
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    signal,
    headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0 },
    }),
  });
  if (!res.ok) throw new Error(`Gemini API ${res.status}`);
  const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  return extractJson(text);
}
