# PGE 設計 ― Vol.16 引き継ぎメモ（→ Vol.17）

作成：2026年12月29日 ／ 次回 Vol.17 のテーマ：**「今日」の画面を本番に入れる**（画面は決定済み。残りは保存の仕組み）

- リポジトリ：`GO-YAGINUMA/pge-v1`（`main`。Vercel が push のたびに自動でデプロイ）
- **「今日」のブランチ：`vol16-today`**（画面と計算はできている。`main` には入れていない）
- 本番の URL：**https://pge-v1.vercel.app**（ベーシック認証）
- Vercel：チーム Uniaim_TEST のプロジェクト `pge-v1`。環境変数は4つ（`BASIC_AUTH_USER`・`BASIC_AUTH_PASSWORD`・`SUPABASE_URL`・`SUPABASE_SECRET_KEY`。すべて Production だけ）
- Supabase：組織 uniaim（Free）のプロジェクト PGE（東京）。`supabase/schema.sql` は Vol.15 の版まで実行済み（Vol.16 で本番に入れたものは、表も列も変えていない）
- 設計図（キャンバス）：https://claude.ai/artifact/Hrr9B719126JtDLkg45ChZ の **12段目**（見出し y=55984、ボード y=56284、横は 1520px おき。x=44080 に Vol.16 の付箋。次に足すときは x=45600 から）

## 1. Vol.16 で本番に入れたもの（決めたことは CLAUDE.md の「決定事項」22・23）

- **「NEW」の目印**：新しく追加したプロジェクト・子タスク・マイルストーンに3営業日（`lib/new-mark.ts`）
- **追加したものが隠れない**：今日の日付で追加したマイルストーンが、表示期間（1〜6月）の外に入って見えなかった。12月のうちは今月から表示し、追加したら見えるところまで期間を動かす。「範囲外 n」も押せる
- **子タスクの表**：1件1行。続けて追加・貼り付け・プロジェクトの追加画面での入力（`components/drawer/TaskTable.tsx`）

## 2. Vol.17 の最初にやること：「今日」の画面を本番に入れる

画面はユーザーが確認済み（キャンバスの `PgeV1TodayEmpty`・`PgeV1Today`）。決めたことは CLAUDE.md の決定事項 24。

ブランチにあるもの：`app/(app)/today`・`components/today/TodayView.tsx`・`lib/today.ts`（候補の分け方・持ち越しの日数）・`lib/ops.ts` の `addTodo` ほか・`lib/types.ts` の `Todo`・`lib/changes.ts` の `todos`・`lib/__tests__/today.test.ts`・サイドメニュー

残りの作業（この順で）：
1. `vol16-today` に切り替え、`main` を取り込む
2. `supabase/schema.sql` に `todos` を足す。まだ何も書いていない
   - 表：`todo_id`（主キー）・`member_id`（`members`。消えたら一緒に消す）・`task_id`（`initiative_tasks`。同じく）・`title`・`added_on`（date）・`done_on`（date）・`sort_order`・`created_at`・`updated_at`
   - `pge_load` に `todos` を足す。`pge_apply` に保存・削除・全部の入れ替えを足す（子タスクの後に入れる）。RLS を有効にする表の一覧にも足す
   - 変更ログの trigger は**付けない**（出し入れが細かいので残さない）
   - 実行結果に、新しい版が入ったか分かる列を足す
3. `lib/ops.ts` の `deleteMember` で、その人の `todos` も消す（いまは残る）
4. 手元の Postgres で、保存・読み込み・全部の入れ替え・2回続けて実行しても壊れないことを確かめる
5. **SQL を先にユーザーに実行してもらい、結果を聞いてから `main` に入れる**（先に画面だけ入れると、「今日」に入れたものが保存されずに消える）
6. 入れた後に再読み込みをお願いし、使ってもらう

## 3. 返事をもらっていないこと・気づいていること

