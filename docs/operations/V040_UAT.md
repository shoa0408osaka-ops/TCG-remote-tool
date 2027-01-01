# No.030 v0.4.0とNo.031更新手順

## No.029で報告された演出

作業開始時に暫定Hostingの公開静的ファイルをキャッシュ回避クエリ付きで取得した。取得時の `index.html` と `room.js` は、CRLFをLFに正規化すると基準SHA `3f10bbff7d59c5ed78f36d706dbbfdf22ed4a630` のファイルと一致する。 `app.css` は取得バイトのまま一致する。取得したHTMLは白転を使用し、ブラックアウトと虹色の炎の処理がない。No.029実施時点の端末タブ、キャッシュ、配信リビジョンは確認できず、報告された演出の発生原因は未確定。

v0.4.0のデュエマはメインカメラ面だけを約2秒白転させて勝者名と既存SEを表示。通常勝利・EX WIN共通で、シールド破砕を維持する。旧大当たり用MP3は現在のツリーと配信準備から削除。過去コミットによる取得は可能。

## タイトル、同期とカメラ

- ユニアリはライフ7、開始時確定の先後からAPを配分、手番開始で回復。エナジーは5色個別。Spaceで5フェイズを順に進む。
- シャドバEVはライフ20、手番開始ごとにPPを回復し上限10。SEPと後攻のみの3 EPは次ゲーム開始時に初期化。クラスは紋章を使わず文字と抽象記号で表示し、同一BOシリーズで引き継ぐ。
- WSはクロック7でレベル上昇とクロック0、レベル4で相手の勝利。WSのクロックとレベルは一つの値として同期。7フェイズとストックを管理する。
- ラブカのENERGYは開始前3、初ターン4。判定フェイズ終了から共通ターンが進む時点で双方が最大値＋1・全回復。上限は整数の表現範囲 `9,007,199,254,740,991`。個別フェイズ、先後変更、再読み込みでは加算しない。
- にじななの表示名を変更し、点灯した四角の対戦相手をコール成功表示に使う。発光色と内部識別子を維持した。クロスタ、ホロカ、新規3タイトルの対戦メモを追加。
- 世代 `expansion40Rooms` / `expansion40Invites` に変更。旧版は新しい盤面を読めず、旧データを削除しない。EX WIN、既存の4桁招待、匿名認証、永続友人ゲートを維持。次戦・勝利時は既存の同じトランザクションを使用。追加の定期書き込み、購読、ポーリングは導入していない。新規リソース操作は盤面文書を更新し、ターン・勝利確定はメタデータも同時に更新する。ルール依存の読み取りと購読配信を含む実環境の請求計測は未実施。
- カメラ取得は1920×1080を希望値とし、15 FPSを希望値・上限に設定。制約不適合時は解像度の指定を外して再試行し、15 FPSの上限を維持。取得側はカメラ設定の解像度・FPS、受信側は実際の動画ピクセル数を表示。別回線での受信FPS等は別途実測する。音声制約と送信許可は既存のまま。

## 隔離試験

- `npm test` は5ファイル合格。Firestore SDKの隔離試験では、ラブカと新規3タイトルの通常勝利・EX WIN、上限逸脱または不正なレベル変更の拒否、旧ルーム名前空間のアクセス拒否を確認した。
- 既存9タイトルのEX WINは永続友人ゲート下の2ブラウザで確認。その試験は通常勝利の途中で時間上限に達したため、通常勝利はローカルChromiumで各タイトルの描画済み操作を使って個別に再試験し、9タイトルすべてで確認した。
- ラブカは2ブラウザで初ターン4/4、手動±、8段階終了時の双方の更新を確認した。ユニアリは後攻側を入れ替えたラウンドでAP全段階、エナジー、フェイズ、通常勝利とEX WINを確認した。シャドバEVのPP上限、SEP・EP、シリーズ内クラス引き継ぎはローカルChromiumでも確認した。にじななは両陣営の全灯操作で相手名が出ることをChromiumで確認した。
- Chromiumで1080p希望・15 FPS上限のリクエスト、模擬的な解像度制約失敗時のフォールバック、白転・破砕の共存を確認した。Chromiumの全UI通し試験は実行時間上限に達した。
- シャドバEVとWSは、終局直前の合成盤面を使う分割試験で、通常勝利の最後の操作とEX WINを2ブラウザで確認した。WSの7クロック繰り上がりとレベル4までの全遷移は別途Firestore SDKで確認した。新規タイトル全工程を連続実行した回は操作受理の待ちをテスト側で明示しておらず、完走結果はない。
- 固定SHAのステージ生成、両画面の短縮・完全SHA埋め込み、配信対照のファイル一覧をローカルで検証。PowerShellの実配信と異なる回線・実カメラの再試験は未実施。

