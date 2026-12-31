# 遠隔接続改善と暫定環境の更新（No.014）

## No.013のオーナー報告

暫定環境の初回反映と永続UID登録、作成・入室、対戦数値・設定の同期は成功。自宅Wi-FiとWi-Fiにつながったスマートフォンのテザリングでは映像が成功。スマートフォンのWi-Fiを切って5Gに切り替えると友人宅との対戦と同じく映像の待機が続いた。異なる回線の接続確立に問題がある可能性がある。NAT種別・ICE候補・シグナリングの実測は未確認で、いずれを根本原因とも断定しない。

## 利用方法

1. 登録済みのブラウザで正規サイトを開く。Aはルームを作り、表示される4桁の番号をBへ伝える。Bは先頭の0も含めて入力する。
2. 「カメラON」で先に手元を確認できる。相手待ちのカメラはローカル表示だけ。接続後に「映像を送信」を押す。接続済みの状態で最初にカメラをONにした場合は、その操作を契機に送信を開始する。マイクの初期状態はOFFで、カメラ権限と独立している。
3. 相手確認中、経路探索中、STUN候補の取得状況、接続済み、失敗を画面に表示する。経路が見つからない場合は両者で映像再接続を試す。再接続でプレビューが残っていても、新しい相手へ映像・音声を自動送信しない。
4. 操作履歴は画面内に保持し、クリアできる。相手の入室を購読再取得のたびに記録せず、接続断とルーム終了を区別する。確実に相手の明示退出と判断できない場合は「ルーム終了、またはアクセスを確認できません」と表示する。閉室後もロビーで直前の履歴を開ける。
5. 自分が設定した名前をブラウザに保存する。オンラインではプロジェクトと本人UID、ローカルモードでは別キーを使う。A/Bが交代しても本人名を復元し、ブラウザ保存が無効でも対戦は継続できる。

## 接続診断と残存リスク

- 承認済みの `stun:stun.l.google.com:19302` を次回暫定候補に含める。STUNなしのステージ生成も保持。TURNは導入しない。Firestoreで認証済み相手とのOffer・Answer交換を維持し、一括ICE収集の方式と既定待ち時間は変更していない。
- 画面はシグナリング拒否、相手確認待ち、収集・ICE確認、接続失敗、タイムアウトを区別する。ローカルSDPで `srflx` の有無だけを確認する。IP、SDP本文、認証情報、UID、招待情報を診断ログに出さない。ネイティブの外回線での取得と成功は実機で確認する。STUNの継続提供や全回線での接続成功は保証しない。
- 4桁番号は合計1万通り。入場には登録済みの匿名認証UID、入室には有効な番号が必要。番号一覧は取得できないが、登録済み友人による推測は可能。内側の128ビットのルームIDを維持し、番号割当て・ルーム・初期状態は同一コミット。割当て競合時は最大5回、別番号を生成する。招待消費と2席目の確定は原子的。番号は期限切れまたは閉室後に再利用でき、入室の再試行は最初に確認した内部IDに固定する。人が後日入力した期限切れの番号が、再割当て後の別の有効な部屋を指す可能性は残る。期限切れ・再割当て後の番号は旧ルームの再接続画面に表示しない。以前にコピーした番号の共有は避ける。
- 旧形式の公開招待に新しい許可を与えない。旧ルーム・招待は削除しない。更新前の対戦を終了してから、新形式でルームを作成する。
- 操作履歴と名前のプロファイルはFirestoreへ書かない。保存名の復元に伴う自分の表示名変更だけは、従来と同じ対戦文書更新として扱う。割当ては従来と同じ3文書の作成コミット、入室は招待1件を読んでルームと招待の2件を書き込む。未使用番号を持つホストの再接続時は番号照合に1件の明示読取が加わる。登録者による番号照会、依存ルールの読み取り、衝突による再試行の消費は増え得る。Spark固定、停止目安読取25,000件／書込10,000件（日次）を維持する。

### カメラ取得中の再接続（No.014最終修正）

カメラの許可・取得を待つ間に相手セッションが変わった場合、取得開始時の送信許可は失効する。取得が完了するとローカルプレビューを表示し、送信には改めて「映像を送信」の操作が必要になる。同じ接続が続いていれば、接続後の「カメラON」で従来どおり送信できる。

## 暫定環境への一括更新（実行は別承認後）

対象は `tcg-remote-tool-test` のみ。本番用プロジェクトは停止状態を維持する。オーナーが対象Webアプリ、Spark・課金未接続、既存の `friendAccess/current` を確認し、**既存のUID配列は編集せず `enabled=false`** にする。両者の試験タブを閉じる。実行前に、承認済みSHAの [Prepare-RemoteSparkTest.ps1](../../scripts/Prepare-RemoteSparkTest.ps1) と既存Web設定のローカルJSON、認証済みFirebase CLI 14.27.0を用意する。

