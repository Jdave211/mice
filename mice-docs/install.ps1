# Install Mice under the user's home directory without npm global permissions.
# Usage: irm https://theharnesscompany.ca/install.ps1 | iex
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch {
  # Windows PowerShell on some older hosts lacks configurable TLS defaults.
}

$NodeVersion = '24.22.3'
$Registry = if ($env:MICE_REGISTRY_URL) { ($env:MICE_REGISTRY_URL -replace '[\\/]+$', '') } else { 'https://registry.npmjs.org' }

function Fail([string]$Message) {
  throw "mice: $Message"
}

function Info([string]$Message) {
  Write-Host "mice: $Message"
}

function Get-RemoteFile([string]$Uri, [string]$OutFile) {
  $lastError = $null
  for ($attempt = 1; $attempt -le 3; $attempt++) {
    try {
      Invoke-WebRequest -Uri $Uri -OutFile $OutFile -UseBasicParsing
      return
    } catch {
      $lastError = $_
      if ($attempt -lt 3) { Start-Sleep -Seconds $attempt }
    }
  }
  Fail "could not download $Uri`: $($lastError.Exception.Message)"
}

function Get-Json([string]$Uri) {
  try {
    return Invoke-RestMethod -Uri $Uri -Method Get -UseBasicParsing -Headers @{ Accept = 'application/json' }
  } catch {
    Fail "could not fetch $Uri`: $($_.Exception.Message)"
  }
}

function Test-RuntimeInstall([string]$Root, [string]$Name, [string]$Version) {
  $manifestPath = Join-Path $Root 'package.json'
  $entryPath = Join-Path $Root 'lib\mice.js'
  if (-not (Test-Path -LiteralPath $manifestPath) -or -not (Test-Path -LiteralPath $entryPath)) { return $false }
  try {
    $parsed = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
  } catch {
    return $false
  }
  return ([string]$parsed.name -eq $Name -and [string]$parsed.version -eq $Version)
}

if ($env:OS -ne 'Windows_NT') {
  Fail 'this installer supports Windows. On macOS or Linux use the install.sh command instead.'
}

$architecture = $env:PROCESSOR_ARCHITEW6432
if ([string]::IsNullOrWhiteSpace($architecture)) { $architecture = $env:PROCESSOR_ARCHITECTURE }
if ($architecture -notin @('AMD64', 'x64')) {
  Fail "Windows x64 is currently required (found $architecture)."
}
$Platform = 'win32-x64'

$homeDir = if ([string]::IsNullOrWhiteSpace($HOME)) { $env:USERPROFILE } else { $HOME }
if ([string]::IsNullOrWhiteSpace($homeDir)) { Fail 'could not determine your home directory.' }

$installRoot = if ($env:MICE_INSTALL_DIR) { $env:MICE_INSTALL_DIR } else { Join-Path $homeDir '.local\share\mice' }
$binDir = if ($env:MICE_BIN_DIR) { $env:MICE_BIN_DIR } else { Join-Path $homeDir '.local\bin' }
$installRoot = $installRoot -replace '[\\/]+$', ''
$binDir = $binDir -replace '[\\/]+$', ''
if ([string]::IsNullOrWhiteSpace($installRoot)) { Fail 'MICE_INSTALL_DIR must not be empty.' }
if ([string]::IsNullOrWhiteSpace($binDir)) { Fail 'MICE_BIN_DIR must not be empty.' }

$versionsDir = Join-Path $installRoot 'versions'
$nodeDir = Join-Path $installRoot ("node\v{0}-{1}" -f $NodeVersion, $Platform)
$nodeExe = Join-Path $nodeDir 'node.exe'
$originalPath = $env:Path

