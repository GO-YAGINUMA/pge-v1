import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PGE｜ロードマップ＆タスク進捗・滞留管理（Phase 0）",
  description: "経営企画のロードマップ作成・更新とタスクの滞留管理",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