```powershell
$ErrorActionPreference = 'Stop'
$TrialProject = 'tcg-remote-tool-test'
$TrialCli = '<Firebase CLI 14.27.0 の firebase.cmd の完全パス>'
$Stage = & .\Prepare-RemoteSparkTest.ps1 -Sha '<承認済み40桁SHA>' `
    -TrialProject $TrialProject -TrialSite $TrialProject -TrialOrigin "https://$TrialProject.web.app" `
    -TrialAppId '<既存WebアプリID>' -TrialProjectNumber '<既存プロジェクト番号>' `
    -WebConfigJson '<既存Web設定JSONのパス>' -PersistentFriends -ApprovedGoogleStun -PassThru
Push-Location -LiteralPath $Stage
try {
    $site = Get-Content firebase.hosting.json -Raw | ConvertFrom-Json
    $deny = Get-Content firebase.json -Raw | ConvertFrom-Json
    $friends = Get-Content firebase.friends.json -Raw | ConvertFrom-Json
    $web = Get-Content public/online-config.js -Raw
    if ($site.hosting.site -cne $TrialProject -or $deny.firestore.rules -cne 'firestore.deny.rules' -or
        $friends.firestore.rules -cne 'firestore.friends.rules' -or
        $web -cnotmatch '"projectId": "tcg-remote-tool-test"' -or
        $web -cnotmatch '"urls": "stun:stun\.l\.google\.com:19302"') { throw 'Unexpected staging output' }
    $cliVersion = & $TrialCli --version
    if ($LASTEXITCODE -ne 0 -or $cliVersion -ne '14.27.0') { throw 'Unexpected Firebase CLI version' }
    if ((Read-Host 'Confirm approval, Spark, and existing gate disabled. Re-enter tcg-remote-tool-test') -cne $TrialProject) {
        throw 'Confirmation failed'
    }
    & $TrialCli deploy --only firestore:rules --project $TrialProject --config firebase.json
    if ($LASTEXITCODE -ne 0) { throw 'Deny-all deployment failed. Keep the gate closed.' }
    & $TrialCli deploy --only hosting --project $TrialProject --config firebase.hosting.json
    if ($LASTEXITCODE -ne 0) { throw 'Hosting deployment failed. Keep Firestore denied.' }
    & $TrialCli deploy --only firestore:rules --project $TrialProject --config firebase.friends.json
    if ($LASTEXITCODE -ne 0) { throw 'Friends rules deployment failed. Keep the gate closed.' }
} finally { Pop-Location }
```

一括手順は管理文書を更新しない。失敗時はゲートを開けず、必要なら同じ対象に全拒否ルールを再適用する。STUNなしに戻す際は、ゲートを閉じ、同じ承認SHAを `-ApprovedGoogleStun` なしで準備する。

### 実機再試験と開始条件

承認後、既存の2人で短時間だけゲートを開き、4桁番号とカメラのローカルプレビュー、手動送信、マイクOFF、回線再接続時の送信停止、ログと名前復元を確認する。自宅Wi-Fi対5G（スマートフォンのWi-Fiを切る）、自宅対友人宅の順でSTUN候補と双方向映像・音声を確認する。失敗時は回線の種類、画面の診断名、成功した最後の段階のみを報告する。その後、使用量と [停止手順](FRIENDS_OPERATIONS.md#日常の対戦登録変更停止) を確認し、日常利用の承認を得る。試合ごとのPowerShell、UID登録、Hosting公開は不要。正式復旧とT13の承認は別工程。

## No.014の隔離検証と最新判定

`npm test`、`npm run test:rules`、`npm run test:emulator`、`npm run test:trial`、`npm run test:friends` をループバックで実行した。Chromiumで7タイトル、4方式のタイマー、BO1/3/5、相手入室前のプレビュー、役割交代とリロード後の名前、入室ログの重複防止、閉室後の履歴を確認した。模擬トランスポートで接続後の明示送信と再接続時の自動送信防止を確認した。最新差分の永続ゲートでは、送信開始後に停止を適用し、画面終了と模擬メディアトラック停止を確認した。ネイティブWebRTCのメディア試験はCloud Chromiumの通信制約によりスキップした。

Firestore Emulatorで登録外・別室・3人目・番号一覧・使用済み・期限切れ・閉室・失効時の拒否を確認。先頭0、同じ番号の割当て競合、閉室後の番号再利用と旧ルーム隔離も確認した。代表の作成＋入室はSDK境界でgRPC開始2回、明示読取1件、書込5件。6カウンターと勝利確定は明示読取14件、書込8件。ルール依存読取、費用、実際のSpark使用量はこの計測に含まれない。

| 最新判定 | IDと範囲 |
|---|---|
| 隔離合格 | T01 ローカル起動、T02 認証、T03 番号・招待・定員、T04 操作権限、T05 同期、T07 勝敗、T08 入力検証、T09 7タイトル、T11 履歴・UI |
| 一部合格 | T06 タイマー（通常のループバック最大差1秒、復帰817〜1,377ms、片側+4秒では表示差4秒。別PC実測待ち）、T10 映像・音声（No.014のGoogle STUNでの外回線実測待ち）、T12 無料運用（隔離計測、実枠の再計測待ち） |
| 不合格 | T13 実機と再開承認待ち |

一括更新はPowerShellの手順を静的に点検し、固定SHAからSTUNあり・なしのステージ出力を合成設定で検証した。Windowsで今回の一括反映を実行した実績はない。
