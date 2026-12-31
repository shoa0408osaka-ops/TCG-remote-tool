# 遠隔対戦の隔離試験手順（No.007〜No.009）

No.007の計画をもとに、No.008で隔離ルールとローカル準備スクリプトを追加した。同一PCでの映像・音声の合格SHAは `d8552c1afdea27703a264fd25ff09d65f68a2550`。No.009でオーナーが検証用Spark・Hostingでの別回線試験を報告した。STUNなしの双方向映像・音声、カウントアップ同期に成功。単独操作の誤競合が発生し、No.010の修正版では実機21項目合格と停止完了をオーナーが報告した。最新結果と正式版の計画は[No.011レビュー](PRODUCTION_RECOVERY_REVIEW.md)を参照。T13は不合格を維持する。

No.012以降、同じ検証プロジェクトを永続許可リストで暫定利用する承認後の手順は[友人限定の運用手順](FRIENDS_OPERATIONS.md)を参照。この文書の30分ゲートは従来の隔離試験専用。

## 構成

| 要素 | 検証用の構成 |
|---|---|
| Firebase | 新規の検証専用プロジェクトをSparkで使用し、Cloud Billingアカウントは未接続。既存本番プロジェクト、Firestoreデータ、Authユーザー、GitHub Pagesは対象外。 |
| Hosting | 検証プロジェクトのデフォルトサイトを使用。サイトIDはプロジェクトIDと同一であることを確認し、正規URLは `https://<検証ID>.web.app/` に固定する。公開物は対戦クライアントの静的ファイルのみ。HostingのURLへの到達は参加資格として扱わない。 |
| Auth・Firestore | 匿名認証とデフォルトのFirestoreデータベース。初期ルールは全拒否。稼働版は既存のレビュー済みルールを基に、試験期限内の事前登録UID 2件だけを許す条件を加え、隔離回帰とレビューの後に検証データベースへ適用する。 |
| WebRTC | Firestoreはシグナリングのみ。メディア本体はWebRTCで直接送受信する。最初はSTUNなしの直接接続を確認する。使用承認がある場合の候補は `stun:stun.l.google.com:19302` の1件。外部通信先と候補取得をオーナーが承認してから使う。TURN・中継の追加は今回の範囲外。 |
| 運用 | 2人、1ルーム、最大30分の試験窓。オーナーが公開・許可・停止を担当する。エミュレータはループバックのまま保持し、外部に公開しない。 |

