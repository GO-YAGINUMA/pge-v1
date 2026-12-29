# PGE（Project Growth Engine）Phase 0

経営企画が毎日使う **ロードマップ作成・更新 ＆ タスク進捗・滞留管理ツール**。

- ロードマップ（`/roadmap`）：2027年1月〜6月の月次タイムライン、マイルストーン、レーン別の期間バー、詳細ドロワー
- タスク進捗・滞留管理（`/pm-board`）：親プロジェクト × WBS 子タスク、カンバン／リスト、🟡鈍化・🔴頓挫リスク
- 設定・マスタ管理（`/settings`）：カテゴリー・レーン・メンバー、JSON の書き出し・取り込み
- 全画面の「＋ メモから一括更新」：雑なメモ → AI で整理 → 反映前プレビュー → すべて反映

## 動かし方

```bash
npm install
cp .env.example .env.local   # 必要なら API キーを入れる（無くても簡易パースで動く）
npm run dev                  # http://localhost:3000
```

`npm test`（vitest）・`npm run typecheck`・`npm run lint`・`npm run build`

## Vercel

1. Vercel で「Add New → Project」からこのリポジトリを選ぶ（設定はそのまま）
2. Environment Variables に `BASIC_AUTH_USER`・`BASIC_AUTH_PASSWORD`（必須）と `ANTHROPIC_API_KEY` か `GEMINI_API_KEY` を入れる
3. Deploy。開くとユーザー名とパスワードを聞かれる

データはブラウザ（localStorage）に保存する。別の PC・ブラウザへは設定画面の JSON 書き出し・取り込みで移す。
