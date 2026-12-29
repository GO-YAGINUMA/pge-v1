# pge-v1 — CLAUDE.md

**PGE（Project Growth Engine）Phase 0（MVP）**：経営企画（八木沼さん）が毎日実務で使う「ロードマップ作成・更新 ＆ タスク進捗・滞留管理ツール」。
テスト運用しながら順次アップデートする。直近の引き継ぎメモは `docs/handoff-vol12.md`。本番は https://pge-v1.vercel.app 。PoC 001（CASHIER のデモ UI）は別リポジトリ `GO-YAGINUMA/cge-dashboard`（参考にするだけ。ここには持ち込まない）。

## 厳守事項

- **PII を持たない**：顧客の氏名・メール・電話番号などは保持・表示しない。メンバーは社内の担当者だけ。
- **外部ツール連携（BigQuery / HubSpot / Slack 等）は Phase 0 では入れない。**
- **データの読み書きは `lib/storage.ts` だけ**（いまは localStorage。Supabase に移すときはここだけ差し替える）。画面からの変更は `lib/ops.ts` の純粋な関数を `useStore().update` で通す。
- 滞留の判定は `lib/stagnation.ts` だけに置く。色だけでなく文字（鈍化・頓挫リスク）でも示す。
- 公開系の Vercel では `BASIC_AUTH_USER`・`BASIC_AUTH_PASSWORD` が無いと開かない（`proxy.ts`）。

## 決定事項（2026-12-29 ユーザー確認）

| # | 項目 | 決定 |
|---|---|---|
| 1 | 置き場所 | 新しいリポジトリ（このリポジトリ）で一から作る |
| 2 | 滞留の日数 | **営業日**（土日・祝日・年末年始を除く。`lib/business-days.ts`）。最終更新から5営業日で🟡鈍化、期限超過か7営業日で🔴頓挫リスク |
| 3 | 状態 | 未着手／進行中／確認待ち／保留／完了 の5つ（`WorkStatus`）。PoC 001 の11段階の承認フローは Phase 2 で「施策」に足す（`Initiative.phase` を空けてある） |
| 4 | ボール保持者 | メンバーのマスターから選ぶ（プルダウンからその場で追加もできる） |
| 5 | 動かす場所 | Vercel（ベーシック認証） |
| 6 | フォント | 英数字は Noto Sans JP、日本語は BIZ UDゴシック（400・700。`@fontsource` で同梱し `app/globals.css` で読み込む）。文字を詰める設定（`palt`）は日本語が詰まって見えるので使わない（Vol.12） |
| 7 | メモから一括更新 | 画面を止めるモーダルではなく、動かせて大きさも変えられる「浮かぶ窓」（Vol.12）。後ろの画面はそのまま使える |
| 8 | 保存先 | localStorage から Supabase へ移す（次の Vol.13 で着手。複数の PC で同じデータを使うため） |

実装で決めたこと（変えるときはユーザーに確認）：
- 完了・保留は滞留を判定しない。親プロジェクトのアラートは、自分と配下の終わっていないタスクのいちばん悪いもの。
- タスクを動かす（追加・編集・完了・並び替え・削除）と、親プロジェクトの最終更新日も進む。
- 親プロジェクトの「期限」は終了日。
- マイルストーンはカテゴリーに属し、レーンは任意（点線はカテゴリー全体にかかる）。
- メモの既存変更では、名前は変えず日付・カテゴリー・レーンを変える。主幹カテゴリーを付け替えたら元のカテゴリーは連携に残す。
- メモの窓（`components/memo/MemoWindow.tsx`・計算は `lib/window-rect.ts`）：閉じる・画面を移る・再読み込みをしてもメモと窓の形は残る（`pge-app:memo:v1`。JSON の書き出しには入れない）。確認中の内容は再読み込みで消える。反映後も窓は開いたまま、外した行はメモに残す。「−」でたたんだ帯は、見失わないように黒にする。
- メモの別窓（`components/memo/usePipWindow.ts`）：Chrome・Edge の常に手前に出る小窓。ほかのタブやアプリの上にも出る。PGE のタブを閉じる・再読み込みすると小窓も閉じる（メモは残る）。
- ロードマップのバーの名前は切らずに、バーの外へはみ出させる（右端に届くときは左へ）。はみ出した分も含めて段を分ける（`lib/view.ts` の `placeBars`）。
- ロードマップのバーはドラッグで期間を変えられる（全体・開始日・終了日。1日単位、Esc で取りやめ）。変えた後のお知らせに「元に戻す」を出し、戻すと最終更新日も戻す。
- カテゴリーの色を文字に使うときは `lib/color.ts` の `textColor` を通す（明るい色でも読める濃さにする）。点・線・背景は選んだ色のまま。
- 年が書いていない月は、今日より前の月なら翌年。

## 構成

- データの形：`lib/types.ts`（`initiatives` / `initiative_tasks` / `milestones` / `categories` / `lanes` / `members`。Supabase のテーブルにそのまま移せる名前）
- 初期データ：`lib/seed.ts`（2027年1〜5月。マイルストーン3・親プロジェクト8）
- 操作：`lib/ops.ts`、保存：`lib/storage.ts`、表示用の計算：`lib/view.ts`、滞留：`lib/stagnation.ts`
- メモから一括更新：`lib/memo.ts`（簡易パース・LLM の答えの確かめ・反映）、`lib/llm.ts`（Claude か Gemini）、`app/api/memo-parse/route.ts`
- 画面：`components/shell/AppShell.tsx`（サイドメニュー・カテゴリータブ・メモボタン）、`components/roadmap`・`components/pm`・`components/settings`・`components/drawer`・`components/memo`
- URL：カテゴリーのタブは `?cat=<category_id>`、ドロワーは `?open=<id>`・`?new=project|milestone`
- Next.js 16：`middleware` は `proxy.ts`。固有の注意は `AGENTS.md`

## 将来の拡張（今は作らない。サイドメニューに Coming Soon で置いてある）

- Phase 1：月曜9:00 の AI 週次サマリ・Slack 通知
- Phase 2：施策設計＆AIスタジオ（MRK・CSアップセル＝CEP設計モード／IS・FS・CSサポート＝課題・ボトルネック改善設計モード）、効果検証
- Phase 3：事業別フルファネル統合KPI（BigQuery / 5ツール連携）と5部門（MRK / IS / FS / CSサクセス / CSサポート）展開、統合コックピット

## コマンド

`npm run dev` / `npm run build` / `npm test` / `npm run typecheck` / `npm run lint`
