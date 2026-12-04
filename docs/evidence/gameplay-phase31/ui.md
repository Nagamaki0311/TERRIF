# フェーズ3.1の画面検証

本番ビルドをChromiumのPC相当1440×900とスマホ相当390×844で起動した。両方で例外と横方向のはみ出しは0件。

- ショップの廃止5商品が表示されない。ボトル購入後に配置をキャンセルしても消費をせず、配置中は回収枠を占有する。回収時に在庫が戻った。[PCのショップ](pc-shop.png)・[スマホ相当のショップ](mobile-shop.png)
- 指南書で次回の育成を割引。編成から対象を一度外して戻し、育成後の新しい運行に同じ人物とLv.3を引き継いだ。再読み込み後も編成と育成が一致した。[PCの編成](pc-formation.png)・[スマホ相当の編成](mobile-formation.png)
- 旧版 `6bf0894` の購入・配置処理で生成した保存を読み込んだ。配置済みの缶は回収時にボトル1本となり、未使用の話題カード1枚は60 CPに換算された。続けて2回読み込んでも残高・在庫は増えなかった。[旧保存の入力](legacy-v1-active-can.json)

再現時はPlaywrightとChromiumを用意し、リポジトリのルートから実行する。

```sh
npm run build
PHASE31_LEGACY=docs/evidence/gameplay-phase31/legacy-v1-active-can.json node scripts/verify-phase31-ui.cjs
```

[検証結果](ui-verification.json)
