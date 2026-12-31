# 友人限定の暫定利用と正式復旧（No.012）

既存暫定環境の[日常利用マニュアルと最新判定](REMOTE_DAILY_USE.md#日常利用の簡易マニュアル)を参照。以下は初回構築・管理と正式復旧に使う手順。

対象はオーナーと登録済みの友人。暫定利用候補は既存の `tcg-remote-tool-test`、Firebase Spark、課金アカウント未接続、STUN・TURNなし。本番プロジェクトは停止を継続する。**この手順による公開・利用開始は、開発指揮担当のレビューとオーナーの別承認が必要。No.012では実行していない。**

No.014以降の既存暫定環境の更新は、既存UIDを維持する[専用の更新手順](REMOTE_DAILY_USE.md)を使用する。以下はNo.012の初回手順。

## 初回だけの設定

1. 検証コンソールでプロジェクトID、Webアプリ、Hostingデフォルトサイト、Spark、課金アカウント未接続を確認する。既存通話の停止を端末で確認し、Firestoreの全拒否状態を確認する。既存のデータを削除しない。
2. `friendAccess/current` をコンソールで作成する。フィールドは `enabled`（boolean、初期値 `false`）、`allowedUids`（文字列配列、初期値は空）。この文書は管理者のコンソールから管理する。UIDは1〜128文字の英数字・ハイフン・アンダースコア、上限16件。招待コード用の制限は従来どおり。匿名認証を有効にし、アプリのWeb設定をコンソールからローカルのJSONへ保存する。必要な属性は[ローカル準備](REMOTE_SPARK_TEST.md#ローカル準備)を参照。
3. 承認済みの固定SHAで下記コマンドを使用する。初回反映の順序は全拒否ルール、限定された静的ファイル、正式ゲート用ルール。管理文書が無効の状態で完了する。旧検証版の30分ゲートは引き継がない。
4. 友人が正規URLを開き、「友人登録用のUIDを表示」から本人のUIDをオーナーへ非公開で送る。オーナー自身の使用ブラウザも同様に登録する。匿名認証トークン、他の利用者のUID、リストを共有しない。登録2人で閉鎖型の受入確認を行う場合も、その実施承認を受けてから `enabled=true` にする。通常利用の開始は試験結果のレビューと別承認後。

### PowerShellで反映ファイルを準備

Git、Node.js、PowerShell 5.1以降が必要。レビュー承認済みの40桁SHAと、同じSHAの [Prepare-RemoteSparkTest.ps1](../../scripts/Prepare-RemoteSparkTest.ps1) を使用する。次の例はローカルに準備するだけ。

```powershell
$TrialProject = 'tcg-remote-tool-test'
$Stage = & .\Prepare-RemoteSparkTest.ps1 -Sha '<承認済みの40桁SHA>' `
    -TrialProject $TrialProject -TrialSite $TrialProject `
    -TrialOrigin "https://$TrialProject.web.app" -TrialAppId '<WebアプリID>' `
    -TrialProjectNumber '<プロジェクト番号>' -WebConfigJson '<ローカルのWeb設定JSON>' `
    -PersistentFriends -PassThru
```

### 承認後の一括初回反映

専用プロジェクトの権限を持つCLIアカウントでログインしておく。Firebase CLI 14.27.0は固定SHAのソースで `npm ci` を実行して用意できる。適用するプロジェクトとバージョンを照合し、終了コードを各行で確認する。Firestore側の `enabled=false` はコンソールで事前確認し、このブロックが変更することはない。

```powershell
$TrialCli = '<Firebase CLI 14.27.0 の firebase.cmd の完全パス>'
if ($TrialProject -cne 'tcg-remote-tool-test') { throw 'Unexpected project' }
Push-Location -LiteralPath $Stage
try {
    $HostingConfig = Get-Content firebase.hosting.json -Raw | ConvertFrom-Json
    $ClosedConfig = Get-Content firebase.json -Raw | ConvertFrom-Json
    $FriendsConfig = Get-Content firebase.friends.json -Raw | ConvertFrom-Json
    if ($HostingConfig.hosting.site -cne $TrialProject -or
        $ClosedConfig.firestore.rules -cne 'firestore.deny.rules' -or
        $FriendsConfig.firestore.rules -cne 'firestore.friends.rules') { throw 'Unexpected staging output' }
    $CliVersion = & $TrialCli --version
    if ($LASTEXITCODE -ne 0 -or $CliVersion -ne '14.27.0') { throw 'Unexpected Firebase CLI version' }
    if ((Read-Host 'Confirm approval, Spark with no billing, and friendAccess/current enabled=false. Re-enter tcg-remote-tool-test') -cne $TrialProject) {
        throw 'Approval or project confirmation failed'
    }
    & $TrialCli hosting:sites:list --project $TrialProject --config firebase.hosting.json
    if ($LASTEXITCODE -ne 0) { throw 'Site check failed' }
    & $TrialCli deploy --only firestore:rules --project $TrialProject --config firebase.json
    if ($LASTEXITCODE -ne 0) { throw 'Deny-all rules failed. Stop here.' }
    & $TrialCli deploy --only hosting --project $TrialProject --config firebase.hosting.json
    if ($LASTEXITCODE -ne 0) { throw 'Hosting failed. Firestore stays denied.' }
    & $TrialCli deploy --only firestore:rules --project $TrialProject --config firebase.friends.json
    if ($LASTEXITCODE -ne 0) { throw 'Friends rules failed. Check closed state.' }
} finally { Pop-Location }
```

反映後、サイトとルールの対象を確認し、未登録プロファイルがルーム作成・入室を拒否されることを確認する。本番Firebase・GitHub Pagesに向けてこのコマンドを実行しない。

## 日常の対戦・登録変更・停止

- **対戦する**：登録済みのブラウザでサイトを開き、作成または招待で入室。対戦ごとのPowerShell、管理文書の更新、公開・停止は不要。試合の明示退出は従来どおり双方の閉室。
- **追加・取消**：初回またはUIDが変わったときだけ本人を確認し、コンソールの配列に追加する。取消はそのUIDを削除する。既存P2PがFirestoreの変更だけで直ちに停止するとは限らない。購読エラーまたは対戦中の約30秒周期のアクセス照会で失効を検知した端末は退出し、送信を停止する。緊急運用では両端末でも停止を確認する。
- **全体停止**：管理文書を `enabled=false` にし、両端末のカメラ・マイク停止、退出、タブ終了を確認する。必要時は上記の全拒否ルールだけを反映する。Hostingの停止と匿名認証の停止は、暫定運用の撤収時または個別に承認された緊急切り戻し時に行う。反映遅延を見込み、新しいブラウザと既存ブラウザで拒否を確認する。
- **停止からの再開**：原因解消、Spark・隔離先・許可リスト、切り戻しの確認とオーナー承認後に `enabled=true` にする。全拒否に戻していた場合は無効のまま正式ルールを再適用してから有効化する。
- **無料枠**：担当はオーナー。Firestoreの読取25,000件／日、書込10,000件／日を停止目安とし、異常増加を見た時点で停止する。Firestoreの保存・送信、Hostingの配信使用量、Sparkと課金未接続も確認する。登録外の匿名認証と拒否時の依存文書読取、承認済みUIDの乱用、終了済み文書の蓄積は残る。有料の監視・TURN・自動削除は使用しない。

## 実機の短い受入チェック

1. 別回線の登録済み2PCで入室し、未登録ブラウザ・別ルームのアクセスを拒否。両方の連続操作と設定、初期ミュートと双方向通信を再確認する。
2. ブラウザ設定でカメラだけ／マイクだけをそれぞれ拒否し、続いて各機器を外した状態を確認する。取得失敗時に送信を開始しないことを確かめる。許可を戻して再取得し、初期ミュート、機器切断時の停止、再接続で自動送信しないことを確認する。
3. 時刻同期済みの別PCで4方式を開始・一時停止・再開し、最大表示差を記録する。切断時に同期済みを表示しないこと、ネットワークを戻した時点から同期済みかつ最新値までの秒数を記録する。時間切れの二重確定がないことを確認する。各PCの時刻差も記録する。
4. リセットで勝利数・時計・対戦数値が両端末で初期化され、再読み込み後も一致することを確認する。次ゲーム・試合終了後の挙動を確認する。
5. 通話中にテスト登録を取り消し、続いて全体停止も試す。サーバー拒否、両端末の送信停止と画面の処理を分けて記録する。退出・タブ終了を両端末で確認。利用量と終了状態を記録し、暫定利用開始の承認前はゲートを閉じる。

[No.012の隔離検証と無料枠見積もり](FRIENDS_VALIDATION.md)を確認する。合格済みのNo.010の21項目は[基準証跡](PRODUCTION_RECOVERY_REVIEW.md)として使う。本番側の反映順と承認は[正式版復旧の最短手順](PRODUCTION_RECOVERY_REVIEW.md#正式版復旧の最短手順操作未実施)に従う。

## 静的ファイルと再生成

公開対象は `index.html`、`app.css`、`room.js`、`clock.js`、`match-state.js`、`media.js`、配信先に合わせて生成する `online-config.js` の7件。Firestoreルール、管理文書、Node依存は配信しない。暫定環境はFirebase Hostingの既存専用サイトを使用し、正式版はGitHub Pages向け。ソースの公開設定は無効のまま保持する。Firebase Web SDK 11.6.1とGoogle Fontsは従来どおり。

```sh
npm ci
npm run build:css
git diff --exit-code -- app.css
```

Tailwind CSS 3.4.17を固定。スキャン対象の `index.html` にテンプレート文字列内のユーティリティを完全なクラス名で記載する。既存のカスタムCSSは同ページのスタイルに維持。Nodeは再生成時のみ必要で、公開サーバーは静的配信で動作する。
