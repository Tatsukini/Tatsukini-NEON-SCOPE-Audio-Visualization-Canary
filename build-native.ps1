param(
    # Distribution build: the app no longer bundles the addon manager, the
    # settings page offers to download it instead. Without this switch the
    # build is a self-use / dev build and keeps the manager bundled.
    [switch]$ForDistribution
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$native = Join-Path $root "native"
$project = Join-Path $native "NeonScope.csproj"
$dist = Join-Path $root "dist"
$cache = Join-Path $root ".build-cache"

$env:TEMP = Join-Path $cache "temp"
$env:TMP = $env:TEMP
$env:DOTNET_CLI_HOME = Join-Path $cache "dotnet-home"
$env:NUGET_PACKAGES = Join-Path $cache "nuget-packages"
$env:NUGET_HTTP_CACHE_PATH = Join-Path $cache "nuget-http"
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE = "1"
$env:DOTNET_NOLOGO = "1"

New-Item -ItemType Directory -Force $env:TEMP, $env:DOTNET_CLI_HOME, $env:NUGET_PACKAGES, $env:NUGET_HTTP_CACHE_PATH | Out-Null

if (Test-Path $dist) {
    Get-ChildItem $dist -Force | Remove-Item -Recurse -Force
} else {
    New-Item -ItemType Directory -Force $dist | Out-Null
}

Write-Host "Publishing NEON//SCOPE (single-file, win-x64)..." -ForegroundColor Magenta

# The web assets are packed into the single-file EXE, so the flag has to be
# flipped in the source BEFORE publish and restored afterwards.
$corePath = Join-Path $root "js\core.js"
$coreOriginal = $null
if ($ForDistribution) {
    $coreOriginal = Get-Content $corePath -Raw -Encoding UTF8
    $patched = $coreOriginal.Replace('export const APP_ADDON_MANAGER_BUNDLED = true;', 'export const APP_ADDON_MANAGER_BUNDLED = false;')
    if ($patched -eq $coreOriginal) { throw "APP_ADDON_MANAGER_BUNDLED flag not found; distribution build would still bundle the manager" }
    Set-Content -Path $corePath -Value $patched -Encoding UTF8 -NoNewline
    Write-Host "  distribution build: plugin manager is NOT bundled" -ForegroundColor Yellow
}

try {
dotnet publish $project `
    -c Release `
    -r win-x64 `
    --self-contained true `
    -p:PublishSingleFile=true `
    -p:IncludeNativeLibrariesForSelfExtract=true `
    -p:EnableCompressionInSingleFile=true `
    -o $dist
}
finally {
    if ($coreOriginal -ne $null) {
        Set-Content -Path $corePath -Value $coreOriginal -Encoding UTF8 -NoNewline
        Write-Host "  restored js/core.js" -ForegroundColor Yellow
    }
}

Get-ChildItem $dist -Filter "*.xml" -ErrorAction SilentlyContinue | Remove-Item -Force
Get-ChildItem $dist -Directory -Filter "NEONScopeData" -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force

# js/core.js is the single source of truth for the version string. Everything
# else that quotes a build tag (readme, exe notes, the in-app alpha banner via
# APP_VERSION_TAG) must follow it, otherwise they silently drift.
$coreText = Get-Content $corePath -Raw -Encoding UTF8
$verParts = @{
    version = [regex]::Match($coreText, "APP_VERSION = '([^']+)'").Groups[1].Value
    channel = [regex]::Match($coreText, "APP_CHANNEL = '([^']+)'").Groups[1].Value
    build   = [regex]::Match($coreText, "APP_BUILD = '([^']+)'").Groups[1].Value
}
if (-not $verParts.version -or -not $verParts.channel -or -not $verParts.build) {
    throw "could not read APP_VERSION / APP_CHANNEL / APP_BUILD from js/core.js"
}
$tag = "V{0}_{1}_{2}" -f $verParts.version, $verParts.channel, $verParts.build
$tagBadge = $tag.Replace('_', '__')

$notesPath = Join-Path $root "EXE使用说明.txt"
$notesLines = Get-Content $notesPath -Encoding UTF8
if ($notesLines.Count -gt 0) {
    $notesLines[0] = "NEON//SCOPE  $tag  (Windows x64)"
    Set-Content -Path $notesPath -Value $notesLines -Encoding UTF8
}

$readmePath = Join-Path $root "README.md"
$readmeText = Get-Content $readmePath -Raw -Encoding UTF8
# Only the badge and the "build number" table row are current-version claims.
# Other mentions (screenshot build, based-on, license history) are historical
# facts and must not be rewritten.
$readmeText = [regex]::Replace($readmeText, 'canary-V[0-9.]+_+Alpha_+Canary_+[0-9]+_+[0-9]+', "canary-$tagBadge")
$readmeText = [regex]::Replace($readmeText, '(\| 构建号 \| `)V[0-9.]+_Alpha_Canary_[0-9]+_[0-9]+(`)', "`${1}$tag`${2}")
Set-Content -Path $readmePath -Value $readmeText -Encoding UTF8 -NoNewline
Write-Host "  version synced: $tag" -ForegroundColor Yellow

Copy-Item (Join-Path $root "EXE使用说明.txt") (Join-Path $dist "使用说明.txt") -Force
Copy-Item (Join-Path $root "LICENSE") $dist -Force
Copy-Item (Join-Path $root "NOTICE") $dist -Force
# Ship editable demo assets beside the EXE; the native server overlays these on
# the embedded fallback so the ZIP remains a complete portable package.
$assetDist = Join-Path $dist "assets"
New-Item -ItemType Directory -Force $assetDist | Out-Null
Copy-Item (Join-Path $root "assets\*") $assetDist -Force

$zip = Join-Path $root "NEON-SCOPE-win64.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $dist "*") -DestinationPath $zip -CompressionLevel Optimal
Write-Host ""
Write-Host "Done:" -ForegroundColor Green
Write-Host "  EXE: $dist\NEON-SCOPE.exe"
Write-Host "  ZIP: $zip"
