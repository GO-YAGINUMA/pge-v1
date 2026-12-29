# pge-v1 — CLAUDE.md

**PGE（Project Growth Engine）Phase 0（MVP）**：経営企画（八木沼さん）が毎日実務で使う「ロードマップ作成・更新 ＆ タスク進捗・滞留管理ツール」。
テスト運用しながら順次アップデートする。直近の引き継ぎメモは `docs/handoff-vol15.md`。本番は https://pge-v1.vercel.app 。PoC 001（CASHIER のデモ UI）は別リポジトリ `GO-YAGINUMA/cge-dashboard`（参考にするだけ。ここには持ち込まない）。

## 厳守事項

- **PII を持たない**：顧客の氏名・メール・電話番号などは保持・表示しない。メンバーは社内の担当者だけ。
- **外部ツール連携（BigQuery / HubSpot / Slack 等）は Phase 0 では入れない。**
- **データの読み書きは、画面側は `lib/storage.ts`、サーバー側は `lib/supabase.ts` だけ**。画面からの変更は `lib/ops.ts` の純粋な関数を `useStore().update` で通す（見るだけのときは false が返るので、「追加しました」などを出す前に確かめる）。
- **Supabase の秘密の鍵（`SUPABASE_SECRET_KEY`）はサーバーだけ**。`NEXT_PUBLIC_` を付けない、`lib/supabase.ts` を画面から読み込まない。Vercel では Production だけに入れる（プレビューから本番のデータを書き換えないため）。
- 変更ログ（`change_logs`）は Supabase の trigger が書く。画面やサーバーからは書かない・消さない。項目を足したら `lib/change-log.ts` の `FIELD_LABEL` にも名前を足す。
- 表や列を変えるときは、`supabase/schema.sql`・`lib/types.ts`・`lib/changes.ts` の3つをそろえて直す。
- 滞留の判定は `lib/stagnation.ts` だけに置く。色だけでなく文字（鈍化・頓挫リスク）でも示す。
- 公開系の Vercel では `BASIC_AUTH_USER`・`BASIC_AUTH_PASSWORD` が無いと開かない（`proxy.ts`）。

## 決定事項（2026-12-29 ユーザー確認）

| # | 項目 | 決定 |
|---|---|---|
| 1 | 置き場所 | 新しいリポジトリ（このリポジトリ）で一から作る |
| 2 | 滞留の日数 | **営業日**（土日・祝日・年末年始を除く。`lib/business-days.ts`）。はじめの値は、最終更新から5営業日で🟡鈍化、期限超過か7営業日で🔴頓挫リスク。設定で変えられる（18） |
| 3 | 状態 | 未着手／進行中／確認待ち／保留／完了 の5つ（`WorkStatus`）。PoC 001 の11段階の承認フローは Phase 2 で「施策」に足す（`Initiative.phase` を空けてある） |
| 4 | ボール保持者 | メンバーのマスターから選ぶ（プルダウンからその場で追加もできる） |
| 5 | 動かす場所 | Vercel（ベーシック認証） |
| 6 | フォント | 英数字は Noto Sans JP、日本語は BIZ UDゴシック（400・700。`@fontsource` で同梱し `app/globals.css` で読み込む）。文字を詰める設定（`palt`）は日本語が詰まって見えるので使わない（Vol.12） |
| 7 | メモから一括更新 | 画面を止めるモーダルではなく、動かせて大きさも変えられる「浮かぶ窓」（Vol.12）。後ろの画面はそのまま使える |
| 8 | 保存先 | Supabase（組織「ユニエイム」のプロジェクト「PGE」・Free・PGE 専用。Vol.13） |
| 9 | 使う人 | 当面は八木沼さん1人。共通パスワード（ベーシック認証）のまま（Vol.13） |
| 10 | 2か所で変えたとき | 後から保存したほうを残す。保存は1件ごと、画面に戻ったら読み直す（Vol.13） |
| 11 | つながらないとき | 見るだけにする。保存に失敗した変更は手元に残し「もう一度保存する」を出す（Vol.13） |
| 12 | ブラウザの中の以前のデータ | 予備として残す（`pge-app:data:v1`。読むだけで書き換えない。Vol.13） |
| 13 | 書きかけのメモ | PC 間で共有しない（Vol.13） |
| 14 | 変更ログを見る場所 | 「変更ログ」の画面（`/changes`。はじめはプロジェクトごと、新しい順に切り替え可）と、プロジェクトの詳細の「変更の履歴」（Vol.14） |
| 15 | 変更ログに残すもの | プロジェクト・タスク・マイルストーン・設定（カテゴリー・レーン・メンバー）の追加・変更・削除。並び順は残さない。全部の入れ替えは1行（Vol.14） |
| 16 | ログから元に戻す | まずは見るだけ。消す前の行・入れ替える前の全データも記録してあるので、後から足せる（Vol.14） |
| 17 | 子タスクの日付 | 開始日と期限を持つ（どちらも任意。Vol.15） |
| 18 | 滞留の判定ルールの設定 | 日数2つと期限超過の扱い（🔴／🟡／使わない）を、全カテゴリー共通で設定から変える。`app_settings` に保存し、変更ログにも残す。カテゴリーごとは、要るとなったら足す（Vol.15） |
| 19 | 開始日より前 | プロジェクトも子タスクも、開始日が来るまで滞留に数えない。開始日が最終更新より後なら、開始日から数える（Vol.15） |
| 20 | メモの整理 | AI は使わない（API の支払い設定が難しいため）。メモの窓に書き方の凡例を「カテゴリー名　タスク名　期間　担当者」の型で（実際の名前ではなく）いつも出し（「└」は子タスク、「◆」はマイルストーン）、その書き方をルールで読む（Vol.15） |
| 21 | メモから読み取るもの | プロジェクト・マイルストーンに加えて、子タスクとボール保持者。今あるプロジェクトに子タスクを足すこともできる。登録のない人は足さずに未設定にして知らせる（Vol.15） |
| 22 | 「NEW」の目印 | 新しく追加したプロジェクト・子タスク・マイルストーンに付ける（青の塗り）。追加から3営業日たったら消える。この機能を本番に入れた後に追加したものだけに付ける（Vol.16） |

