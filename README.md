# 山口大学理学部サイト向け TeX（MathJax v3）リアルタイムプレビュー

WordPressベースの山口大学理学部サイトにおけるコラム執筆者向けに、本番サイトと同一の MathJax v3 デフォルト設定・Noto Sans JP フォント環境を手元で再現するフロントエンド完結型プレビューアプリです。

## 主な機能

- **本番同一の MathJax v3 設定**
  - `https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-mml-chtml.js` をデフォルト設定のまま利用（`window.MathJax` のカスタム設定なし）
  - 有効なインライン数式: `\(...\)`
  - 無効なインライン数式: `$...$`（本番同様に変換されません）
  - 有効なディスプレイ数式: `\[...\]`, `$$...$$`, `\begin{align}...\end{align}`, `\begin{equation}...\end{equation}`, `\begin{eqnarray}...\end{eqnarray}` 等
- **リアルタイムプレビュー & 幅切り替え**
  - PC記事幅 (`760px`) / タブレット (`600px`) / スマホ幅 (`375px`) / 全幅 (`100%`) をワンクリックで切り替え
- **公開前チェック補助機能**
  - 無効な `$...$` 記法の自動検出と `\(...\)` への一括変換
  - MathJax 構文エラー（`mjx-merror`）の件数・内容サマリー表示
  - プレビュー幅からはみ出す数式の検出と赤枠ハイライト
  - TeX スニペット挿入、HTMLモード切替、ローカル自動保存

## ファイル構成

```text
/
├── index.html   # アプリ本体（MathJax v3・Noto Sans JP読み込み）
├── style.css    # UIおよび本番サイト風のプレビュースタイル
└── app.js       # 入力処理・デバウンス・MathJax動的レンダリング・補助機能
```

## ローカルでの使い方

ビルド手順は不要です。`index.html` をブラウザで直接開くか、任意の静的サーバーで配信してください。

```bash
python3 -m http.server 8000
```

## GitHub Pages での公開手順

1. GitHub 上で新しいリポジトリを作成し、このフォルダの内容を `main` ブランチへプッシュします。
2. リポジトリの **Settings** > **Pages** を開きます。
3. **Source** で `Deploy from a branch` を選択し、Branch に `main`、フォルダに `/ (root)` を指定して **Save** をクリックします。
4. 数分後に `https://<ユーザー名>.github.io/<リポジトリ名>/` で公開されます。
