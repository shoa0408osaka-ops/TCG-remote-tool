# v0.3 開発候補と反映計画

No.018〜No.021の基準はNo.017の `138393ebbd74dd791ae0da211728a316a7267529`。開発ブランチは `feature/v03-game-expansion`。暫定環境の日常利用はオーナー報告の稼働SHA `9471bb83191f36ca7311a85fc314f0c6402e4ff1` で継続する。v0.3の反映は別承認後。本番のT13も別工程。

No.024の更新仕様、画面証跡と最新の受入手順は [v0.3.1候補の実機受入と反映](V031_UAT.md) を参照。以下はv0.3開発時の記録。

## 追加仕様と利用方法

| 作業 | 使い方 |
|---|---|
| No.018 | 自分の名前の下でデッキ名を設定する。対戦画面上部で両者の名前に併記。編集できるのは本人の欄。40文字までを文字列として表示し、ブラウザ保存はオンラインのプロジェクト・本人UID別とローカル別に分ける。 |
| No.018 | 対戦設定で通常／豪華を選択する。豪華のデュエマはシールド減少でオーバーレイと合成破砕音、勝利確定で0.8秒の暗転後に既存演出。SE設定を共有せず端末ごとに反映する。演出フレームや映像はFirestoreに送らない。 |
| No.019 | ラブカの所持♡、色別必要♡、グレーへの余剰充当を表示する。セット・判定を含む6段階を1ターンとする。直接移動はフェイズ位置のみ変更し、途中の先攻切替はフェイズ番号を保って表示側を再計算する。Spaceで判定から先攻メインへ進むと1ターン加算する。 |
| No.019 | にじさんじは1クリックごとに消灯・枠点灯・全灯を循環。MODE2はクライアント間で配置を共有し、画面上は消灯中の色を伏せる。MODE2の状態を開発者ツールで閲覧できる。点灯状態があるモード変更では確認を挟む。確定したゲーム開始で再配置し、通常操作・リロード・再接続・数値リセットで配置を維持する。 |
| No.020 | ホロカは初期ライフ6で、開始前にA・B別に設定する。ライフ0で相手の勝利。次ゲームでも記録した初期ライフを使う。 |
| No.020 | クロスタを選んだときはBO3。設定を再度開く場合は選択済み形式を保持する。オンラインでは自分側4枚の名前・初期／覚醒ライフ・色を開始前に設定する。同色でそろえてよい。ライフの入力範囲は1〜1,000,000の整数。ライフ・覚醒・PPは双方が操作できる。 |
| No.020 | クロスタの次ゲームでは全8枚を最大ライフまで回復し、直前までの覚醒を引き継ぐ。ダメージ、ダウンは引き継がない。PP上限は3／4／5／5／5で、両側を回復する。手番移動では手番を迎える側だけ回復する。マッチ全体リセットでは覚醒解除、初期ライフ、PP3に戻し、設定を保持する。 |
| No.020 | クロスタのゲーム番号はBOの確定勝利数から算出する。共有時計の勝者なし時間切れは同じ番号でやり直し、同一マッチ内の覚醒は維持する。BO1で勝敗確定後に開始する次のマッチは未覚醒から始める。進行中の重複開始は拒否する。 |

[ラブカの開発画面](screenshots/v03-loveca.png) ／ [にじさんじの開発画面](screenshots/v03-nijisanji.png) ／ [覚醒を引き継いだクロスタ第2ゲーム](screenshots/v03-xross.png)。合成入力の隔離Chromium画面。

## 版の分離と無料運用

v0.3は `expansionRooms` と `expansionInvites` を使う。匿名認証、許可UID、サービス全体の停止文書、定員2、単回招待と期限、Google STUN・WebRTCの経路を継承する。v0.2のルーム・番号・再入室キーと分離し、バージョン混在で同じルームに参加できないようにする。反映時は全員が対戦を終了してから更新する。v0.2データとUIDを維持し、v0.3ルールでは旧コレクションへのアクセスを許可しない。切り戻しは旧ルールと旧配信資産を同じSHAから準備する。既存のP2P接続はサーバーの閉鎖だけで直ちに停止する保証がないため、両端末で送信停止・退出・タブ終了を確認する。

