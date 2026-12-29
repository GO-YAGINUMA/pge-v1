/**
 * POST /api/memo-parse  { memo, context } → { engine, items, warning? }
 * API キーがあれば LLM、無いか失敗したら簡易パース（lib/memo.ts）。
 * データはブラウザにあるので、照合に使う既存データ（context）も画面から送ってもらう。保存はしない。
 */
import { parseMemoFallback, sanitizePlan, type MemoContext, type MemoEngine, type MemoPlanItem } from "@/lib/memo";
import { availableProvider, buildPrompt, callLlm } from "@/lib/llm";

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
  if (!memo.trim() || !ctx || !Array.isArray(ctx.categories) || !Array.isArray(ctx.lanes) || !Array.isArray(ctx.existing) || typeof ctx.today !== "string") {
    return Response.json({ error: "メモか照合用のデータがありません" }, { status: 400 });
  }

  const provider = availableProvider();
  let engine: MemoEngine = "fallback";
  let items: MemoPlanItem[] = [];
  let warning: string | undefined;

  if (provider) {
    try {
      items = sanitizePlan(await callLlm(provider, buildPrompt(memo, ctx)), ctx);
      engine = provider;
      if (items.length === 0) throw new Error("1件も読み取れませんでした");
    } catch (e) {
      warning = `AI での整理に失敗したため、簡易パースで読みました（${e instanceof Error ? e.message : "不明なエラー"}）`;
      items = [];
    }
  }
  if (items.length === 0) {
    engine = "fallback";
    items = parseMemoFallback(memo, ctx);
  }
  return Response.json({ engine, items, warning });
}

/** 画面に「AI でつなぐか・簡易パースか」を出すため */
export async function GET() {
  return Response.json({ provider: availableProvider() });
}
