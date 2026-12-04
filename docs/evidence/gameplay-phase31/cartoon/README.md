# カートゥーン演出の実画面

`verification.json` は自然発生したイベントの保存を本番ビルドで再開した検証。PCでは口論から回避へつながる通常の連鎖と決闘、390pxのスマホ相当では4倍速の乱闘を確認した。OSとゲーム内設定の演出軽減、ミュート、操作領域の表示、Canvasへの実際のフレーム描画、Web Audioの再生開始を検査した。エラーは0件。

- [通常の連鎖](pc-ordinary-chain.png)
- [決闘](pc-duel.png)
- [乱闘](mobile-brawl.png)
- [OSの演出軽減](mobile-reduced-brawl.png)
- [ゲーム内設定の演出軽減](mobile-setting-reduced-brawl.png)

再現は本番ビルド後の `node scripts/verify-cartoon-ui.cjs`。入力には計測スクリプトで採取した自然発生時の保存が必要。効果音は `python scripts/generate-effects.py --cartoon-only` で再生成する。映像素材は `src/cartoon.ts` のフレーム定義とキャッシュから生成する。
