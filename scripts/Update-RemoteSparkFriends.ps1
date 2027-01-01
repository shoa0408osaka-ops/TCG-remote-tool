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
$sha = if ($Rollback) { '3f10bbff7d59c5ed78f36d706dbbfdf22ed4a630' } else { $ApprovedSha }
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

    $client = Get-Content -LiteralPath public/index.html -Raw
    if ($client.Contains('data-build-version') -and -not $client.Contains(('data-build-version="{0}"' -f $sha))) {
        throw 'Staged HTML does not show the approved SHA.'
    }
    $assets = @(Get-ChildItem -LiteralPath public -File | Where-Object { $_.Extension -in '.html','.js','.css' })
    if ($assets.Name -notcontains 'index.html' -or $assets.Name -notcontains 'app.css' -or
        $assets.Name -notcontains 'room.js') { throw 'Incomplete staged asset list.' }

    $step = 'Firestore deny-all'
    & $cliPath deploy --only firestore:rules --project $project --config firebase.json
    if ($LASTEXITCODE -ne 0) { throw 'Deny-all deployment failed. Check the active rules before trying again.' }
    $verified += $step

    $step = 'Hosting'
    & $cliPath deploy --only hosting --project $project --config firebase.hosting.json
    if ($LASTEXITCODE -ne 0) { throw 'Hosting deployment failed. Keep the gate closed.' }
    $verified += $step

    $step = 'verify published SHA-256'
    $cacheCheck = [guid]::NewGuid().ToString('N')
    $download = Join-Path $stage 'hosting-verify.tmp'
    foreach ($asset in $assets) {
        $expectedHash = (Get-FileHash -LiteralPath $asset.FullName -Algorithm SHA256).Hash
        $paths = if ($asset.Name -eq 'index.html') { @('', 'index.html') } else { @($asset.Name) }
        foreach ($path in $paths) {
            $uri = '{0}/{1}?verify={2}' -f $origin, $path, $cacheCheck
            Invoke-WebRequest -Uri $uri -UseBasicParsing -Headers @{ 'Cache-Control' = 'no-cache' } `
                -MaximumRedirection 0 -TimeoutSec 20 -OutFile $download
            $actualHash = (Get-FileHash -LiteralPath $download -Algorithm SHA256).Hash
            if ($actualHash -cne $expectedHash) { throw "Published asset mismatch for /$path. Keep the gate closed." }
        }
    }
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
        "Confirmed steps: $done"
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
