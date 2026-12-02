# TERRIF リポジトリ内のデータ・ファイル案内

更新日：2026-12-02  
対象：[Nagamaki0311/TERRIF](https://github.com/Nagamaki0311/TERRIF)  
公開版の基準コミット：`2cc188a`  
作業環境の場所：`/workspace/TERRIF`

現在のゲーム性改善・採点・介入・保存移行の仕様と検証は [gameplay-system.md](gameplay-system.md)、人物制作方式は [character-rig-production.md](character-rig-production.md) を参照してください。外部公開は今回実施していません。

## 1. 最初に見る場所

| 知りたいこと | 場所 |
|---|---|
| ゲームの起動・操作・開発方法 | [README.md](../README.md) |
| 現在のタスク | [docs/tasks.md](tasks.md) |
| 実施した作業・検証の履歴 | [docs/progress.md](progress.md) |
| 実際にゲームへ登録されている素材 | [public/art/passengers/atlas.json](../public/art/passengers/atlas.json) |
| 素材の収録範囲と不足 | [assets/coverage.json](../assets/coverage.json)、[assets/README.md](../assets/README.md) |
| 描画の修正・検証結果 | [docs/render-polish.md](render-polish.md) |
| 人物素材の不足詳細 | [docs/missing-assets-detail.md](missing-assets-detail.md) ※現時点では作業環境のみ |

新しい人物描画は `src/character-rig.ts` の共通骨格・20外見定義を使用。`assets/character-rig-coverage.json` に動作・接点・生成条件、`scripts/verify-character-render.cjs` に再検証手順、`docs/evidence/character-unification/` に比較画像と実画面があります。従来のアトラスは車内設備に継続利用し、旧人物画像も出典検証用に保存しています。以下の旧人物カバレッジ記述は基準コミット時点です。

**原画が保存されていること、候補があること、実アトラスに登録されていることは別。** 現在の実アトラスは20外見・222クリップ・467フレーム。v4／v5の新規本番採用は0件。

## 2. 全体構成

```text
TERRIF/
├── README.md                 ゲーム・開発の入口
├── AGENTS.md                 開発エージェントの作業規約
├── REVIEW.md                 レビューと完了判定の規約
├── CLAUDE.md                 関連する開発運用の指示
├── src/                      ゲームの実装
├── public/
│   ├── art/passengers/       ゲームが読み込む実アトラス
│   └── audio/                BGM・効果音・音源情報
├── assets/                   原画、加工条件、マスク、素材監査
├── scripts/                  素材抽出・検証・音生成のスクリプト
├── tests/                    ゲーム・描画・音・加工のテスト
├── docs/                     仕様、履歴、検証・調査資料
├── .github/workflows/        GitHub Pagesのビルド・公開処理
├── .claude/                  エージェント等の開発支援設定
├── index.html                Webアプリの入口
├── package.json              開発コマンド・依存関係
├── package-lock.json         npm依存の固定情報
├── tsconfig.json             TypeScript設定
└── vite.config.ts            Vite設定
```

## 3. ゲームコード：src/

| ファイル | 主な内容 | 変更時に注意する点 |
|---|---|---|
| [sim.ts](../src/sim.ts) | 乗客生成、属性、目的・行動選択、移動、座席選択・占有、乗降、出来事、時刻、経路、保存・移行 | ゲーム挙動の正本。素材に合わせてAIや占有を変えない |
| [scene.ts](../src/scene.ts) | Canvas2D描画、固定2.5D投影、素材読込、窓・座席・人物・荷物・床、奥行き、カメラ、選択判定、パン・ズーム | 素材の大きさと論理占有は別。描画からWorldや乱数を変更しない |
| [scene-animation.ts](../src/scene-animation.ts) | 描画専用の方向・姿勢・遷移、アトラス定義検証、フレーム選択 | フレーム再生の終了でゲーム状態を進めない |
| [main.ts](../src/main.ts) | 起動、画面DOM、固定tickの進行、1〜4倍速、停止、メニュー、詳細、保存・再開、素材読込の接続 | 速度・時間・非表示停止・操作の整合性 |
| [style.css](../src/style.css) | UI配色、余白、文字、画面幅対応、縦横表示、ボタン・記録画面 | スマホでの操作と全文可読性 |
| [audio.ts](../src/audio.ts) | BGM・SEの再生、音量・ミュート、ロード、再生制御 | ブラウザの音再生制約と停止時の処理 |

実装はTypeScript＋Vite＋Canvas2D。現在の`src/`には旧配置パズル用の独立ゲームモジュールはない。

## 4. 実際に読み込む素材：public/

### public/art/passengers/

| ファイル／フォルダ | 内容 |
|---|---|
| `atlas.png` | 抽出・整列済みのスプライト画像。人物だけでなく座席・窓・床・荷物等も含む |
| `atlas.json` | 画像参照、フレーム矩形・pivot・時間、人物種類・外見番号、方向・動作・姿勢、レイヤー、倍率、荷物条件、測定平面・接点等 |
| `build-recipe.json` | 保存済みの出典画像から同じアトラスを再構築するためのレシピ |
| `originals/<SHA>.png` | 登録素材の再構築に使う原画像・マスク等のハッシュ名コピー。全ファイルが新しい人物原画という意味ではない |

起動時は`main.ts`から相対URL `art/passengers/atlas.json`を読み込む。未採用の候補PNGをフォルダへ置くだけでは登録されない。

### public/audio/

- `night-express.ogg`：BGM。
- `place.wav`：ドアの空気圧を意識した効果音としても利用。
- `ui-*.wav`：選択・確認・キャンセル・移動等。
- `chain-*.wav`、`cutin.wav`、`burst.wav`、`reaction.wav`、`rare.wav`、`finish.wav`等：収録済みSE。ファイルの存在と、現行方式で常時使われることは別。
- `credits.json`：音源情報。

## 5. 原画・加工・カバレッジ：assets/

### 原画の保存場所

| 場所 | 内容 |
|---|---|
| `assets/source/01_passenger_characters.png` | 初回の人物シート |
| `assets/source/02_passenger_motions.png` | 初回の人物モーションシート |
| `assets/source/03_train_objects.png` | 初回の車内オブジェクトシート |
| `assets/source/04_object_animations.png` | 初回の設備・環境アニメーションシート |
| `assets/source/supplement/` | 補完パックの8原画。人物マスター、移動・座位セットA/B、座席背面、設備・窓、設備アニメーション。READMEも保存 |
| `assets/source/supplement-v2/original.png` | v2補完の元原画1枚 |
| `assets/source/supplement-v2/CODEX_TASK.md` | 当時ユーザーが採用を指定した実装指示書 |

この原画保存場所には、まだ実装へ採用していない画像も含む。

### 加工・確認データ

| 場所 | 内容・用途 |
|---|---|
| `assets/masks/` | 人物、椅子、設備、背景等を分ける明示alphaマスク。原画RGBを塗り直すためのものではない |
| `assets/provided-art.recipe.json` | 出典画像、矩形、基準点、クリップ等の加工条件 |
| `assets/coverage.json` | 登録数、採用範囲、不足、未登録候補の機械可読一覧 |
| `assets/README.md` | 加工方法、採用範囲、原画の制約、再生成コマンド |
| `assets/body-luggage-audit.json` | 外見ID・方向別の焼き込み荷物と位置の監査 |
| `assets/supplement-frame-manifest.json` | 補完フレームと出典・方向・レイヤー・測定情報の対応 |
| `assets/supplement-frames.csv` | 同じ補完登録情報を表計算等で確認するためのCSV |
| `assets/supplement-source-hashes.json` | 補完原本9枚の同一性確認 |
| `assets/extraction-contact-sheet.png` | 登録クリップの代表フレーム一覧 |
| `assets/motion-frames-contact-sheet.png` | 元の人物モーションの全フレーム確認用画像 |
| `assets/supplement-contact-sheet.png` | 補完パーツを異なる背景で比較する確認画像 |

これらの一覧画像は検査資料。ゲームは一覧画像を人物として描画しない。

## 6. 加工・検証コード：scripts/

| ファイル | 内容 |
|---|---|
| `build-atlas.py` | 明示レシピから切り出し、透過マスク、基準点合わせ、アトラス生成、原本保存 |
| `extract-provided-art.py` | 初回素材と補完処理を再実行し、現在の実アトラスを生成 |
| `extract-supplement-art.py` | 補完原画から窓・座席連結・支持部・荷物等を実測条件で抽出 |
| `verify-provided-art.py` | 出典RGB・alpha・原本ハッシュ・アーカイブ再構築を検証 |
| `generate-effects.py` | 効果音生成処理 |

主なコマンド：

```sh
# 原画・マスクから再抽出／検証
python scripts/extract-provided-art.py
python scripts/verify-provided-art.py

# 任意の明示レシピから別出力へ構築
python scripts/build-atlas.py recipe.json output-directory
```

最初の抽出コマンドは生成物を更新する。単に状態を確認したい場合は、先に検証コマンドを使う。

## 7. テスト：tests/

| ファイル | 内容 |
|---|---|
| `sim.test.ts` | 行動・移動・座席・乗降・保存移行・反復バグ・終着までの進行 |
| `scene-animation.test.ts` | 描画状態、方向、停止・割込、倍率、素材定義等 |
| `audio.test.ts` | 音の読込・再生・停止等 |
| `test_atlas.py` | 加工条件、alpha、基準点、原本保護、制限・不正値等 |

```sh
npm run check
npm test
npm run build
python -m unittest discover -s tests -p 'test_*.py'
```

素材の形式検証が成功しても、人物の同一性、座位の接地、動作の自然さまで合格したことにはならない。実画面比較も必要。

## 8. 仕様・履歴：docs/

| 資料 | 位置付け |
|---|---|
| `train-realtime-direction.md` | 自律リアルタイム方式への転換方針 |
| `train-aruaru-behavior.md` | 提供された電車内事象を行動・知覚・接触・協力等へ対応させる設計メモ |
| `references/train-aruaru-source.md` | 提供された418事例の保存原文 |
| `art-integration.md` | 初回実素材導入、急行経路、倍速、反復修正等の実施記録 |
| `graphics-refresh.md` | 原本取得前の素材刷新設計・先行基盤の履歴 |
| `render-polish.md` | 補完素材、P0→P1→P2、描画・スマホ改善の結果と制約 |
| `train-audio.md` | BGM・SEの制作・検証記録 |
| `train-research.md` | 路線・車両等の調査と未確認事項 |
| `tasks.md` / `progress.md` / `decisions.md` | タスク、作業履歴、設計判断 |

`train-plan.md`、`train-events.md`、`train-experience.md`、`train-presentation.md`には旧配置パズル方式の記録が含まれる。現行ルールの正本としてそのまま使用せず、`README.md`と実装・最新の履歴を優先する。

`agents.md`、`design-workflow.md`、`research-workflow.md`、`capability-layer.md`、`context7.md`等は開発運用・支援機能の資料で、ゲーム内データではない。

## 9. GitHub未反映の作業資料

調査時点で次のファイルはローカルの未追跡ファイルだった。**GitHub上にあると扱わない。** 本案内ファイルも作成時点では未コミット。

| 場所 | 内容 |
|---|---|
| `docs/missing-assets-detail.md` | 不足素材のID、必要動作、荷物、制作依頼文・受入チェック |
| `docs/v4-acceptance-review.md` | v4受入検査、88案撤回、全20IDの採否 |
| `assets/v4-acceptance-report.json` | v4のID別判定。新規採用0 |
| `assets/v4-rejected-proposals.json` | 撤回した88選定案と不一致理由 |
| `assets/v4-pack-verification.txt` | 提供ツールによる形式・RGB等の検証記録 |
| `docs/v5-C19-pilot.md` | v5 C19静止8枚のPC／スマホ試験、倍率・接点仮説・足浮き・追加依頼 |

v4／v5の候補原画・全個別PNG・試験アトラスは、現在の本番`public/art/`へ登録していない。

## 10. リポジトリの外にあるもの

| 場所 | 内容・注意 |
|---|---|
| `/workspace/attachments/` | アップロードされたZIP・文書。GitHubのフォルダではない |
| `/tmp/assets-v4/terrif_assets_v4_review/` | v4の展開内容。`docs/CODEX_TASK.md`、候補PNG、metadata、提供`tools/verify_pack.py`と`export_existing_idle.py` |
| `/tmp/v4-existing-idle/` | 実アトラスから抽出した20外見・92フレームの比較参照 |
| `/tmp/v5-pilot/terrif_v5_pilot/` | v5 C19パック原本・raw・normalized・metadata・提供`tools/verify_pilot.py` |
| `/tmp/v5-qa/` | static_pose_pass8枚だけを加えた独立試験用アトラス・仮アンカー |
| `/tmp/v5-*.png`、`/tmp/p2-proof/`等 | 試験画面・ログ・一時検証。GitHub公開素材ではない |
| `node_modules/` | npm依存。Git管理対象外 |
| `dist/` | ビルドされた公開用ファイル。Git管理対象外で、原本・手編集の正本ではない |

`/tmp/`や添付ファイルの保存場所は作業環境に依存する。将来の再作業に必要な原本・レシピ・記録は、必要性を確認してからリポジトリへ保存する。

## 11. 保存データはどこにあるか

プレイヤーの中断保存・設定はブラウザのlocalStorageにあり、GitHubや`assets/`へ書き込まれない。

| キー | 内容 |
|---|---|
| `manin-densha.sim.v1` | 中断運行のシミュレーション状態。経路改訂情報もこの中で扱う |
| `manin-densha.speed` | 速度設定 |
| `manin-densha.audio.v1` | 音設定 |

端末・ブラウザ・配信元が違う場合は同じ保存領域とは限らない。JSONで表したゲーム状態と、描画専用の補間・アニメーションキャッシュも別管理。

## 12. GitHub Pagesの公開処理

[.github/workflows/pages.yml](../.github/workflows/pages.yml)が`main`へのpushで動作する。

```text
mainへpush
 → Node.js 24 / npm ci
 → npm test
 → npm run build
 → dist/をPages成果物としてアップロード
 → GitHub Pagesへデプロイ
```

公開URL：[https://nagamaki0311.github.io/TERRIF/](https://nagamaki0311.github.io/TERRIF/)

ローカルの文書作成・未コミット素材・`/tmp/`の試験は、この公開処理へ自動では反映されない。公開版と作業途中の資料を区別する。

## 13. 変更対象の早見表

| 行いたい作業 | 主に見る場所 |
|---|---|
| 新素材を検査する | 候補パックの指示書・metadata・提供検証ツール、`assets/coverage.json`、実アトラス |
| 原画から再抽出する | `assets/source/`、`assets/masks/`、`scripts/extract-*.py`、レシピ |
| 人物ID・方向・動作を登録する | レシピ、`atlas.json`、`scene-animation.ts`、`scene.ts` |
| 窓角度・座席遮蔽・接点を直す | `scene.ts`と測定平面・基準点メタデータ |
| 移動・席譲り・乗降等を直す | `sim.ts`と`tests/sim.test.ts` |
| ボタン・倍速・詳細画面を直す | `main.ts`、`style.css` |
| 音を直す | `audio.ts`、`public/audio/`、`generate-effects.py` |
| 公開の失敗を調べる | GitHub ActionsのPages実行結果、`pages.yml`、ビルド結果 |

案内作成のためにコード・素材・公開版は変更していない。記載はこの更新日時点の実ファイルとGit追跡状態に基づく。
