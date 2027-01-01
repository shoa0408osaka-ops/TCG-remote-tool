# v0.3.2候補 No.026

## クロスタの切り分け

基準SHA `c7dbd45e11558a0b9cf20ac05020c79c282c8adf` の隔離Chromiumで、タイトル選択直後にライフ・覚醒ボタン24個がHTML上で無効となることを再現した。両側のリーダーが空欄・ライフ0の初期値で、設定検証により対戦開始を拒否され、開始済みフラグが立たない。その時点では対戦開始やライフ更新のFirestore権限評価より前に停止する。両側を設定して開始した対照試験では同じボタンでライフを変更できた。No.025の実機でどの開始状態にいたかは独立確認していない。

開始後にボタンが有効でも操作できない別経路を2ブラウザで再現した。遊戯王のLPポップオーバーがタイトル変更後も描画に残り、重なったクロスタのボタンへのクリックを遮っていた。自端末での変更だけでなく相手の設定同期でも、遊戯王以外へ切り替わるとポップオーバーを閉じる。

双方にリーダーA〜D、初期ライフ110、覚醒ライフ140、初期ATK・覚醒ATK0を設定して、初期構成のまま開始できるようにした。開始前の双方の設定を両参加者から編集できる。対戦中の設定は閲覧できる。ATKは覚醒状態から表示に導出し、保存可能な値は0〜9,007,199,254,740,991の正確に表現できる非負整数。既存の回復、覚醒引き継ぎ、PPおよびマッチリセットを維持する。

## EX WINと通信

- 登録済み2人がそろった開始済みゲームで、双方のボタンから指定したプレイヤーの勝利を確認ダイアログ付きで確定できる。ルームの定員、友人登録、匿名認証、期限および既存の通常勝利の検証を維持する。
- EX WINは既存の対戦メタデータの明示イベント。ゲームの識別子と未確定の結果、勝者とBOの加算をルールで確認する。同時操作はリビジョンで競合させ、同じ確定で盤面文書や設定を変更することを拒否する。
- EX WIN表示とタイトル別演出の終了後に、シリーズ継続時だけ次ゲームを自動開始する。自動移行に失敗した場合は既存の「次ゲーム開始」を使用できる。確定済みのBO1・シリーズでは結果と勝利数を保持し、明示的な数値リセットで次の独立マッチを準備できる。
- v0.3.2は、旧版と異なるルーム・招待コレクションとブラウザ内の再入室キーを使用する。新旧クライアントの同じルームへの参加を防ぎ、旧盤面を書き換えない。切り戻し時は旧版の資産・ルールをそろえて使用する。
- EX WINはSDK境界で対戦メタデータ1件を取得し、同1件を書き込む構成。既存のルール依存読み取りや購読配信は別。ATKは既存のクロスタ盤面に初期値・覚醒値の2項目を保存し、ATK表示、発光、炎、虹に個別のFirestoreアクセスを行わない。MP3はHostingの静的ファイルとし、再生時の転送はHosting側の使用量として計上される。

## 画面証跡

- クロスタ [両側のリーダー8枚と覚醒](v032-screenshots/v032-xross-awakened.png)・[ATK・色の設定](v032-screenshots/v032-leader-settings.png)
- ラブカ [不足](v032-screenshots/01-loveca-short.png)・[達成](v032-screenshots/02-loveca-met.png)
- [EX WIN文字](v032-screenshots/v032-ex-win.png)
- にじさんじ [左下から虹が伸長中](v032-screenshots/07a-niji-rainbow-growing.png)・[虹と勝利表示](v032-screenshots/07-niji-rainbow.png)
- デュエマ [CRT収束](v032-screenshots/11a-duema-crt.png)・[虹色の炎](v032-screenshots/11-duema-rainbow-flames.png)

## 隔離検証と通信量

ルールの回帰ではEX WINの開始前・二重確定・同時確定・盤面や設定との混在、クロスタのBO5、登録外・別室・権限失効、永続ゲートと時間制限付きゲートを確認した。代表的な6カウンター操作と勝利確定ではSDK境界で取引読み取り14件・要求書き込み8件を観測した。実環境の日次無料枠消費は未測定。

独立2ブラウザの通し試験で全9タイトルのEX WINと、クロスタ以外の8タイトルの通常勝利を確認した。最後のクロスタ通常勝利で見つかったLPポップオーバー残留を修正し、同じタイトル切替、クロスタ通常勝利、模擬メディアの再接続・退出・権限喪失時の送信停止を分割再実行して合格した。初期設定の開始、A・Bからの全8枚の操作と両側編集、BO5の覚醒・ATK引き継ぎも確認した。 にじさんじのEX WIN後に片方を再読み込みしても演出が再発火せず、この候補の初回検証では、手動の次ゲーム開始で両画面が進み、勝利数が維持されることを確認した。

`npm test`、`npm run test:expansion-ui` に加え、`TCG_BROWSER_CASE=032 npm run test:emulator` でループバックエミュレータと独立2ブラウザを使用する。再生制御はAudioの呼び出し・終了だけを模擬し、演出の時間制御は実アプリで行う。ネイティブの映像音声の双方向通信とWindowsでの実反映は別途確認。

## 実機チェック

1. 新規ルームで初期設定のクロスタを開始する。双方のブラウザから全8枚のライフ増減と覚醒を操作する。設定変更、ATK連動、BO5次戦での覚醒・回復・PP、全体リセットを確認する。
2. ラブカは文字ラベルに頼らず、色指定とグレー余剰が不足または充足した状態を識別できるか確認する。先攻後攻と四つの時計について、No.024の受入項目も確認する。
3. EX WINのキャンセル、両端末からの同時操作、勝利数と自動次戦開始を確認する。再読み込み、切断、閉室と、手動での復帰も確認する。にじさんじでは白転から7色の虹、デュエマでは映像面の振動・収束・虹色の炎・勝利表示を確認する。
4. デュエマのMP3について各端末で再生1回、音量、SEオフ、自動再生が拒否された場合も勝敗が確定することを確認する。相手の実映像・音声、再接続、退出、未登録者・別室の拒否を再確認する。

