#Requires -Version 5.1
[CmdletBinding(DefaultParameterSetName = 'Update')]
param(
    [Parameter(Mandatory, ParameterSetName = 'Update')]
    [ValidatePattern('^[0-9a-f]{40}$')][string]$ApprovedSha,
    [Parameter(Mandatory, ParameterSetName = 'Rollback')][switch]$Rollback,
    [Parameter(Mandatory)][string]$WebConfigJson,
    [Parameter(Mandatory)][string]$FirebaseCli
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$project = 'tcg-remote-tool-test'
$origin = "https://$project.web.app"
$sha = if ($Rollback) { '3614797e43fc7f939b9e5b4f41cea488fe536ed7' } else { $ApprovedSha }
$operation = if ($Rollback) { 'ROLLBACK' } else { 'UPDATE' }
$step = 'preflight'
$status = 'NOT COMPLETED'
$verified = @()
$enteredStage = $false

try {
    $cliPath = (Resolve-Path -LiteralPath $FirebaseCli).ProviderPath
    $configPath = (Resolve-Path -LiteralPath $WebConfigJson).ProviderPath
    $web = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
    if ($web.projectId -cne $project -or $web.authDomain -cne "$project.firebaseapp.com" -or
        $web.messagingSenderId -cnotmatch '^\d+$' -or
        $web.appId -cnotmatch "^1:$($web.messagingSenderId):web:[a-f0-9]+$") {
        throw 'Existing Web settings do not match the temporary project.'
    }
    $version = & $cliPath --version
    if ($LASTEXITCODE -ne 0 -or "$version" -cne '14.27.0') { throw 'Use Firebase CLI 14.27.0.' }
    $confirmation = "$operation $project"
    if ((Read-Host "Confirm owner approval, Spark without billing, both players out and existing gate enabled=false. Enter $confirmation") -cne $confirmation) {
        throw 'Update confirmation did not match.'
    }

    $step = 'fetch and stage fixed SHA'
    $stage = & (Join-Path $PSScriptRoot 'Prepare-RemoteSparkTest.ps1') -Sha $sha `
        -TrialProject $project -TrialSite $project -TrialOrigin $origin `
        -TrialAppId $web.appId -TrialProjectNumber $web.messagingSenderId `
        -WebConfigJson $configPath -PersistentFriends -ApprovedGoogleStun -PassThru
    Push-Location -LiteralPath $stage
    $enteredStage = $true
    $hosting = Get-Content -LiteralPath firebase.hosting.json -Raw | ConvertFrom-Json
    $deny = Get-Content -LiteralPath firebase.json -Raw | ConvertFrom-Json
    $friends = Get-Content -LiteralPath firebase.friends.json -Raw | ConvertFrom-Json
    $configured = Get-Content -LiteralPath public/online-config.js -Raw
    if ($hosting.hosting.site -cne $project -or $hosting.hosting.public -cne 'public' -or
        $deny.firestore.rules -cne 'firestore.deny.rules' -or
        $friends.firestore.rules -cne 'firestore.friends.rules' -or
        $configured -cnotmatch '"projectId":\s*"tcg-remote-tool-test"' -or
        $configured -cnotmatch '"urls":\s*"stun:stun\.l\.google\.com:19302"') {
        throw 'Unexpected deployment configuration.'
    }

    # A rollback to v0.3.2 still requires its jackpot asset.
    $client = Get-Content -LiteralPath public/index.html -Raw
    if ($client.Contains('./assets/idol_jackpot_3s.mp3') -and
        (-not (Test-Path -LiteralPath public/assets/idol_jackpot_3s.mp3 -PathType Leaf) -or
         (Get-Item -LiteralPath public/assets/idol_jackpot_3s.mp3).Length -eq 0)) {
        throw 'The original idol_jackpot_3s.mp3 is missing. Deployment stopped before applying rules or Hosting.'
    }

    $step = 'Firestore deny-all'
    & $cliPath deploy --only firestore:rules --project $project --config firebase.json
    if ($LASTEXITCODE -ne 0) { throw 'Deny-all deployment failed. Check the active rules before trying again.' }
    $verified += $step

    $step = 'Hosting'
    & $cliPath deploy --only hosting --project $project --config firebase.hosting.json
    if ($LASTEXITCODE -ne 0) { throw 'Hosting deployment failed. Keep the gate closed.' }
    $verified += $step

    $step = 'Firestore friends rules'
    & $cliPath deploy --only firestore:rules --project $project --config firebase.friends.json
    if ($LASTEXITCODE -ne 0) { throw 'Friends rules deployment failed. Keep the gate closed and check the active rules.' }
    $verified += $step
    $status = 'DEPLOYED / GATE KEPT CLOSED / SMOKE TEST PENDING'
    $step = 'complete'
} finally {
    if ($enteredStage) { Pop-Location }
    $done = if ($verified.Count) { $verified -join ' -> ' } else { 'none' }
    $report = @(
        '--- TCG Remote Tool update report ---'
        "Time: $([DateTimeOffset]::Now.ToString('o'))"
        "Target: $project"
        "Operation: $operation"
        "SHA: $sha"
        "Confirmed CLI steps: $done"
        "Last step: $step"
        "Result: $status"
        'UID list: unchanged by this script'
        'Gate: owner must keep enabled=false until separate approval'
        '--- End report ---'
    ) -join [Environment]::NewLine
    Write-Host $report
    if (Get-Command Set-Clipboard -ErrorAction SilentlyContinue) {
        try {
            Set-Clipboard -Value $report -ErrorAction Stop
            Write-Host 'Report copied to clipboard.'
        } catch {
            Write-Host 'Copy the report above if clipboard is unavailable.'
        }
    }
}