## No.030 追加オンライン検証

独立したChromiumのブラウザコンテキスト2つを使い、永続友人登録ルールを適用したデモエミュレータで通常のルーム作成と4桁番号による参加から開始した。登録外の第3コンテキストは入室拒否。各盤面操作の後は、期待値が両画面に表示され、両画面が同期済みになるまで次の操作を送らない。

- WSは初期盤面からのBO3が合格。ストックの増減、7フェイズ、上下キー、28回のクロック操作による各レベル繰り上がりとレベル4での相手勝利、切断・再読み込み後の盤面復帰、EX WIN後の自動次戦と2対1での終了を両画面で確認した。初回試験停止はタイトル選択ボタンの表示文字をテストが空の `value` として読んだためで、読み取りの修正後に完走した。
- シャドバEVは初期盤面からのBO3が合格。先後を交代しながら、ライフの増減、PPの回復・上限10、SEPの切替、後攻側だけのEP3個、双方のクラス選択と同期を確認した。切断・再読み込みで復帰し、通常勝利、次ゲームの数値初期化とクラス引き継ぎ、EX WIN後の自動次戦と2対1での終了まで両画面で確認した。
- デュエマは通常勝利とEX WINの両方で、カメラ領域全体に限ったCSS上の2秒白転を両画面で確認した。ブラックアウト・CRT収束・虹色の炎は観測されず、シールド破砕の表示は維持された。実機での勝利SEの聞き取りはNo.031のチェック項目に含める。
- `npm test` は5ファイル合格。合成Web設定でv0.4.0と切り戻し先v0.3.3をステージ生成し、どちらもGoogle STUN設定を保持し、公開対象7ファイルに旧演出用MP3がないことを確認した。

再実行する場合は隔離環境で対象ごとに起動する。

```sh
for focus in ws shadowverse dm; do
  npx --no-install firebase emulators:exec --project demo-tcg-recovery --only auth,firestore \
    "TCG_RELEASE_CASE=$focus node --test tests/browser.integration.js" || exit 1
done
```

## 画面証跡

- [ユニアリのAPとエナジー](v040-screenshots/union.png)
- [シャドバEVのクラス・PP・SEP・EP](v040-screenshots/shadowverse.png)
- [WSのクロック・レベル・ストック](v040-screenshots/ws.png)

