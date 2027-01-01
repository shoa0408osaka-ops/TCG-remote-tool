# v0.3.1候補の実機受入と反映

No.024の対象はPR #3。No.023のオーナー報告は8項目合格、5項目不合格。カメラ・マイク、4桁ルームID、デッキ名同期、既存タイトル、再接続時の送信安全性の合格はNo.023の試験版に対する証跡として扱う。

## No.023の指摘と対応

| 指摘 | 調査と対応 |
| --- | --- |
| にじさんじMODE2を選択できない | 基準版は進行中の選択欄と設定確定の両方で変更を拒否していた。現在の盤面を維持し、次戦MODEを予約する。開始時にMODE1の固定順、またはMODE2の双方独立な無作為配置を確定する。 |
| ホロカの最終ライフが減らない | 基準版のBO3を永続友人ゲートの隔離ブラウザで再現。勝利数と最終ライフの同一トランザクションでFirestoreの式評価上限に到達した。勝利確定時に変更可能な項目を限定し、結果・時計・終局盤面を検証する。 |
| クロスタの次戦全回復・覚醒・PP | 基準版のBO5の第1ゲームで、最後のリーダーをダウンさせる操作が同じ評価上限で拒否され、次戦へ進めないことを再現。確定・次戦開始経路を絞り、全8枚の回復・覚醒累積・PP3→4→5を検証項目にした。次戦へ進めた個別ケースで実機の状態を崩した原因は未確定。 |

## 無料運用への影響

通常の盤面表示、所持♡の判定、ライフゲージ、粒子、虹、ホワイトアウトは各端末で描画する。Firestoreのコレクション、購読、タイマーの定期書込、依存サービスの追加はない。ラブカのフェイズ変更とクロスタの開始・勝利は既存のトランザクションを利用する。にじさんじの豪華演出で途中のカードが全灯になる場合は、タイトル文書と同じトランザクションで共有イベント用の既存メタデータを1件書く。最後の全灯では勝利確定に相乗りする。Firestoreの実使用量と通信費の実測は次回実機時に確認する。

SDK境界での隔離実測は次のとおり。ルール依存読み取り、購読の配信、再試行および本番の請求・無料枠使用量は別集計。

| 操作 | 取引読み取り | 要求書き込み |
| --- | ---: | ---: |
| デッキ名・演出設定それぞれ | 1 | 1 |
| ラブカ必要♡変更 | 2 | 1 |
| ホロカBO3の最終ライフと勝利確定 | 2 | 2 |
| クロスタ開始 | 2 | 2 |
| クロスタ覚醒 | 2 | 1 |
| 全9タイトルに変更がある全体リセット | 10 | 10 |

## 隔離検証

- ユニット試験、9タイトルのローカル画面回帰、短押し・長押しの矢印操作、演出、画面証跡の取得に合格。
- 永続友人ゲートの独立2ブラウザで、登録外の拒否、ラブカの全8段階と先攻切替、にじさんじの次戦予約・コール演出の同期・再読み込み時の再発火防止を確認。
- 同じ2ブラウザの実画面で、ホロカのBO1・BO3・BO5の最終ライフと勝敗、クロスタのBO5第5ゲームまでの覚醒・ダウン解除・全回復・PP・再読み込みと全体リセットを確認。
- SDK統合試験で勝利の前提条件、クロスタの設定所有権と勝敗、既存各タイトルのデータ検証と全体リセットを確認。
- 既存の独立2ブラウザ回帰で本人デッキ名の保留・再操作、競合表示、時計4方式、BO全形式と数値リセットを確認。ループバックでの通常時計差は最大1秒、通信復帰から同期表示までは956ミリ秒。認証・別室拒否・停止・取消の隔離ルール試験も合格。
- 既存の通し試験は、前半の競合・時計・勝敗を記録し、にじさんじの一括点灯で見つかった重複判定を整理して後半を分割再実行した。後半は7タイトルのカウンターと演出、ショートカット、秘密配置の再読み込み保持、模擬通信での明示送信・再接続・退出・権限喪失時の送信停止に合格。ネイティブWebRTCの双方向通信はスキップした。
- 実機の別回線・カメラ・マイク、Windows PowerShellでの適用、本番側の消費量は未確認。

## 実機チェックリスト

承認後に暫定環境の2台で確認する。古いタブは閉じ、2台とも同じバージョンで新規ルームを作る。

1. 登録済み2台で4桁IDから入室し、デッキ名の反映と相互のカウンター操作を確認する。別ブラウザの未登録UIDは入室できないことを確認する。
2. 両端末から矢印キーを操作する。対戦設定やテキスト入力の最中は、矢印で対戦数値が変わらないことを確認する。
3. ラブカでグレー必要数を加え、色指定を満たしたうえで余剰が足りるときだけ達成になることを確認する。先攻・後攻を入れ替え、それぞれ全8段階で手番が変わり、最後の後攻判定後だけターン数が増えることを確認する。
4. にじさんじのMODE1で消灯、コール、全灯の違いを確認する。MODE2を予約して進行中の盤面が変わらないこと、次戦で秘密配置が確定し再読み込み後も両者で一致することを確認する。豪華演出では最後の全灯時にコール成功、虹の勝利演出の順で表示する。
5. ホロカでライフ1→0をBO1・BO3・BO5のそれぞれで行い、勝者と勝利数の確定が1回であることを確認する。
6. クロスタのBO5を2勝2敗で第5ゲームまで進め、両側の覚醒、ダウン解除、最大ライフ回復、PP上限3→4→5、および手番を迎えた側だけのPP回復を確認する。設定は本人が編集でき、相手は確認できる。マッチ全体リセットでは覚醒が解除され、リーダー設定が保持される。
7. デュエマの豪華演出で、カメラ面が約2秒で白くなり、操作ボタンとサイドバーの表示が保たれることを確認する。
8. 別回線間で映像・音声、リロード後の自動送信防止、退出後の送信停止を確認する。終了後にFirestore使用量の増分と通常の無料枠監視を確認する。