デッキ名と演出モードは既存対戦メタデータ1件。必要♡の判定、覚醒枠、ダウン表示と演出はローカル計算。ゲーム操作は既存のタイトル別文書の仕組みを使い、両タイトルの文書は使われたときだけ作成する。Spark・課金未接続、日次読取25,000件・書込10,000件の停止目安を維持する。STUN・音声映像の外部経路は既存構成。各アクセスでルーム台帳・友人ゲートを参照し、配置変更・勝敗などで追加の整合性照会があり得る。Firestoreのキャッシュ・競合再試行・購読配信・拒否時の依存読み取りにより実使用量は変わる。保存、転送、配信と仕掛かりルームの蓄積も従来どおり監視する。

## 隔離での通信量計測

以下はFirebase Auth・Firestoreのループバック環境で、合成した許可UID 2人の成功トランザクションをSDK境界で計測した件数。対象操作の直前に試験コードが行うベースライン取得、ルール依存読み取り、購読配信、実課金は表に含まない。Firebaseの本番使用量は未計測。

| 代表操作 | トランザクション読取 | 要求書込 |
|---|---:|---:|
| デッキ名変更 | 1 | 1 |
| 演出モード変更 | 1 | 1 |
| ラブカの必要♡更新 | 2 | 1 |
| クロスタ開始 | 2 | 2 |
| クロスタ覚醒 | 2 | 1 |
| 全9タイトル変更後の全体リセット | 10 | 10 |

既存の代表作成・入室はSDK境界で明示読取1、要求書込5。カウンター6回と勝利確定は明示読取14、要求書込8。同じ購読者1人に9文書分の配信を観測した。画面演出や判定の個々のフレームについて追加のサーバー書き込みは行わない。

## 検証と残事項

- `npm test` は16件合格。静的CSSを固定Tailwindで再生成した。新規依存ライブラリ・配信ファイルの追加はない。
- `npm run test:expansion-ui` で全9タイトルのデッキ名、デュエマの連続破砕、SE停止・音量、勝利暗転、ラブカの必要♡と進行、にじさんじの3段階・全灯した側の相手の勝利、ホロカ初期ライフ・勝敗、クロスタの8枚設定・覚醒引き継ぎ・PP・リセットをChromiumで確認した。
- `npm run test:rules` と `npm run test:friends` は隔離環境で合格。登録外・別室・旧版拒否、デッキ名所有権、配色の維持、ルーム制御、停止と取消を確認。クロスタBO5で5戦目までの覚醒累積、ダウン・未覚醒双方の回復、再入室後の保持と全体リセット、全9タイトルを変更した後のリセットを確認した。
- `npm run test:emulator` と `npm run test:trial` の既存7タイトル、時計4方式、BO1・BO3・BO5、競合・復帰・再読み込み、遮断時の模擬メディア回帰は合格。Cloud Chromiumのネイティブ映像・音声テストはスキップした。通常ループバック時計差は4方式で0秒、片側に+4秒を注入した場合は4秒差を確認した。
- 異なる回線での実機メディア・計時、OSの権限・機器差、ライブ使用量、Windowsでの一括反映・切り戻しは未検証。実機・公開承認まではNo.017で稼働中の版を使用する。

## 承認後の一括更新・切り戻し案

