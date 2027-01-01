# v0.3.3 受入とNo.029の更新

## No.028の対応

No.027でオーナーはEX WINを押せなかったと報告した。他の機能は問題なしとの報告。利用時のラウンド状態、画面高、クリック時の同期状態は未取得。

- 基準 `3614797e43fc7f939b9e5b4f41cea488fe536ed7` のChromiumで、デュエマのEX WINバナー表示中にシールドを実クリックすると、破砕演出の開始・終了が勝利演出と同じ後始末を呼び、勝利演出タイマーを取り消してEX WINのロックと次戦開始ボタンが解除されない経路を再現した。オーナーの事象との同一性は未確認。
- 低い表示領域のサイドバーでは、EX WINの座標がクリップ範囲外に出ることも確認した。サイドバーの操作部分を縦にスクロール可能にした。EX WINの直下に、開始待ち、相手待ち、同期待ち、切断、勝利演出中、終了済みの利用不可理由を表示する。
- 対戦結果が確定する前の取消、確認時にラウンドや状態が変わった場合の案内、同期が復帰した場合の有効化を扱う。参加資格、対戦開始前の制限、Firestoreルール、勝利数の確定条件は既存のまま。
- デュエマは参照 `c7dbd45e11558a0b9cf20ac05020c79c282c8adf` の約2秒の白転をメインカメラ面に復元。勝者名と既存勝利SEの順序を維持し、通常勝利とEX WINで使用する。シールド破砕のアニメーションと音を既存設定で維持し、その終了処理を勝利演出のタイマーから分離した。
- `assets/idol_jackpot_3s.mp3` はリポジトリに保持。v0.3.3の配信ステージには含めない。v0.3.2への切り戻しは対象SHAのステージング処理で当時の配信資産をそろえる。

## 隔離検証

- `npm test` は4テストファイルが合格。Firestore Emulatorの座席、別ルーム、権限、操作競合、EX WINの重複確定と無関係な更新の拒否も確認した。
- Chromiumの9タイトル画面回帰は合格。画面高550pxの状態でマウスホイールと実クリックでEX WINを開けること、メインカメラ面だけに約2秒の白転が出ること、破砕がEX WINの自動次戦を妨げないことを確認した。
- 永続友人ゲートを使用した独立2ブラウザで、全9タイトルそれぞれについて、両側の参加者がA・B双方のボタンを実クリックでき、確認画面から取消・確定できることを確認した。開始前・開始後・次戦・リセット・タイトル切替・再読み込み・再接続、BO1・BO3・BO5、全9タイトルの通常勝利も確認した。デュエマでは両ブラウザで通常勝利とEX WINの白転を確認した。
- Windows手順に対応する両SHAの配信準備を合成Web設定で実行。v0.3.3はMP3を含まず、v0.3.2には同一ハッシュのMP3が含まれること、同じ友人登録ルールとSTUN設定が生成されることを確認した。Windows PowerShellでの実反映と別回線の再試験は未実施。

## No.029 承認後の一括更新と切り戻し

対象は `tcg-remote-tool-test` のみ。開発指揮担当のレビューとオーナー承認を受け、両者が退出してタブを閉じてから、オーナーが友人ゲートを一時的に無効にする。既存Web設定、UID登録、Google STUN、Sparkプランを使用する。

Windows PowerShellにブロック全体を貼り付ける。更新は2つ目の質問でEnter、切り戻しは `ROLLBACK` を入力する。どちらも最初の質問には承認済みNo.029起動元の完全なSHAを入力する。

```powershell
& {
    $ErrorActionPreference = 'Stop'
    $ReviewedSha = (Read-Host 'Approved No.029 full SHA').Trim()
    if ($ReviewedSha -cnotmatch '^[0-9a-f]{40}$') { throw 'Full commit SHA required.' }
    $Mode = (Read-Host 'Enter to update or type ROLLBACK to return to v0.3.2').Trim()
    $TargetSha = switch -CaseSensitive ($Mode) {
        '' { $ReviewedSha }
        'ROLLBACK' { '3614797e43fc7f939b9e5b4f41cea488fe536ed7' }
        default { throw 'Invalid operation.' }
    }
    $Web = (Resolve-Path -LiteralPath (Read-Host 'Existing test Web config JSON path')).ProviderPath
    $Cli = (Resolve-Path -LiteralPath (Read-Host 'Firebase CLI 14.27.0 firebase.cmd path')).ProviderPath
    $Work = Join-Path ([IO.Path]::GetTempPath()) ('tcg-v033-' + [guid]::NewGuid())
    & git init --quiet $Work
    if ($LASTEXITCODE -ne 0) { throw 'Git init failed.' }
    & git -C $Work -c credential.interactive=never fetch --quiet --depth=1 'https://github.com/shoa0408osaka-ops/TCG-remote-tool.git' $ReviewedSha
    if ($LASTEXITCODE -ne 0) { throw 'Git fetch failed.' }
    $FetchedSha = & git -C $Work rev-parse --verify 'FETCH_HEAD^{commit}'
    if ($LASTEXITCODE -ne 0 -or $FetchedSha -cne $ReviewedSha) { throw 'Fetched SHA did not match.' }
    & git -C $Work -c advice.detachedHead=false checkout --quiet --detach $ReviewedSha
    if ($LASTEXITCODE -ne 0) { throw 'Git checkout failed.' }
    & (Join-Path $Work 'scripts/Update-RemoteSparkFriends.ps1') -ApprovedSha $TargetSha -WebConfigJson $Web -FirebaseCli $Cli
}
```

確認欄には更新・切り戻しともに `UPDATE tcg-remote-tool-test` と入力する。全拒否→Hosting→対象SHAとそろえた友人登録ルールの順に反映する。完了報告は表示され、クリップボードが利用できる場合は自動コピーされる。失敗時はゲートを閉じたままにする。全拒否の反映に失敗したときは、オーナーが管理画面で稼働ルールを確認する。再開前には承認を受け、両端末で新しく開き直す。切り戻し先はNo.027で遠隔試験に使用したv0.3.2であり、新旧データの物理削除は不要。

## オーナーによる受入確認

1. 新しいルームを作成し、友人入室後に開始前の案内を確認する。「対戦開始」を押し、両端末からA・BのEX WINボタンを開いて、それぞれ取消できることを確認する。
2. デュエマの豪華モード・BO3でEX WINを確定し、映像面の白転、勝者名、既存SE、勝利数、次戦への自動移行を確認する。通常勝利も同じ白転を使用し、途中のシールド減少では破砕が再生される。
3. 次戦、再接続、数値リセット、タイトル切替後にボタンの状態と案内を確認する。シリーズ決着後は勝者と勝利数が残ることを確認する。
4. 実機の画面に症状が残る場合は、選択タイトル、対戦開始の有無、EX WIN直下の表示、同期待ち表示、ウィンドウの縮尺・おおよその高さを記録する。