## 画面証跡

Chromium、1440×900、ローカルモード、合成設定で取得。映像領域には待機画面を使用した。

| 項目 | 画面 |
| --- | --- |
| ラブカ 必要♡不足 | [01](v031-screenshots/01-loveca-short.png) |
| ラブカ 必要♡達成 | [02](v031-screenshots/02-loveca-met.png) |
| ラブカ フェイズ帯と手番演出 | [03](v031-screenshots/03-loveca-phase.png) |
| にじさんじ MODE1の3状態 | [04](v031-screenshots/04-niji-fixed.png) |
| にじさんじ MODE2シークレット | [05](v031-screenshots/05-niji-secret.png) |
| にじさんじ コール成功 | [06](v031-screenshots/06-niji-call.png) |
| にじさんじ 虹の勝利 | [07](v031-screenshots/07-niji-rainbow.png) |
| ホロカ 対戦画面 | [08](v031-screenshots/08-holoca.png) |
| クロスタ 通常・覚醒・ダウン | [09](v031-screenshots/09-xross-board.png) |
| クロスタ リーダー設定 | [10](v031-screenshots/10-xross-settings.png) |
| デュエマ カメラ領域のホワイトアウト | [11](v031-screenshots/11-duema-whiteout.png) |

## 承認後のみ実行する一括更新と切り戻し

対象は `tcg-remote-tool-test` のみ。オーナーが両者の退出・タブ終了を確認し、既存の友人ゲートを一時的に無効にしてから実行する。既存のWeb構成JSON、登録UID、Google STUNおよびSparkプランを使用する。

更新時は開発指揮担当・オーナーが承認したPR #3の完全なSHAを指定する。切り戻し時は **作業前に実際に稼働していたことをオーナーが確認した完全なSHA** を指定する。No.023の試験候補は `ef5041baeef2a9ccf60bae2fbececfd39fbfc468`、No.017の日常利用承認版は `9471bb83191f36ca7311a85fc314f0c6402e4ff1`。復帰先は運用記録で決める。

```powershell
& {
    $ErrorActionPreference = 'Stop'
    $ReviewedSha = (Read-Host 'Approved No.024 full SHA for the launcher').Trim()
    $TargetSha = (Read-Host 'Approved rollback full SHA, or Enter to install No.024').Trim()
    if ($TargetSha -ceq '') { $TargetSha = $ReviewedSha }
    if ($ReviewedSha -cnotmatch '^[0-9a-f]{40}$' -or $TargetSha -cnotmatch '^[0-9a-f]{40}$') {
        throw 'Full commit SHAs are required.'
    }
    $Web = (Resolve-Path -LiteralPath (Read-Host 'Existing test Web config JSON path')).ProviderPath
    $Cli = (Resolve-Path -LiteralPath (Read-Host 'Firebase CLI 14.27.0 firebase.cmd path')).ProviderPath
    $Work = Join-Path ([IO.Path]::GetTempPath()) ('tcg-v031-' + [guid]::NewGuid())
    & git init --quiet $Work
    if ($LASTEXITCODE -ne 0) { throw 'Git init failed.' }
    & git -C $Work -c credential.interactive=never fetch --quiet --depth=1 'https://github.com/shoa0408osaka-ops/TCG-remote-tool.git' $ReviewedSha
    if ($LASTEXITCODE -ne 0) { throw 'Git fetch failed.' }
    $FetchedSha = & git -C $Work rev-parse --verify 'FETCH_HEAD^{commit}'
    if ($LASTEXITCODE -ne 0 -or $FetchedSha -cne $ReviewedSha) { throw 'Fetched SHA did not match.' }
    & git -C $Work -c advice.detachedHead=false checkout --quiet --detach $ReviewedSha
    if ($LASTEXITCODE -ne 0) { throw 'Git checkout failed.' }
    $Update = Join-Path $Work 'scripts/Update-RemoteSparkFriends.ps1'
    & $Update -ApprovedSha $TargetSha -WebConfigJson $Web -FirebaseCli $Cli
}
```

更新・切り戻し共に起動元は承認済みNo.024固定SHAを使う。更新する場合は2番目のSHA欄でEnterのみを押す。切り戻す場合はその欄に承認済みの切り戻し先SHAを入力する。承認プロンプトに `UPDATE tcg-remote-tool-test` と入力する。スクリプトは同じ固定SHAの資産とルールを用いて、**Firestore全拒否 → Hosting更新 → 対応する友人登録ルール** の順に反映する。終了時に表示される対象SHAと工程別結果を作業報告に記録する。反映失敗時は次の工程を中止し、既存のゲートを閉じたままにする。全拒否の反映自体が失敗したときは、稼働中のルールをオーナーが管理画面で確認する。ゲートの再開と受入試験には別途オーナー承認が必要。

旧版と新版のタブを同じルームで混在させない。切り戻しでも同様に両者が退出してから適用する。既存UID登録や過去ルームデータの物理削除は不要。

[既存の一括更新スクリプト](../../scripts/Update-RemoteSparkFriends.ps1) ／ [v0.3の反映手順](V03_FINAL_REVIEW.md)
