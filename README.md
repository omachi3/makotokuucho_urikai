# 真空調 月次台帳

Excel「2026年11月（真空調）_見やすく版」をもとにした、スマホでも見られて入力できる月次台帳アプリです。
Claude のアーティファクトとして公開しています（データはアーティファクトのデータベースに保存されます）。

## ファイル

| ファイル | 内容 |
| --- | --- |
| `index.html` | アプリ本体（まとめ・売掛・買掛・年間・受注の5タブ） |
| `seed.json` | Excel の2026年11月分から取り出した初期データ（取り込みボタンで読み込む） |
| `tools/extract.js` | Excel（.xlsx を展開したフォルダ）から `seed.json` を作るスクリプト |
| `tools/serve.js` | 手元で確認するための簡易サーバー（ポート 8765） |

## 手元で確認する

```powershell
node tools/serve.js .
```

ブラウザで http://localhost:8765 を開きます。アーティファクトの外では保存先がないため、`seed.json` の内容を表示するだけになります。

## seed.json を作り直す

```powershell
Copy-Item "2026年11月（真空調）_見やすく版.xlsx" src.zip
Expand-Archive src.zip xlsx -Force
node tools/extract.js xlsx seed.json
```

## 注意

`seed.json` には取引先名と金額が入っています。リポジトリは非公開のままにしてください。