New-Item -ItemType Directory -Force -Path $versionsDir, $binDir | Out-Null
$tempDir = Join-Path $installRoot ('.mice-install-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tempDir | Out-Null

try {
  $nodeArchive = "node-v$NodeVersion-win-x64.zip"
  $nodeSha256 = 'e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f'
  $nodeReady = $false
  if (Test-Path -LiteralPath $nodeExe) {
    try {
      $reported = (& $nodeExe -p 'process.versions.node' 2>$null | Out-String).Trim()
      $nodeReady = ($LASTEXITCODE -eq 0 -and $reported -eq $NodeVersion)
    } catch {
      $nodeReady = $false
    }
  }

  if (-not $nodeReady) {
    Info "downloading Node.js $NodeVersion for $Platform"
    $nodeArchivePath = Join-Path $tempDir $nodeArchive
    Get-RemoteFile "https://nodejs.org/dist/v$NodeVersion/$nodeArchive" $nodeArchivePath
    $actualSha256 = (Get-FileHash -LiteralPath $nodeArchivePath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualSha256 -ne $nodeSha256) {
      Fail 'Node.js archive checksum mismatch; refusing to extract it.'
    }
    $nodeExtract = Join-Path $tempDir 'node-extract'
    Expand-Archive -LiteralPath $nodeArchivePath -DestinationPath $nodeExtract -Force
    $extractedNode = Join-Path $nodeExtract "node-v$NodeVersion-win-x64"
    if (-not (Test-Path -LiteralPath (Join-Path $extractedNode 'node.exe'))) {
      Fail 'Node.js archive did not contain node.exe.'
    }
    if (Test-Path -LiteralPath $nodeDir) { Remove-Item -LiteralPath $nodeDir -Recurse -Force }
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $nodeDir) | Out-Null
    Move-Item -LiteralPath $extractedNode -Destination $nodeDir
  }

  if (-not (Test-Path -LiteralPath $nodeExe)) { Fail "Node.js executable is missing at $nodeExe." }
  $reportedNodeVersion = (& $nodeExe -p 'process.versions.node' | Out-String).Trim()
  if ($LASTEXITCODE -ne 0 -or $reportedNodeVersion -ne $NodeVersion) {
    Fail "unexpected Node.js version: $reportedNodeVersion (expected $NodeVersion)."
  }

  $channel = if ([string]::IsNullOrWhiteSpace($env:MICE_VERSION)) { 'latest' } else { $env:MICE_VERSION }
  if ($channel -notmatch '^[A-Za-z0-9._+-]+$') {
    Fail 'MICE_VERSION must be a version or npm dist-tag such as latest or 0.2.3-alpha.29.'
  }

  Info "resolving Mice $channel"
  $manifest = Get-Json "$Registry/@mice-ai/mice/$channel"
  $releaseVersion = [string]$manifest.version
  $runtimeVersion = [string]$manifest.miceRuntimeVersion
  if ([string]::IsNullOrWhiteSpace($runtimeVersion)) { $runtimeVersion = $releaseVersion }
  foreach ($value in @($releaseVersion, $runtimeVersion)) {
    if ($value -notmatch '^[A-Za-z0-9._+-]+$') { Fail "release metadata contained an invalid version: $value" }
  }

  $runtimeName = "mice-runtime-$Platform"
  Info "resolving Mice runtime $runtimeVersion for $Platform"
  $runtime = Get-Json "$Registry/@mice-ai/$runtimeName/$runtimeVersion"
  if ([string]$runtime.name -ne "@mice-ai/$runtimeName" -or [string]$runtime.version -ne $runtimeVersion) {
    Fail 'Mice runtime metadata did not identify the expected package.'
  }
  $tarballUrl = [string]$runtime.dist.tarball
  $integrity = [string]$runtime.dist.integrity
  if ($tarballUrl -notmatch '^https?://') { Fail 'Mice runtime metadata did not contain a valid tarball URL.' }
  if ([string]::IsNullOrWhiteSpace($integrity)) { Fail 'Mice runtime metadata did not include an integrity checksum.' }

  $target = Join-Path $versionsDir ("{0}-{1}" -f $runtimeVersion, $Platform)
  $runtimeReady = ($env:MICE_FORCE -ne '1') -and (Test-RuntimeInstall $target "@mice-ai/$runtimeName" $runtimeVersion)
  if ($runtimeReady) {
    Info "using existing runtime $runtimeVersion ($Platform)"
  } else {
    Info "downloading Mice $releaseVersion runtime ($Platform)"
    $tgz = Join-Path $tempDir 'runtime.tgz'
    Get-RemoteFile $tarballUrl $tgz

    $matched = $false
    foreach ($token in ($integrity -split '\s+' | Where-Object { $_ })) {
      $dash = $token.IndexOf('-')
      if ($dash -le 0) { continue }
      $algorithm = $token.Substring(0, $dash).ToLowerInvariant()
      $expected = $token.Substring($dash + 1)
      $hashName = switch ($algorithm) {
        'sha512' { 'SHA512' }
        'sha384' { 'SHA384' }
        'sha256' { 'SHA256' }
        'sha1' { 'SHA1' }
        default { $null }
      }
      if ($null -eq $hashName) { continue }
      $stream = [System.IO.File]::OpenRead($tgz)
      try {
        $hashAlgorithm = [System.Security.Cryptography.HashAlgorithm]::Create($hashName)
        try {
          $hashBytes = $hashAlgorithm.ComputeHash($stream)
        } finally {
          $hashAlgorithm.Dispose()
        }
      } finally {
        $stream.Dispose()
      }
      if ([Convert]::ToBase64String($hashBytes) -eq $expected) {
        $matched = $true
        break
      }
    }
    if (-not $matched) { Fail 'Mice runtime integrity check failed; refusing to extract it.' }

    $tarCommand = Get-Command tar.exe -ErrorAction SilentlyContinue
    if ($null -eq $tarCommand) { $tarCommand = Get-Command tar -ErrorAction SilentlyContinue }
    if ($null -eq $tarCommand) {
      Fail 'tar is required to extract the Mice runtime; install Windows tar or use the npm install instead.'
    }
    $runtimeExtract = Join-Path $tempDir 'runtime-extract'
    New-Item -ItemType Directory -Force -Path $runtimeExtract | Out-Null
    & $tarCommand.Source -xzf $tgz -C $runtimeExtract
    if ($LASTEXITCODE -ne 0) { Fail 'could not extract the Mice runtime.' }

    $extractedRuntime = Join-Path $runtimeExtract 'package'
    if (-not (Test-RuntimeInstall $extractedRuntime "@mice-ai/$runtimeName" $runtimeVersion)) {
      Fail "extracted Mice runtime metadata does not match $releaseVersion."
    }
    if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
    Move-Item -LiteralPath $extractedRuntime -Destination $target
  }

  $entry = Join-Path $target 'lib\mice.js'
  $launcher = Join-Path $binDir 'mice.cmd'
  $launcherText = @"
@echo off
setlocal
set "MICE_NODE=%MICE_NODE_BIN%"
if not defined MICE_NODE set "MICE_NODE=$nodeExe"
"%MICE_NODE%" "$entry" %*
"@
  [System.IO.File]::WriteAllText($launcher, $launcherText, (New-Object System.Text.UTF8Encoding($false)))

  $installedVersion = (& $nodeExe $entry --version 2>$null | Out-String).Trim()
  if ($LASTEXITCODE -ne 0 -or $installedVersion -ne $releaseVersion) {
    $detail = if ([string]::IsNullOrWhiteSpace($installedVersion)) { 'no output' } else { $installedVersion }
    Fail "installed launcher did not report $releaseVersion (got: $detail)."
  }

  $pathPersisted = $false
  if (($env:Path -split ';') -notcontains $binDir) {
    $env:Path = "$binDir;$env:Path"
  }
  if ($env:MICE_NO_MODIFY_PATH -ne '1') {
    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    $segments = @()
    if (-not [string]::IsNullOrWhiteSpace($userPath)) {
      $segments = @($userPath -split ';' | Where-Object { $_ })
    }
    if ($segments -notcontains $binDir) {
      $newUserPath = (@($binDir) + $segments) -join ';'
      [Environment]::SetEnvironmentVariable('Path', $newUserPath, 'User')
      $pathPersisted = $true
    }
  }

  Info "installed Mice $releaseVersion ($Platform)"
  Info "runtime $target"
  Info "launcher $launcher"
  if (($originalPath -split ';') -notcontains $binDir) {
    if ($pathPersisted) {
      Info "added $binDir to your user PATH; open a new terminal or run: & `"$launcher`" --version"
    } else {
      Info "add $binDir to your PATH, or run: & `"$launcher`" --version"
    }
  }
} finally {
  if (Test-Path -LiteralPath $tempDir) {
    Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
