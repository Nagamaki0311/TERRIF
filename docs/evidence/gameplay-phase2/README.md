# フェーズ2の実画面検証

- [PCでのLv.5](pc-lv5.png)・[スマホ相当でのLv.5](mobile-lv5.png)・[演出軽減](mobile-reduced-lv5.png)は、無介入の `commute-2` が通常進行で到達した複合エピソードを、保存時刻22:57からブラウザーで再開した記録です。画面上の人数は複合後に直接反応した人数です。
- [PCの85人混雑](pc-crowd-4x.png)・[スマホ相当の85人混雑](mobile-crowd-4x.png)は、調整中の `commute-1` が実際に生成した85人の保存から、現行ビルドで再開した画面です。再開後の乗降で撮影時の人数は前後します。
- [運行記録](mobile-record.png)では、通常・特殊・介入関連の得点、規模、きっかけ、発生地点への移動を確認できます。
- [検証結果とフレーム時間](ui-verification.json)は、Chromiumの1440×900と390×844・DPR 2を対象とし、1倍と4倍で描画フレーム間隔を各150回測定したものです。サイト内で停止と再読込、記録からの地点移動、ミュート保存、タッチによる注目操作、演出軽減、横方向のはみ出しと例外の有無も確認しました。

ビルド後、PlaywrightとChromiumのある環境で次のコマンドを実行すると再現できます。

```sh
node scripts/verify-phase2-ui.cjs docs/evidence/gameplay-phase2/crowd-save.json docs/evidence/gameplay-phase2/lv5-save.json docs/evidence/gameplay-phase2
```