反映時は[No.022の一括更新・切り戻し](V03_FINAL_REVIEW.md#windows-powershell一括更新切り戻し)を使用する。下記はNo.021時点の手順案。

対象は `tcg-remote-tool-test` のみ。開発指揮担当のレビューとオーナー承認後、メンテナンス中に実行する。Win PowerShell 5.1以降と認証済みFirebase CLI 14.27.0を用意する。既存Web設定JSON・WebアプリID・プロジェクト番号を再利用する。すでに登録済みのUIDは編集しない。両端末が退出した後、コンソールでゲートを `enabled=false` にし、Sparkと課金未接続を確認してから実行する。

```powershell
$ErrorActionPreference = 'Stop'
$TrialProject = 'tcg-remote-tool-test'
$TrialCli = '<Firebase CLI 14.27.0 の firebase.cmd の完全パス>'
$ApprovedSha = '<レビュー・承認済み40桁SHA>'
$Stage = & .\Prepare-RemoteSparkTest.ps1 -Sha $ApprovedSha `
    -TrialProject $TrialProject -TrialSite $TrialProject -TrialOrigin "https://$TrialProject.web.app" `
    -TrialAppId '<既存WebアプリID>' -TrialProjectNumber '<既存プロジェクト番号>' `
    -WebConfigJson '<既存Web設定JSONのパス>' -PersistentFriends -ApprovedGoogleStun -PassThru
Push-Location -LiteralPath $Stage
try {
    $HostConfig = Get-Content firebase.hosting.json -Raw | ConvertFrom-Json
    $DenyConfig = Get-Content firebase.json -Raw | ConvertFrom-Json
    $RuleConfig = Get-Content firebase.friends.json -Raw | ConvertFrom-Json
    $Web = Get-Content public/online-config.js -Raw
    if ($HostConfig.hosting.site -cne $TrialProject -or $HostConfig.hosting.public -cne 'public' -or
        $DenyConfig.firestore.rules -cne 'firestore.deny.rules' -or
        $RuleConfig.firestore.rules -cne 'firestore.friends.rules' -or
        $Web -cnotmatch '"projectId": "tcg-remote-tool-test"' -or
        $Web -cnotmatch '"urls": "stun:stun\.l\.google\.com:19302"') { throw 'Unexpected staging output' }
    if ((& $TrialCli --version) -ne '14.27.0' -or $LASTEXITCODE -ne 0) { throw 'Unexpected Firebase CLI' }
    if ((Read-Host 'Confirm approval, Spark and existing gate disabled. Re-enter tcg-remote-tool-test') -cne $TrialProject) {
        throw 'Confirmation failed'
    }
    & $TrialCli deploy --only firestore:rules --project $TrialProject --config firebase.json
    if ($LASTEXITCODE -ne 0) { throw 'Deny-all deploy failed' }
    & $TrialCli deploy --only hosting --project $TrialProject --config firebase.hosting.json
    if ($LASTEXITCODE -ne 0) { throw 'Hosting deploy failed; keep the gate closed' }
    & $TrialCli deploy --only firestore:rules --project $TrialProject --config firebase.friends.json
    if ($LASTEXITCODE -ne 0) { throw 'Rules deploy failed; keep the gate closed' }
} finally { Pop-Location }
```

両端末で最新ページを開き直す。確認試験には登録済み2人の作成・入室、未登録の拒否、クロスタの覚醒と次ゲーム、PP、ラブカとにじさんじの操作、映像・音声の再接続時の安全性を含める。確認時にゲートを開けるのもオーナーが行う。PowerShellは静的確認と合成Web設定での配信ファイル生成まで。Windowsでの一括反映は未実施。回線・実機メディアの結果と利用量を確認して、日常利用への反映を判断する。

失敗時はゲートを閉じ、両端末で送信停止と退出を確認する。必要なら全拒否ルールを再適用する。切り戻しは同じ手順で `$ApprovedSha` を `9471bb83191f36ca7311a85fc314f0c6402e4ff1` にし、旧資産と旧友人登録ルールを組として戻す。旧版再確認まで新旧のルームと登録UIDを削除しない。本番プロジェクトへの反映はこの手順の対象外。
