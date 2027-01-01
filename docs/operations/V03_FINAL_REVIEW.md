# No.022 最終レビュー対応と反映手順

基準はドラフトPR #3の `54b55868568063df4862162db1df4f11781d6acc`。稼働中の暫定版は `9471bb83191f36ca7311a85fc314f0c6402e4ff1`。この作業は修正と隔離検証まで。反映と実機試験は別承認で実施する。本番復旧のT13は別工程。

## 指摘対応

- **R01 ラブカの時計**。フェイズ移動・先攻の手動または自動切替で実際の手番が変わるとき、個別時計を退出側に対して確定してから既存の補正を適用する。同じ側のフェイズ移動では補正しない。6段階の完了で両側のラウンド表示を1つ進める。共有時計の基準時刻は保つ。
- **R02 にじさんじの配置**。対戦開始の確定と同じ更新で両側の配置とゲームIDを保存する。MODE1は固定の並びを表示し、MODE2では過去の配置を設定変更・全体リセットで再抽選しない。開始前は7個を消灯・操作不可にする。進行中はモード変更と重複開始を拒否。点灯操作、リロード、再接続では配置を変更しない。Firestoreでも開始と配置の更新を同じリビジョンに結び付ける。試験用ゲートで次ゲーム開始が評価式の上限に達したため、開始時に変更できる手番・時計・進行項目だけを検証する経路を追加した。モード・氏名・デッキ名・設定・勝利数の同時変更は許可しない。ラブカでは、勝利確定時に未変更の配列の再評価を省き、作成時と値が変わったときの入力検証は維持した。
- **R03 デッキ名**。基準版の隔離Chromiumで、別の書き込みを保留してデッキ名を確定すると、ブラウザには保存される一方、相手画面には反映されないことを再現した。修正版では本人の確定値をルーム内で保留し、同期可能になってから既存状態との差分だけを送る。送信失敗時の値を入力欄に保持し、Enterでの再送を案内する。Firestoreの本人限定権限は従来どおり。

## 検証範囲と未実施事項

