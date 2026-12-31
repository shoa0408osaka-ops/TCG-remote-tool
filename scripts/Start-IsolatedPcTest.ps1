#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[0-9a-fA-F]{40}$')]
    [string]$Sha,
    [string]$BrowserPath
)

$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Use the manual instructions on this operating system.' }
$repo = 'https://github.com/shoa0408osaka-ops/TCG-remote-tool.git'
$url = 'http://127.0.0.1:8000/index.html?emulator=1'

function Require-Application([string]$Name) {
    $command = Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (!$command) { throw "$Name was not found. Install the prerequisite separately, then rerun." }
    $command.Source
}

function Invoke-Checked([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Command failed ($LASTEXITCODE): $Program" }
}

function Get-VersionText([string]$Program, [string]$Flag) {
    $ErrorActionPreference = 'Continue'
    $lines = & $Program $Flag 2>&1
    if ($LASTEXITCODE -ne 0) { throw "Version check failed: $Program" }
    ($lines | Out-String).Trim()
}

function Wait-Http([string]$Address, $Process) {
    $until = [DateTime]::UtcNow.AddSeconds(100)
    do {
        if ($Process.HasExited) { throw "Process stopped before $Address became ready. Check its logs." }
        try {
            $null = Invoke-WebRequest -UseBasicParsing -Uri $Address -TimeoutSec 2
            return
        } catch {
            Start-Sleep -Milliseconds 500
        }
    } while ([DateTime]::UtcNow -lt $until)
    throw "Startup timed out: $Address"
}

if (!$BrowserPath) {
    $roots = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) | Where-Object { $_ }
    $BrowserPath = foreach ($base in $roots) {
        foreach ($tail in @('Google\Chrome\Application\chrome.exe', 'Microsoft\Edge\Application\msedge.exe', 'Chromium\Application\chrome.exe')) {
            $candidate = Join-Path $base $tail
            if (Test-Path -LiteralPath $candidate -PathType Leaf) { $candidate }
        }
    }
    $BrowserPath = $BrowserPath | Select-Object -First 1
}
if (!$BrowserPath -or !(Test-Path -LiteralPath $BrowserPath -PathType Leaf)) {
    throw 'Chrome, Edge or Chromium not found. Set -BrowserPath to its executable.'
}
$BrowserPath = (Resolve-Path -LiteralPath $BrowserPath).Path
$node = Require-Application 'node.exe'
$npm = Require-Application 'npm.cmd'
$java = Require-Application 'java.exe'
$git = Require-Application 'git.exe'
$nodeVersion = Get-VersionText $node '--version'
$npmVersion = Get-VersionText $npm '--version'
$javaVersion = Get-VersionText $java '-version'
$gitVersion = Get-VersionText $git '--version'
$browserVersion = (Get-Item -LiteralPath $BrowserPath).VersionInfo.ProductVersion
if ($nodeVersion -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 20) { throw "Node.js 20+ required: $nodeVersion" }
if ($npmVersion -notmatch '^\d+\.\d+') { throw "Unrecognized npm version: $npmVersion" }
if ($javaVersion -notmatch 'version\s+"(\d+)' -or [int]$Matches[1] -lt 21) { throw "Java 21+ required: $javaVersion" }
if (!$browserVersion) { throw "Could not verify browser version: $BrowserPath" }
Write-Host "Node $nodeVersion | npm $npmVersion | $gitVersion | Browser $browserVersion"
Write-Host $javaVersion

function Assert-LoopbackPorts {
    foreach ($port in @(8000, 8089, 9099, 4400, 4500, 9150)) {
        foreach ($ip in @([Net.IPAddress]::Loopback, [Net.IPAddress]::IPv6Loopback)) {
            if ($ip.AddressFamily -eq [Net.Sockets.AddressFamily]::InterNetworkV6 -and ![Net.Sockets.Socket]::OSSupportsIPv6) { continue }
            $probe = [Net.Sockets.TcpListener]::new($ip, $port)
            try {
                $probe.Server.ExclusiveAddressUse = $true
                $probe.Start()
            } catch {
                throw "Loopback port $port is unavailable. Check the existing process or try another PC."
            } finally {
                $probe.Stop()
            }
        }
    }
}
Assert-LoopbackPorts

