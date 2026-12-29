# PGE 設計 ― Vol.14 引き継ぎメモ（→ Vol.15）

作成：2026年12月29日 ／ 次回 Vol.15 のテーマ：**テスト運用で出た直し（続き）**（内容は会話の初めにユーザーに聞く）

- リポジトリ：`GO-YAGINUMA/pge-v1`（`main`。Vercel が push のたびに自動でデプロイ）
- 本番の URL：**https://pge-v1.vercel.app**（ベーシック認証）
- Vercel：チーム Uniaim_TEST のプロジェクト `pge-v1`。環境変数は4つ（`BASIC_AUTH_USER`・`BASIC_AUTH_PASSWORD`・`SUPABASE_URL`・`SUPABASE_SECRET_KEY`。すべて Production だけ）
- Supabase：組織 uniaim（Free）のプロジェクト PGE（東京）。表と関数は `supabase/schema.sql` を SQL Editor で実行して作った（Vol.14 の版まで実行済み）
- 設計図（キャンバス）：https://claude.ai/artifact/Hrr9B719126JtDLkg45ChZ の **12段目**（見出し y=55984、ボード y=56284、横は 1520px おき。次に足すときは x=15200 から）

## 1. Vol.14 でやったこと

- 別の PC・ブラウザでも同じデータが見えることを、ユーザーが確認済み（Vol.13 の持ち越し）
- カンバンのカードに「開始 → 期限」を出した（`components/pm/PmBoardView.tsx`）
- **変更ログ**（いつ・何を・どう変えたか）を足した。決めたことは CLAUDE.md の「決定事項」14〜16
  - 記録：Supabase の trigger（`pge_log_change`）が `change_logs` に書く。サーバーの鍵でも書き換え・削除はできない
  - 画面：サイドメニューの「変更ログ」（`/changes`。プロジェクトごと／新しい順）と、プロジェクトの詳細の「変更の履歴」
  - ユーザーが本番で動くことを確認済み
- テスト 46件・型チェック・lint・ビルドが通る。Postgres 16 で「Vol.13 の SQL → Vol.14 の SQL を2回」の順に実行し、画面からの操作で記録されることを確認

## 2. Vol.15 の最初にやること

1. 使ってみて直したいところを聞き、数を示してから1つずつ決める

## 3. 気をつけること

- **表や列を変えるとき**：`supabase/schema.sql`・`lib/types.ts`・`lib/changes.ts` をそろえて直し、`lib/change-log.ts` の `FIELD_LABEL` に名前を足す。`create table if not exists` なので、列の追加は `alter table … add column if not exists` を別に書く。**SQL を先にユーザーに実行してもらい、その後で `main` に入れる**（逆にすると本番が止まる）
- SQL の最後の「準備ができました」は、前の版を実行しても同じ文が出る。新しい版が入ったかは、足した表への `select count(*)` などで確かめてもらう
- Supabase の Free は、1週間ほど使わないと一時停止になる（管理画面の Resume project で再開）
- Free には自動の控えがない。ときどき JSON の書き出しをお願いする（変更ログは JSON に入らない）
- `main` への push はすぐ本番に出る。画面を変えるときはブランチで作り、ユーザーに確かめてから入れる

## 4. 気づいていること（直していない）

- 変更ログ
  - 「誰が」は残らない（共通パスワードのため）。人を増やすときに足す
  - 元に戻す操作はない（消す前の行・入れ替える前の全データは `before` に記録してある）
  - 「自分」の設定の変更と、並び順は残さない
  - 古い記録を消す仕組みはない（いまの使い方なら当面いらない）
- タスク（WBS）には期限だけで、開始日がない（Vol.14 で案内したが、足すとは決めていない）
- Vol.13 からの持ち越し：画面を開いたままだと、ほかの PC の変更は出ない（画面に戻ったとき・「AIで整理する」を押したときに読み直す）／同じ1件を2か所で変えると、後から保存したほうでその1件が丸ごと上書きされる
- Vol.12 からの持ち越し：マイルストーン（◆）はドラッグできない／「◯月」だけのマイルストーンは月の初日に置く／メモの確認中の内容は再読み込みで消える／祝日は 2027年末まで
- 本番の URL は Claude の環境からは開けない（デプロイの成否は GitHub のコミットの状態で見る）

## 手元で試すとき

- Postgres 16 は環境に入っている（`/usr/lib/postgresql/16/bin`。`postgres` ユーザーで動かす）。役割は `anon`・`authenticated`・`service_role`（bypassrls）を先に作る
- PostgREST は無くてもよい。`POST …/rpc/<関数名>` を受けて、`psql` で `set role service_role; select to_jsonb(public.<関数名>(引数 => 値))` を実行して返す小さな中継を Node で書けば足りる。`SUPABASE_URL` をその中継に向け、`SUPABASE_SECRET_KEY` は `sb_secret_test` などにする
- `npm run build` → `node node_modules/next/dist/bin/next start -p 3201`
- 画面は Playwright（`/usr/bin/google-chrome`）で 1440px 幅で撮る。キャンバスには `upload_asset` で上げ、`project/PgeV1*.dc.html` と `project/canvas.json`（boards・order）に足す（足す直前に canvas.json を読み直す）

## Vol.15 の最初に貼る指示（例）

```
PGE（Phase 0）の続きです（Vol.15）。
リポジトリの docs/handoff-vol14.md と CLAUDE.md を読んでから、メモの 2. の順で始めたいです。
テーマ：テスト運用で出た直し（続き）
リポジトリ：GO-YAGINUMA/pge-v1（ブランチ main）
本番：https://pge-v1.vercel.app
設計図のキャンバス：https://claude.ai/artifact/Hrr9B719126JtDLkg45ChZ
返答は日本語でお願いします。確認したいことが複数あるときは、まず数を示してから1つずつ、選択肢には A・B などの記号をつけて質問してください。
画面はキャンバスにアートボードとして並べてください。
```