シャドバEVのクラスは指示書の6名称で実装。公式のカード一覧・ルールがHTTP 404となり、今回は分類表の独立確認ができなかった。[シャドバEV公式サイト](https://shadowverse-evolve.com/)

## No.031 承認後の一括更新・切り戻し

対象は暫定 `tcg-remote-tool-test` のみ。開発指揮担当とオーナーの反映承認後に実行する。両者が退出・タブ終了し、既存ゲートを閉じてから開始する。既存Web設定JSON、UID登録、Google STUN、Sparkプランを使う。

Windows PowerShellにブロック全体を貼り付ける。更新は2つ目の質問でEnter、切り戻しは `ROLLBACK` を入力する。どちらも最初の質問には承認済みNo.031起動元の完全なSHAを入力する。

```powershell
& {
    $ErrorActionPreference = 'Stop'
    $ReviewedSha = (Read-Host 'Approved No.031 full SHA').Trim()
    if ($ReviewedSha -cnotmatch '^[0-9a-f]{40}$') { throw 'Full commit SHA required.' }
    $Mode = (Read-Host 'Enter to update or type ROLLBACK to return to v0.3.3').Trim()
    if ($Mode -cne '' -and $Mode -cne 'ROLLBACK') { throw 'Invalid operation.' }
    $Web = (Resolve-Path -LiteralPath (Read-Host 'Existing test Web config JSON path')).ProviderPath
    $Cli = (Resolve-Path -LiteralPath (Read-Host 'Firebase CLI 14.27.0 firebase.cmd path')).ProviderPath
    $Work = Join-Path ([IO.Path]::GetTempPath()) ('tcg-v040-' + [guid]::NewGuid())
    & git init --quiet $Work
    if ($LASTEXITCODE -ne 0) { throw 'Git init failed.' }
    & git -C $Work -c credential.interactive=never fetch --quiet --depth=1 'https://github.com/shoa0408osaka-ops/TCG-remote-tool.git' $ReviewedSha
    if ($LASTEXITCODE -ne 0) { throw 'Git fetch failed.' }
    $FetchedSha = & git -C $Work rev-parse --verify 'FETCH_HEAD^{commit}'
    if ($LASTEXITCODE -ne 0 -or $FetchedSha -cne $ReviewedSha) { throw 'Fetched SHA did not match.' }
    & git -C $Work -c advice.detachedHead=false checkout --quiet --detach $ReviewedSha
    if ($LASTEXITCODE -ne 0) { throw 'Git checkout failed.' }
    $CheckedOutSha = & git -C $Work rev-parse --verify HEAD
    if ($LASTEXITCODE -ne 0 -or $CheckedOutSha -cne $ReviewedSha) { throw 'Checked-out SHA did not match.' }
    $Updater = Join-Path $Work 'scripts/Update-RemoteSparkFriends.ps1'
    if ($Mode -ceq 'ROLLBACK') {
        & powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $Updater `
            -Rollback -WebConfigJson $Web -FirebaseCli $Cli
    } else {
        & powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $Updater `
            -ApprovedSha $ReviewedSha -WebConfigJson $Web -FirebaseCli $Cli
    }
    if ($LASTEXITCODE -ne 0) { throw 'No.031 stopped. Keep the gate closed and review the report.' }
}
```

起動するWindows PowerShell子プロセスに限って `RemoteSigned` を指定する。端末の永続設定は変更しない。組織のグループポリシーが実行を禁止している場合は作業を中止する。

操作確認欄には更新時は `UPDATE tcg-remote-tool-test`、切り戻し時は `ROLLBACK tcg-remote-tool-test` と入力する。取得・ステージ準備時のプロジェクト確認欄には `tcg-remote-tool-test` を入力する。全拒否→Hosting→配信ファイルのSHA-256照合→対象SHAとそろえた友人登録ルールの順に反映する。完了報告は表示され、クリップボードが利用できる場合は自動コピーされる。失敗時はゲートを閉じたままにする。全拒否の反映に失敗したときは、オーナーが管理画面で稼働ルールを確認する。再開前には承認を受け、両端末で新しく開き直す。切り戻し先はNo.029の確認対象v0.3.3 `3f10bbff7d59c5ed78f36d706dbbfdf22ed4a630`。新旧データの物理削除は不要。

ステージの入室画面・対戦画面に短縮SHAを表示し、ホバーで完全SHAを確認できる。新ステージではテキスト資産をLFに統一し、Hostingでは `no-store` を指定。スクリプトは公開ルートと公開HTML・JS・CSSをキャッシュ回避クエリ付きで取得し、同じステージのバイトとSHA-256で照合する。不一致時はゲートを閉じて再確認する。古いタブは退出・閉じ直し、必要に応じてハードリロードする。旧版へ切り戻す場合も旧版HTML・JS・CSSのステージ一致確認を行う。

## 実機確認

1. 2台で入室画面・対戦画面に見えるSHAを確認する。
2. デュエマで通常勝利・EX WINの白転、勝者名、勝利SEとシールド破砕を確認する。
3. シャドバEVとWSをBO3で各1回試し、勝利とEX WIN、次戦の初期化、再入室時の同期を確認する。
4. 異なる回線の2台で映像と音声を確認し、各端末の取得解像度・FPSと受信解像度を記録する。PowerShellの完了報告をクリップボードから貼り付ける。
