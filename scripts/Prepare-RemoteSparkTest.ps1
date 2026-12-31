#Requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-f]{40}$')][string]$Sha,
    [Parameter(Mandatory)][ValidatePattern('^[a-z][a-z0-9-]{4,28}[a-z0-9]$')][string]$TrialProject,
    [Parameter(Mandatory)][string]$TrialSite,
    [Parameter(Mandatory)][string]$TrialOrigin,
    [Parameter(Mandatory)][string]$TrialAppId,
    [Parameter(Mandatory)][string]$TrialProjectNumber,
    [Parameter(Mandatory)][string]$WebConfigJson,
    [switch]$ApprovedGoogleStun,
    [switch]$PersistentFriends,
    [switch]$PassThru
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

if ($TrialProject -eq 'tcg-remote-tool' -or $TrialProject -like 'demo-*' -or
    $TrialSite -cne $TrialProject -or $TrialOrigin -cne "https://$TrialSite.web.app") {
    throw 'Production/demo projects are excluded. Confirm the exact trial site and HTTPS origin.'
}
if ($PersistentFriends -and ($TrialProject -cne 'tcg-remote-tool-test' -or $ApprovedGoogleStun)) {
    throw 'Persistent friends staging is limited to the isolated test project without STUN.'
}
$configPath = (Resolve-Path -LiteralPath $WebConfigJson).ProviderPath
$git = (Get-Command git -CommandType Application).Source
$node = (Get-Command node -CommandType Application).Source
if ((Read-Host "Confirm reviewed SHA, isolated Spark project with no billing, and Console Web app/API key ownership. Re-enter $TrialProject") -cne $TrialProject) {
    throw 'Trial project confirmation failed.'
}
$workspace = Join-Path ([System.IO.Path]::GetTempPath()) ('tcg-remote-trial-' + [guid]::NewGuid())
$source = Join-Path $workspace 'source'
$output = Join-Path $workspace 'stage'
New-Item -ItemType Directory -Path $source | Out-Null

& $git -C $source init --quiet
if ($LASTEXITCODE -ne 0) { throw 'git init failed.' }
& $git -C $source -c credential.interactive=never fetch --quiet --depth=1 'https://github.com/shoa0408osaka-ops/TCG-remote-tool.git' $Sha
if ($LASTEXITCODE -ne 0) { throw 'Reviewed commit could not be fetched.' }
$fetched = & $git -C $source rev-parse --verify 'FETCH_HEAD^{commit}'
if ($LASTEXITCODE -ne 0 -or $fetched -cne $Sha) { throw 'Fetched commit SHA does not match.' }
& $git -C $source -c advice.detachedHead=false checkout --quiet --detach $Sha
if ($LASTEXITCODE -ne 0) { throw 'Checkout failed.' }

$stun = 'none'
if ($ApprovedGoogleStun) { $stun = 'google' }
$mode = 'trial'
if ($PersistentFriends) { $mode = 'friends' }
& $node (Join-Path $source 'scripts/remote-trial.mjs') $output $configPath $TrialProject $TrialSite $TrialOrigin $TrialAppId $TrialProjectNumber $stun $mode
if ($LASTEXITCODE -ne 0) { throw 'Local staging failed. Do not deploy partial output.' }

Write-Host "Reviewed commit: $Sha"
Write-Host "Trial project: $TrialProject"
Write-Host "Trial URL: $TrialOrigin/"
Write-Host "STUN: $stun"
Write-Host "Stage directory: $output"
Write-Host "Initial and emergency deny-all config: firebase.json"
Write-Host 'Local preparation finished. Follow the approved deployment and stop steps in REMOTE_SPARK_TEST.md.'
if ($PassThru) { $output }