無料STUNは接続候補の取得に使う。メディア中継や接続成功を保証するサービスではなく、回線・NATによっては直接接続できない。実通信が成立しなければ未達として回線条件を記録する。 [PeerJSのSTUN例とNATの制約](https://peerjs.com/client/faq/)

### 参加資格と誤接続防止

- オーナーが検証プロジェクトID・プロジェクト番号・WebアプリID・APIキーの所属・デフォルトサイトIDを管理画面で照合し、正規HTTPSオリジンとパス `/` を確認用のローカルメモに記録する。既知の本番プロジェクトID・本番ドメインや、デモ用IDと一致したら中止する。APIキーの所属は文字列の形式による推測で済ませない。
- 専用作業ディレクトリで、固定SHAの `index.html`、`room.js`、`match-state.js`、`media.js`、`clock.js`、`app.css` のみを試験用 `public/` にコピーする。ソースの `online-config.js` は `approvedOnline = null` のまま維持し、承認後は **出力先のコピーだけ** に検証用設定を生成する。公開設定の `firebase.projectId` は確認済みIDと完全一致、`authDomain` はそのデフォルトドメイン `<検証ID>.firebaseapp.com`、`appId` は管理画面の値 `1:<検証プロジェクト番号>:web:…` と完全一致させる。`origin` は `https://<検証ID>.web.app`、`pathPrefix` は `/`。初回 `iceServers` は空配列。確認に失敗した出力は公開しない。
- ルールを全拒否にした状態で、2人がそれぞれ試験用Chromeプロファイルで正規URLを開き、検証版の匿名サインインから発行されたUIDをオーナーに非公開で伝える。承認済みプロファイルを維持する。試験用オリジンをアドレスバーで再確認した上で、必要ならDevToolsで `(await (await import('/room.js')).connectRoom(location)).uid` を確認できる。この確認にはFirestoreの書き込みが不要。個人情報、UID、招待、認証トークンは公開記録へ貼り付けない。
- 検証専用の制御文書 `remoteTrial/window` に `enabled`（boolean）、`closesAt`（Firestore timestamp）、`allowedUids`（確認した2 UIDのリスト）を管理者が設定する。公開クライアントへの文書読み書き許可は追加しない。既存の `signedIn()` に相当するゲートを全ての対戦用読み書き経路の入口に置き、未認証・対象外UID・停止・期限切れ・文書不存在を拒否する。ルーム参加資格、招待の消費、状態の検証、メディアの送信前確認も維持する。匿名Authで発行されたUIDだけでは正規参加者と判定しない。
- [検証専用ゲート](../../rules/remote-trial-gate.rules)を、[生成スクリプト](../../scripts/remote-trial.mjs)が既存ルールの認証入口に合成する。ゲートは管理文書の正確なフィールド、期限の型と経過、空でない異なるUID 2件、匿名認証を確認する。終了時刻は試験開始から30分以内に設定する。管理文書を直接許可するルールは存在しない。既存ルールと公開設定は維持する。
- 隔離回帰は `npm run test:trial`。通常ルールの回帰は `npm run test:emulator`。検証専用のアクセス試験では実在プロジェクトの代わりにループバックのデモプロジェクトに合成ルールを読み込む。外部STUNや課金は使わない。

## オーナー向け設定手順

以下の外部操作はオーナーの承認後に行う。

1. [Firebaseコンソール](https://console.firebase.google.com/) のプロジェクト作成から、識別しやすい名前で**新規の検証専用**プロジェクトを作成する。Analyticsはこの試験では不要。設定画面で検証ID・番号を控え、Sparkおよび課金アカウント未接続を確認する。課金登録を求める操作は中止する。
2. プロジェクト設定で検証用Webアプリを登録し、そのWeb設定とWebアプリIDの所属を確認する。Authenticationのログイン方法で匿名認証を有効にする。2プロファイルで認証できる範囲だけを使用する。
3. Firestore Databaseでデフォルトデータベースを作り、作成時に本番モードの閉じたルールを選択する。最初のCLI反映にも全拒否ルールを使用する。HostingではデフォルトサイトIDと正規URLを確認する。試験用のHosting以外のサイトは変更しない。
4. 下記の初期反映でFirestoreを全拒否にした状態を確認してから、専用Hostingに検証用クライアントを出す。2人の匿名UIDは非公開で確認する。許可リストと30分以内の終了時刻を管理画面に入力し、`enabled = false` で保存する。公開後にSTUN構成を切り替える場合は、先に両端末で送信を停止して退出する。
5. 検証専用ゲートを加えたレビュー済みルールを適用し、時間窓・対象2 UID・差し替え先・Spark状態を再確認する。オーナー承認後に `enabled = true` にする。未登録プロファイルからルーム作成・入室・読取が拒否されることを確認して本試験を開始する。

## ローカル準備

1. レビューで確定した**完全なコミットSHA**を控え、そのSHAの [Prepare-RemoteSparkTest.ps1](../../scripts/Prepare-RemoteSparkTest.ps1) を保存する。Git・Node.js・PowerShell 5.1以降を使用する。Firebase CLIは承認後の公開操作にのみ必要。
2. コンソールのWeb SDK設定から `projectId`、`authDomain`、`appId`、`messagingSenderId`、`apiKey` をコピーし、PC上で厳密なJSONとして保存する（キーと値を二重引用符で囲み、末尾のカンマを省く）。`-TrialAppId` と `-TrialProjectNumber` にはコンソールのプロジェクト設定で個別に照合した値を入力する。APIキーの所属とSpark・課金未接続をコンソールで確認する。
3. 次のコマンドを実行し、確認プロンプトで検証IDを入力する。引数の値は各自のPCで指定する。

```powershell
& .\Prepare-RemoteSparkTest.ps1 -Sha '<承認済み40桁SHA>' `
  -TrialProject '<検証ID>' -TrialSite '<デフォルトサイトID>' `
  -TrialOrigin 'https://<検証ID>.web.app' -TrialAppId '<WebアプリID>' `
  -TrialProjectNumber '<プロジェクト番号>' -WebConfigJson '<手元のJSONファイル>'
```

通常はSTUNなし。オーナーが通信先 `stun:stun.l.google.com:19302` を承認した場合に限り、同じSHAで `-ApprovedGoogleStun` を付けて別の出力を生成する。どちらの構成も実際の遠隔接続は未検証。

出力先は新規一時ディレクトリ。既定の `firebase.json` はFirestore全拒否のみ、`firebase.hosting.json` は専用サイトのみ、`firebase.trial.json` はゲート付きルールのみを参照する。公開フォルダーには固定SHAの対戦クライアントと生成設定の計7ファイルが入る。Firebaseへの通信・デプロイはローカル準備に含まれない。失敗時は生成途中の出力の利用を中止する。

## 承認後の反映

1. 検証専用Spark・課金未接続とデフォルトサイト、アプリ設定、固定SHA、公開7ファイル、各設定ファイルとルールをオーナーが確認する。正規URL・ブラウザプロファイル、終了時刻、停止担当を両参加者間で共有する。以降の作業には検証プロジェクトの権限を持つ承認済みCLIアカウントを使う。
2. スクリプトが表示したステージに移動する。リポジトリのロック済み依存関係でCLI 14.27.0を使う（ステージ用の固定SHAのソースで `npm ci` を実行した場合は、その `node_modules/.bin/firebase.cmd` の完全パスを指定する）。エイリアスや `firebase use` を使わず、**毎回**検証IDと出力設定を指定する。表示されたサイトと対象が一致しない場合は中止する。

```powershell
$TrialProject = '<確認済みの検証ID>'
$TrialCli = '<Firebase CLI 14.27.0 の firebase.cmd の完全パス>'
function Invoke-TrialFirebase([string]$Config, [string[]]$Operation) {
    $staged = Get-Content -LiteralPath firebase.hosting.json -Raw | ConvertFrom-Json
    if ($TrialProject -notmatch '^[a-z][a-z0-9-]{4,28}[a-z0-9]$' -or
        $TrialProject -eq 'tcg-remote-tool' -or $TrialProject -like 'demo-*' -or
        $staged.hosting.site -cne $TrialProject) { throw 'Unexpected project or site' }
    if ((Read-Host "Re-enter approved project ID $TrialProject") -cne $TrialProject) {
        throw 'Project confirmation failed'
    }
    & $TrialCli @Operation --project $TrialProject --config $Config
    if ($LASTEXITCODE -ne 0) { throw 'Firebase CLI did not complete' }
}

Invoke-TrialFirebase 'firebase.hosting.json' @('hosting:sites:list')
Invoke-TrialFirebase 'firebase.json' @('deploy', '--only', 'firestore:rules')
Invoke-TrialFirebase 'firebase.hosting.json' @('deploy', '--only', 'hosting')
```

3. 全拒否状態で、正規URLの各自の独立したプロファイルから前述の方法で匿名UIDを確認する。オーナーにだけ送って、Firestore管理画面で `remoteTrial/window` にUID 2件を入力する。終了時刻と `enabled=false` を確認し、ゲート付きルールへ切り替える。

```powershell
Invoke-TrialFirebase 'firebase.trial.json' @('deploy', '--only', 'firestore:rules')
```

4. 出力、検証専用プロジェクト、許可リストと時間を再確認し、オーナー承認後に `enabled=true` にする。別プロファイルの拒否と2人のアクセスを確認する。各操作の直前に `$TrialProject` と対象設定を再確認する。検証IDが手順で承認した値と一致していることを確認し、失敗した場合は停止手順へ進む。

[Firebase CLIと対象プロジェクト指定](https://firebase.google.com/docs/cli) ／ [Hosting構成](https://firebase.google.com/docs/hosting/full-config) ／ [匿名認証](https://firebase.google.com/docs/auth/web/anonymous-auth)

## No.009の修正版で再試験する手順

以下の公開・設定はオーナー承認後に行う。既存の**検証専用**プロジェクトとデフォルトHostingサイトを再利用する。試験データは削除せず、修正前のルームを使い回さない。

1. 検証コンソールでID・Webアプリ・オリジン・Spark・課金未接続を照合する。前回の停止完了は未報告なので、まず `remoteTrial/window.enabled=false` とし、前回のタブが閉じていることを両端末で確認する。
2. [ローカル準備](#ローカル準備)のPowerShell手順を、レビューで承認されたNo.009の完全なSHAと、そのSHAから取得したスクリプトで実行する。既存の検証IDとWeb設定を使い、`-ApprovedGoogleStun` は指定しない。ステージの `firebase.json` が全拒否を参照し、`public/online-config.js` の `iceServers` が空であることを確認する。
3. [承認後の反映手順](#承認後の反映)で、**最初に全拒否ルール**を確認してから修正版をHostingへ反映する。匿名認証の設定を確認し、両プロファイルで現在のUIDを非公開で再照合する。2 UID・30分以内の終了時刻・`enabled=false` の状態でゲート付きルールに切り替え、承認後に有効化する。
4. 新規ルームでAのみ連続操作、Bのみ連続操作、交互操作、設定変更を試す。「同期済み」が表示されてから次を押し、操作側と相手側で反映を確認する。同じ項目の真の競合と、異なる項目の同時反映も確認する。
5. 下記の遠隔チェックリストを実施する。双方の映像・音声、再読み込み後の再接続、閉室後の両端末での送信停止とタブ終了を確認し、使用量と未確認項目を記録する。終了後は[検証終了と緊急停止](#検証終了と緊急停止)を実行する。

## 無料運用の確認

- 公式資料で、SparkのFirebase Hostingは保存10 GB、転送10 GB/月まで無料枠。Firestoreの対象無料データベースは保存1 GiB、読取50,000件/日、書込・削除各20,000件/日、送信10 GiB/月。無料枠は**検証プロジェクト全体**の実績で確認する。Cloud Billing接続、Blazeへのアップグレード、有料TURN等は使用しない。
- No.006の隔離計測では100操作/5分。30分の同頻度で約600操作。前回の計画値（1操作14読取）に、ゲート文書1件を2回の明示読取・1回の書込・2回の購読配信のそれぞれで追加読取として見込み、約11,400読取（ゲート分約3,000）・600書込。作成・再接続・シグナリング・競合再試行・拒否分や制御文書変更によるリスナー再評価は別途加わる。これは机上予算で、実際の請求対象件数・接続品質は未確認。
- オーナーは開始前・中間・終了後にFirestore Usage、Hosting使用量、Authenticationの状態を確認し、前後差を記録する。初回は30分・1室とし、当日読取25,000または書込10,000に近づく、異常増加が見える、メトリクスが確認できない、発行UIDや対象が想定外の場合は追加操作を止め、下記の停止手順を実行する。ダッシュボード反映には遅れがあり、監視値だけで上限到達を防げるとは扱わない。
- Hosting転送は静的ファイル、Firestore転送は状態とシグナリング。メディアはこれらのサービスで中継しない。未登録者にも匿名Authのサインイン要求や静的ページ取得は行えるため、公開時間を短くしURLは参加者へ個別に伝える。不要な再試行を続けない。

[Firebase料金プラン](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans) ／ [Hosting無料枠](https://firebase.google.com/docs/hosting/usage-quotas-pricing) ／ [Firestore料金とルール参照の読取](https://firebase.google.com/docs/firestore/pricing)

## 遠隔対戦チェックリスト

1. PC2台が異なる回線にあり、双方で正規の検証URLを確認する。未登録プロファイルは対戦アクセスを拒否される。
2. Aがルームを作り、招待を非公開でBに伝える。Bの入室と第三者拒否を確認する。
3. マイク初期ミュートを確認し、明示操作後に同時双方向の映像と音声が届くことを確認する。カメラOFFとマイクミュートをそれぞれ確認する。
4. 双方が対戦カウンターを変更し、双方で同じ値になることと、タイマー同期を確認する。
5. 切断・再接続と席の復帰を確認する。カメラ・マイクが意図せず送信を再開しないことを確認する。
6. 退出で対戦とメディア送信が停止することを確認する。
7. Firestore読取・書込、Hosting使用量、所要時間、STUNの有無、接続成否を記録する。失敗原因が未特定なら未特定と記録する。
8. 検証環境を停止し、停止後の拒否を確認する。公開報告には回線の種類と合否だけを記載し、IPアドレス・UID・招待・映像は掲載しない。

## 検証終了と緊急停止

1. 通常終了では両者がカメラ・マイクをOFFにし、退出して試験タブを閉じ、その後に管理画面で `enabled=false` にする。緊急時は先に検証専用の `remoteTrial/window.enabled` を管理画面で `false` にし、両者に送信停止・退出・タブを閉じるよう伝える。既存の購読や画面表示が即時に消えることは判定条件にしない。既に確立したP2Pメディアの停止は、Firestore／Hostingの停止操作とは別に各端末で確認する。
2. 検証専用Firestoreに全拒否ルールを適用し、Hostingを停止する。出力先とデフォルトサイトを再照合してから実行する。
3. 検証プロジェクトの匿名認証を無効化する。新しいブラウザで正規URLから試験アプリが配信されないこと、既存セッションおよび新規プロファイルで試験用Firestoreが拒否されることを確認する。ルール反映に伝播時間を見込み、拒否が確認できるまで停止完了と記録しない。データの削除は行わず、保持の見直しは別承認とする。

```powershell
Invoke-TrialFirebase 'firebase.json' @('deploy', '--only', 'firestore:rules')
Invoke-TrialFirebase 'firebase.hosting.json' @('hosting:disable', '--site', $TrialProject)
```

必要な承認は、検証専用プロジェクト作成とSpark・課金未接続の確認、専用Hostingの公開と正規URL、試験用ルール差分と回帰結果、対象2人と試験窓、外部STUNを使用する場合の通信先、停止担当と手順。本番変更とオンライン再開は別工程として扱う。 [再開ゲート](ONLINE_MAINTENANCE.md#再開ゲート)
