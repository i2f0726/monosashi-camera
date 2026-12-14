# ものさしカメラ（AR で長さ・広さをはかる）

2026-12-14 試作1。手本は YouTube ショート「ruler 7」（Bamboo Mobile の AR 定規アプリ）。機能は似せるが、名前・見た目は余白工房のもの。

## できること
- 距離・高さ・広さ（多角形）・箱（体積）・角度の5つ
- 単位：cm／mm／m／尺。広さは m² に「約◯畳・◯坪」（1畳＝1.62m²、不動産表示の基準）、箱は L でも
- 結果を「保存」→ ホームの「記録」にメモつきで残る（端末の中だけ。localStorage）。「送る・コピー」で LINE などへ

## しくみ
- WebXR（immersive-ar＋hit-test＋dom-overlay）。**Android の Chrome＋「Google Play 開発者サービス（AR）」対応機種だけ**。iPhone の Safari は不可
- 3D の描画は使わず、点と線を画面の 2D キャンバスに投影して描いている（ライブラリなし）
- ファイル：`index.html`・`style.css`・`app.js`（画面と AR）・`geom.js`（計算と表示）・`sw.js`・`manifest.webmanifest`・`icons\`（`make_icons.py` で作り直せる）
- PC で見るとき：`node serve.js` → http://localhost:8765/ （AR は動かない。「この端末では使えません」と出るのが正しい）

## 実機で試す
WebXR は https でないと動かないので GitHub Pages に置く。`deploy.bat` をダブルクリック → https://i2f0726.github.io/monosashi-camera/ をスマホの Chrome で開く。

## 確認済み（PC のにせ AR で）
距離 50.0cm／高さ 80.0cm／角度 90.0°／広さ 1.0×0.7m → 0.70m²・周 340cm／箱 60×40×35cm → 84.0L、保存とメモ。**実機ではまだ試していない。**

## 次にやること
- 実機で：面の見つけやすさ、点のずれ、ボタンの押しやすさ、文字の大きさ
- 写真に寸法を書き込んで残す機能は、WebXR ではカメラ画像を取れないので保留（ネイティブ版で検討）
- よければ Play ストア（TWA）へ。HOOP SIGHT と同じ手順