# A job owns only this run's children. Closing its handle also cleans up Java
# and browser children if PowerShell exits before the finally block runs.
if (!('TcgIsolation.ChildJob' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
namespace TcgIsolation {
    public sealed class ChildJob : IDisposable {
        [StructLayout(LayoutKind.Sequential)]
        struct Basic {
            public long ProcessTime, JobTime;
            public uint Flags;
            public UIntPtr MinWorkingSet, MaxWorkingSet;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass, SchedulingClass;
        }
        [StructLayout(LayoutKind.Sequential)]
        struct Limits {
            public Basic BasicLimits;
            public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes;
            public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
        }
        [DllImport("kernel32.dll", SetLastError=true)]
        static extern IntPtr CreateJobObject(IntPtr attrs, string name);
        [DllImport("kernel32.dll", SetLastError=true)]
        static extern bool SetInformationJobObject(IntPtr job, int kind, ref Limits limits, uint size);
        [DllImport("kernel32.dll", SetLastError=true)]
        static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
        [DllImport("kernel32.dll", SetLastError=true)]
        static extern bool CloseHandle(IntPtr handle);
        IntPtr job;
        public ChildJob() {
            job = CreateJobObject(IntPtr.Zero, null);
            if (job == IntPtr.Zero) throw new Win32Exception();
            var limits = new Limits();
            limits.BasicLimits.Flags = 0x2000;
            if (!SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf(typeof(Limits)))) {
                int error = Marshal.GetLastWin32Error();
                Dispose();
                throw new Win32Exception(error);
            }
        }
        public void Add(IntPtr process) {
            if (!AssignProcessToJobObject(job, process)) throw new Win32Exception();
        }
        public void Dispose() {
            if (job != IntPtr.Zero) { CloseHandle(job); job = IntPtr.Zero; }
        }
    }
}
'@
}

$root = Join-Path ([IO.Path]::GetTempPath()) ('tcg-demo-' + [Guid]::NewGuid().ToString('N'))
$checkout = Join-Path $root 'source'
$null = New-Item -ItemType Directory -Path $checkout -Force
$report = Join-Path $root 'owner-report.txt'

function Start-Owned([string]$Program, [string]$Arguments, [string]$Tag) {
    $process = Start-Process -FilePath $Program -ArgumentList $Arguments -WorkingDirectory $checkout -PassThru `
        -RedirectStandardOutput (Join-Path $root "$Tag.out.log") `
        -RedirectStandardError (Join-Path $root "$Tag.err.log")
    try { $job.Add($process.Handle) } catch {
        if (!$process.HasExited) { $process.Kill() }
        throw
    }
    $process
}

