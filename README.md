# TCG Remote Tool

物理カードをカメラで映して友人と対戦するためのPC向けブラウザ補助ツールです。カード本体やルールエンジンを再現するサービスではありません。

## 開発状況
- 現行コード: `index.html`（単一HTML）
- 基準コミット: `d81cf6521a6a9a122c991cbe6c8526ae0f245ffe`
- 現在は引き継ぎ・安全性改善の準備段階です。一時停止操作はオーナーから完了報告済み（独立検証未実施）。オンライン利用の再開には[必須検証と承認](docs/operations/ONLINE_MAINTENANCE.md#再開ゲート)が必要です。
- 現行UIを維持し、当面2人対戦、将来3〜4人への拡張を考慮します。

## 開発資料
- [現在の進捗](docs/DEVELOPMENT_STATUS.md)
- [作業記録](docs/WORK_LOG.md)
- [要件](docs/REQUIREMENTS.md)
- [設計方針](docs/ARCHITECTURE.md)
- [既存機能・引き継ぎ](docs/GEMINI_HANDOVER.md)
- [問題管理](docs/KNOWN_ISSUES.md)
- [ロードマップ](docs/ROADMAP.md)
- [テスト計画](docs/TEST_PLAN.md)
- [判断・承認記録](docs/DECISIONS.md)
- [運用手順](docs/operations/ONLINE_MAINTENANCE.md)

## 開発時の注意
公開先はGitHub Pages、本番データは外部サービスで管理します。開発中の検証にはモックまたはエミュレータを使用してください。本番オンライン試験は別途承認を受けて実施します。管理者向け指示は [AGENTS.md](AGENTS.md) を参照してください。
