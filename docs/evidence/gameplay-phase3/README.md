# フェーズ3の実画面検証

Chromiumで本番ビルドを読み込み、1440×900のPCと390×844のスマホ相当画面、演出軽減設定を確認した。

- [操作検証](ui-verification.json) に、購入・配置・取り消し・回収・育成・音とカメラの設定・中断再開の検証を保存した。[ショップ](mobile-shop.png) と [育成](mobile-training.png) はスマホ相当の画面。
- [台帳・因果・演出の検証](ledger-and-cinema-verification.json) では、旧保存の得点を維持して復元し、復元時点の得点へのCP再加算を防いだ。話題カードを購入・使用し、乗客の会話とアイテム名付きの因果を確認した。同じ区間でクールダウン中に試した配置では、在庫を消費しなかった。連続の再読み込みで台帳は同一。不整合のある保存の上書きも防いだ。[購入後の因果記録](mobile-item-causal-record.png)
- [決闘](pc-natural-duel.png) は検証用シード `phase3-evening-83` の無操作運行、[乱闘](mobile-natural-brawl.png) は `commute-2` の育成・アイテム併用運行で発生した実イベントの保存から再開した。通常時は演出スキップができ、[演出軽減時](mobile-reduced-natural-brawl.png) は自動カメラを止めた。

再現は `npm run build` の後に `node scripts/verify-phase3-ui.cjs <出力先>`。決闘・乱闘を含む場合は、フェーズ3の測定で出力した `-world.json` と `-profile.json` の共通ファイル名部分を環境変数 `PHASE3_DUEL`、`PHASE3_BRAWL` に指定する。通常操作を以前に確認済みの場合は `PHASE3_FOCUSED=1` で台帳と演出だけを確認できる。

[終着結果と報酬の再読込](settlement-verification.json) は、上記の乱闘保存から通常の時間進行で終着した結果を用いた。2回の再読み込み後も4,485点、560 CP、精算済み1運行を維持した。精算済み台帳のスコアだけ変更した保存は拒否し、そのまま保持した。この確認は、精算済みの保存ペアを `PHASE3_SETTLEMENT` に指定して再現できる。
