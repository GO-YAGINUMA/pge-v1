# PGE 設計 ― Vol.13 引き継ぎメモ（→ Vol.14）

作成：2026年12月29日 ／ 次回 Vol.14 のテーマ：**テスト運用で出た直し**（内容は会話の初めにユーザーに聞く）

- リポジトリ：`GO-YAGINUMA/pge-v1`（`main`。Vercel が push のたびに自動でデプロイ）
- 本番の URL：**https://pge-v1.vercel.app**（ベーシック認証）
- Vercel：チーム Uniaim_TEST のプロジェクト `pge-v1`。環境変数は4つ（`BASIC_AUTH_USER`・`BASIC_AUTH_PASSWORD`・`SUPABASE_URL`・`SUPABASE_SECRET_KEY`。すべて Production だけ）
- Supabase：組織 uniaim（Free）のプロジェクト PGE（東京）。表と関数は `supabase/schema.sql` を SQL Editor で実行して作った
- 設計図（キャンバス）：https://claude.ai/artifact/Hrr9B719126JtDLkg45ChZ の **12段目**（見出し y=55984、ボード y=56284、横は 1520px おき。次に足すときは x=7600 から）

## 1. Vol.13 でやったこと

- 保存先を localStorage から Supabase へ移した。ユーザーが本番で保存できることを確認済み（2026-12-29）
- 決めたことは CLAUDE.md の「決定事項」8〜13
- 新しい画面：保存先が空のとき／左下の保存の状態／つながらないとき／保存に失敗したとき
- テスト 40件・型チェック・lint・ビルドが通る。Postgres 16＋PostgREST を手元で動かし、2つのブラウザで取り込み・同時の変更・切断・再保存・ドラッグ・メモの反映を通しで確認

## 2. Vol.14 の最初にやること

1. 別の PC（か別のブラウザ）でも同じデータが見えたかを聞く（Vol.13 の終わりでは、保存できたことまで確認）
2. 使ってみて直したいところを聞き、数を示してから1つずつ決める

## 3. 気をつけること

- **表や列を変えるとき**：`supabase/schema.sql`・`lib/types.ts`・`lib/changes.ts` をそろえて直す。`create table if not exists` なので、列の追加は `alter table … add column if not exists` を別に書く。**SQL を先にユーザーに実行してもらい、その後で `main` に入れる**（逆にすると本番が止まる）
- Supabase の Free は、1週間ほど使わないと一時停止になる（管理画面の Resume project で再開）
- Free には自動の控えがない。ときどき JSON の書き出しをお願いする
- `main` への push はすぐ本番に出る。画面を変えるときはブランチで作り、ユーザーに確かめてから入れる

## 4. 気づいていること（直していない）

- 画面を開いたままだと、ほかの PC の変更は出ない（画面に戻ったとき・「AIで整理する」を押したときに読み直す）
- 同じ1件を2か所で変えると、後から保存したほうでその1件が丸ごと上書きされる（項目ごとには合わせない）
- Vol.12 からの持ち越し：マイルストーン（◆）はドラッグできない／「◯月」だけのマイルストーンは月の初日に置く／メモの確認中の内容は再読み込みで消える／祝日は 2027年末まで
- 本番の URL は Claude の環境からは開けない（デプロイの成否は GitHub のコミットの状態で見る）

## 手元で試すとき

- Supabase の代わりに Postgres と PostgREST（GitHub のリリースから取得できる）を動かし、`/rest/v1` を外して `apikey` を JWT に替える小さな中継を挟む。`SUPABASE_URL` をその中継に向け、`npm run build` → `npx next start -p 3200`
- 役割は `anon`・`authenticated`・`service_role`（bypassrls）・`authenticator` を先に作る
- 画面は Playwright で 1440px 幅で撮る。キャンバスには `upload_asset` で上げ、`project/PgeV1*.dc.html` と `project/canvas.json`（boards・order）に足す

## Vol.14 の最初に貼る指示（例）

```
PGE（Phase 0）の続きです（Vol.14）。
リポジトリの docs/handoff-vol13.md と CLAUDE.md を読んでから、メモの 2. の順で始めたいです。
テーマ：テスト運用で出た直し
リポジトリ：GO-YAGINUMA/pge-v1（ブランチ main）
本番：https://pge-v1.vercel.app
設計図のキャンバス：https://claude.ai/artifact/Hrr9B719126JtDLkg45ChZ
返答は日本語でお願いします。確認したいことが複数あるときは、まず数を示してから1つずつ、選択肢には A・B などの記号をつけて質問してください。
画面はキャンバスにアートボードとして並べてください。
```
