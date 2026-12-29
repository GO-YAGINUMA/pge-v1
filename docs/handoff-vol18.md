# PGE 設計 ― Vol.18 引き継ぎメモ（→ Vol.19）

作成：2026年12月29日 ／ 次回 Vol.19 のテーマ：**テスト運用で出た直し**（「変更理由」と「今日」を使ってみた感想から始める）

- リポジトリ：`GO-YAGINUMA/pge-v1`（`main`。Vercel が push のたびに自動でデプロイ）
- 本番の URL：**https://pge-v1.vercel.app**（ベーシック認証）
- Vercel：チーム Uniaim_TEST のプロジェクト `pge-v1`。環境変数は4つ（`BASIC_AUTH_USER`・`BASIC_AUTH_PASSWORD`・`SUPABASE_URL`・`SUPABASE_SECRET_KEY`。すべて Production だけ）
- Supabase：組織 uniaim（Free）のプロジェクト PGE（東京）。`supabase/schema.sql` は Vol.18 の版（`reasons`・`change_reasons` の表と `pge_set_reason` を追加）まで実行済み（ユーザーが実行）
- 設計図（キャンバス）：https://claude.ai/artifact/Hrr9B719126JtDLkg45ChZ の **12段目**（ボード y=56284、横は 1520px おき。x=48640〜54720 に Vol.18 の画面5枚、x=56240 に付箋。次に足すときは x=57760 から）

## 1. Vol.18 で本番に入れたもの

- **変更理由**（CLAUDE.md の決定事項 25）：計画が変わったとき（日付・「保留」・削除）の直後に、画面の下でドロップダウンを出して聞く。選ばなくてもよい。変更ログと詳細の「変更の履歴」から、後で付ける・直す・外せる。選択肢は設定の画面で変える
- 決め方は `lib/reasons.ts`、画面は `components/changes/ReasonPrompt.tsx`（直後の枠）と `ReasonPicker.tsx`（ドロップダウン）、保存は `POST /api/logs` → `pge_set_reason`
- ブランチ `vol18-change-reason` は `main` に入れ終わった

## 2. 本番での確認

- デプロイの成功は GitHub の状態で確かめた。**本番の画面で理由が記録されて残るかは、ユーザーの確認待ち**

## 3. 気づいていること（まだ直していない）

- 「メモから一括更新」で入れたものは、表示期間の外でも期間を動かさない。隠れたプロジェクトは件数も出ない
- 子タスクの期限が、親プロジェクトの終了日より後でも知らせない
- 詳細画面で書きかけの子タスクは、Enter を押さずに閉じると消える（追加画面では一緒に入る）
- 「今日」の中身は設定の「自分」で絞る。「自分」を別の人に変えると、前の人の分は見えなくなる（消えはしない）
- 「今日」で終えた子タスクを次の日以降に編集すると、最終更新日が進むので、その日の「終わったもの」にまた出る（`lib/today.ts` は完了日を `updated_at` で見ている）
- 用事を子タスクに変える操作は、まだない（何日も残る用事が出てきたら検討）
- メモの読み取り（Vol.15 からの持ち越し）：名前が少し似ているだけで「変更」になることがある／登録のない人は「さん」を付けたときだけ知らせる／今ある子タスクの日付・担当は、メモからは変えられない
- 日付の欄に年を手で打つと、途中の値（0002年など）も保存され、変更ログに残る
- 画面を開いたままだと、ほかの PC の変更は出ない／祝日は 2027年末まで
- 本番の URL は Claude の環境からは開けない（デプロイの成否は GitHub のコミットの状態で見る）
- AI を使わないと決めたいきさつは `docs/handoff-vol15.md` の 3
- 変更ログでは、「元に戻す」で戻した変更と、戻す前の変更の両方に「理由なし」が出る（Vol.18）
- 理由ごとの件数の集計や、「理由なし」だけを見る絞り込みは、まだない（Vol.18）
- JSON の書き出しには選択肢だけが入り、付けた理由は変更ログと同じく入らない（Vol.18）

## 4. 気をつけること

- 表や列を変えるときは `supabase/schema.sql`・`lib/types.ts`・`lib/changes.ts` をそろえる。列の追加は `alter table … add column if not exists` を別に書く。**SQL を先に実行してもらってから `main` に入れる**
- `main` への push はすぐ本番に出る。画面を変えるときはブランチで作り、キャンバスでユーザーに確かめてから入れる
- 返答は、作業の途中も含めて日本語で書く
- Supabase の Free は、1週間ほど使わないと一時停止になる（管理画面の Resume project で再開）。自動の控えもないので、ときどき JSON の書き出しをお願いする
- 凡例の言葉を変えるときは、`components/memo/MemoWindow.tsx` の `TEMPLATE` と `lib/memo.ts` の `TEMPLATE_WORDS` をそろえる

## 手元で試すとき

- Postgres 16 は環境に入っている（`/usr/lib/postgresql/16/bin`。`postgres` ユーザーで動かす）。役割は `anon`・`authenticated`・`service_role`（bypassrls）を先に作る。関数は `psql` で `set role service_role; select public.pge_apply('…'::jsonb);` のように直接呼べる
- 画面から保存まで通すときは、`/rest/v1/rpc/<関数名>` への POST を受けて `psql` に渡す小さなサーバーを立て、`SUPABASE_URL` をそこに向ける（`SUPABASE_SECRET_KEY` は `sb_secret_` で始まる適当な文字）。Vol.17・18 はこの方法で確かめた
- 画面だけなら、Playwright（`/usr/bin/google-chrome`）で `/api/data` への通信を差し替え、見本のデータを返すのが早い。日付は `clock.set_fixed_time` で決められる。日本の表記にするには `--lang=ja` と環境変数 `LANGUAGE=ja` を付ける
- `npm run build` → `node node_modules/next/dist/bin/next start -p 3201`
- 画面は 1440px 幅で撮り、`upload_asset` で上げて `project/PgeV1*.dc.html` と `project/canvas.json`（boards・order・notes）に足す（足す直前に canvas.json を読み直す）。上げる画像は `/tmp` ではなく `/home/claude` の下に置く

## Vol.19 の最初に貼る指示（例）

```
PGE（Phase 0）の続きです（Vol.19）。
リポジトリの docs/handoff-vol18.md と CLAUDE.md を読んでから始めたいです。
テーマ：テスト運用で出た直し
（ここに、使ってみて気になったことを書く）
リポジトリ：GO-YAGINUMA/pge-v1（ブランチ main）
本番：https://pge-v1.vercel.app
設計図のキャンバス：https://claude.ai/artifact/Hrr9B719126JtDLkg45ChZ
返答は日本語でお願いします。確認したいことが複数あるときは、まず数を示してから1つずつ、選択肢には A・B などの記号をつけて質問してください。
画面はキャンバスにアートボードとして並べてください。
```