$job = New-Object TcgIsolation.ChildJob
try {
    Invoke-Checked $git @('-C', $checkout, 'init', '--quiet')
    Invoke-Checked $git @('-C', $checkout, 'fetch', '--quiet', '--depth=1', $repo, $Sha)
    Invoke-Checked $git @('-C', $checkout, 'checkout', '--quiet', '--detach', 'FETCH_HEAD')
    $actual = (& $git -C $checkout rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or $actual -ine $Sha) { throw 'Checkout did not match the requested SHA.' }

    $firebase = Get-Content -LiteralPath (Join-Path $checkout 'firebase.json') -Raw | ConvertFrom-Json
    $rootKeys = @($firebase.PSObject.Properties.Name | Sort-Object) -join ','
    $emulatorKeys = @($firebase.emulators.PSObject.Properties.Name | Sort-Object) -join ','
    if ($rootKeys -ne 'emulators,firestore' -or $emulatorKeys -ne 'auth,firestore,singleProjectMode,ui' -or
        $firebase.emulators.auth.host -ne '127.0.0.1' -or $firebase.emulators.auth.port -ne 9099 -or
        $firebase.emulators.firestore.host -ne '127.0.0.1' -or $firebase.emulators.firestore.port -ne 8089 -or
        !$firebase.emulators.singleProjectMode -or $firebase.emulators.ui.enabled -or
        $firebase.firestore.rules -ne 'firestore.rules') { throw 'Unexpected demo emulator settings.' }
    $online = Get-Content -LiteralPath (Join-Path $checkout 'online-config.js') -Raw
    if ($online -notmatch '(?m)^export const approvedOnline = null;\s*$') { throw 'Production online configuration must be null.' }

    Push-Location -LiteralPath $checkout
    try { Invoke-Checked $npm @('ci', '--no-audit', '--no-fund') } finally { Pop-Location }
    Assert-LoopbackPorts

    $savedEnvironment = @{}
    $childEnvironment = @{
        FIREBASE_TOKEN = $null
        GOOGLE_APPLICATION_CREDENTIALS = $null
        FIREBASE_CONFIG = $null
        CI = '1'
        FIREBASE_CLI_DISABLE_UPDATE_CHECK = '1'
    }
    try {
        foreach ($key in $childEnvironment.Keys) {
            $savedEnvironment[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
            [Environment]::SetEnvironmentVariable($key, $childEnvironment[$key], 'Process')
        }
        $emulator = Start-Owned $node 'node_modules/firebase-tools/lib/bin/firebase.js emulators:start --project demo-tcg-recovery --only auth,firestore' 'firebase'
    } finally {
        foreach ($key in $savedEnvironment.Keys) {
            [Environment]::SetEnvironmentVariable($key, $savedEnvironment[$key], 'Process')
        }
    }
    Wait-Http 'http://127.0.0.1:9099/' $emulator
    Wait-Http 'http://127.0.0.1:8089/' $emulator
    $warmup = Start-Owned $node 'scripts/owner-isolated.mjs warmup' 'warmup'
    if (!$warmup.WaitForExit(60000) -or $warmup.ExitCode -ne 0) { throw 'Demo initialization failed or timed out.' }

    $web = Start-Owned $node 'scripts/owner-isolated.mjs serve' 'web'
    Wait-Http $url $web
    foreach ($side in @('A', 'B')) {
        $profile = Join-Path $root "browser-$side"
        $null = Start-Owned $BrowserPath ('--user-data-dir="' + $profile + '" --no-first-run --new-window "' + $url + '"') "browser-$side"
    }
    Write-Host "A and B: $url"
    Write-Host 'In each local browser window, select the friend UID button and copy the displayed demo UID.'
    $uidA = Read-Host 'Demo UID A'
    $uidB = Read-Host 'Demo UID B'
    Push-Location -LiteralPath $checkout
    try {
        "$uidA $uidB" | & $node 'scripts/owner-isolated.mjs' register
        if ($LASTEXITCODE -ne 0) { throw 'Local friend registration failed.' }
    } finally { Pop-Location }

    Write-Host "Logs: $root"
    $header = @("SHA: $actual", "Browser: $browserVersion", "Timestamp: $([DateTimeOffset]::Now.ToString('o'))")
    $summary = $header + @(1..11 | ForEach-Object { "$($_): NOT RUN" })
    $summary | Set-Content -LiteralPath $report -Encoding UTF8
    Write-Host "Report template: $report"
    Write-Host 'Use the numbered checklist in docs/operations/ISOLATED_PC_TEST.md.'
    do {
        $marks = Read-Host 'Enter 11 marks in order (+ pass, - fail, ? not run), or press Enter to leave all untested'
        if ($marks -and $marks -notmatch '^[+?-]{11}$') { Write-Host 'Use exactly 11 marks with no spaces.' }
    } while ($marks -and $marks -notmatch '^[+?-]{11}$')
    if ($marks) {
        $labels = @{ '+' = 'PASS'; '-' = 'FAIL'; '?' = 'NOT RUN' }
        $summary = $header + @(for ($i = 0; $i -lt 11; $i++) {
            $mark = [string]$marks[$i]
            "$($i + 1): $($labels[$mark])"
        })
        $summary | Set-Content -LiteralPath $report -Encoding UTF8
        $summary | Write-Output
    }
} finally {
    $job.Dispose()
    Write-Host "Stopped the processes from this run. Logs and report: $root"
}
