# PGE 設計 ― Vol.15 引き継ぎメモ（→ Vol.16）

作成：2026年12月29日 ／ 次回 Vol.16 のテーマ：**テスト運用で出た直し（続き）**（内容は会話の初めにユーザーに聞く）

- リポジトリ：`GO-YAGINUMA/pge-v1`（`main`。Vercel が push のたびに自動でデプロイ）
- 本番の URL：**https://pge-v1.vercel.app**（ベーシック認証）
- Vercel：チーム Uniaim_TEST のプロジェクト `pge-v1`。環境変数は4つ（`BASIC_AUTH_USER`・`BASIC_AUTH_PASSWORD`・`SUPABASE_URL`・`SUPABASE_SECRET_KEY`。すべて Production だけ）
- Supabase：組織 uniaim（Free）のプロジェクト PGE（東京）。`supabase/schema.sql` は Vol.15 の版まで実行済み（ユーザー確認済み）
- 設計図（キャンバス）：https://claude.ai/artifact/Hrr9B719126JtDLkg45ChZ の **12段目**（見出し y=55984、ボード y=56284、横は 1520px おき。x=27360 に Vol.15 の付箋。次に足すときは x=28880 から）

## 1. Vol.15 でやったこと（決めたことは CLAUDE.md の「決定事項」17〜21）

- **マイルストーン（◆）のドラッグ**：バーと同じ操作。共通の処理は `components/roadmap/useDayDrag.ts`
- **子タスクの開始日**：`initiative_tasks.start_date`（任意）。詳細・リスト・変更ログに出る
- **滞留の判定ルールを設定に**：日数2つと期限超過の扱い。`app_settings` の3列（`slowing_days`・`stalled_days`・`overdue_level`）。開始日が来るまでは数えない（プロジェクトも子タスクも）
- **メモの整理**：AI は使わないと決め、窓に書き方の凡例（カテゴリー名・タスク名・期間・担当者）を出した。「└」か字下げで子タスク、「◆」でマイルストーン。「型を入れる」で型を入れて書き換えられる
- テスト 67件・型チェック・lint・ビルドが通る

## 2. Vol.16 の最初にやること

1. 本番で使ってみた結果を聞く（とくに、メモの凡例どおりに書いて思ったとおりに分かれるか、判定ルール、子タスクの開始日）
2. 直したいところを聞き、数を示してから1つずつ決める

## 3. AI を使わないと決めたいきさつ（同じ話を繰り返さないため）

- Claude API：Team プランに付く毎月のクレジットは、ほかの人の Console の組織につながっていて、GO さんの組織では使えない → やめた
- 会社の Workspace の Gemini：人が画面で使うもので、アプリから裏で呼び出せない。依頼文をコピーして貼る流れは、手間なので採らない（ブランチ `vol15-gemini-paste`）
- Gemini API の有料枠：支払い設定が難しいのでやめた。無料枠は、内容が製品改善に使われるので使わない（呼び出しはブランチ `vol15-gemini-api` に用意済み。見本の返事でだけ確認）
- 支払い設定ができるようになったら：`vol15-gemini-api` を `main` に取り込み、Vercel に `GEMINI_API_KEY` を入れる。鍵があると、凡例の代わりに「AIで整理する」が出る

## 4. 気をつけること

- **表や列を変えるとき**：`supabase/schema.sql`・`lib/types.ts`・`lib/changes.ts` をそろえて直し、`lib/change-log.ts` の `FIELD_LABEL` に名前を足す。列の追加は `alter table … add column if not exists` を別に書く。**SQL を先にユーザーに実行してもらい、結果を聞いてから `main` に入れる**
- SQL の結果には、新しい版が入ったか分かる列を出している（タスクの開始日の列・滞留の判定ルール）。次に変えるときも、確かめられる列を足す
- 列を足した後は、開いたままの古い画面で保存すると新しい列が空になる。デプロイの後に再読み込みをお願いする
- 凡例の言葉を変えるときは、`components/memo/MemoWindow.tsx` の `TEMPLATE` と `lib/memo.ts` の `TEMPLATE_WORDS` をそろえる
- Supabase の Free は、1週間ほど使わないと一時停止になる（管理画面の Resume project で再開）。自動の控えもないので、ときどき JSON の書き出しをお願いする
- `main` への push はすぐ本番に出る。画面を変えるときはブランチで作り、ユーザーに確かめてから入れる

## 5. 気づいていること（直していない）

- メモの読み取り
  - 今ある案件と名前が少し似ているだけで「変更」になることがある（`MATCH_THRESHOLD` 0.6）。確認画面の「区分」で新規に直せる
  - 登録のない人は「さん」を付けたときだけ知らせる。付いていないと名前の一部になる
  - 今ある子タスクの日付・担当は、メモからは変えられない（同じ名前は外して知らせる）
  - 1つの文章から子タスクへは分けない（「。」で分けて別々の件になる）
- 日付の欄に年を手で打つと、途中の値（0002年など）も保存され、変更ログに残る
- Vol.14 からの持ち越し：変更ログに「誰が」は残らない・元に戻す操作はない／画面を開いたままだと、ほかの PC の変更は出ない／同じ1件を2か所で変えると後から保存したほうが残る／「◯月」だけのマイルストーンは月の初日に置く／メモの確認中の内容は再読み込みで消える／祝日は 2027年末まで
- 本番の URL は Claude の環境からは開けない（デプロイの成否は GitHub のコミットの状態で見る）

## 手元で試すとき

- Postgres 16 は環境に入っている（`/usr/lib/postgresql/16/bin`。`postgres` ユーザーで動かす）。役割は `anon`・`authenticated`・`service_role`（bypassrls）を先に作る
- PostgREST は無くてもよい。`POST …/rpc/<関数名>` を受けて、`psql` で `set role service_role; select to_jsonb(public.<関数名>(引数 => 値))` を実行して返す小さな中継を書けば足りる。`SUPABASE_URL` をその中継に向け、`SUPABASE_SECRET_KEY` は `sb_secret_test` などにする
- 画面だけなら、Playwright で `/api/data` への通信を差し替え、初期データを返すのが早い
- `npm run build` → `node node_modules/next/dist/bin/next start -p 3201`
- 画面は Playwright（`/usr/bin/google-chrome`）で 1440px 幅で撮る。日付を日本の表記にするには、`--lang=ja` と環境変数 `LANGUAGE=ja` を付けて起動する。キャンバスには `upload_asset` で上げ、`project/PgeV1*.dc.html` と `project/canvas.json`（boards・order）に足す（足す直前に canvas.json を読み直す）

## Vol.16 の最初に貼る指示（例）

```
PGE（Phase 0）の続きです（Vol.16）。
リポジトリの docs/handoff-vol15.md と CLAUDE.md を読んでから、メモの 2. の順で始めたいです。
テーマ：テスト運用で出た直し（続き）
リポジトリ：GO-YAGINUMA/pge-v1（ブランチ main）
本番：https://pge-v1.vercel.app
設計図のキャンバス：https://claude.ai/artifact/Hrr9B719126JtDLkg45ChZ
返答は日本語でお願いします。確認したいことが複数あるときは、まず数を示してから1つずつ、選択肢には A・B などの記号をつけて質問してください。
画面はキャンバスにアートボードとして並べてください。
```
