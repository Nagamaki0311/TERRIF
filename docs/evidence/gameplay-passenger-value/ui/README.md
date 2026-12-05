# 乗客価値と演出のブラウザー確認

ChromiumのPC相当（1440×900）とスマホ相当（390×844）で本番ビルドを確認した。初期2倍速と保存済み1倍速の維持、乗客価値と降車見込み、育成、編成、VS・乱闘カットインとスキップ、OSおよびゲーム内の演出軽減を検証した。終着の保存から実際に85人が降車し、まとめ表示と85 CPの精算を確認。2回再読込しても同じ台帳と残高だった。[検証結果](verification.json)

- [決闘とVS](pc-duel.png)
- [スマホ相当の乱闘](mobile-brawl.png)
- [ゲーム内設定の演出軽減](mobile-setting-brawl.png)
- [編成と降車見込み](mobile-formation-value.png)
- [複数人の降車報酬](pc-departure-batch.png)

オーラは4人をLv.2〜5にした検証用セーブで段階を並べて確認した。[PC](value-aura-pc.png) · [スマホ相当](value-aura-phone.png) · [演出軽減](value-aura-reduced-phone.png) · [描画記録](value-aura-verification.json)

再現は `npm run build` の後に `node scripts/verify-passenger-value-ui.cjs`。入力の実運行セーブは `VALUE_TERMINAL`、`VALUE_DUEL`、`VALUE_BRAWL` で指定する。