- 「範囲外 1」の言葉を変えるか（A：表示期間の外に1件〔おすすめ〕／B：ほか1件／C：いまのまま）。聞いたが、「今日」の話に移ったので返事はまだ
- 「メモから一括更新」で入れたものは、表示期間の外でも期間を動かさない。隠れたプロジェクトは件数も出ない
- 子タスクの期限が、親プロジェクトの終了日より後でも知らせない
- 詳細画面で書きかけの子タスクは、Enter を押さずに閉じると消える（追加画面では一緒に入る）
- 「今日」の中身は設定の「自分」で絞る。「自分」を別の人に変えると、前の人の分は見えなくなる（消えはしない）
- 用事を子タスクに変える操作は、まだない（何日も残る用事が出てきたら検討）
- メモの読み取り（Vol.15 からの持ち越し）：名前が少し似ているだけで「変更」になることがある／登録のない人は「さん」を付けたときだけ知らせる／今ある子タスクの日付・担当は、メモからは変えられない
- 日付の欄に年を手で打つと、途中の値（0002年など）も保存され、変更ログに残る
- 画面を開いたままだと、ほかの PC の変更は出ない／祝日は 2027年末まで
- 本番の URL は Claude の環境からは開けない（デプロイの成否は GitHub のコミットの状態で見る）
- AI を使わないと決めたいきさつは `docs/handoff-vol15.md` の 3

## 4. 気をつけること

- 表や列を変えるときは `supabase/schema.sql`・`lib/types.ts`・`lib/changes.ts` をそろえる。列の追加は `alter table … add column if not exists` を別に書く
- `main` への push はすぐ本番に出る。画面を変えるときはブランチで作り、キャンバスでユーザーに確かめてから入れる
- 返答は、作業の途中も含めて日本語で書く
- Supabase の Free は、1週間ほど使わないと一時停止になる（管理画面の Resume project で再開）。自動の控えもないので、ときどき JSON の書き出しをお願いする
- 凡例の言葉を変えるときは、`components/memo/MemoWindow.tsx` の `TEMPLATE` と `lib/memo.ts` の `TEMPLATE_WORDS` をそろえる

## 手元で試すとき

- Postgres 16 は環境に入っている（`/usr/lib/postgresql/16/bin`。`postgres` ユーザーで動かす）。役割は `anon`・`authenticated`・`service_role`（bypassrls）を先に作る。関数は `psql` で `set role service_role; select public.pge_apply('…'::jsonb);` のように直接呼べる
- 画面だけなら、Playwright（`/usr/bin/google-chrome`）で `/api/data` への通信を差し替え、見本のデータを返すのが早い。日付は `clock.set_fixed_time` で決められる。日本の表記にするには `--lang=ja` と環境変数 `LANGUAGE=ja` を付ける
- `npm run build` → `node node_modules/next/dist/bin/next start -p 3201`
- 画面は 1440px 幅で撮り、`upload_asset` で上げて `project/PgeV1*.dc.html` と `project/canvas.json`（boards・order）に足す（足す直前に canvas.json を読み直す）。上げる画像は `/tmp` ではなく `/home/claude` の下に置く

## Vol.17 の最初に貼る指示（例）

```
PGE（Phase 0）の続きです（Vol.17）。
リポジトリの docs/handoff-vol16.md と CLAUDE.md を読んでから、メモの 2. の順で始めたいです。
テーマ：「今日」の画面を本番に入れる
リポジトリ：GO-YAGINUMA/pge-v1（ブランチ main。「今日」の画面は vol16-today）
本番：https://pge-v1.vercel.app
設計図のキャンバス：https://claude.ai/artifact/Hrr9B719126JtDLkg45ChZ
返答は日本語でお願いします。確認したいことが複数あるときは、まず数を示してから1つずつ、選択肢には A・B などの記号をつけて質問してください。
画面はキャンバスにアートボードとして並べてください。
```