`npm test` 24件、`npm run test:rules`、`npm run test:friends`、`npm run test:expansion-ui`、`npm run test:emulator` は合格。検証ゲート側の最終結果を含む一覧は[PR #3](https://github.com/shoa0408osaka-ops/TCG-remote-tool/pull/3)のNo.022報告を参照。

- 先攻A・Bと時計4方式の8組を、同一手番、直接移動、途中の先攻切替、次ターン先攻への移行で確認した。
- にじさんじは開始前の操作拒否、MODE1の固定表示、MODE2の開始時の配置確定、進行中の変更拒否と数値リセットでの維持を、隔離ChromiumとFirestoreエミュレータで検証した。`npm run test:niji-review` は、永続・検証両ゲートでラブカBO5の勝利確定、にじさんじの複数タイトル操作後の開始、次ゲーム開始と全体リセットを検証する。
- Windows PowerShellでのコマンド実行、稼働環境への適用、実機・別回線の通信は未実施。合成Web設定で更新版・切り戻し版の資産、対応ルール、Google STUNを確認した。
- `npm run test:rtc` のネイティブ診断では、アプリを使わないSDP交換後もOffer・AnswerのICE候補が各0件だった。ネイティブのアプリ段階は未実施。環境の設定変更や回避は行っていない。

## オーナーの実機チェックリスト

試験の別承認後、既存登録済みのPCブラウザ2つで最新版を再読み込み（Ctrl+F5）し、必要な項目を確認する。

1. 新しい4桁ルームで参加し、名前・カウンター・対戦設定が一致することを確認する。デッキ名は同期中に確定して相手側の反映を確かめる。
2. ラブカでチェスクロックまたはストップウォッチを選び、Spaceと直接移動で同じ側・相手側へ進む。先攻を切り替え、実際の手番変更時の補正と6フェイズ後のターン表示を双方で確認する。
3. にじさんじのMODE2を選び、開始前は色が出ないこと、開始後は点灯で色が出ることを確認する。再読み込みと再接続で配置を保ち、数値リセットで消灯し、次の対戦開始後だけに配置を確定する。MODE1の固定配置も確認する。
4. 別回線で双方向の映像・音声と、再接続・退出時に意図しない送信が起きないことを確認する。異常時は両端末で送信を止めて退出し、オーナーがゲートを無効にする。

## Windows PowerShell一括更新・切り戻し

対象は `tcg-remote-tool-test` のみ。実行は別承認後。オーナーがSpark・課金未接続を確認し、両者が退出してカメラ・マイクを停止した後、既存の `friendAccess/current` の `enabled` だけを `false` にする。既存UID配列を編集しない。認証済みのFirebase CLI 14.27.0、Git、Node.js、既存Web設定JSONを用意する。

以下をWindows PowerShell 5.1以降へ貼り付ける。**更新でも切り戻しでも、最初のSHAにはNo.022の承認済み固定SHA**を入力する。切り戻しの選択時はスクリプトが稼働中の旧SHAを自動選択する。ファイルパスの入力時、パスを引用符で囲む必要はない。

```powershell
& {
    $ErrorActionPreference = 'Stop'
    $ReviewedSha = (Read-Host 'Reviewed No.022 commit SHA, 40 lowercase hex digits').Trim()
    if ($ReviewedSha -cnotmatch '^[0-9a-f]{40}$') { throw 'A full reviewed commit SHA is required.' }
    $Mode = Read-Host 'Enter UPDATE or ROLLBACK'
    if ($Mode -cnotin @('UPDATE', 'ROLLBACK')) { throw 'Unknown operation.' }
    $Web = (Resolve-Path -LiteralPath (Read-Host 'Existing Web config JSON path')).ProviderPath
    $Cli = (Resolve-Path -LiteralPath (Read-Host 'Firebase CLI 14.27.0 firebase.cmd path')).ProviderPath
    $Work = Join-Path ([IO.Path]::GetTempPath()) ('tcg-v03-update-' + [guid]::NewGuid())
    & git init --quiet $Work
    if ($LASTEXITCODE -ne 0) { throw 'Temporary Git initialization failed.' }
    & git -C $Work -c credential.interactive=never fetch --quiet --depth=1 'https://github.com/shoa0408osaka-ops/TCG-remote-tool.git' $ReviewedSha
    if ($LASTEXITCODE -ne 0) { throw 'Could not fetch the reviewed commit.' }
    $FetchedSha = & git -C $Work rev-parse --verify 'FETCH_HEAD^{commit}'
    if ($LASTEXITCODE -ne 0 -or $FetchedSha -cne $ReviewedSha) { throw 'Fetched SHA did not match.' }
    & git -C $Work -c advice.detachedHead=false checkout --quiet --detach $ReviewedSha
    if ($LASTEXITCODE -ne 0) { throw 'Temporary checkout failed.' }
    $Update = Join-Path $Work 'scripts/Update-RemoteSparkFriends.ps1'
    if ($Mode -ceq 'UPDATE') {
        & $Update -ApprovedSha $ReviewedSha -WebConfigJson $Web -FirebaseCli $Cli
    } else {
        & $Update -Rollback -WebConfigJson $Web -FirebaseCli $Cli
    }
}
```

スクリプトが照合するのは固定SHA、対象プロジェクトとオリジン、既存Web設定、Google STUN、ステージ内の設定、CLI版。適用は **Firestore全拒否 → Hosting更新 → 対応する友人登録ルール** の順。同じ固定SHAから公開資産とルールを取り出す。途中失敗時は後続の反映を中止し、ゲートを閉じたままエラーと確認済み工程を記録する。最後に表示される `No.022 Copy report` を報告に使う。

スクリプトはゲート・UID配列にはアクセスしない。オーナーは成功後も実機試験と再開の承認までゲートを閉じておく。全拒否の適用自体が失敗した場合もゲートを閉じ、管理画面で反映状況を確認する。旧SHAへの切り戻しは同じ順序で旧版の静的資産と対応ルールを反映する。各データは保持する。

[一括更新スクリプト](../../scripts/Update-RemoteSparkFriends.ps1) ／ [v0.3の設計と旧版の切り戻し](V03_EXPANSION.md)
