/**
 * メモの解析を LLM に頼む（サーバー側だけで使う）。
 * ANTHROPIC_API_KEY があれば Claude、無くて GEMINI_API_KEY があれば Gemini。どちらも無ければ null。
 * 答えは JSON で受け取り、lib/memo.ts の sanitizePlan で確かめてから使う。
 */
import { extractJson } from "@/lib/memo-prompt";

export type LlmProvider = "anthropic" | "gemini";

export function availableProvider(): LlmProvider | null {
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (process.env.GEMINI_API_KEY) return "gemini";
  return null;
}

const nullable = (schema: object) => ({ anyOf: [schema, { type: "null" }] });
const object = (properties: Record<string, object>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const text = { type: "string" };
const date = { type: "string", format: "date" };

/**
 * Claude の答えの形（structured outputs）。長い文の note で終わると配列が途中で切れることがあるため、
 * どの配列も、最後の項目は短い必須のものにする。
 */
export const PLAN_SCHEMA = object({
  items: {
    type: "array",
    items: object({
      source_line: text,
      action: { type: "string", enum: ["create", "update"] },
      target_id: nullable(text),
      title: text,
      category_id: nullable(text),
      lane_id: nullable(text),
      start_date: nullable(date),
      end_date: nullable(date),
      ball_holder: nullable(text),
      tasks: { type: "array", items: object({ title: text, ball_holder: nullable(text), note: nullable(text), start_date: nullable(date), due_date: nullable(date) }) },
      note: nullable(text),
      kind: { type: "string", enum: ["project", "milestone"] },
    }),
  },
  skipped: { type: "array", items: object({ text, reason: { type: "string", enum: ["unclear", "not_a_plan"] } }) },
});

const TIMEOUT_MS = 55_000;

/** Claude の返事から JSON を取り出す。最後まで書けたとき（end_turn）だけ使う */
export function readClaudeAnswer(json: { stop_reason?: string; content?: { type: string; text?: string }[] }): unknown {
  if (json.stop_reason === "max_tokens") throw new Error("メモが長すぎます。分けて入れてください");
  if (json.stop_reason !== "end_turn") throw new Error(`答えが途中で止まりました：${json.stop_reason ?? "不明"}`);
  // 途中のブロックに書きかけの JSON が入ることがあるので、最後の text を読む
  const last = (json.content ?? []).filter((c) => c.type === "text").at(-1)?.text ?? "";
  return extractJson(last);
}

/** 鍵や残高の問題は、直し方が分かる言葉にする */
function claudeError(status: number, message: string): string {
  if (status === 401 || status === 403) return "Claude API の鍵が違います";
  if (status === 402 || /credit balance/i.test(message)) return "Claude API のクレジットが足りません";
  if (status === 429) return "Claude API が混み合っているか、使える上限に達しました";
  return `Claude API ${status}`;
}

export async function callLlm(provider: LlmProvider, prompt: string): Promise<unknown> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  if (provider === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY!.trim(),
        "anthropic-version": "2026-10-21",
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-6",
        // 答える前に考える分（thinking）も、この中に数えられる
        max_tokens: 16_000,
        messages: [{ role: "user", content: prompt }],
        output_config: { effort: process.env.ANTHROPIC_EFFORT || "low", format: { type: "json_schema", schema: PLAN_SCHEMA } },
      }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      const message = err?.error?.message ?? "";
      console.error("anthropic", res.status, message);
      throw new Error(claudeError(res.status, message));
    }
    return readClaudeAnswer(await res.json());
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
