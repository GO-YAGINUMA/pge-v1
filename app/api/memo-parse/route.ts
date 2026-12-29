/**
 * POST /api/memo-parse  { memo, context } → { engine, items, skipped, warning? }
 * API キーがあれば LLM、無いか失敗したら簡易パース（lib/memo.ts）。
 * データはブラウザにあるので、照合に使う既存データ（context）も画面から送ってもらう。保存はしない。
 */
import { parseMemoFallback, sanitizePlan, sanitizeSkipped, type MemoContext, type MemoEngine, type MemoPlanItem, type MemoSkipped } from "@/lib/memo";
import { availableProvider, callLlm } from "@/lib/llm";
import { buildPrompt } from "@/lib/memo-prompt";

/** AI の返事を待てる長さ（秒） */
export const maxDuration = 60;

const MAX_MEMO = 8_000;

export async function POST(request: Request) {
  let body: { memo?: unknown; context?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "JSON で送ってください" }, { status: 400 });
  }
  const memo = typeof body.memo === "string" ? body.memo.slice(0, MAX_MEMO) : "";
  const ctx = body.context as MemoContext | undefined;
  if (!memo.trim() || !ctx || !Array.isArray(ctx.categories) || !Array.isArray(ctx.lanes) || !Array.isArray(ctx.existing) || !Array.isArray(ctx.members) || typeof ctx.today !== "string") {
    return Response.json({ error: "メモか照合用のデータがありません" }, { status: 400 });
  }

  const provider = availableProvider();
  let engine: MemoEngine = "fallback";
  let items: MemoPlanItem[] = [];
  let skipped: MemoSkipped[] = [];
  let warning: string | undefined;

  if (provider) {
    try {
      const answer = await callLlm(provider, buildPrompt(memo, ctx));
      items = sanitizePlan(answer, ctx);
      skipped = sanitizeSkipped(answer);
      if (items.length === 0 && skipped.length === 0) throw new Error("1件も読み取れませんでした");
      engine = provider;
    } catch (e) {
      warning = `AI で整理できなかったので、簡単な読み取りにしました（${e instanceof Error ? e.message : "不明なエラー"}）`;
      items = [];
      skipped = [];
    }
  }
  if (engine === "fallback") {
    items = parseMemoFallback(memo, ctx);
  }
  return Response.json({ engine, items, skipped, warning });
}

/** 画面に「AI でつなぐか・簡易パースか」を出すため */
export async function GET() {
  return Response.json({ provider: availableProvider() });
}