## 音源・反映・切り戻し

添付原本の `idol_jackpot_3s.wav`（3.000秒、48 kHz、ステレオ）を `ffmpeg` の `libmp3lame -q:a 2` で変換し、`assets/idol_jackpot_3s.mp3` として管理する。準備スクリプトは変換済みMP3をバイト単位でそのまま `public/assets/idol_jackpot_3s.mp3` に複製する。

| ファイル | バイト数 | SHA-256 |
| --- | ---: | --- |
| 添付原本 WAV | 576044 | `1f4f7bd028c9d346f27c06640c697e3b1e5559fd0c323b3a65e641da3bb811ad` |
| 配信用 MP3 | 75716 | `3b7bb9b17da42b41082234454a4fea1ba2774843f3906f9da6125d628acab378` |

MP3が欠落している候補は一括更新スクリプトがルール・Hosting操作の前に停止する。再生拒否や再生エラーがある場合も、演出の待ち時間に上限があるため勝利表示と対戦進行は続く。ファイルはHostingから静的に読み込まれ、端末の手動設定は不要。ループバックのChromiumで実ファイルの再生終端（3.000秒）、設定音量20%、ミュートでの再生抑止、取得拒否時の勝利表示と自動移行を確認した。

## No.027 承認後の一括更新と切り戻し

対象は暫定プロジェクト `tcg-remote-tool-test` のみ。原本の収録と実再生が確認された固定SHAについて、開発指揮担当のレビューとオーナーの反映承認を受けてから実行する。先に両者が退出してタブを閉じ、オーナーが既存の友人ゲートを閉じる。既存Web設定、登録UID、Google STUN、Sparkプランを使用する。

Windows PowerShellにブロック全体を貼り付ける。更新は2つ目の質問でEnter、切り戻しは `ROLLBACK` を入力する。どちらも最初の質問には承認済みNo.027起動元の完全なSHAを入力する。

```powershell
& {
    $ErrorActionPreference = 'Stop'
    $ReviewedSha = (Read-Host 'Approved No.027 full SHA').Trim()
    if ($ReviewedSha -cnotmatch '^[0-9a-f]{40}$') { throw 'Full commit SHA required.' }
    $Mode = (Read-Host 'Enter to update or type ROLLBACK to return to v0.3.1').Trim()
    $TargetSha = switch -CaseSensitive ($Mode) {
        '' { $ReviewedSha }
        'ROLLBACK' { 'c7dbd45e11558a0b9cf20ac05020c79c282c8adf' }
        default { throw 'Invalid operation.' }
    }
    $Web = (Resolve-Path -LiteralPath (Read-Host 'Existing test Web config JSON path')).ProviderPath
    $Cli = (Resolve-Path -LiteralPath (Read-Host 'Firebase CLI 14.27.0 firebase.cmd path')).ProviderPath
    $Work = Join-Path ([IO.Path]::GetTempPath()) ('tcg-v032-' + [guid]::NewGuid())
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

確認欄には更新・切り戻しともに `UPDATE tcg-remote-tool-test` と入力する。全拒否→Hosting→対象SHAとそろえた友人登録ルールの順に反映する。完了報告は表示され、クリップボードが利用できる場合は自動コピーされる。失敗時はゲートを閉じたままにする。全拒否の反映に失敗したときは、オーナーが管理画面で稼働ルールを確認する。再開前には承認を受け、両端末で新しく開き直す。切り戻し先はNo.025の稼働確認済みv0.3.1であり、新旧データの物理削除は不要。

## No.026 追加修正の検証範囲

- 永続友人ゲートで独立2ブラウザを使用し、全9タイトルでEX WIN後の自動次戦を確認した。クロスタは両側全8枚の操作とBO5の覚醒・ATK引き継ぎ、デュエマは両ブラウザで実MP3の再生終端と音量20%、次のゲームで片方をミュートした場合の再生抑止を確認した。
- 両端末は勝利演出の後に自動移行できる。ホストを先に試行し、ゲストは時間差で待機する。再読み込みでは演出を再発火せず、確定済み結果から安全時間を置いて移行を試行する。書き込み前に同じルーム・ラウンド・接続状態を確認し、既存トランザクションで同時開始を排除する。
- 分割回帰で、通常勝利は全9タイトルを実画面で確認した。BO1の勝者保持と終了判定、BO3・BO5の勝利数、同一ゲームの二重確定拒否も確認した。片方を再読み込みして演出が再発火せず、ホストが通信断の間にゲストから次戦が一度だけ確定し、双方に反映されることを確認した。友人ゲート停止をEX WIN演出中に行い、確定済みの勝利数・結果が残り、次ゲームが開始されず、両端末が離脱することも確認した。
- 自動開始は既存の次ゲーム開始操作と同じ書き込みを使う。定期ポーリング、新規文書、追加リスナーは導入していない。両端末が競合した場合は再試行・失敗側の読み取りが追加で発生しうる。
- MP3の転送量はキャッシュなしの場合、再生1回につき1端末あたり75,716バイトにHTTPの付加分。FirestoreとStorageへの音源保存は行わない。

既存のネイティブWebRTC試験では隔離ChromiumがICE候補を取得できず、実通信段階は未実施。Windows PowerShellの実反映とオーナーの別回線試験は未実施。

この作業では運用環境への反映、PRマージ、課金設定変更を実施しない。
