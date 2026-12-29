/**
 * 簡易パスワード（ベーシック認証）。BASIC_AUTH_USER と BASIC_AUTH_PASSWORD を設定すると有効になる。
 * Vercel では必ず設定する（AI 整理の API を他人に使われないため）。ローカルで未設定なら素通り。
 */
import { NextResponse, type NextRequest } from "next/server";

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function proxy(request: NextRequest) {
  const user = process.env.BASIC_AUTH_USER;
  const pass = process.env.BASIC_AUTH_PASSWORD;
  if (!user || !pass) {
    // 本番（Vercel）で設定を忘れたときは開かない
    if (process.env.VERCEL_ENV === "production" || process.env.VERCEL_ENV === "preview") {
      return new NextResponse(
        "パスワードが未設定です。Vercel の Settings → Environment Variables に BASIC_AUTH_USER と BASIC_AUTH_PASSWORD を入れて、Redeploy してください。",
        { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } },
      );
    }
    return NextResponse.next();
  }
  const header = request.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    try {
      const [u, ...rest] = atob(header.slice(6)).split(":");
      if (safeEqual(u, user) && safeEqual(rest.join(":"), pass)) return NextResponse.next();
    } catch {
      // 読めないヘッダーは認証失敗として扱う
    }
  }
  return new NextResponse("認証が必要です", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="PGE", charset="UTF-8"', "content-type": "text/plain; charset=utf-8" },
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
