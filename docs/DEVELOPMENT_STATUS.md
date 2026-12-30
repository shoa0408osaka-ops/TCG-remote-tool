# 開発状況（2026-12-31）

## 現在地
**v0.2 緊急復旧候補 / 隔離検証・再レビュー / オンライン再開未承認**

基準: main `d81cf6521a6a9a122c991cbe6c8526ae0f245ffe`。No.004の実装基準はPR #1のレビュー合格HEAD `b7fbb65f74021f6d07adb87b5c6d22b8b28c8c44`。

| 工程 | 状態 |
|---|---|
| Gemini引き継ぎ | 受領済み、一部過去仕様不明 |
| GitHub静的調査 | 完了（基準SHA確認済み） |
| 要件確認 | 完了、細則に未確定事項あり |
| Firebase設定確認 | オーナー提供資料で無料プラン・匿名認証・ルール確認 |
| 一時停止 | オーナーが2026-12-30（JST）に停止操作完了を報告。独立検証未実施 |
| 管理文書 | ChatGPTが13文書をPR #1に登録。No.002の技術レビューは条件付き合格。No.003の文書修正は再レビュー合格。PR #1はドラフト・未マージ |
| Codex初回作業 | No.001 は環境制約で中断、文書登録をChatGPTが引き継ぎ |
| No.004 | `fix/v02-secure-recovery` で復旧候補を実装。[設計・隔離検証・反映手順案](operations/SECURE_RECOVERY.md)を参照 |
| No.005 | PR #2でルーム作成の確認、遅延応答と購読同期の修正を実施。WebRTC実通信は未達。詳細は[隔離検証記録](operations/SECURE_RECOVERY.md#no005の切り分けと暫定条件)を参照 |
| No.006 | PR #2でオンライン回帰を拡充。5分間のデモ対戦計測と[オーナー用のPC隔離起動手順](operations/ISOLATED_PC_TEST.md)を追加。WebRTC実通信はオーナーPCでの検証待ち |
| No.007 | オーナーがWindowsの同一PC試験11項目と同時双方向の映像・音声の合格、試験用プロセス停止完了を報告。別ネットワーク間は未実施。[実機結果](operations/SECURE_RECOVERY.md#no007の同一pc実機試験結果) ／ [遠隔試験計画](operations/REMOTE_SPARK_TEST.md) |
| No.008 | 検証専用アクセスゲートと固定SHAのローカル公開準備を実装。[遠隔試験手順](operations/REMOTE_SPARK_TEST.md)を参照。検証プロジェクト作成・公開および別回線試験は承認待ち |
| オンライン再開 | 承認なし、実施不可 |

## 次に行うこと
1. 開発指揮担当がPR #2の[No.008差分と隔離結果](operations/SECURE_RECOVERY.md#no008の遠隔試験準備)をレビューする。検証専用プロジェクトの作成・設定・公開はオーナー承認後に行う。T10は同一PC条件で合格、別ネットワーク条件は未実施。T13は不合格を維持する。
2. Firestore停止操作の完了はオーナー報告として記録済み。設定反映の独立検証は未実施。
3. オンライン再開には[運用手順の再開ゲート](operations/ONLINE_MAINTENANCE.md#再開ゲート)を適用する。本番Firebaseへの反映、公開クライアントの反映、オンライン再開は承認が必要。

作業の詳細は [WORK_LOG.md](WORK_LOG.md)、承認は [DECISIONS.md](DECISIONS.md) を参照。