実装で決めたこと（変えるときはユーザーに確認）：
- 完了・保留は滞留を判定しない。親プロジェクトのアラートは、自分と配下の終わっていないタスクのいちばん悪いもの。
- タスクを動かす（追加・編集・完了・並び替え・削除）と、親プロジェクトの最終更新日も進む。
- 親プロジェクトの「期限」は終了日。
- マイルストーンはカテゴリーに属し、レーンは任意（点線はカテゴリー全体にかかる）。
- メモの既存変更では、名前は変えず日付・カテゴリー・レーンを変える。主幹カテゴリーを付け替えたら元のカテゴリーは連携に残す。
- メモの AI の答えは、`lib/llm.ts` の `PLAN_SCHEMA` で形を固定し、`lib/memo.ts` の `sanitizePlan` で確かめてから使う。既存変更で書いていない項目は、いまの値のまま。入れなかった文（skipped）は、反映した後もメモに残す（Vol.15）。
- 凡例にそった読み取りは `lib/memo.ts` の `parseMemoFallback`。文章も「。」で分け、「〜したい」「来月」「〜までに」などは読む。カテゴリーが無い行は上の行と同じ、期間の無い既存変更は日付を変えない（Vol.15）。
- AI の呼び出し（`lib/llm.ts`）は残してあるが、鍵を入れない限り動かない。鍵を入れると、凡例の代わりに「AIで整理する」が出る。Gemini API のいまの仕様に合わせたものは、ブランチ `vol15-gemini-api` にある（`main` には入れていない。Vol.15）。
- メモの窓（`components/memo/MemoWindow.tsx`・計算は `lib/window-rect.ts`）：閉じる・画面を移る・再読み込みをしてもメモと窓の形は残る（`pge-app:memo:v1`。JSON の書き出しには入れない）。確認中の内容は再読み込みで消える。反映後も窓は開いたまま、外した行はメモに残す。「−」でたたんだ帯は、見失わないように黒にする。
- メモの別窓（`components/memo/usePipWindow.ts`）：Chrome・Edge の常に手前に出る小窓。ほかのタブやアプリの上にも出る。PGE のタブを閉じる・再読み込みすると小窓も閉じる（メモは残る）。
- ロードマップのバーの名前は切らずに、バーの外へはみ出させる（右端に届くときは左へ）。はみ出した分も含めて段を分ける（`lib/view.ts` の `placeBars`）。
- ロードマップのバーはドラッグで期間を変えられる（全体・開始日・終了日。1日単位、Esc で取りやめ）。変えた後のお知らせに「元に戻す」を出し、戻すと最終更新日も戻す。
- マイルストーン（◆）もドラッグで日付を変えられる（1日単位・Esc・「元に戻す」はバーと同じ。`components/roadmap/useDayDrag.ts`）。動かせるのは表示している期間の中だけ（Vol.15）。
- 子タスクの期限が開始日より前になっても、日付は勝手に直さず「期限が開始日より前です」と出す（Vol.15）。
- ロードマップの初期表示は 2027年1月〜6月。それより前の月に開いたときは今月から6か月。追加したプロジェクト・マイルストーンが表示の外なら、見えるところまで期間を動かす（`components/roadmap/reveal.ts`・`lib/dates.ts` の `startMonthToShow`）。「範囲外 n」を押しても動く。メモからの反映では動かさない（Vol.16）。
- 「NEW」の判定は `lib/new-mark.ts` だけに置き、`created_at` から毎回決める（保存しない）。完了にしたものには出さない。子タスクの分は、リストと詳細だけに出す（ロードマップのバーとカンバンのカードには出さない）。「初期データに戻す」で入れ直したものにはすべて付く（Vol.16）。
- カテゴリーの色を文字に使うときは `lib/color.ts` の `textColor` を通す（明るい色でも読める濃さにする）。点・線・背景は選んだ色のまま。
- 年が書いていない月は、今日より前の月なら翌年。

## 構成

- データの形：`lib/types.ts`（`initiatives` / `initiative_tasks` / `milestones` / `categories` / `lanes` / `members`。Supabase の表と同じ名前）
- 初期データ：`lib/seed.ts`（2027年1〜5月。マイルストーン3・親プロジェクト8）
- 保存の流れ：`components/store/DataStore.tsx` → `lib/sync.ts`（画面と保存先をそろえる）→ `lib/changes.ts`（変わった分だけ取り出す）→ `lib/storage.ts` → `app/api/data/route.ts` → `lib/supabase.ts` → Supabase の関数 `pge_load`・`pge_apply`（`supabase/schema.sql`）
- 保存先が空のとき：`components/store/FirstRun.tsx`（控えの JSON・ブラウザのデータ・初期データから選ぶ）
- 変更ログ：`supabase/schema.sql` の `pge_log_change`（trigger）・`pge_logs` → `app/api/logs/route.ts` → `lib/storage.ts` の `loadLogs` → `components/changes`。画面の言葉は `lib/change-log.ts`
- 操作：`lib/ops.ts`、表示用の計算：`lib/view.ts`、滞留：`lib/stagnation.ts`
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
